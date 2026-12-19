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
import { FeedbackPage } from '../components/writing/feedback-page';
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
import { checkError, exampleFromWriting, feedbackFor, requestCheck, sentenceWith, type Feedback } from '../lib/writing-ai';
import { fullSentences, longEnough, runChecks, sentencesNeeded, type WritingStyle } from '../lib/writing-check';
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
// online), then shows the feedback page instead (components/writing/feedback-page.tsx). Finish without checking keeps Part 1's offline-only finish.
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
    // Too short to learn from: it isn't sent, so it doesn't use one of the day's checks
    if (check && !longEnough(text, words.length)) {
      const need = sentencesNeeded(words.length);
      const have = fullSentences(text);
      Alert.alert(tr('Add a bit more first', '조금만 더 써 주세요'), tr(
        `The check needs ${need} full sentence${need === 1 ? '' : 's'} of 2 or more words, each ending with . ? or ! You have ${have} so far.`,
        `확인하려면 두 단어 이상으로 된 문장이 ${need}개 필요해요. 문장 끝에는 . ? !를 써 주세요. 지금은 ${have}개예요.`,
      ), [
        { text: tr('Keep writing', '계속 쓰기'), style: 'cancel' },
        { text: tr('Finish without a check', '확인 없이 마치기'), onPress: () => end(false) },
      ]);
      return;
    }
    const used = words.filter((x) => usesWord(text, x.chip.word)).length;
    if (used < words.length) {
      Alert.alert(check ? tr('Check it anyway?', '그래도 확인할까요?') : tr('Finish anyway?', '그래도 마칠까요?'), tr(`You used ${used} of ${words.length} words.`, `단어 ${words.length}개 중 ${used}개를 썼어요.`), [
        { text: tr('Keep writing', '계속 쓰기'), style: 'cancel' },
        { text: check ? tr('Check', '확인') : tr('Finish', '마치기'), onPress: () => end(check) },
      ]);
    } else end(check);
  }

  function end(check: boolean) {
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

  // The AI check's result for a chip
  const aiResult = (word: string, i: number) => feedback?.words.find((w) => w.word === word) ?? feedback?.words[i] ?? null;

  const pill = (on: boolean) => ({ ...chipStyle(c, on), paddingVertical: 7, paddingHorizontal: 14 });

  // The word chips, and the tapped chip's details (on the feedback page: behind "4 of 6 words")
  const chips = (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {words.map(({ chip }, i) => {
          // After the AI check: green = used correctly, slate = used but something's off
          const ai = aiResult(chip.word, i);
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
    </>
  );

  return (
    <AuroraBackground variant="session" style={{ paddingTop: insets.top }}>
      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
        <CloseButton c={c} onPress={() => nav.back()} />
        <View style={{ flex: 1 }}>
          <Text style={{ ...textStyle.button, color: c.ink }} numberOfLines={1}>{tr('Writing', '글쓰기')}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>
            {finished && feedback ? `${title} · ${style === 'haeyo' ? '해요체' : '한다체'} · ${new Date(start.createdAt).toLocaleDateString(locale())}` : title}
          </Text>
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

      {finished && feedback ? (
        <FeedbackPage entry={start} text={text} feedback={feedback} chips={chips} used={words.filter((x, i) => aiResult(x.chip.word, i)?.used ?? usesWord(text, x.chip.word)).length}
          onSpeak={(t) => { stopAudio(); Speech.speak(t, { language: 'ko-KR' }); }} onAgain={again} onDone={() => nav.back()} />
      ) : (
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

            {chips}

            {/* The writing box */}
            {finished ? (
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
                    {longEnough(text, words.length) ? (
                      <Pressable onPress={checkNow} accessibilityRole="button" style={capsule(c)}>
                        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Check my writing', '글 확인')}</Text>
                      </Pressable>
                    ) : (
                      <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Too short for an AI check. Write again to add more.', 'AI 확인을 하기에는 너무 짧아요. 다시 쓰기로 더 써 보세요.')}</Text>
                    )}
                  </>
                )}
                <GlowButton label={tr('Write again with these words', '이 단어로 다시 쓰기')} onPress={again} />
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
      )}
      <UndoToast at="top" />
    </AuroraBackground>
  );
}
