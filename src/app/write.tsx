import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton, capsule, chipStyle, chipText } from '../components/glass/form';
import { UndoToast } from '../components/undo-toast';
import type { Word } from '../data/words';
import { holdAudioSession } from '../lib/audio-mode';
import { cachedSource } from '../lib/audio-cache';
import { getCourseSettings } from '../lib/course-settings';
import { allWords } from '../lib/groups';
import { pileName, unitWords } from '../lib/homework';
import { usesWord } from '../lib/korean-match';
import { nav } from '../lib/nav';
import { variantsFor } from '../lib/server-audio';
import { pushQueue } from '../lib/sync';
import { offerUndo } from '../lib/undo';
import { getSet, isUserWord } from '../lib/user-words';
import {
  addSuggestedWord, alreadyHave, checkError, compareWithLast, exampleFromWriting, feedbackFor, markCorrections, requestCheck, sentenceWith, trickyFromCheck, type Feedback, type SuggestedWord,
} from '../lib/writing-ai';
import { runChecks, type WritingStyle } from '../lib/writing-check';
import {
  finishEntry, getEntry, leaveDraft, saveDraft, startOrResume, writeAgain, type ChipWord, type WritingEntry,
} from '../lib/writing';
import { locale, t as tr } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Writing practice: /write?group=&set= (or &unit=, &unit=none) starts or continues the draft for
// that set/unit; &scope=tricky:<x>&ids=a,b,c writes with those words; /write?entry=<id> opens a
// saved piece (a draft to continue, or a finished one to read).
// Word chips turn green once the text uses the word (any form, lib/korean-match.ts). The checks
// under the box are offline rules (lib/writing-check.ts). Saved 0.5 s after you stop typing.
// Check my writing (Part 2, lib/writing-ai.ts): the piece waits for its AI check (sent when
// online), then shows the feedback: corrections in the text, word results, a natural version,
// level and next steps. Finish without checking keeps Part 1's offline-only finish.
// Learning loop (Part 3): a chip's details offer your corrected sentence as the word's example
// (words added in the app), wrong words joined tricky words (lib/writing-ai.ts), WORDS TO ADD opens
// Add words, and a Write again try is compared with the one before.

const COUNTDOWN = 10 * 60;

function openEntry(p: { group?: string; unit?: string; set?: string; scope?: string; ids?: string; entry?: string }): WritingEntry | null {
  if (p.entry) return getEntry(p.entry);
  if (!p.group) return null;
  const key = p.set ?? p.unit ?? 'none';
  const all = allWords();
  const pool: Word[] = p.ids
    ? p.ids.split(',').map((id) => all.find((w) => w.id === id)).filter((w): w is Word => !!w)
    : unitWords(p.group, key);
  const chips: ChipWord[] = pool.map((w) => ({ id: w.id, word: w.word }));
  if (!chips.length) return null;
  const unitId = p.unit && p.unit !== 'none' ? p.unit : p.set ? (getSet(p.set)?.unitId ?? null) : null;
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
    <AuroraBackground variant="session" style={{ padding: 24, paddingTop: insets.top + 24, gap: 16 }}>
      <Text style={{ ...textStyle.heading, color: c.ink }}>{tr('No words to write with', '글쓰기에 쓸 단어가 없어요')}</Text>
      <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('This set or unit has no words yet (or they were deleted).', '이 세트나 단원에 아직 단어가 없어요 (또는 삭제됐어요).')}</Text>
      <Pressable onPress={() => nav.back()} accessibilityRole="button" style={(st) => [capsule(c)(st), { alignSelf: 'flex-start' }]}>
        <Text style={{ color: c.ink, fontWeight: '600' }}>{tr('Close', '닫기')}</Text>
      </Pressable>
    </AuroraBackground>
  );
}

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

