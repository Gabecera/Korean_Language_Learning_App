import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, capsule, glassCard } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { QuestionCard, type Feedback } from '../components/mock-test/question-card';
import { MockResults, type Answered, type WhyAnswer } from '../components/mock-test/results';
import { ThirdMissQuestion } from '../components/third-miss/question';
import { useWordAudio, voicesFor } from '../components/third-miss/use-word-audio';
import { holdAudioSession } from '../lib/audio-mode';
import { heardVoices, lastHeardGender, loadSavedCards, recordHeard } from '../lib/db';
import { examHeadingShort, projection } from '../lib/exam-projection';
import { examUnits, examWhen, getExam, scopeLabel } from '../lib/exams';
import { josa, t } from '../lib/i18n';
import {
  MOCK, buildQuestions, canAskWhy, finishMockTest, mockWords, otherWordFor, questionsFor, recordMockAnswer, saveMockReason, startMockTest, type Question,
} from '../lib/mock-test';
import type { Reason } from '../lib/tricky';
import { nav } from '../lib/nav';
import { holdAudio } from '../lib/server-audio';
import { fetchAudioFor } from '../lib/sync';
import { listUnits } from '../lib/user-words';
import { pickVariant, type AudioVariant } from '../lib/voice-picker';
import type { Word } from '../data/words';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Mock test (docs/plans/mock-test.md, Part 1): /mock-test?exam=<id>. A start screen (units + 5 / 10 / 15
// minutes), then one question per screen with a whole-test timer and a soft 20 s bar, then the results.
// Every answer is saved right away (FSRS + the answer log, lib/mock-test.ts), so leaving early loses nothing.
// Part 2: on the results, each missed word can say why it was missed (the third-miss question, one word a
// screen); the answer plans its activity in the Tricky block.

type Run = {
  testId: string;
  questions: Question[];
  endAt: number;
  before: number | null;
};

// The test's moving parts, in one reducer so the timers never read stale state
type State = { pos: number; shownAt: number; feedback: Feedback | null; timeUp: boolean; done: boolean };
type Action =
  | { type: 'begin'; at: number }
  | { type: 'answer'; feedback: Feedback }
  | { type: 'next'; at: number; total: number }
  | { type: 'timeUp' }
  | { type: 'end' };
function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'begin': return { pos: 0, shownAt: a.at, feedback: null, timeUp: false, done: false };
    case 'answer': return s.feedback ? s : { ...s, feedback: a.feedback };
    case 'next':
      if (!s.feedback) return s;
      if (s.timeUp || s.pos + 1 >= a.total) return { ...s, done: true };
      return { ...s, pos: s.pos + 1, shownAt: a.at, feedback: null };
    case 'timeUp': return s.timeUp ? s : { ...s, timeUp: true };
    case 'end': return { ...s, done: true };
  }
}

