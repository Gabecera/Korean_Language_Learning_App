import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import type { Word } from '../data/words';
import { cachedSource } from '../lib/audio-cache';
import { getCourseSettings } from '../lib/course-settings';
import { getGroups } from '../lib/groups';
import { pileName, unitWords } from '../lib/homework';
import { usesWord } from '../lib/korean-match';
import { nav } from '../lib/nav';
import { variantsFor } from '../lib/server-audio';
import { pushQueue } from '../lib/sync';
import { runChecks, type WritingStyle } from '../lib/writing-check';
import {
  finishEntry, getEntry, leaveDraft, saveDraft, startOrResume, writeAgain, type ChipWord, type WritingEntry,
} from '../lib/writing';

// Writing practice: /write?group=&set= (or &unit=, &unit=none) starts or continues the draft for
// that set/unit; &scope=tricky:<x>&ids=a,b,c writes with those words; /write?entry=<id> opens a
// saved piece (a draft to continue, or a finished one to read).
// Word chips turn green once the text uses the word (any form, lib/korean-match.ts). The checks
// under the box are offline rules (lib/writing-check.ts). Saved 0.5 s after you stop typing.

const COUNTDOWN = 10 * 60;

function openEntry(p: { group?: string; unit?: string; set?: string; scope?: string; ids?: string; entry?: string }): WritingEntry | null {
  if (p.entry) return getEntry(p.entry);
  if (!p.group) return null;
  const key = p.set ?? p.unit ?? 'none';
  const all = getGroups().flatMap((g) => g.words);
  const pool: Word[] = p.ids
    ? p.ids.split(',').map((id) => all.find((w) => w.id === id)).filter((w): w is Word => !!w)
    : unitWords(p.group, key);
  const chips: ChipWord[] = pool.map((w) => ({ id: w.id, word: w.word }));
  if (!chips.length) return null;
  const unitId = p.unit && p.unit !== 'none' ? p.unit : p.set ? (pool[0]?.unitId ?? null) : null;
  return startOrResume({ groupId: p.group, unitId, setId: p.set ?? null, scope: p.scope ?? key }, chips);
}

export default function WriteScreen() {
  const params = useLocalSearchParams<{ group?: string; unit?: string; set?: string; scope?: string; ids?: string; entry?: string }>();
  const [entry, setEntry] = useState(() => openEntry(params));
  if (!entry) return <Nothing />;
  return <Writer key={entry.id} start={entry} onAgain={setEntry} />;
}

function Nothing() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.background, padding: 24, paddingTop: insets.top + 24, gap: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>No words to write with</Text>
      <Text style={{ fontSize: 15, color: c.textSecondary }}>This set or unit has no words yet (or they were deleted).</Text>
      <Pressable onPress={() => nav.back()} style={{ alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 18, borderRadius: 999, backgroundColor: c.ink }}>
        <Text style={{ color: c.onInk, fontWeight: '600' }}>Close</Text>
      </Pressable>
    </View>
  );
}

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