function Writer({ start, onAgain }: { start: WritingEntry; onAgain: (e: WritingEntry) => void }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(start.text);
  const [style, setStyle] = useState<WritingStyle>(start.style);
  const [finished, setFinished] = useState(start.status !== 'draft');
  const [status, setStatus] = useState(start.status);
  const [feedback, setFeedback] = useState<Feedback | null>(() => feedbackFor(start.id));
  const [problem, setProblem] = useState<string | null>(() => checkError(start.id));
  const [fix, setFix] = useState<number | null>(null); // correction whose details are showing
  const [showNatural, setShowNatural] = useState(false);
  const [open, setOpen] = useState<string | null>(null); // chip whose details are showing
  const [timer] = useState(() => getCourseSettings(start.groupId).writingTimer);
  const [seconds, setSeconds] = useState(start.secondsSpent);
  const [title] = useState(() => pileName(start.groupId, start.scope) ?? tr('Writing', '글쓰기'));
  const loadWords = () => {
    const all = new Map(allWords().map((w) => [w.id, w] as const));
    return start.words.map((chip) => ({ chip, word: all.get(chip.id) ?? null }));
  };
  const [words, setWords] = useState(loadWords);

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

  // While waiting for the AI check: look every 2 s (sync saves the result in SQLite)
  useEffect(() => {
    if (status !== 'waiting') return;
    const t = setInterval(() => {
      const e = getEntry(start.id);
      if (!e) return;
      setProblem(checkError(start.id));
      if (e.status !== 'waiting') {
        setStatus(e.status);
        setFeedback(feedbackFor(start.id));
      }
    }, 2000);
    return () => clearInterval(t);
  }, [status, start.id]);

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
  useEffect(() => holdAudioSession(), []);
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
  // check = send it for the AI check; otherwise just finish (offline checks only)
  function finish(check: boolean) {
    if (!text.trim()) return;
    saveDraft(start.id, { text, style, seconds });
    const used = words.filter((x) => usesWord(text, x.chip.word)).length;
    const go = () => {
      if (check) {
        requestCheck(start.id);
        setStatus('waiting');
        setProblem(null);
      } else {
        finishEntry(start.id);
        setStatus('finished');
      }
      void pushQueue();
      setFinished(true);
      setOpen(null);
    };
    if (used < words.length) {
      Alert.alert(check ? tr('Check it anyway?', '그래도 확인할까요?') : tr('Finish anyway?', '그래도 마칠까요?'), tr(`You used ${used} of ${words.length} words.`, `단어 ${words.length}개 중 ${used}개를 썼어요.`), [
        { text: tr('Keep writing', '계속 쓰기'), style: 'cancel' },
        { text: check ? tr('Check', '확인') : tr('Finish', '마치기'), onPress: go },
      ]);
    } else go();
  }

  // A finished piece (no check yet, or a check that didn't work): check it now
  function checkNow() {
    requestCheck(start.id);
    setStatus('waiting');
    setProblem(null);
    void pushQueue();
  }

  // Your corrected sentence becomes the word's example (asks first; Undo for 8 s)
  function makeExample(w: Word, sentence: string) {
    Alert.alert(tr('Use as the example sentence?', '예문으로 쓸까요?'), tr(`Now: ${w.sentenceKo}\n\nNew: ${sentence}\n\nNew voices and an English translation are made when you’re online (the iPhone voice until then).`, `지금: ${w.sentenceKo}\n\n새 예문: ${sentence}\n\n온라인일 때 새 목소리와 영어 번역이 만들어져요 (그때까지는 iPhone 목소리).`), [
      { text: tr('Cancel', '취소'), style: 'cancel' },
      {
        text: tr('Use it', '쓰기'), onPress: () => {
          const undo = exampleFromWriting(w.id, sentence);
          if (!undo) return;
          void pushQueue();
          setWords(loadWords());
          offerUndo(tr('Example sentence changed', '예문 바뀜'), () => { undo(); void pushQueue(); setWords(loadWords()); });
        },
      },
    ]);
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

  const pill = (on: boolean) => ({ ...chipStyle(c, on), paddingVertical: 7, paddingHorizontal: 14 });

  return (
    <AuroraBackground variant="session" style={{ paddingTop: insets.top }}>
      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
        <CloseButton c={c} onPress={() => nav.back()} />
        <View style={{ flex: 1 }}>
          <Text style={{ ...textStyle.button, color: c.ink }} numberOfLines={1}>{tr('Writing', '글쓰기')}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{title}</Text>
        </View>
        {timer !== 'off' && !finished && (
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, fontVariant: ['tabular-nums'], color: timeUp ? c.amberText : c.textSecondary }}>
            {timeUp ? tr('Time’s up', '시간 끝') : timeShown}
          </Text>
        )}
        <Pressable onPress={() => nav.push(`/writing-tips?style=${style}`)} hitSlop={8} accessibilityLabel={tr('Writing tips', '글쓰기 팁')}>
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
                  <Text style={chipText(c, style === s)}>{s === 'haeyo' ? '해요체' : '한다체'}</Text>
                </Pressable>
              ))}
              <Text style={{ ...textStyle.note, alignSelf: 'center', color: c.textSecondary, marginLeft: 4 }}>
                {start.format === 'paragraph' ? tr('3–5 sentences', '3–5문장') : tr('One sentence per word', '단어마다 한 문장')}
              </Text>
            </View>
          ) : (
            <Text style={{ ...textStyle.note, color: c.textSecondary }}>
              {style === 'haeyo' ? '해요체' : '한다체'} · {tr(`${Math.max(1, Math.round(seconds / 60))} min`, `${Math.max(1, Math.round(seconds / 60))}분`)} · {new Date(start.createdAt).toLocaleDateString(locale())}
            </Text>
          )}

          {/* Word chips */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {words.map(({ chip }, i) => {
              // After the AI check: green = used correctly, red = used but something's off
              const ai = feedback?.words.find((w) => w.word === chip.word) ?? feedback?.words[i] ?? null;
              const used = ai ? ai.used : usesWord(text, chip.word);
              const wrong = !!ai && ai.used && !ai.correct;
              const tint = wrong ? c.amberText : used ? c.goodText : c.ink;
              const isOpen = open === chip.id;
              return (
                <Pressable key={chip.id} onPress={() => setOpen(isOpen ? null : chip.id)}
                  accessibilityLabel={`${chip.word}${wrong ? tr(', used but something’s off', ', 썼지만 뭔가 어색해요') : used ? tr(', used', ', 사용함') : ''}`}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999,
                    borderWidth: 1, borderColor: isOpen ? c.ink : wrong ? c.amberEdge : used ? c.goodEdge : c.glassEdge,
                    backgroundColor: wrong ? c.amberBg : used ? c.goodBg : c.glassFill,
                  }}>
                  {(used || wrong) && <SymbolView name={wrong ? 'exclamationmark' : 'checkmark'} size={12} tintColor={tint} />}
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: used || wrong ? tint : c.ink }}>{chip.word}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* The tapped chip: meaning, example, listen */}
          {opened && (
            <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 18, borderCurve: 'continuous', padding: 14, gap: 8 }}>
              {opened.word ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{opened.word.word}</Text>
                    <Pressable onPress={() => listen(opened.word!, 'word')} hitSlop={8} accessibilityLabel={tr('Play the word', '단어 듣기')}>
                      <SymbolView name="speaker.wave.2.fill" size={18} tintColor={c.ink} />
                    </Pressable>
                    <Text style={{ ...textStyle.small, flex: 1, color: c.textSecondary }} numberOfLines={2}>{opened.word.meaning}</Text>
                  </View>
                  {(() => {
                    const ai = feedback?.words.find((w) => w.word === opened.chip.word);
                    return ai && !!ai.note ? (
                      <Text style={{ ...textStyle.small, color: ai.used && !ai.correct ? c.amberText : c.textSecondary }}>{ai.note}</Text>
                    ) : null;
                  })()}
                  {!!opened.word.sentenceKo && (
                    <Pressable onPress={() => listen(opened.word!, 'sentence')} style={{ flexDirection: 'row', gap: 8 }} accessibilityLabel={tr('Play the example sentence', '예문 듣기')}>
                      <SymbolView name="play.circle" size={18} tintColor={c.textSecondary} />
                      <Text style={{ ...textStyle.sentenceSmall, flex: 1, color: c.ink }}>{opened.word.sentenceKo}</Text>
                    </Pressable>
                  )}
                  {(() => {
                    // After the check: your sentence with the fixes, as this word's new example
                    if (!feedback || !opened.word) return null;
                    const mine = sentenceWith(text, feedback.corrections, opened.chip.word);
                    if (!mine || mine === opened.word.sentenceKo.trim()) return null;
                    const canUse = isUserWord(opened.word.id);
                    return (
                      <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.glassEdge, paddingTop: 8 }}>
                        <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary }}>{tr('YOUR SENTENCE (CORRECTED)', '내 문장 (고친 것)')}</Text>
                        <Text style={{ ...textStyle.small, color: c.ink }} selectable>{mine}</Text>
                        {canUse ? (
                          <Pressable onPress={() => makeExample(opened.word!, mine)}
                            style={{ alignSelf: 'flex-start', paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5, borderColor: c.ink }}>
                            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Use as this word’s example', '이 단어의 예문으로 쓰기')}</Text>
                          </Pressable>
                        ) : (
                          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr('Built-in words keep their example for now.', '기본 단어는 지금은 예문을 바꿀 수 없어요.')}</Text>
                        )}
                      </View>
                    );
                  })()}
                </>
              ) : (
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr(`${opened.chip.word}: this word was deleted.`, `${opened.chip.word}: 삭제된 단어예요.`)}</Text>
              )}
            </View>
          )}

          {/* The writing box */}
          {finished && feedback ? (
            <View style={{ gap: 8 }}>
              <Text style={{ ...textStyle.body, lineHeight: 30, color: c.ink }}>
                {markCorrections(text, feedback.corrections).map((part, i) => part.fix === null ? (
                  <Text key={i}>{part.text}</Text>
                ) : (
                  <Text key={i} onPress={() => setFix(fix === part.fix ? null : part.fix)}
                    style={{ color: c.amberText, textDecorationLine: 'underline', backgroundColor: fix === part.fix ? c.amberBg : 'transparent' }}>
                    {part.text}
                  </Text>
                ))}
              </Text>
              {feedback.corrections.length > 0 && (
                <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr('Tap an underlined part to see the fix.', '밑줄 친 부분을 누르면 고친 내용을 볼 수 있어요.')}</Text>
              )}
            </View>
          ) : finished ? (
            <Text style={{ ...textStyle.body, lineHeight: 28, color: c.ink }} selectable>{text}</Text>
          ) : (
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={start.format === 'paragraph' ? tr('Write a short piece with the words.', '단어를 사용해서 짧은 글을 써 보세요.') : tr('Write one sentence for each word.', '단어마다 한 문장씩 써 보세요.')}
              placeholderTextColor={c.textSecondary}
              autoCorrect={false}
              spellCheck={false}
              autoCapitalize="none"
              style={{
                ...textStyle.body,
                minHeight: 200,
                lineHeight: 26,
                color: c.ink,
                textAlignVertical: 'top',
                borderWidth: 1,
                borderColor: c.glassEdge,
                borderRadius: 20,
                borderCurve: 'continuous',
                padding: 14,
                backgroundColor: c.glassFill,
              }}
            />
          )}

          {/* Counts */}
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>
            {tr(`${checks.chars} character${checks.chars === 1 ? '' : 's'} · ${checks.sentences} sentence${checks.sentences === 1 ? '' : 's'} · ${usedCount}/${words.length} words`, `글자 수 ${checks.chars} · ${checks.sentences}문장 · 단어 ${usedCount}/${words.length}개`)}
          </Text>
          {!!checks.length && !!text.trim() && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{checks.length}</Text>}

          {/* Style notes */}
          {checks.notes.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary }}>{tr('STYLE NOTES', '문체 메모')}</Text>
              {checks.notes.map((n) => (
                <View key={`${n.sentence}-${n.text}`} style={{ borderLeftWidth: 3, borderLeftColor: n.level === 'error' ? c.amberText : c.glassEdge, paddingLeft: 10, gap: 2 }}>
                  <Text style={{ ...textStyle.small, color: c.ink }}>{n.text}</Text>
                  <Text style={{ ...textStyle.note, color: n.level === 'error' ? c.amberText : c.textSecondary }}>{n.why}</Text>
                </View>
              ))}
            </View>
          )}

          {/* AI feedback (Part 2) */}
          {finished && feedback && <FeedbackView entry={start} feedback={feedback} fix={fix} setFix={setFix} showNatural={showNatural} setShowNatural={setShowNatural} />}
          {finished && status === 'waiting' && (
            <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 18, borderCurve: 'continuous', padding: 14, gap: 6 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Waiting for the AI check…', 'AI 확인을 기다리는 중…')}</Text>
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                {problem ?? tr('Usually a few seconds. You can close this; the feedback will be here when you come back.', '보통 몇 초 걸려요. 닫아도 돼요. 다시 오면 피드백이 여기 있을 거예요.')}
              </Text>
            </View>
          )}

          {/* Buttons */}
          {finished ? (
            <View style={{ gap: 10, marginTop: 8 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{tr('Saved ✓', '저장됨 ✓')}</Text>
              {status === 'finished' && (
                <>
                  {!!problem && <Text style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
                  <Pressable onPress={checkNow} accessibilityRole="button" style={capsule(c)}>
                    <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Check my writing', '글 확인')}</Text>
                  </Pressable>
                </>
              )}
              <GlowButton label={tr('Write again with these words', '이 단어로 다시 쓰기')} onPress={again} />
              {!!feedback && <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{tr('The feedback stays hidden while you write. After its check, you’ll see how the two tries compare.', '쓰는 동안에는 피드백이 숨겨져요. 확인이 끝나면 두 번의 시도를 비교해서 보여 줘요.')}</Text>}
              <Pressable onPress={() => nav.back()} accessibilityRole="button" style={capsule(c)}>
                <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Done', '완료')}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 4, marginTop: 8 }}>
              <GlowButton label={tr('Check my writing', '글 확인')} onPress={() => finish(true)} disabled={!text.trim()} />
              <Pressable onPress={() => finish(false)} disabled={!text.trim()} hitSlop={6} style={{ alignItems: 'center', paddingVertical: 10 }}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{tr('Finish without checking', '확인 없이 마치기')}</Text>
              </Pressable>
            </View>
          )}
          {!finished && <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{tr('Your draft saves as you type. Close it any time.', '쓰는 동안 자동으로 저장돼요. 언제든 닫아도 돼요.')}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
      <UndoToast at="top" />
    </AuroraBackground>
  );
}

// The AI check's feedback: overall note, the tapped correction, all corrections, natural
// version (▶ = iPhone Korean voice), level and next steps
function FeedbackView({ entry, feedback: f, fix, setFix, showNatural, setShowNatural }: {
  entry: WritingEntry; feedback: Feedback; fix: number | null; setFix: (i: number | null) => void; showNatural: boolean; setShowNatural: (v: boolean) => void;
}) {
  const c = useTheme();
  const [tricky] = useState(() => trickyFromCheck(entry.id));
  const [compare] = useState(() => compareWithLast(entry.id));
  // WORDS TO ADD: where each suggestion already is (group name), refreshed after Add / Undo
  const haveNow = () => new Map((f.new_words ?? []).map((w) => [w.word, alreadyHave(w.word)] as const));
  const [have, setHave] = useState(haveNow);

  function addWord(w: SuggestedWord) {
    const undo = addSuggestedWord(entry.groupId, entry.unitId, w);
    if (!undo) {
      // An older check without an example sentence: finish it on Add words
      nav.push({ pathname: '/add-words', params: { group: entry.groupId, word: w.word, meaning: w.meaning, ...(entry.unitId ? { unit: entry.unitId } : {}) } });
      return;
    }
    void pushQueue();
    setHave(haveNow());
    offerUndo(tr(`Added ${w.word}`, `${w.word} 추가됨`), () => { undo(); void pushQueue(); setHave(haveNow()); });
  }
  const label = { ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary } as const;
  const TYPE: Record<string, string> = { grammar: tr('Grammar', '문법'), 'word choice': tr('Word choice', '어휘 선택'), spacing: tr('Spacing', '띄어쓰기'), style: tr('Style', '문체'), spelling: tr('Spelling', '맞춤법') };
  const item = (i: number) => {
    const x = f.corrections[i];
    const on = fix === i;
    return (
      <Pressable key={i} onPress={() => setFix(on ? null : i)}
        style={{ borderLeftWidth: 3, borderLeftColor: on ? c.amberText : c.glassEdge, paddingLeft: 10, gap: 2 }}>
        <Text style={{ ...textStyle.small, color: c.ink }}>
          <Text style={{ color: c.amberText, textDecorationLine: 'line-through' }}>{x.original}</Text>
          {'  →  '}
          <Text style={{ color: c.goodText, fontWeight: '600' }}>{x.fixed}</Text>
        </Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{TYPE[x.type] ?? x.type} · {x.reason}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ gap: 14 }}>
      {fix !== null && f.corrections[fix] && (
        <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 18, borderCurve: 'continuous', padding: 14 }}>{item(fix)}</View>
      )}
      {compare && (
        <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 18, borderCurve: 'continuous', padding: 14, gap: 6 }}>
          <Text style={label}>{tr('LAST TRY → THIS TRY', '지난번 → 이번')}</Text>
          {([
            [tr('Corrections', '고친 곳'), compare.before.corrections, compare.after.corrections, compare.after.corrections < compare.before.corrections],
            [tr('Words used right', '바르게 쓴 단어'), `${compare.before.right}/${compare.before.total}`, `${compare.after.right}/${compare.after.total}`, compare.after.right > compare.before.right],
            [tr('Level', '수준'), compare.before.topik, compare.after.topik, false],
          ] as const).map(([name, a, b, better]) => (
            <View key={name} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{name}</Text>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: better ? c.goodText : c.ink, fontVariant: ['tabular-nums'] }}>{a} → {b}</Text>
            </View>
          ))}
        </View>
      )}
      {!!f.summary && <Text style={{ ...textStyle.small, color: c.ink, lineHeight: 22 }}>{f.summary}</Text>}
      {tricky.length > 0 && (
        <Text style={{ ...textStyle.small, color: c.amberText }}>{tr(`Added to tricky words: ${tricky.join(', ')}`, `어려운 단어에 추가됨: ${tricky.join(', ')}`)}</Text>
      )}

      <Text style={label}>{tr(`CORRECTIONS (${f.corrections.length})`, `고친 곳 (${f.corrections.length})`)}</Text>
      {f.corrections.length ? <View style={{ gap: 10 }}>{f.corrections.map((_, i) => item(i))}</View>
        : <Text style={{ ...textStyle.small, color: c.goodText }}>{tr('No mistakes found ✓', '틀린 곳이 없어요 ✓')}</Text>}

      <Pressable onPress={() => setShowNatural(!showNatural)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <SymbolView name={showNatural ? 'chevron.down' : 'chevron.right'} size={11} tintColor={c.textSecondary} />
        <Text style={label}>{tr('MORE NATURAL VERSION', '더 자연스러운 표현')}</Text>
      </Pressable>
      {showNatural && (
        <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 18, borderCurve: 'continuous', padding: 14, gap: 8 }}>
          <Text style={{ ...textStyle.body, lineHeight: 27, color: c.ink }} selectable>{f.natural}</Text>
          <Pressable onPress={() => { Speech.stop(); Speech.speak(f.natural, { language: 'ko-KR' }); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityLabel={tr('Listen to the natural version', '자연스러운 표현 듣기')}>
            <SymbolView name="play.circle.fill" size={20} tintColor={c.ink} />
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Listen', '듣기')}</Text>
          </Pressable>
        </View>
      )}

      <Text style={label}>{tr('LEVEL', '수준')}</Text>
      <View style={{ gap: 2 }}>
        <Text style={{ ...textStyle.button, color: c.ink }}>{f.level.topik} · {f.level.sogang}</Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{f.level.comment}</Text>
      </View>

      {!!f.new_words?.length && (
        <>
          <Text style={label}>{tr('WORDS TO ADD', '추가할 단어')}</Text>
          {f.new_words.map((w) => {
            const where = have.get(w.word);
            return (
              <View key={w.word} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...textStyle.small, color: c.ink }}><Text style={{ fontWeight: '700' }}>{w.word}</Text> · {w.meaning}</Text>
                  {!!w.example && <Text style={{ ...textStyle.small, color: c.ink }}>{w.example}</Text>}
                  <Text style={{ ...textStyle.note, color: c.textSecondary }}>{w.why}</Text>
                </View>
                {where ? (
                  <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText, maxWidth: 110 }} numberOfLines={2}>{tr(`In ${where} ✓`, `${where}에 있음 ✓`)}</Text>
                ) : (
                  <Pressable onPress={() => addWord(w)} hitSlop={6} accessibilityLabel={tr(`Add ${w.word} to my words`, `내 단어에 ${w.word} 추가`)}
                    style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1.5, borderColor: c.ink }}>
                    <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Add', '추가')}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr(`Add puts the word in this course${entry.unitId ? ' and unit (today’s set)' : ''}, with this example. Voices and the English come a few minutes later.`, `추가하면 이 예문과 함께 이 과정${entry.unitId ? '과 단원 (오늘 세트)' : ''}에 들어가요. 목소리와 영어는 몇 분 뒤에 와요.`)}</Text>
        </>
      )}

      {f.next_steps.length > 0 && (
        <>
          <Text style={label}>{tr('NEXT STEP', '다음 단계')}</Text>
          {f.next_steps.map((t, i) => (
            <Text key={i} style={{ ...textStyle.small, color: c.ink, lineHeight: 22 }}>• {t}</Text>
          ))}
        </>
      )}
    </View>
  );
}