const RIGHT_PAUSE_MS = 900; // a right answer moves on by itself after this

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function MockTestScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam: examId } = useLocalSearchParams<{ exam: string }>();
  const [exam] = useState(() => getExam(examId));
  const [units] = useState(() => (exam ? examUnits(exam, listUnits(exam.groupId)) : []));
  const [words] = useState<Word[]>(() => (exam ? mockWords(exam) : []));
  const [minutes, setMinutes] = useState<number>(MOCK.defaultMinutes);
  const [run, setRun] = useState<Run | null>(null);
  const [answered, setAnswered] = useState<Answered[]>([]);
  const [s, dispatch] = useReducer(reducer, { pos: 0, shownAt: 0, feedback: null, timeUp: false, done: false });
  const [now, setNow] = useState(() => Date.now());
  const voice = useRef<AudioVariant | null>(null); // this question's voice (read only by taps)
  const [why, setWhy] = useState<Map<string, WhyAnswer>>(() => new Map());
  const [asking, setAsking] = useState<{ queue: Answered[]; i: number } | null>(null); // the why questions under way
  const audio = useWordAudio();

  useEffect(() => holdAudioSession(), []);

  // The test's words stay on the phone while it runs (and are downloaded if missing)
  useEffect(() => {
    if (!run) return;
    const ids = run.questions.map((q) => q.word.id);
    const release = holdAudio(ids);
    void fetchAudioFor(ids);
    return release;
  }, [run]);

  // The clock: every half second while the test runs; time up = the question on screen is the last one
  const testing = !!run && !s.done;
  useEffect(() => {
    if (!testing) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [testing]);
  useEffect(() => {
    if (run && testing && now >= run.endAt) dispatch({ type: 'timeUp' });
  }, [now, run, testing]);

  // A right answer moves on by itself
  useEffect(() => {
    if (!run || !s.feedback?.right) return;
    const id = setTimeout(() => dispatch({ type: 'next', at: Date.now(), total: run.questions.length }), RIGHT_PAUSE_MS);
    return () => clearTimeout(id);
  }, [s.feedback, run]);

  // Each listening question: pick a voice the way review does (not one of the word's last 2, switch gender),
  // then play it
  const q = run?.questions[s.pos] ?? null;
  useEffect(() => {
    if (!run || s.done) return;
    const cur = run.questions[s.pos];
    const v = pickVariant(voicesFor(cur.word), heardVoices(cur.word.id), lastHeardGender());
    voice.current = v;
    if (cur.kind !== 'listen') return;
    if (v) recordHeard(cur.word.id, v.id, v.gender);
    audio.play(cur.word, 'word', v);
    // audio is a fresh object each draw; only a new question should play
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, s.pos, s.done]);

  // The end: the expected grade again, with the answers in (worked out once), saved with the test
  const after = useMemo(() => (run && s.done && exam ? projection(exam, loadSavedCards(), true)?.score ?? null : null), [run, s.done, exam]);
  useEffect(() => {
    if (!run || !s.done) return;
    audio.stop();
    finishMockTest(run.testId, after);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.done, run, after]);

  // Missed words that can be asked why (in the tricky history; read once the test is over)
  const askable = useMemo(
    () => new Set(s.done ? answered.filter((a) => !a.right && canAskWhy(a.q.word.id)).map((a) => a.q.word.id) : []),
    [s.done, answered],
  );

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This exam no longer exists.', '이 시험은 더 이상 없어요.')}</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontFamily: font.semibold }}>{t('Back', '뒤로')}</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }

  const examName = examHeadingShort(exam);
  const note = { ...textStyle.note, color: c.textSecondary } as const;
  const label = { ...typography.label, color: c.muted } as const;

  // ---------- Why did you miss it? (Part 2) ----------
  if (run && s.done && asking) {
    const a = asking.queue[asking.i];
    const other = otherWordFor(a.q, a.answer);
    const next = () => setAsking(asking.i + 1 < asking.queue.length ? { ...asking, i: asking.i + 1 } : null);
    const pick = (reason: Reason) => {
      const tonight = saveMockReason(run.testId, a.q.word.id, reason, other);
      setWhy((m) => new Map(m).set(a.q.word.id, { reason, tonight, other: reason === 'mixup' ? other : null }));
      next();
    };
    return (
      <AuroraBackground variant="session">
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, flex: 1 }} maxFontSizeMultiplier={1.3} numberOfLines={1}>
            {asking.queue.length > 1 ? t(`Word ${asking.i + 1} of ${asking.queue.length}`, `${asking.queue.length}개 중 ${asking.i + 1}번째`) : ''}
          </Text>
          <CloseButton c={c} onPress={() => setAsking(null)} label={t('Back to results', '결과로 돌아가기')} />
        </View>
        <View style={{ flex: 1 }}>
          <ThirdMissQuestion key={a.q.word.id} word={a.q.word} onPick={pick}
            heading={t('Missed in the mock test', '모의시험에서 틀린 단어')}
            first={other ? 'mixup' : undefined}
            hints={other ? { mixup: t(`With ${other.word}? Both side by side`, `${josa(other.word, '과', '와')}? 두 단어 나란히 보기`) } : undefined} />
        </View>
        {asking.queue.length > 1 && (
          <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 16 }}>
            <Pressable style={capsule(c)} onPress={next} accessibilityRole="button">
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Skip this word', '이 단어 건너뛰기')}</Text>
            </Pressable>
          </View>
        )}
      </AuroraBackground>
    );
  }

  // ---------- Results ----------
  if (run && s.done) {
    return (
      <AuroraBackground variant="session">
        <MockResults examName={examName} answered={answered}
          notReached={run.questions.length - answered.length} timeUp={s.timeUp}
          before={run.before} after={after}
          why={why} askable={askable}
          onWhy={(a) => { audio.stop(); setAsking({ queue: [a], i: 0 }); }}
          onWhyAll={() => {
            audio.stop();
            const queue = answered.filter((a) => !a.right && askable.has(a.q.word.id) && !why.has(a.q.word.id));
            if (queue.length) setAsking({ queue, i: 0 });
          }}
          onPlay={(a) => audio.play(a.q.word, 'word')}
          onDone={() => nav.back()} />
      </AuroraBackground>
    );
  }

  // ---------- A question ----------
  if (run && q) {
    const left = run.endAt - now;
    const elapsed = Math.max(0, now - s.shownAt);
    const share = Math.min(1, elapsed / (MOCK.secPerQuestion * 1000));
    const slow = elapsed > MOCK.secPerQuestion * 1000;
    const last = s.timeUp || s.pos + 1 >= run.questions.length;
    const answer = (right: boolean, given: string) => {
      if (s.feedback) return;
      const ms = Date.now() - s.shownAt;
      recordMockAnswer(run.testId, exam.id, q, right, ms, given, q.kind === 'listen' ? voice.current?.id ?? null : null);
      setAnswered((xs) => [...xs, { q, right, answer: given, ms }]);
      dispatch({ type: 'answer', feedback: { right, answer: given } });
      if (q.kind === 'write') audio.play(q.word, 'word', voice.current); // hear the word you just wrote
    };
    const leave = () => {
      if (!answered.length) {
        nav.back();
        return;
      }
      Alert.alert(t('End the test now?', '시험을 지금 끝낼까요?'), t('Your answers so far are saved and count as reviews.', '지금까지의 답은 저장되고 복습으로 기록돼요.'), [
        { text: t('Keep going', '계속하기'), style: 'cancel' },
        { text: t('End test', '시험 끝내기'), onPress: () => dispatch({ type: 'end' }) },
      ]);
    };
    return (
      <AuroraBackground variant="session">
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, flex: 1 }} maxFontSizeMultiplier={1.3} numberOfLines={1}>
              {t(`Question ${s.pos + 1} of ${run.questions.length}`, `${run.questions.length}문제 중 ${s.pos + 1}번`)}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1,
              borderColor: s.timeUp ? c.missEdge : c.glassEdge, backgroundColor: s.timeUp ? c.missBg : c.glassChip }}
              accessibilityLabel={s.timeUp ? t('Time is up: this is the last question', '시간 종료: 마지막 문제예요') : t(`${clock(left)} left`, `${clock(left)} 남음`)}>
              <SymbolView name="timer" size={14} tintColor={s.timeUp ? c.missText : c.ink} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: s.timeUp ? c.missText : c.ink, fontVariant: ['tabular-nums'] }}
                maxFontSizeMultiplier={1.2} numberOfLines={1}>
                {s.timeUp ? t('Last question', '마지막 문제') : clock(left)}
              </Text>
            </View>
            <CloseButton c={c} onPress={leave} label={t('End test', '시험 끝내기')} />
          </View>
          {/* The soft 20 s per question: fills, then turns slate. Nothing is cut off. */}
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.glassChip, overflow: 'hidden' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={{ width: `${(s.feedback ? 1 : share) * 100}%`, height: 4, borderRadius: 2, backgroundColor: slow ? c.amberLine : c.good, opacity: s.feedback ? 0.4 : 1 }} />
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
          <QuestionCard key={s.pos} q={q} feedback={s.feedback} playing={audio.playing}
            onPlay={() => audio.play(q.word, 'word', voice.current)} onAnswer={answer} last={last}
            onNext={() => dispatch({ type: 'next', at: Date.now(), total: run.questions.length })} />
        </ScrollView>
      </AuroraBackground>
    );
  }

  // ---------- Start ----------
  const count = Math.min(words.length, questionsFor(minutes));
  const start = () => {
    const questions = buildQuestions(exam, minutes);
    if (!questions.length) return;
    const before = projection(exam, loadSavedCards(), true)?.score ?? null;
    const at = Date.now();
    const testId = startMockTest(exam.id, minutes, before);
    dispatch({ type: 'begin', at });
    setRun({ testId, questions, endAt: at + minutes * 60_000, before });
    setNow(at);
  };

  return (
    <AuroraBackground>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 20, gap: 14, paddingBottom: insets.bottom + 40 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ ...typography.title, color: c.ink }} numberOfLines={2}>
              {t(`${exam.name} mock test`, `${exam.name} 모의시험`)}
            </Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {exam.date !== null ? `${examWhen(exam)} · ` : ''}{scopeLabel(exam, listUnits(exam.groupId))}
            </Text>
          </View>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>

        <Text style={label}>{t('UNITS', '단원')}</Text>
        <View style={{ ...glassCard(c), gap: 4 }}>
          {units.length
            ? units.map((u) => <Text key={u.id} style={{ ...textStyle.small, color: c.ink }}>{u.book ? `${u.name} · ${u.book}` : u.name}</Text>)
            : <Text style={{ ...textStyle.small, color: c.ink }}>{t('All words in the course', '과정의 모든 단어')}</Text>}
          <Text style={note}>{t(`${words.length} studied word${words.length === 1 ? '' : 's'} to ask from, weakest first`, `출제할 수 있는 공부한 단어 ${words.length}개, 약한 단어부터`)}</Text>
        </View>

        <Text style={label}>{t('HOW LONG', '시간')}</Text>
        <View style={{ ...glassCard(c), gap: 2 }}>
          {MOCK.lengths.map((m) => {
            const on = minutes === m;
            return (
              <Pressable key={m} onPress={() => setMinutes(m)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
                <SymbolView name={on ? 'largecircle.fill.circle' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...textStyle.small, fontFamily: on ? font.semibold : font.regular, color: c.ink }}>{t(`${m} minutes`, `${m}분`)}</Text>
                  <Text style={note}>{t(`about ${questionsFor(m)} questions`, `약 ${questionsFor(m)}문제`)}</Text>
                </View>
              </Pressable>
            );
          })}
          {words.length > 0 && words.length < questionsFor(minutes) && (
            <Text style={note}>{t(`You have ${words.length} studied words here, so this test has ${words.length} questions.`, `여기서 공부한 단어가 ${words.length}개라서 ${words.length}문제가 나와요.`)}</Text>
          )}
        </View>

        <Text style={note}>
          {t('Mostly listening (hear the word, pick its meaning), some writing (see the meaning, type the Korean). About 20 seconds a question. Your answers count as reviews.',
            '대부분 듣기(단어를 듣고 뜻 고르기), 일부 쓰기(뜻을 보고 한국어 쓰기)예요. 한 문제에 약 20초. 답은 복습으로 기록돼요.')}
        </Text>

        <GlowButton icon={count ? 'play.fill' : undefined} disabled={count === 0} onPress={start}
          label={count === 0 ? t('No studied words yet', '아직 공부한 단어가 없어요') : t(`Start · ${minutes} min`, `시작 · ${minutes}분`)} />
      </ScrollView>
    </AuroraBackground>
  );
}