function Writer({ start, onAgain }: { start: WritingEntry; onAgain: (e: WritingEntry) => void }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(start.text);
  const [style, setStyle] = useState<WritingStyle>(start.style);
  const [finished, setFinished] = useState(start.status !== 'draft');
  const [open, setOpen] = useState<string | null>(null); // chip whose details are showing
  const [timer] = useState(() => getCourseSettings(start.groupId).writingTimer);
  const [seconds, setSeconds] = useState(start.secondsSpent);
  const [title] = useState(() => pileName(start.groupId, start.scope) ?? 'Writing');
  const [words] = useState(() => {
    const all = new Map(getGroups().flatMap((g) => g.words).map((w) => [w.id, w] as const));
    return start.words.map((chip) => ({ chip, word: all.get(chip.id) ?? null }));
  });

  // Latest values for saving from timers / leaving
  const latest = useRef({ text, style, seconds });
  useEffect(() => {
    latest.current = { text, style, seconds };
  }, [text, style, seconds]);

  // Count writing time while the screen is open and the piece is a draft
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => {
      if (AppState.currentState === 'active') setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [finished]);

  // Autosave 0.5 s after typing stops
  useEffect(() => {
    if (finished) return;
    const t = setTimeout(() => saveDraft(start.id, { text, style, seconds: latest.current.seconds }), 500);
    return () => clearTimeout(t);
  }, [text, style, finished, start.id]);

  // Going to the background: save now. Leaving the screen: save, then back up (or drop an empty draft).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && getEntry(start.id)?.status === 'draft') saveDraft(start.id, latest.current);
    });
    return () => {
      sub.remove();
      if (getEntry(start.id)?.status === 'draft') {
        saveDraft(start.id, latest.current);
        leaveDraft(start.id);
        void pushQueue();
      }
    };
  }, [start.id]);

  // ---------- Listening to a chip's word / sentence ----------
  const player = useRef<AudioPlayer | null>(null);
  function stopAudio() {
    Speech.stop();
    const p = player.current;
    player.current = null;
    if (p) {
      try { p.pause(); } catch {}
      try { (p as unknown as { release?: () => void }).release?.(); } catch {}
    }
  }
  useEffect(() => stopAudio, []);

  function listen(w: Word, kind: 'word' | 'sentence') {
    stopAudio();
    const vs = variantsFor(w.id);
    const v = vs[Math.floor(Math.random() * vs.length)];
    if (!v) {
      Speech.speak(kind === 'word' ? w.word : w.sentenceKo, { language: 'ko-KR' });
      return;
    }
    const p = createAudioPlayer(cachedSource(v[kind]));
    player.current = p;
    const go = async () => {
      await p.seekTo(0);
      p.play();
    };
    if (p.isLoaded) void go();
    else {
      const sub = p.addListener('playbackStatusUpdate', (st) => {
        if (st.isLoaded) {
          sub.remove();
          if (player.current === p) void go();
        }
      });
    }
  }

  // ---------- Finishing ----------
  function finish() {
    if (!text.trim()) return;
    saveDraft(start.id, { text, style, seconds });
    const used = words.filter((x) => usesWord(text, x.chip.word)).length;
    const go = () => {
      finishEntry(start.id);
      void pushQueue();
      setFinished(true);
      setOpen(null);
    };
    if (used < words.length) {
      Alert.alert('Finish anyway?', `You used ${used} of ${words.length} words.`, [
        { text: 'Keep writing', style: 'cancel' },
        { text: 'Finish', onPress: go },
      ]);
    } else go();
  }

  function again() {
    const next = writeAgain(start.id);
    if (next) onAgain(next);
  }

  const checks = runChecks(text, style, start.format, words.length);
  const usedCount = words.filter((x) => usesWord(text, x.chip.word)).length;
  const timeShown = timer === 'down' ? clock(COUNTDOWN - seconds) : clock(seconds);
  const timeUp = timer === 'down' && seconds >= COUNTDOWN;
  const opened = words.find((x) => x.chip.id === open);

  const pill = (on: boolean) => ({
    paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5,
    borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent',
  });

  return (
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top }}>
      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
        <Pressable onPress={() => nav.back()} hitSlop={12} accessibilityLabel="Close">
          <SymbolView name="xmark" size={20} tintColor={c.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }} numberOfLines={1}>Writing</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{title}</Text>
        </View>
        {timer !== 'off' && !finished && (
          <Text style={{ fontSize: 15, fontVariant: ['tabular-nums'], fontWeight: '600', color: timeUp ? c.error : c.textSecondary }}>
            {timeUp ? 'Time’s up' : timeShown}
          </Text>
        )}
        <Pressable onPress={() => nav.push(`/writing-tips?style=${style}`)} hitSlop={8} accessibilityLabel="Writing tips">
          <SymbolView name="lightbulb" size={20} tintColor={c.ink} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
          {/* Style */}
          {!finished ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['haeyo', 'handa'] as const).map((s) => (
                <Pressable key={s} onPress={() => setStyle(s)} style={pill(style === s)} accessibilityState={{ selected: style === s }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: style === s ? c.onInk : c.ink }}>{s === 'haeyo' ? '해요체' : '한다체'}</Text>
                </Pressable>
              ))}
              <Text style={{ alignSelf: 'center', fontSize: 13, color: c.textSecondary, marginLeft: 4 }}>
                {start.format === 'paragraph' ? '3–5 sentences' : 'One sentence per word'}
              </Text>
            </View>
          ) : (
            <Text style={{ fontSize: 13, color: c.textSecondary }}>
              {style === 'haeyo' ? '해요체' : '한다체'} · {Math.max(1, Math.round(seconds / 60))} min · {new Date(start.createdAt).toLocaleDateString()}
            </Text>
          )}

          {/* Word chips */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {words.map(({ chip }) => {
              const used = usesWord(text, chip.word);
              const isOpen = open === chip.id;
              return (
                <Pressable key={chip.id} onPress={() => setOpen(isOpen ? null : chip.id)}
                  accessibilityLabel={`${chip.word}${used ? ', used' : ''}`}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999,
                    borderWidth: 1.5, borderColor: isOpen ? c.ink : used ? c.success : c.border,
                    backgroundColor: used ? c.success + '22' : c.surface,
                  }}>
                  {used && <SymbolView name="checkmark" size={12} tintColor={c.success} />}
                  <Text style={{ fontSize: 16, color: used ? c.success : c.ink, fontWeight: '600' }}>{chip.word}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* The tapped chip: meaning, example, listen */}
          {opened && (
            <View style={{ backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 8 }}>
              {opened.word ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }}>{opened.word.word}</Text>
                    <Pressable onPress={() => listen(opened.word!, 'word')} hitSlop={8} accessibilityLabel="Play the word">
                      <SymbolView name="speaker.wave.2.fill" size={18} tintColor={c.ink} />
                    </Pressable>
                    <Text style={{ flex: 1, fontSize: 15, color: c.textSecondary }} numberOfLines={2}>{opened.word.meaning}</Text>
                  </View>
                  {!!opened.word.sentenceKo && (
                    <Pressable onPress={() => listen(opened.word!, 'sentence')} style={{ flexDirection: 'row', gap: 8 }} accessibilityLabel="Play the example sentence">
                      <SymbolView name="play.circle" size={18} tintColor={c.textSecondary} />
                      <Text style={{ flex: 1, fontSize: 15, color: c.ink }}>{opened.word.sentenceKo}</Text>
                    </Pressable>
                  )}
                </>
              ) : (
                <Text style={{ fontSize: 15, color: c.textSecondary }}>{opened.chip.word}: this word was deleted.</Text>
              )}
            </View>
          )}

          {/* The writing box */}
          {finished ? (
            <Text style={{ fontSize: 18, lineHeight: 28, color: c.ink }} selectable>{text}</Text>
          ) : (
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={start.format === 'paragraph' ? '단어를 사용해서 짧은 글을 써 보세요.' : '단어마다 한 문장씩 써 보세요.'}
              placeholderTextColor={c.textSecondary}
              autoCorrect={false}
              spellCheck={false}
              autoCapitalize="none"
              style={{
                minHeight: 200, fontSize: 18, lineHeight: 26, color: c.ink, textAlignVertical: 'top',
                borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, backgroundColor: c.surface,
              }}
            />
          )}

          {/* Counts */}
          <Text style={{ fontSize: 13, color: c.textSecondary }}>
            글자 수 {checks.chars} · {checks.sentences} sentence{checks.sentences === 1 ? '' : 's'} · {usedCount}/{words.length} words
          </Text>
          {!!checks.length && !!text.trim() && <Text style={{ fontSize: 14, color: c.textSecondary }}>{checks.length}</Text>}

          {/* Style notes */}
          {checks.notes.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: c.textSecondary }}>STYLE NOTES</Text>
              {checks.notes.map((n) => (
                <View key={`${n.sentence}-${n.text}`} style={{ borderLeftWidth: 3, borderLeftColor: n.level === 'error' ? c.error : c.border, paddingLeft: 10, gap: 2 }}>
                  <Text style={{ fontSize: 15, color: c.ink }}>{n.text}</Text>
                  <Text style={{ fontSize: 13, color: n.level === 'error' ? c.error : c.textSecondary }}>{n.why}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Buttons */}
          {finished ? (
            <View style={{ gap: 10, marginTop: 8 }}>
              <Text style={{ fontSize: 15, color: c.success, fontWeight: '600' }}>Saved ✓</Text>
              <Pressable onPress={again} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 14, backgroundColor: c.ink }}>
                <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Write again with these words</Text>
              </Pressable>
              <Pressable onPress={() => nav.back()} style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 14, borderWidth: 1.5, borderColor: c.border }}>
                <Text style={{ color: c.ink, fontSize: 17, fontWeight: '600' }}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={finish} disabled={!text.trim()}
              style={{ alignItems: 'center', paddingVertical: 14, borderRadius: 14, backgroundColor: c.ink, opacity: text.trim() ? 1 : 0.4, marginTop: 8 }}>
              <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Finish</Text>
            </Pressable>
          )}
          {!finished && <Text style={{ fontSize: 13, color: c.textSecondary, textAlign: 'center' }}>Your draft saves as you type. Close it any time.</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
