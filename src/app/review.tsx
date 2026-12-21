import { askDetails } from '../lib/report-prompt';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Alert, Animated, AppState, Easing, Keyboard, Linking, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { HaeyoPill, SentenceWithForm } from '../components/haeyo-pill';
import { UndoToast } from '../components/undo-toast';
import { MasteryStep } from '../components/mastery-step';
import { backGoesHome, nav } from '../lib/nav';
import { nothingDue } from '../lib/nothing-due';
import { NothingDueScreen } from '../components/review/nothing-due';
import { WeakWordsDone } from '../components/review/weak-words-done';
import { NewWordsDone, NextReview } from '../components/review/new-words-done';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { audioModeReady, holdAudioSession } from '../lib/audio-mode';
import { sayKorean, spokenMs } from '../lib/phone-voice';
import { isKept, type Group, type Word } from '../data/words';
import { allWords, getGroups, inPile, originalWord, placesOf } from '../lib/groups';
import { dictionaryWordFor, haeyoAudioFor, holdAudio, variantsFor } from '../lib/server-audio';
import { fetchAudioFor } from '../lib/sync';
import { pickVariant, type AudioVariant } from '../lib/voice-picker';
import { addReport, heardVoices, hiddenVoices, hideVoice, lastHeardGender, loadSavedCards, recordHeard } from '../lib/db';
import { applyRating, buildSession, cardFor, logAnswer, newWordStatus, nextDueIn, previewIntervals, previewStability, stillLearning, type Choice } from '../lib/scheduler';
import { answer, getSession, markHomeworkDone, markKnown, unmarkKnown, pileName, saveSession, shakyWords, startSession, trickyWords } from '../lib/homework';
import { examSessionSettings, getCourseSettings } from '../lib/course-settings';
import { CHECKPOINTS, earnedGear, pct, pctNum, projection, tonightGain } from '../lib/exam-projection';
import { examStatus, examTitle, windowExam } from '../lib/exam-status';
import { getExam } from '../lib/exams';
import { noteAnswer } from '../lib/tricky';
import { examPrep, forecastLine, prepExams, prepLeftToday, readiness } from '../lib/prep';
import { ReadinessBar } from '../components/readiness-bar';
import { todaysWaves } from '../lib/budget';
import { comingBack, tonightWords } from '../lib/course-state';
import { examFix, goalReviewFor, markGoalReviewDone } from '../lib/goal-review';
import { extraLeft } from '../lib/extra-plan';
import { weakWords } from '../lib/weak-words';
import { buildWaves, newWordsSession, requiredReviewedToday, wavesToday, WAVE_NAMES, type RequiredWave, type Wave, type WaveCard } from '../lib/waves';
import { blockSpentSec, closeBlock, markShortNight, SHORT_MIN } from '../lib/night';
import { AHEAD_MIN, aheadIds, earlyLeft } from '../lib/early';
import { RELEARN_WINDOW_MS, SUPPORT_EMAIL } from '../lib/settings';
import { cachedSource, copyNow, needsCopy, prefetch, prefetchAll } from '../lib/audio-cache';
import { typography, useTheme } from '../constants/colors';
import { SymbolView } from 'expo-symbols';
import { Button as UIButton, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel as uiLabel, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers';
import { SrsButton } from '../components/SrsButton';
import { MEMORY_WAIT_MS, MemoryBar, type MemoryResult } from '../components/memory-bar';
import { SoundWave } from '../components/sound-wave';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { PlayButton } from '../components/glass/play-button';
import { useReduceMotion } from '../components/glass/accessibility';
import { WaveMoment, type WaveMomentInfo } from '../components/wave-moment';
import { growth, rememberedCount } from '../lib/growth';
import { homeworkSecondsPerWord, reviewSecondsPerCard } from '../lib/timing';
import { markStreakDay } from '../lib/streak';
import { rebuildReminders } from '../lib/reminder';
import { homeworkPart, type MeterPart } from '../lib/today';
import { catchupOverLimit } from '../lib/catchup';
import { TonightSummary } from '../components/tonight-summary';
import { nightFinished } from '../lib/tonight-summary';
import { HomeworkMoment } from '../components/homework-moment';
import { isDev } from '../lib/dev';
import { CRAM_COMES_BACK, cramWords } from '../lib/cram';
import { makeupLeft } from '../lib/makeup';
import { ExamChart } from '../components/exam-chart';
import { isKo, josa, t as tr, voiceName } from '../lib/i18n';
import { offerUndo } from '../lib/undo';
import { setTrack } from '../lib/user-words';
import { saveReason, shouldAsk, trickyRoomSec } from '../lib/third-miss';
import type { Reason } from '../lib/tricky';
import { ThirdMissQuestion } from '../components/third-miss/question';
import { TrickyActivity } from '../components/third-miss/activity';
import { Text, TextInput } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

type Side = 'audio' | 'written';
type Kind = 'word' | 'sentence';

// How many letters (syllables) apart the guess is from the answer
function lettersOff(a: string, b: string): number {
  const x = [...a.trim()], y = [...b.trim()];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
}

const COPY_WAIT_MS = 1500; // how long a built-in recording may take to be copied before the iPhone voice steps in
const LOAD_WAIT_MS = 2500; // how long a recording may take to load before the iPhone voice steps in

export default function ReviewScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  // The finish screens' button: "Back to home" only when Home is what's underneath
  const [backLabel] = useState(() => (backGoesHome(navigation.getState()) ? tr('Back to home', '홈으로') : tr('Done', '완료')));
  // /review?group=<id> studies one group; ?group=all (the default) studies every group.
  // Practice mode (&mode=practice): go through every word, ratings aren't saved.
  // &unit=<id> narrows a group to one unit (&unit=none: its words with no unit)
  // Homework (&mode=homework&session=<id>): the unit's pile from lib/homework.ts, no daily limits.
  // Exam review (&mode=exam&exam=<id>&session=<id>): the same pile loop, for an exam's words (lib/exams.ts).
  // Exam prep (&mode=prep&group=all): today's prep set from lib/prep.ts, normal review loop, updates FSRS.
  // Today's review (no mode): due reviews in waves (lib/waves.ts): 1 tricky now → 2 once tricky
  // (quick check: one answer, a miss makes it tricky) → 3 at risk → Done for today ✓ → optional bonus.
  // New words (&mode=new): today's new words and their learning steps, within the daily limit.
  // &ids=a,b,c with new: exactly these new words (the ones the nothing-due screen counted)
  // &ids=a,b,c with practice: go over just these words again (Go over today's N again)
  // &start=bonus: Today's review that starts straight on the bonus wave (after going over the words again)
  // Make-up (&mode=makeup&day=<local midnight>, Batch 6): a missed day's cards still due (lib/makeup.ts),
  // normal review loop, logged mode 'makeup' (outside the review limit).
  // Cram (&mode=cram&exam=<id>&min=<10|20|30>, Batch 6): the exam's studied words, shakiest on exam day first;
  // a miss comes back 3 cards later until it's right; stops when the time is up (lib/cram.ts). Logged mode 'cram'.
  // Early words (&mode=early, study schedule Batch 5): tonight's share of the words due during a trip
  // (lib/early.ts), normal loop, logged mode 'early', stops at the block's limit.
  // To reach your goal (&mode=goal&group=&unit=, Dec 16, lib/goal-review.ts): a unit that scored under the target
  // on its quiz: missed, tricky, then shaky words; normal loop, logged as prep for the big exam it's in.
  // Fix your weak words (&mode=goal&group=&exam=, Dec 18): the same for a whole exam, up to 20 words (examFix).
  // Extra words (&mode=extra&exam=, Dec 18, lib/extra-plan.ts): tonight's words of the planner's extra minutes for one
  // exam; normal loop, logged as prep for it.
  // &short=1 (Only 5 minutes, Batch 5): the session stops after 5 minutes; homework stays open.
  // &ahead=1 with start=bonus (Get ahead, Batch 5): the easy words, then words due in the next 2 days, 5 minutes.
  // Test waves (&mode=test-waves, development only, Settings → Developer tools): today's waves again with the
  // end-of-wave moments (up to 3 words a wave), but nothing is saved, like practice
  const { mode, group: groupId, unit: unitId, extraNew, session: sessionId, exam: examId, ids: idsParam, start: startAt, catchup, day: dayParam, min: minParam, ahead, short: shortParam } =
    useLocalSearchParams<{ mode?: string; group?: string; unit?: string; extraNew?: string; session?: string; exam?: string; ids?: string; start?: string; catchup?: string; day?: string; min?: string; ahead?: string; short?: string }>();
  const practice = mode === 'practice';
  const testWaves = isDev() && mode === 'test-waves';
  const homework = mode === 'homework';
  const examMode = mode === 'exam';
  const prepMode = mode === 'prep';
  const newMode = mode === 'new';
  const makeupMode = mode === 'makeup';
  const cramMode = mode === 'cram';
  const earlyMode = mode === 'early';
  const goalMode = mode === 'goal';
  const extraMode = mode === 'extra';
  const [extraExam] = useState(() => (extraMode && examId ? getExam(examId) : null));
  const [extraIds] = useState(() => (extraExam ? extraLeft(extraExam.id) : []));
  const [goal] = useState(() => (goalMode && unitId ? goalReviewFor(unitId) : null));
  const [fixExam] = useState(() => (goalMode && !unitId && examId ? getExam(examId) : null));
  const [fixIds] = useState(() => (fixExam ? examFix(fixExam)?.ids ?? [] : []));
  const [fixRight, setFixRight] = useState(0); // words right on the first try in this round
  const goalIds = fixExam ? fixIds : goal?.ids ?? [];
  const [goalBefore] = useState(() => (goal ? projection(goal.target, loadSavedCards(), true) : null));
  const short = shortParam === '1';
  const [shortEnd] = useState(() => Date.now() + SHORT_MIN * 60_000);
  const [shortEnded, setShortEnded] = useState(false);
  // The night counts for the streak once the 5 minutes are done; the rest moves to the next nights
  useEffect(() => {
    if (!shortEnded) return;
    markShortNight();
    markStreakDay();
  }, [shortEnded]);
  const [early] = useState(() => (earlyMode ? earlyLeft() : { ids: [], minutesLeft: 0 }));
  const [earlyEnd] = useState(() => Date.now() + early.minutesLeft * 60_000);
  const [cramExam] = useState(() => (cramMode && examId ? getExam(examId) : null));
  const [cramEnd] = useState(() => Date.now() + Math.max(1, Number(minParam ?? 20)) * 60_000);
  const [cramBefore] = useState(() => (cramExam ? projection(cramExam, loadSavedCards(), true) : null));
  const [cramScore, setCramScore] = useState(() => cramBefore?.earned ?? 0);
  const [clock, setClock] = useState(() => Date.now()); // cram: the time left ticks
  useEffect(() => {
    if (!cramMode) return;
    const t = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(t);
  }, [cramMode]);
  const [makeupIds] = useState(() => new Set(makeupMode && dayParam ? makeupLeft(Number(dayParam)) : []));
  const logMode = prepMode || goalMode || extraMode ? 'prep' : cramMode ? 'cram' : makeupMode ? 'makeup' : earlyMode ? 'early' : 'review';
  // Exam prep: today's words left, and which exam each one is for (logged with the answer)
  const [prepFor] = useState(() => new Map(prepMode ? prepLeftToday().map((i) => [i.id, i.exam] as const) : []));
  const pile = homework || examMode; // a saved pile of words, each done after N right in a row
  const [hw, setHw] = useState(() => (pile && sessionId ? getSession(sessionId) : null));
  const [hwSettings] = useState(() => (examMode ? examSessionSettings(groupId ?? '') : getCourseSettings(groupId ?? '')));
  const [examName] = useState(() => (examMode && examId ? (getExam(examId)?.name ?? tr('Exam', '시험')) : null));
  const lastAnswerAt = useRef(0); // for the homework timer (time away isn't counted); set when the screen opens
  useEffect(() => { lastAnswerAt.current = Date.now(); }, []);
  const [groups] = useState(() => getGroups());
  const wholeGroup: Group =
    groupId && groupId !== 'all'
      ? groups.find((g) => g.id === groupId) ?? groups[0]
      : { id: 'all', name: tr('All folders', '모든 폴더'), words: allWords() };
  const [unitName] = useState(() =>
    !unitId ? null
      : unitId === 'none' ? tr('No unit', '단원 없음')
      : (pileName(wholeGroup.id, unitId) ?? tr('Unit', '단원')), // a set, a unit, or a Tricky words pile
  );
  const group: Group = prepMode
    ? { id: 'all', name: tr('Exam prep', '시험 준비'), words: wholeGroup.words.filter((w) => prepFor.has(w.id)) }
    : makeupMode
    ? { id: 'all', name: `${tr('Make-up', '보충')} · ${dayParam ? new Date(Number(dayParam)).toLocaleDateString(isKo() ? 'ko-KR' : 'en-US', { weekday: 'long' }) : ''}`, words: wholeGroup.words.filter((w) => makeupIds.has(w.id)) }
    : earlyMode
    ? { id: 'all', name: tr('Early words', '미리 할 단어'), words: wholeGroup.words.filter((w) => early.ids.includes(w.id)) }
    : extraMode
    ? { id: 'all', name: extraExam ? tr(`Extra for ${examTitle(extraExam)}`, `${examTitle(extraExam)} 추가`) : tr('Extra words', '추가 단어'), words: wholeGroup.words.filter((w) => extraIds.includes(w.id)) }
    : goalMode
    ? { id: wholeGroup.id, name: fixExam ? `${tr('Weak words', '약한 단어')} · ${fixExam.name}` : `${unitName ?? tr('Unit', '단원')} · ${tr('To reach your goal', '목표를 위해')}`, words: wholeGroup.words.filter((w) => goalIds.includes(w.id)) }
    : cramMode
    ? { id: cramExam?.groupId ?? 'all', name: `${tr('Cram', '벼락치기')} · ${cramExam?.name ?? tr('Exam', '시험')}`, words: cramExam ? cramWords(cramExam) : [] }
    : examName
    ? { id: wholeGroup.id, name: `${examName} · ${wholeGroup.name}`, words: wholeGroup.words }
    : unitId
    ? {
        id: wholeGroup.id,
        name: `${unitName} · ${wholeGroup.name}`,
        words: wholeGroup.words.filter((w) => (unitId === 'none' ? placesOf(w).some((p) => !p.unitId) : inPile(w, unitId))),
      }
    : wholeGroup;
  const unitParam = unitId ? { unit: unitId } : {}; // keeps the unit when the done screen restarts
  const words = group.words;

  // Today's review in waves
  const wavesMode = !practice && !pile && !prepMode && !newMode && !makeupMode && !cramMode && !earlyMode && !goalMode && !extraMode;
  const noSave = practice || testWaves; // ratings, tricky history: nothing saved
  const catchUp = catchup === '1';
  // Home's review (every group) uses tonight's vocab budget (lib/budget.ts): required words that
  // don't fit go to the front of the bonus. Study on a group or unit has no budget.
  const wavesFor = () => {
    // A course you just started studying again (comingBack): tonight's limits too, and the pile is never counted
    const back = comingBack();
    const returning = group.id === 'all' ? back.size > 0 : back.has(group.id);
    const w = (group.id === 'all' && !unitId) || returning ? todaysWaves(words) : { ...buildWaves(words), budget: null };
    // Exam words past the review limit come first (bot findings Batch 3: "12 exam words left · do them tonight?")
    let bonus = [...w.bonus.slice(0, w.examExtra), ...w.leftover, ...w.bonus.slice(w.examExtra)];
    // Weekend Catch-up (Part 5): the bonus, up to the course's catch-up time
    if (catchUp && w.budget) bonus = bonus.slice(0, Math.max(1, Math.floor((w.budget.catchUpMin * 60) / Math.max(1, w.budget.secPerCard))));
    // Get ahead (Batch 5): then the words due in the next 2 days, up to 5 minutes
    if (ahead === '1' && w.budget) {
      const cap = Math.max(1, Math.floor((AHEAD_MIN * 60) / Math.max(1, w.budget.secPerCard)));
      if (bonus.length < cap) {
        const have = new Set([...bonus, ...w.required].map((c) => c.word.id));
        const byId = new Map(words.map((x) => [x.id, x] as const));
        for (const id of aheadIds()) {
          const word = byId.get(id);
          if (word && !have.has(id)) bonus.push({ word, wave: 4, recall: 0 });
          if (bonus.length >= cap) break;
        }
      }
      bonus = bonus.slice(0, cap);
    }
    if (returning && w.budget) bonus = bonus.slice(0, Math.max(w.examExtra, Math.floor((AHEAD_MIN * 60) / Math.max(1, w.budget.secPerCard)), 1));
    return {
      required: w.required, bonus, leftover: returning ? 0 : w.leftover.length, budget: w.budget, limits: 'limits' in w ? w.limits : null, exam: new Set(w.bonus.slice(0, w.examExtra).map((c) => c.word.id)),
      activities: w.activities, // third-miss activities in wave 1 (study schedule Batch 7)
      learnAgain: w.learnAgain, // mock test: never-learned words back as learn-again cards (mock-fixes.ts)
    };
  };
  const [waves] = useState(() => {
    if (testWaves) return testWavesFor(words);
    if (wavesMode) return wavesFor();
    // Going over today's reviews again (practice): the same waves as today, nothing saved
    if (practice && idsParam) {
      const ids = idsParam.split(',');
      const waveToday = wavesToday(ids);
      if (!waveToday.size) return null;
      const byId = new Map(words.map((w) => [w.id, w] as const));
      const required: WaveCard[] = ids
        .map((id) => byId.get(id))
        .filter((w): w is Word => !!w)
        .map((word) => ({ word, wave: waveToday.get(word.id) ?? 3, recall: 0 }));
      required.sort((a, b) => a.wave - b.wave); // stable: keeps today's order within a wave
      return { required, bonus: [] as WaveCard[], leftover: 0, budget: null, limits: null, exam: new Set<string>(), activities: new Map<string, Reason>(), learnAgain: new Set<string>() };
    }
    return null;
  });
  const [waveOf] = useState(() => new Map<string, Wave>(waves ? [...waves.required, ...waves.bonus].map((w) => [w.word.id, w.wave] as const) : []));
  const [phase, setPhase] = useState<'required' | 'bonus'>(() => (waves && startAt === 'bonus' ? 'bonus' : 'required'));
  const [bonusOffered, setBonusOffered] = useState(true); // "Not tonight" hides it (nothing is saved)
  const [doneByWave, setDoneByWave] = useState<Partial<Record<Wave, number>>>({});
  // Today's review: the end-of-wave moment (components/wave-moment.tsx) after each required wave and the bonus
  const [moment, setMoment] = useState<WaveMomentInfo | null>(null);
  const firstChoice = useRef(new Map<string, Choice>()); // each word's first answer this session ("words rescued")
  const [rememberedStart] = useState(() => (wavesMode ? rememberedCount() : 0));
  const rememberedAt = useRef(rememberedStart); // words remembered when the current wave started ("+3 remembered")
  // Readiness bar at the top (Today's review and prep), worked out when the session starts
  const [reviewedIds, setReviewedIds] = useState<string[]>([]); // answered in this session, for "Go over today's N again"
  const [knownIds, setKnownIds] = useState<string[]>([]); // marked "I know it" in this session (New words' finish screen)
  // The third miss (study schedule Batch 7, lib/third-miss.ts): words whose activity takes their card's place
  // tonight, and the question waiting to be answered after a card (nextQueue null = a homework pile)
  const [activities, setActivities] = useState<Map<string, Reason>>(() => new Map(wavesMode && !noSave ? (waves?.activities ?? []) : []));
  const [ask, setAsk] = useState<{ word: Word; nextQueue: Word[] | null; wave: Wave | null } | null>(null);

  // Today's cards: due reviews + new words, within the daily limits.
  // Homework and exam review: the saved pile (words moved to another unit meanwhile stay in it).
  const [queue, setQueue] = useState<Word[]>(() => {
    if (pile) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return (hw?.state.queue ?? []).map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (prepMode) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return [...prepFor.keys()].map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (makeupMode) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return [...makeupIds].map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (goalMode) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return goalIds.map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (extraMode) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return extraIds.map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (earlyMode) {
      const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
      return early.ids.map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (cramMode) return group.words;
    if (waves) return (startAt === 'bonus' ? waves.bonus : waves.required).map((w) => w.word);
    if (newMode && idsParam) {
      const byId = new Map(words.map((w) => [w.id, w] as const));
      return idsParam.split(',').map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    if (newMode) return newWordsSession(tonightWords(words), Number(extraNew ?? 0)); // Batch 8: none from a resting course
    if (practice && idsParam) {
      const byId = new Map(words.map((w) => [w.id, w] as const));
      return idsParam.split(',').map((id) => byId.get(id)).filter((w): w is Word => !!w);
    }
    return practice ? words : buildSession(words, Number(extraNew ?? 0));
  });
  const [total, setTotal] = useState(() => (hw ? hw.state.words.length : queue.length));
  // Opened with 0 cards (Study, New words, practice): what's useful here instead (lib/nothing-due.ts)
  const [idle] = useState(() => (queue.length === 0 && (wavesMode || newMode || practice) ? nothingDue(group.id, words, wavesMode && waves ? waves : wavesFor()) : null));
  const [turn, setTurn] = useState(0); // goes up every time a new card is shown
  const [side, setSide] = useState<Side>('audio');
  const [guess, setGuess] = useState('');
  const [slow, setSlow] = useState(false);
  const [doneCount, setDoneCount] = useState(0);
  const variantRef = useRef<AudioVariant | null>(null); // the voice this card got (nothing on screen shows it: only ratings and reports read it)
  const [keyboardUp, setKeyboardUp] = useState(false);
  // The listening card's sound wave: 0 → 1 over the word's real length while it plays; the Orb breathes meanwhile
  const [sweep] = useState(() => new Animated.Value(0));
  const [playing, setPlaying] = useState(false);
  const reduceMotion = useReduceMotion();
  const playId = useRef(0);                              // each play gets a number: an older one never starts late
  const stopVoice = useRef<(() => void) | null>(null);  // stops the iPhone voice, also before it has started
  const sweepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A recording that hasn't loaded after this long is replaced by the iPhone voice (never a silent card)
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const card = queue[0];
  const cardId = card?.id;
  // To reach your goal: the Tonight screen shows "Reviewed today ✓" for this unit once the pile is done
  useEffect(() => { if (goalMode && !card && unitId && doneCount > 0) markGoalReviewDone(unitId); }, [goalMode, card, unitId, doneCount]);
  // Recorded voices for this card, minus any you reported as "Audio sounds wrong"
  const variants = useMemo(() => {
    if (!cardId) return [];
    const hidden = hiddenVoices(cardId);
    return variantsFor(cardId).filter((v) => !hidden.has(v.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- turn: look again each time a card is shown (a voice was hidden or downloaded)
  }, [cardId, turn]);
  const [showTranslation, setShowTranslation] = useState(false);

  // Each card gets its own two fresh players (word + sentence), loaded as soon as it appears.
  // Old players are released, so audio from a previous card can never overlap.
  const players = useRef<{ word: AudioPlayer; sentence: AudioPlayer } | null>(null);
  const waiting = useRef<{ remove: () => void } | null>(null);
  // The 해요체 form's own player (made on tap), and who said a form last: female and male take turns
  const haeyoPlayer = useRef<AudioPlayer | null>(null);
  const haeyoGender = useRef<string | null>(null);

  // The scheduler's saved state for this card, and what each button would do
  // eslint-disable-next-line react-hooks/exhaustive-deps -- turn: the same word can come straight back, and tapRating needs a new sched for each showing
  const sched = useMemo(() => (cardId ? cardFor(cardId) : null), [cardId, turn]);
  const intervals = useMemo(() => (sched ? previewIntervals(sched.card, cardId) : null), [sched, cardId]);


  // Track the keyboard so the audio side can shrink and keep the input visible
  useEffect(() => {
    const ios = process.env.EXPO_OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  function release(p: AudioPlayer) {
    try { p.pause(); } catch {}
    try { (p as unknown as { release?: () => void }).release?.(); } catch {}
  }

  // Light the sound wave up over `ms` (the clip's length at this speed). State changes happen in
  // callbacks only (never synchronously inside the new-card effect).
  function runSweep(ms: number) {
    sweep.stopAnimation();
    if (sweepTimer.current) clearTimeout(sweepTimer.current);
    sweep.setValue(0);
    requestAnimationFrame(() => setPlaying(true));
    if (reduceMotion) {
      sweepTimer.current = setTimeout(() => { sweep.setValue(1); setPlaying(false); }, ms);
      return;
    }
    Animated.timing(sweep, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: false })
      .start(() => setPlaying(false)); // also runs when stopped early (stopAll)
  }

  // The sound has ended: the wave is full, whatever its length was guessed to be
  function endSweep() {
    sweep.stopAnimation();
    if (sweepTimer.current) { clearTimeout(sweepTimer.current); sweepTimer.current = null; }
    sweep.setValue(1);
    setPlaying(false);
  }

  // Stop anything that is playing or about to play
  function stopAll() {
    playId.current++;
    stopVoice.current?.();
    stopVoice.current = null;
    sweep.stopAnimation();
    if (sweepTimer.current) { clearTimeout(sweepTimer.current); sweepTimer.current = null; setTimeout(() => setPlaying(false), 0); }
    if (loadTimer.current) { clearTimeout(loadTimer.current); loadTimer.current = null; }
    Speech.stop();
    waiting.current?.remove();
    waiting.current = null;
    players.current?.word.pause();
    players.current?.sentence.pause();
    if (haeyoPlayer.current) { release(haeyoPlayer.current); haeyoPlayer.current = null; }
  }

  // Run fn once the player's file has loaded (right away if it already has)
  function whenLoaded(p: AudioPlayer, fn: () => void) {
    if (p.isLoaded) {
      fn();
      return;
    }
    const sub = p.addListener('playbackStatusUpdate', (status) => {
      if (status.isLoaded) {
        sub.remove();
        if (waiting.current === sub) waiting.current = null;
        fn();
      }
    });
    waiting.current = sub;
  }

  // Play from the very beginning (wait for the rewind before pressing play)
  // onPlaying runs when the sound really starts (the sound wave follows it)
  async function start(p: AudioPlayer, isSlow: boolean, onPlaying?: () => void) {
    const id = playId.current;
    p.setPlaybackRate(isSlow ? 0.75 : 1);
    await p.seekTo(0);
    if (playId.current !== id) return; // another card or another tap came first
    if (onPlaying) {
      let told = false;
      const tell = () => {
        if (told) return;
        told = true;
        sub.remove();
        if (playId.current === id) onPlaying();
      };
      const sub = p.addListener('playbackStatusUpdate', (st) => { if (st.playing) tell(); });
      setTimeout(tell, 500); // no update came: start the wave anyway
    }
    p.play();
  }

  // Play the word or sentence: a recorded voice if there is one, else the phone's voice
  function play(kind: Kind, isSlow = slow) {
    if (!card) return;
    stopAll();
    const id = playId.current;
    if (kind === 'word') sweep.setValue(0); // the wave waits, empty, until the sound starts
    const ps = players.current;
    const orig = originalWord(card.id);
    const edited = !!orig && (kind === 'word' ? orig.word !== card.word : orig.sentenceKo !== card.sentenceKo);
    const text = kind === 'word' ? card.word : card.sentenceKo;
    const phoneVoice = () => {
      const mine = () => playId.current === id && kind === 'word';
      stopVoice.current = sayKorean(text, {
        slow: isSlow,
        onStart: () => { if (mine()) runSweep(spokenMs(text, isSlow)); },
        onEnd: () => { if (mine()) endSweep(); },
      });
    };
    if (ps && !edited) {
      const p = ps[kind];
      // Not loaded in time (slow or failed file; in Expo Go built-in files come from the Mac over
      // the network): the iPhone voice says it instead, and the late file never plays over it
      if (!p.isLoaded) {
        loadTimer.current = setTimeout(() => {
          loadTimer.current = null;
          waiting.current?.remove();
          waiting.current = null;
          phoneVoice();
        }, LOAD_WAIT_MS);
      }
      whenLoaded(p, () => {
        if (loadTimer.current) { clearTimeout(loadTimer.current); loadTimer.current = null; }
        void start(p, isSlow, kind === 'word' ? () => runSweep(Math.max(400, ((p.duration || 1.2) * 1000) / (isSlow ? 0.75 : 1))) : undefined);
      });
    } else {
      phoneVoice();
    }
  }

  // Play the 해요체 form: the female and male recordings take turns. None on the phone yet, or one that won't
  // play: the iPhone's voice, so a tap is never silent.
  function playHaeyo() {
    const form = card?.haeyo;
    if (!card || !form) return;
    stopAll();
    const id = playId.current;
    const phoneVoice = () => { if (playId.current === id) stopVoice.current = sayKorean(form, { slow }); };
    const found = haeyoAudioFor(card.id, form);
    const next = found.find((x) => x.gender !== haeyoGender.current) ?? found[0];
    if (!next) { phoneVoice(); return; }
    haeyoGender.current = next.gender;
    const p = createAudioPlayer({ uri: next.uri });
    haeyoPlayer.current = p;
    loadTimer.current = setTimeout(() => {
      loadTimer.current = null;
      waiting.current?.remove();
      waiting.current = null;
      phoneVoice();
    }, LOAD_WAIT_MS);
    whenLoaded(p, () => {
      if (loadTimer.current) { clearTimeout(loadTimer.current); loadTimer.current = null; }
      start(p, slow).catch(phoneVoice);
    });
  }

  // New card: pick a different speaker than last time, load both recordings, play the word.
  // An effect event: it reads the latest card and settings, but only a new turn runs it (a word edited
  // or a voice downloaded meanwhile must not play the card again)
  const onNewCard = useEffectEvent(() => {
    if (!card || ask || activities.has(card.id)) return;
    const heard = heardVoices(card.id);
    let v = pickVariant(variants, heard, lastHeardGender());
    // Dictionary voice: every 4th time a word comes up (from its 4th time on), a real person from
    // 한국어기초사전 says the word; the sentence stays in the Chirp voice picked above
    const dictId = `${card.id}-dictionary`;
    const dictWord = v ? dictionaryWordFor(card.id) : null;
    if (v && dictWord && heard.length >= 3 && !heard.slice(-3).includes(dictId) && !hiddenVoices(card.id).has(dictId)) {
      v = { ...v, id: dictId, label: `Dictionary · sentence ${v.label}`, word: dictWord };
    }
    if (v) recordHeard(card.id, v.id, v.gender);
    variantRef.current = v;
    stopAll();
    const old = players.current;
    const load = () => (v ? { word: createAudioPlayer(cachedSource(v.word)), sentence: createAudioPlayer(cachedSource(v.sentence)) } : null);
    // A built-in recording not copied yet (the first card after the app opens): copy the small file first, then
    // play it. Playing it straight from where it is (in Expo Go: the Mac, over Wi-Fi) started late.
    const copying = !!v && needsCopy(v.word);
    players.current = copying ? null : load();
    if (old) { release(old.word); release(old.sentence); }
    if (v && copying) {
      let gone = false;
      const id = playId.current;
      if (typeof v.sentence === 'number') void prefetch(v.sentence);
      void Promise.all([copyNow(v.word, COPY_WAIT_MS), audioModeReady()]).then(([copied]) => {
        if (gone) return; // another card, or the screen closed
        if (copied) players.current = load(); // else no players: the iPhone voice says it
        if (playId.current === id) play('word'); // not if you already tapped something
      });
      return () => { gone = true; };
    }
    // Play once the app's audio mode is set (lib/audio-mode.ts: set at launch, so usually already done);
    // skipped if another card has loaded meanwhile
    const mine = players.current;
    void audioModeReady().then(() => { if (players.current === mine) play('word'); });
  });
  useEffect(() => onNewCard(), [turn]);

  // Back from editing a word: show the new text; drop the card if it was deleted
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const removedRef = useRef<Word[]>([]);
  // Undo a delete made from this session: the card comes back as the next card
  function undoneDelete() {
    const latest = new Map(allWords().map((w) => [w.id, w] as const));
    const back = removedRef.current.map((w) => latest.get(w.id)).filter((w): w is Word => !!w);
    removedRef.current = [];
    if (!back.length) return;
    setQueue((q) => [...back, ...q.filter((w) => !back.some((b) => b.id === w.id))]);
    setSide('audio');
    setGuess('');
    setTurn((t) => t + 1);
  }
  useFocusEffect(
    useCallback(() => {
      const latest = new Map(allWords().map((w) => [w.id, w] as const));
      const before = queueRef.current;
      const next = before.map((w) => latest.get(w.id)).filter((w): w is Word => !!w);
      removedRef.current = before.filter((w) => !latest.has(w.id)); // for Undo
      setQueue(next);
      if (before[0] && next[0]?.id !== before[0].id) {
        // The current card was deleted: move on to the next one
        setSide('audio');
        setGuess('');
        setTurn((t) => t + 1);
      }
    }, []),
  );

  // Copy every recording in today's session to the phone in the background (in card order)
  const copyRecordings = useEffectEvent(() => {
    prefetchAll(
      queue
        .flatMap((w) => variantsFor(w.id).flatMap((v) => [v.word, v.sentence]))
        .filter((m): m is number => typeof m === 'number'), // downloaded ones are already local
    );
  });
  useEffect(() => copyRecordings(), []); // once, when the session opens

  // Words you added: download any recordings this session still needs (they're kept while
  // you're on this screen). Until a word's arrive, it uses the phone voice.
  const [sessionIds] = useState(() => [...queue.map((w) => w.id), ...(waves?.bonus.map((w) => w.word.id) ?? [])]); // this session's words (and the bonus), fixed at the start
  useEffect(() => {
    const release = holdAudio(sessionIds);
    void fetchAudioFor(sessionIds);
    return release;
  }, [sessionIds]);

  // Leaving the screen: stop and free the players
  useEffect(() => () => { setTimeout(rebuildReminders, 0); }, []); // the session is over: fresh reminder minutes
  useEffect(() => holdAudioSession(), []); // sound stays on between cards
  useEffect(() => () => {
    playId.current++;
    stopVoice.current?.();
    Speech.stop();
    waiting.current?.remove();
    if (sweepTimer.current) clearTimeout(sweepTimer.current);
    if (loadTimer.current) clearTimeout(loadTimer.current);
    sweep.stopAnimation();
    if (haeyoPlayer.current) { release(haeyoPlayer.current); haeyoPlayer.current = null; }
    if (players.current) {
      release(players.current.word);
      release(players.current.sentence);
      players.current = null;
    }
  }, [sweep]);

  const result = useMemo(() => {
    if (!card || !guess.trim()) return null;
    const off = lettersOff(guess, card.word);
    return off === 0 ? 'Correct' : tr(`${off} letter${off > 1 ? 's' : ''} off`, `${off}글자 차이`);
  }, [guess, card]);

  function flip() {
    Keyboard.dismiss();
    setSide('written');
  }

  // What the end-of-wave moment shows: this session's waves (done up to `wave`), sized by minutes,
  // words right on the first try, and how many more words are remembered than when the wave began
  function waveMoment(wave: Wave, nextQueue: Word[]): WaveMomentInfo {
    const sec = waves?.budget?.secPerCard ?? reviewSecondsPerCard();
    const required = waves?.required ?? [];
    const parts: MeterPart[] = [];
    // In tonight's order (night.ts): exam words (wave 0) first
    for (const w of [0, 1, 2, 3] as const) {
      const n = required.filter((x) => x.wave === w).length;
      if (n === 0) continue;
      const done = wave === 4 || w <= wave;
      parts.push({ wave: w, cards: n, left: done ? 0 : n, minutes: Math.max(1, Math.round((n * sec) / 60)), done });
    }
    // Tonight's homework is the gold part, first, as on Home (so Home's hits / drops line up)
    const hwPart = homeworkPart();
    if (hwPart) parts.unshift(hwPart);
    // Going over again (practice): nothing was saved, so no chips and no exam gain
    const rescued = practice ? 0 : [...firstChoice.current].filter(([id, ch]) => waveOf.get(id) === wave && (ch === 'okay' || ch === 'easy')).length;
    const now = practice ? 0 : rememberedCount();
    const gained = practice ? 0 : Math.max(0, now - rememberedAt.current);
    if (!practice) rememberedAt.current = now;
    const nextWave = nextQueue.length ? (waveOf.get(nextQueue[0].id) ?? null) : null;
    const last = wave !== 4 && nextWave === null;
    // Warrior in an exam's window: the boss stands in for the dummy, with the gear earned so far
    const st = examStatus();
    const share = st ? st.earned : 0;
    return {
      wave,
      last,
      parts,
      growth: growth(),
      rescued,
      gained,
      minutesLeft: parts.filter((p) => !p.done && !p.homework).reduce((m, p) => m + p.minutes, 0),
      next: nextWave !== null && nextWave < 4 ? WAVE_NAMES[nextWave] : null,
      exam: last && !practice ? tonightGain(windowExam()) : null, // once a night, only when it went up
      finished: last && !practice && nightFinished(),
      practice,
      boss: st ? { name: examTitle(st.exam), gear: CHECKPOINTS.filter((_, i) => earnedGear(share)[i]).map((cp) => cp.key) } : null,
    };
  }

  // "Optional: easy words" on the last wave's moment: the bonus wave, right here
  function startBonusWave() {
    if (!waves) return;
    setMoment(null);
    setPhase('bonus');
    setQueue(waves.bonus.map((w) => w.word));
    setTotal(waves.bonus.length);
    setDoneCount(0);
    setSide('audio');
    setTurn((t) => t + 1);
  }

  // ---------- A rating tapped: haptic, the memory bar's pay-off for a moment, then rate() ----------
  // Whether the answer moves the word's schedule (the same rules as in rate() below). If not, there's nothing
  // to show: no memory bar and no wait.
  const movesSchedule = !!card && !!sched && !noSave
    && (!hw || (isKept(card) && (examMode ? hwSettings.examChangesSchedule : sched.isNew || stillLearning(sched.card))));
  const [memory, setMemory] = useState<MemoryResult | null>(null);
  const held = useRef<{ save: () => void; timer: ReturnType<typeof setTimeout> } | null>(null); // a rating waiting to be saved
  const ratedSched = useRef<typeof sched>(null); // the showing already rated: one showing = one answer

  // Save the waiting rating now (its time is up, a second tap, or you're leaving). Cleared first, so it runs once.
  const flushHeld = useCallback(() => {
    const h = held.current;
    if (!h) return false;
    held.current = null;
    clearTimeout(h.timer);
    setMemory(null);
    h.save();
    return true;
  }, []);
  // Closing the screen or leaving the app during the wait still saves the answer
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') flushHeld(); });
    return () => { sub.remove(); flushHeld(); };
  }, [flushHeld]);
  function close() {
    flushHeld();
    nav.back();
  }

  function tapRating(choice: Choice) {
    if (flushHeld()) return; // a second tap skips the wait; the first answer counts
    if (!card || !sched || ratedSched.current === sched) return;
    ratedSched.current = sched;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); // the same for every button
    if (!movesSchedule || reduceMotion) {
      rate(choice);
      return;
    }
    setMemory({ choice, days: previewStability(sched.card, card.id)[choice] });
    held.current = { save: () => rate(choice), timer: setTimeout(flushHeld, MEMORY_WAIT_MS) };
  }

  function rate(choice: Choice) {
    if (!card || !sched) return;
    const variant = variantRef.current;
    const guessOff = guess.trim() ? lettersOff(guess, card.word) : null;
    if (hw) {
      // Exam review: extra practice that only logs the answer, unless the course setting
      // "Exam answers change review dates" is on.
      // Homework: for words still being learned the answer also counts as a learning step for the
      // long-term schedule (until the word graduates). Words you already knew keep their schedule.
      if (!isKept(card)) {
        // Quiz-only / Already-know words: never scheduled long-term, the answer is only logged
        logAnswer(card.id, choice, variant?.id ?? null, guessOff, examMode ? 'exam' : 'homework', examMode ? (examId ?? null) : null);
      } else if (examMode) {
        if (hwSettings.examChangesSchedule) {
          applyRating(card.id, sched.card, sched.isNew, choice, variant?.id ?? null, guessOff, 'exam', examId ?? null);
        } else {
          logAnswer(card.id, choice, variant?.id ?? null, guessOff, 'exam', examId ?? null);
        }
      } else if (sched.isNew || stillLearning(sched.card)) {
        applyRating(card.id, sched.card, sched.isNew, choice, variant?.id ?? null, guessOff, 'homework');
      } else {
        logAnswer(card.id, choice, variant?.id ?? null, guessOff, 'homework');
      }
      const now = Date.now();
      // The pile as shown (a word deleted meanwhile is already gone from it)
      const answered = answer({ ...hw.state, queue: queue.map((w) => w.id) }, card.id, choice, hwSettings, now, lastAnswerAt.current);
      const { wordDone } = answered;
      // Catch-up (Batch 4) stops at its limit; tonight's homework never does
      const state = hw.kind === 'catchup' && catchupOverLimit(answered.state.activeMs) ? { ...answered.state, queue: [] } : answered.state;
      lastAnswerAt.current = now;
      noteAnswer(card.id, choice, examMode ? 'exam' : 'homework', state.misses[card.id] ?? 0);
      if (wordDone && homework) markHomeworkDone(card.id);
      saveSession(hw.id, state);
      setHw({ ...hw, state });
      // Only 5 minutes (Batch 5): time's up = stop here; the homework stays open
      if (short && now >= shortEnd && state.queue.length > 0) {
        stopAll();
        setShortEnded(true);
        return;
      }
      const byId = new Map(queue.map((w) => [w.id, w] as const));
      setQueue(state.queue.map((id) => byId.get(id)).filter((w): w is Word => !!w));
      setSide('audio');
      setGuess('');
      setShowTranslation(false);
      // The third miss (Batch 7): the question comes before the next card (it plays once it's answered)
      if (!noSave && shouldAsk(card.id, state.queue)) {
        stopAll();
        setAsk({ word: card, nextQueue: null, wave: null });
        return;
      }
      setTurn((t) => t + 1);
      return;
    }
    const [current, ...rest] = queue;
    let nextQueue = rest;
    const wave = waveOf.get(card.id) ?? null;
    const quickCheck = wave === 2;
    if (wavesMode && !firstChoice.current.has(card.id)) firstChoice.current.set(card.id, choice);
    if (fixExam && !reviewedIds.includes(card.id) && (choice === 'okay' || choice === 'easy')) setFixRight((n) => n + 1); // first try
    if (!reviewedIds.includes(card.id)) setReviewedIds((ids) => [...ids, card.id]); // once-tricky words: one answer; Hard counts as a miss too
    // Tricky word history (a Repeat on a word you'd already learned marks it tricky)
    if (!noSave) noteAnswer(card.id, quickCheck && choice === 'hard' ? 'repeat' : choice, prepMode ? 'prep' : 'review', 0, sched.isNew || stillLearning(sched.card));
    // In practice mode nothing is saved: Repeat brings the card back, the rest finish it
    const comesBackSoon = noSave
      ? choice === 'repeat' && !quickCheck
      : applyRating(
          card.id, sched.card, sched.isNew, choice, variant?.id ?? null, guessOff,
          // in the optional bonus every answer is wave 4, also a block's card that didn't fit tonight (Batch 2:
          // it doesn't count toward that block's minutes)
          logMode, prepMode ? (prepFor.get(card.id) ?? null) : cramMode || extraMode ? (examId ?? null) : goalMode ? (fixExam?.id ?? goal?.target.id ?? null) : null, wave !== null && phase === 'bonus' ? 4 : wave,
        ).due.getTime() - Date.now() <= RELEARN_WINDOW_MS && !quickCheck;
    if (cramMode) {
      // Cram: a miss comes back a few cards later until it's right; time up = this was the last card
      const missed = choice === 'repeat' || choice === 'hard';
      if (missed) nextQueue = [...rest.slice(0, CRAM_COMES_BACK), current, ...rest.slice(CRAM_COMES_BACK)];
      else setDoneCount((n) => n + 1);
      if (Date.now() >= cramEnd) nextQueue = [];
      if (cramExam) setTimeout(() => setCramScore(projection(cramExam, loadSavedCards(), true)?.earned ?? 0), 0);
    } else if (comesBackSoon) {
      // Due again soon (e.g. Repeat): bring it back after a couple of other cards
      nextQueue = [...rest.slice(0, 2), current, ...rest.slice(2)];
    } else {
      setDoneCount((n) => n + 1);
      if (wave !== null) setDoneByWave((d) => ({ ...d, [wave]: (d[wave] ?? 0) + 1 }));
    }
    // Early words (Batch 5) stop at the block's limit tonight
    if (earlyMode && Date.now() >= earlyEnd) nextQueue = [];
    // Only 5 minutes (Batch 5): time's up = stop after this card
    if (short && Date.now() >= shortEnd && nextQueue.length > 0) {
      stopAll();
      setShortEnded(true);
      return;
    }
    // A review block's limit is real (night.ts, study schedule Batch 2): once its time tonight reaches the
    // limit, it closes after this card and the rest of its cards wait for tomorrow
    if (wavesMode && phase === 'required' && wave !== null && wave < 4 && !noSave && waves?.limits) {
      const k = (['exam', 'tricky', 'check', 'fresh'] as const)[wave as RequiredWave];
      const limitSec = waves.limits.limitMin[k] * 60;
      if (blockSpentSec()[wave as RequiredWave] >= limitSec && nextQueue.some((w) => waveOf.get(w.id) === wave)) {
        closeBlock(wave as RequiredWave);
        nextQueue = nextQueue.filter((w) => waveOf.get(w.id) !== wave);
      }
    }
    // The third miss (Batch 7): "What's going on with this word?" before the next card
    if (!noSave && shouldAsk(card.id, nextQueue.map((w) => w.id))) {
      stopAll();
      setAsk({ word: card, nextQueue, wave });
      return;
    }
    moveOn(nextQueue, wave);
  }

  // The third-miss question answered: save it; the activity joins this session's Tricky wave when it's still ahead
  // (or on now) and the block has room, else it waits (tonight's next Today's review, or tomorrow)
  function answerAsk(reason: Reason) {
    if (!ask) return;
    const a = ask;
    setAsk(null);
    const inWaves = wavesMode && !!waves?.limits;
    const tonight = saveReason(a.word.id, reason, trickyRoomSec(inWaves ? waves!.limits!.limitMin.tricky : undefined));
    if (a.nextQueue === null) {
      setTurn((t) => t + 1); // homework: on to the next card
      return;
    }
    let next = a.nextQueue;
    if (tonight && inWaves && phase === 'required' && a.wave !== null && a.wave <= 1) {
      const rest = next.filter((w) => w.id !== a.word.id); // the activity takes the place of its comes-back card
      // Now (in Tricky), or as Tricky's first card (asked during Exam words)
      const firstLater = rest.findIndex((w) => (waveOf.get(w.id) ?? 4) >= 1);
      const i = a.wave === 1 ? 0 : firstLater === -1 ? rest.length : firstLater;
      next = [...rest.slice(0, i), a.word, ...rest.slice(i)];
      waveOf.set(a.word.id, 1);
      setActivities((m) => new Map(m).set(a.word.id, reason));
    }
    moveOn(next, a.wave);
  }

  // An activity finished (or skipped): it takes the place of the word's card tonight (Gabe, Dec 16: replace, not
  // added). The card isn't rated, so the word stays due and comes back as a normal card the next night.
  function activityDone() {
    if (!card) return;
    const id = card.id;
    setActivities((m) => {
      const n = new Map(m);
      n.delete(id);
      return n;
    });
    setDoneCount((n) => n + 1);
    // the progress bar counts it in the wave the word started tonight in (Exam words, if it was asked there)
    const startWave = waves?.required.find((x) => x.word.id === id)?.wave ?? 1;
    setDoneByWave((d) => ({ ...d, [startWave]: (d[startWave] ?? 0) + 1 }));
    let next = queue.slice(1);
    // Its minutes count in Tricky: the block closes once its limit is reached, as after a card
    if (wavesMode && phase === 'required' && !noSave && waves?.limits) {
      if (blockSpentSec()[1] >= waves.limits.limitMin.tricky * 60 && next.some((w) => waveOf.get(w.id) === 1)) {
        closeBlock(1);
        next = next.filter((w) => waveOf.get(w.id) !== 1);
      }
    }
    moveOn(next, 1);
  }

  // After a card leaves the queue: the next card, or a wave's end moment
  function moveOn(nextQueue: Word[], wave: Wave | null) {
    setQueue(nextQueue);
    setSide('audio');
    setGuess('');
    setShowTranslation(false);
    // Last card of a wave, with another wave after it: pause on "Wave n done ✓" (the next card
    // only loads and plays when you tap Keep going)
    if (wave !== null && phase === 'required' && nextQueue.length > 0 && !nextQueue.some((w) => waveOf.get(w.id) === wave)) {
      stopAll();
      setMoment(waveMoment(wave, nextQueue)); // going over again (practice) gets a lighter version
      return;
    }
    // Today's review: the last required wave, or the bonus, just ended
    if ((wavesMode || practice) && nextQueue.length === 0 && (phase === 'bonus' || wave !== null)) {
      stopAll();
      setMoment(waveMoment(phase === 'bonus' ? 4 : (wave as Wave), []));
      return;
    }
    setTurn((t) => t + 1);
  }

  // "I know it" under ••• (study schedule Batch 1): the word becomes an Already-know word (track 'known'), so it
  // leaves homework and Today's review for good. No rating. Undo puts the track and the card back.
  function markKnownHere() {
    if (flushHeld() || !card) return;
    const word = card;
    const before = word.track ?? 'keep';
    setTrack([word.id], 'known');
    setKnownIds((ids) => [...ids.filter((id) => id !== word.id), word.id]);
    const wave = waveOf.get(word.id) ?? null;
    if (hw) {
      const state = markKnown({ ...hw.state, queue: queue.map((w) => w.id) }, word.id);
      saveSession(hw.id, state);
      setHw({ ...hw, state });
    } else {
      setDoneCount((n) => n + 1);
      if (wave !== null) setDoneByWave((d) => ({ ...d, [wave]: (d[wave] ?? 0) + 1 }));
    }
    offerUndo(tr(`Marked ${word.word} as known · it won't come up anymore`, `${josa(word.word, '을', '를')} 아는 단어로 표시했어요 · 이제 안 나와요`), () => {
      setTrack([word.id], before);
      setKnownIds((ids) => ids.filter((id) => id !== word.id));
      if (hw) {
        setHw((h) => {
          if (!h) return h;
          const state = unmarkKnown(h.state, word.id);
          saveSession(h.id, state);
          return { ...h, state };
        });
      } else {
        setDoneCount((n) => Math.max(0, n - 1));
        if (wave !== null) setDoneByWave((d) => ({ ...d, [wave]: Math.max(0, (d[wave] ?? 0) - 1) }));
      }
      setMoment(null);
      setQueue((q) => [word, ...q.filter((w) => w.id !== word.id)]);
      setSide('audio');
      setGuess('');
      setTurn((t) => t + 1);
    });
    moveOn(queue.filter((w) => w.id !== word.id), hw ? null : wave);
  }

  // Report a problem with this card (saved on the phone; optionally emailed)
  function report() {
    if (!card) return;
    const variant = variantRef.current;
    const save = (kind: string, detail: string) => {
      addReport({ wordId: card.id, word: card.word, kind, detail, voiceId: variant?.id ?? null });
      if (kind === 'audio' && variant) hideVoice(card.id, variant.id);
      const msg = kind === 'audio' && variant
        ? tr(`${variant.label} won't be used for ${card.word} anymore. You can bring it back in Settings.`, `${card.word}에는 이제 ${voiceName(variant.label)} 목소리를 쓰지 않아요. 설정에서 되돌릴 수 있어요.`)
        : tr('Saved. You can see it in Settings → Problem reports.', '저장했어요. 설정 → 문제 신고에서 볼 수 있어요.');
      const email = () => Linking.openURL(
        `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Report: ${card.word}`)}&body=${encodeURIComponent(
          `Problem: ${detail}\nWord: ${card.word}\nMeaning: ${card.meaning}\nSentence: ${card.sentenceKo}\nVoice: ${variant?.label ?? 'phone voice'}`,
        )}`,
      );
      Alert.alert(tr('Thanks for reporting', '신고해 주셔서 감사해요'), msg, SUPPORT_EMAIL ? [{ text: tr('OK', '확인') }, { text: tr('Email it', '이메일 보내기'), onPress: email }] : undefined);
    };
    Alert.alert(tr('Report a problem', '문제 신고'), tr(`What's wrong with ${card.word}?`, `${card.word}에 어떤 문제가 있나요?`), [
      { text: variant ? tr(`Audio sounds wrong (${variant.label})`, `소리가 이상해요 (${voiceName(variant.label)})`) : tr('Audio sounds wrong', '소리가 이상해요'), onPress: () => save('audio', 'Audio sounds wrong') },
      { text: tr('Example sentence is wrong', '예문이 틀렸어요'), onPress: () => save('sentence', card.sentenceKo) },
      { text: tr('Meaning is wrong', '뜻이 틀렸어요'), onPress: () => save('meaning', card.meaning) },
      { text: tr('Something else', '기타'), onPress: () => askDetails((text) => save('other', text)) },
      { text: tr('Cancel', '취소'), style: 'cancel' },
    ]);
  }

  // ---------- Homework or exam review finished ----------
  // Homework lists "tricky" words (Repeat/Hard twice); exam review lists "shaky" ones (once).
  if (!card && pile) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w] as const));
    const tricky = hw
      ? (examMode ? shakyWords(hw.state) : trickyWords(hw.state)).map((id) => byId.get(id)).filter((w): w is Word => !!w)
      : [];
    const minutes = hw ? Math.max(1, Math.round(hw.state.activeMs / 60000)) : 0;
    const again = () => {
      const ids = tricky.map((w) => w.id);
      if (examMode && examId) {
        const id = startSession(wholeGroup.id, examId, ids, 'exam-shaky');
        nav.replace({ pathname: '/review', params: { mode: 'exam', group: wholeGroup.id, exam: examId, session: id } });
        return;
      }
      const id = startSession(wholeGroup.id, unitId ?? 'none', ids, 'tricky');
      nav.replace({ pathname: '/review', params: { mode: 'homework', group: wholeGroup.id, unit: unitId ?? 'none', session: id } });
    };
    // A real homework set: the homework moment (the hit / gold drop, gains, one next step)
    if (hw && homework && hw.kind === 'unit') {
      return (
        <>
          <Stack.Screen options={{ headerShown: false }} />
          <HomeworkMoment groupId={wholeGroup.id} pileKey={unitId ?? 'none'} title={unitName ?? group.name}
            wordsDone={hw.state.done.length} minutes={minutes} tricky={tricky} onAgain={again} />
        </>
      );
    }
    const word = examMode ? tr('Shaky', '불안한 단어') : tr('Tricky', '어려운 단어');
    const title = !hw
      ? tr(`This ${examMode ? 'review' : 'homework'} no longer exists.`, `이 ${examMode ? '복습' : '숙제'}은 더 이상 없어요.`)
      : hw.kind === 'tricky' ? tr('Tricky words done ✓', '어려운 단어 끝 ✓')
      : hw.kind === 'exam-shaky' ? tr('Shaky words done ✓', '불안한 단어 끝 ✓')
      : hw.kind === 'catchup' ? tr('Catch-up done ✓', '밀린 단어 끝 ✓')
      : examMode ? tr(`${examName} review done ✓`, `${examName} 복습 끝 ✓`)
      : tr(`${unitName ?? group.name} homework done ✓`, `${unitName ?? group.name} 숙제 끝 ✓`);
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 24 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink, textAlign: 'center' }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>
            {title}
          </Text>
          {hw && (
            <View style={{ flexDirection: 'row', paddingVertical: 8 }}>
              {([
                [hw.state.done.length, tr(hw.state.done.length === 1 ? 'Word' : 'Words', '단어')],
                [minutes, tr(minutes === 1 ? 'Minute' : 'Minutes', '분')],
                [tricky.length, word],
              ] as const).map(([n, label]) => (
                <View key={label} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                  <Text style={{ ...textStyle.title, color: c.ink, fontVariant: ['tabular-nums'] }}>{n}</Text>
                  <Text style={{ ...textStyle.note, color: c.textSecondary }}>{label}</Text>
                </View>
              ))}
            </View>
          )}
          {hw?.kind === 'catchup' && <TonightSummary />}
          {hw && (
            <Glass radius={24} blur={false} style={{ alignSelf: 'stretch', padding: 16, gap: 10 }}>
              <Text style={{ ...typography.label, color: c.muted }}>{examMode ? tr('Still shaky', '아직 불안한 단어') : tr('Tricky words', '어려운 단어')} ({tricky.length})</Text>
              {tricky.map((w) => (
                <Pressable key={w.id} onPress={() => nav.push({ pathname: '/hints', params: { ids: w.id } })}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{w.word}</Text>
                  <Text style={{ ...textStyle.small, color: c.textSecondary, flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>{w.meaning}</Text>
                  <SymbolView name="lightbulb" size={15} tintColor={c.textSecondary} />
                </Pressable>
              ))}
              {tricky.length > 0 && (
                <Pressable onPress={() => nav.push({ pathname: '/hints', params: { ids: tricky.map((w) => w.id).join(',') } })}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name="lightbulb" size={14} tintColor={c.ink} />
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Learn them: hanja hints', '한자 힌트로 익히기')}</Text>
                </Pressable>
              )}
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {examMode
                  ? tricky.length > 0
                    ? tr('You pressed Repeat or Hard on these at least once.', '이 단어들에서 다시나 어려움을 한 번 이상 눌렀어요.')
                    : tr('None: every word went smoothly.', '없어요. 모든 단어가 순조로웠어요.')
                  : tricky.length > 0
                    ? tr('You pressed Repeat or Hard on these at least twice.', '이 단어들에서 다시나 어려움을 두 번 이상 눌렀어요.')
                    : tr('None this time: no word got Repeat or Hard twice.', '이번에는 없어요. 다시나 어려움을 두 번 받은 단어가 없어요.')}
              </Text>
            </Glass>
          )}
        </ScrollView>
        <View style={{ gap: 10 }}>
          {tricky.length > 0 && (
            <GlowButton label={examMode ? tr('Review shaky words again', '불안한 단어 다시 복습') : tr('Go through tricky words again', '어려운 단어 다시 하기')} onPress={again} />
          )}
          {tricky.length > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => nav.back()}
              style={({ pressed }) => [styles.capsule, { backgroundColor: c.glassFill, borderColor: c.glassEdge, opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[styles.capsuleText, { color: c.ink }]}>{tr('Close', '닫기')}</Text>
            </Pressable>
          ) : <GlowButton label={tr('Close', '닫기')} onPress={() => nav.back()} />}
        </View>
      </View>
      </AuroraBackground>
    );
  }

  // ---------- The third miss (Batch 7): the question, then the activity in place of the card ----------
  if (ask) {
    return (
      <AuroraBackground variant="session">
        <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <Stack.Screen options={{ headerShown: false }} />
          <ThirdMissQuestion word={ask.word} onPick={answerAsk} />
        </View>
      </AuroraBackground>
    );
  }
  if (card && !moment && activities.has(card.id)) {
    return (
      <AuroraBackground variant="session">
        <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <Stack.Screen options={{ headerShown: false }} />
          <View style={styles.nav}>
            <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={tr('Close', '닫기')} hitSlop={8} style={styles.roundButton}>
              <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
            </Glass>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.modeLine, { color: c.drop, flexShrink: 1 }]}>
              {tr(`Wave 1 · ${WAVE_NAMES[1]} · a different way to learn it`, `웨이브 1 · ${WAVE_NAMES[1]} · 다른 방법으로 익히기`)}
            </Text>
            <View style={{ width: 40 }} />
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={{ paddingVertical: 16, flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <TrickyActivity key={card.id} word={card} reason={activities.get(card.id)!} onDone={activityDone} />
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </AuroraBackground>
    );
  }

  // ---------- Exam prep finished ----------
  // ---------- End-of-wave moment (Today's review) ----------
  if (moment) {
    const bonusMin = waves && !catchUp && moment.last && waves.bonus.length > 0
      ? Math.max(1, Math.round((Math.min(waves.bonus.length, 5) * (waves.budget?.secPerCard ?? reviewSecondsPerCard())) / 60))
      : 0;
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <WaveMoment info={moment}
          onNext={() => { setMoment(null); setTurn((t) => t + 1); }}
          onDone={() => nav.back()}
          bonus={bonusMin ? { minutes: bonusMin, start: startBonusWave, label: waves?.exam.size ? tr('exam words', '시험 단어') : tr('easy words', '쉬운 단어') } : null} />
      </>
    );
  }

  if (!card && prepMode) {
    const nearest = prepExams()[0];
    const p = nearest ? examPrep(nearest) : null;
    const r = readiness(); // after this session's answers
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{total > 0 ? tr('Great work!', '수고했어요!') : tr('All done!', '다 했어요!')}</Text>
          <Text style={[styles.hint, { color: c.ink, textAlign: 'center', fontWeight: '600' }]}>
            {total > 0 ? tr(`Today’s prep done ✓ (${total} word${total === 1 ? '' : 's'})`, `오늘의 시험 준비 끝 ✓ (단어 ${total}개)`) : tr('No prep left for today.', '오늘 남은 시험 준비가 없어요.')}
          </Text>
          {p && (
            <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>{p.exam.name}: {forecastLine(p)}</Text>
          )}
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>{tr('A little every day: come back tomorrow for the next few.', '매일 조금씩 해요. 내일 다음 단어들을 하러 오세요.')}</Text>
          {r && <View style={{ alignSelf: 'stretch', marginTop: 8 }}><ReadinessBar r={r} /></View>}
        </View>
        <GlowButton label={backLabel} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Only 5 minutes done (Batch 5): homework left stays open; the reviews move to the next nights ----------
  if (shortEnded) {
    const hwLeft = hw ? new Set(hw.state.queue).size : 0;
    const hwMin = hwLeft ? Math.max(1, Math.round((hwLeft * homeworkSecondsPerWord(hwSettings.secondsPerWord)) / 60)) : 0;
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{tr(`${SHORT_MIN} minutes done ✓`, `${SHORT_MIN}분 끝 ✓`)}</Text>
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {hwMin
              ? tr(`${hwMin} min of homework left, due tomorrow.`, `숙제 ${hwMin}분 남았어요. 내일까지예요.`)
              : tr('The rest moves to the next 2 nights. Today counts for your streak.', '나머지는 이틀에 나눠서 해요. 오늘도 연속 기록에 들어가요.')}
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: 8 }}><TonightSummary always /></View>
        </View>
        <GlowButton label={backLabel} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Fix your weak words finished (Dec 18): what you got right, what's left. No points promised ----------
  if (!card && fixExam) return <WeakWordsDone right={fixRight} rated={reviewedIds.length} left={weakWords(fixExam).length} onDone={() => nav.back()} />;

  // ---------- To reach your goal finished (Dec 16) ----------
  if (!card && goalMode) {
    const after = goal ? projection(goal.target, loadSavedCards(), true) : null;
    const up = goalBefore && after ? pctNum(after.earned) - pctNum(goalBefore.earned) : 0;
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.center, { gap: 12 }]}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{tr(`${unitName ?? 'Unit'} reviewed ✓`, `${unitName ?? '단원'} 복습 끝 ✓`)}</Text>
          {goal && goalBefore && after && (
            <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
              {tr(`${goal.target.name} earned so far ${pct(goalBefore.earned)} → ${pct(after.earned)}${up > 0 ? ` · +${up}` : ''}`, `${goal.target.name} 지금까지 얻은 점수 ${pct(goalBefore.earned)} → ${pct(after.earned)}${up > 0 ? ` · +${up}` : ''}`)}
            </Text>
          )}
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {tr('Words stick when they come back: do this unit again in 2 or 3 days.', '다시 볼 때 기억에 남아요: 2~3일 뒤에 이 단원을 한 번 더 해요.')}
          </Text>
        </View>
        <GlowButton label={tr('Done', '완료')} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- The planner's extra words finished (Dec 18) ----------
  if (!card && extraMode) {
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink, textAlign: 'center' }]}>{tr('Extra words done ✓', '추가 단어 끝 ✓')}</Text>
          {extraExam && doneCount > 0 && (
            <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
              {tr(`${doneCount} ${doneCount === 1 ? 'word' : 'words'} for ${extraExam.name}`, `${extraExam.name} 단어 ${doneCount}개`)}
            </Text>
          )}
          <View style={{ alignSelf: 'stretch', marginTop: 8 }}><TonightSummary /></View>
        </View>
        <GlowButton label={backLabel} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Early words finished (Batch 5) ----------
  if (!card && earlyMode) {
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{tr('Early words done ✓', '미리 할 단어 끝 ✓')}</Text>
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {tr(`${doneCount} ${doneCount === 1 ? 'word' : 'words'} that would have come up while you're away.`, `자리 비울 때 나올 단어 ${doneCount}개를 미리 했어요.`)}
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: 8 }}><TonightSummary /></View>
        </View>
        <GlowButton label={backLabel} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Cram finished (Batch 6): expected score before → after, the gained piece flashes once ----------
  if (!card && cramMode) {
    const after = cramExam ? projection(cramExam, loadSavedCards(), true) : null;
    const up = cramBefore && after ? pctNum(after.earned) - pctNum(cramBefore.earned) : 0;
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.center, { gap: 12 }]}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{tr('Cram done ✓', '벼락치기 끝 ✓')}</Text>
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {tr(`${doneCount} ${doneCount === 1 ? 'word' : 'words'} right`, `${doneCount}개 맞힘`)} · {cramExam?.name ?? tr('Exam', '시험')}
          </Text>
          {cramBefore && after && (
            <Glass radius={24} blur={false} style={{ alignSelf: 'stretch', padding: 16, gap: 10 }}>
              <Text style={{ ...textStyle.button, color: c.ink, fontVariant: ['tabular-nums'] }}>
                {tr('Earned so far', '지금까지 얻은 점수')} {pct(cramBefore.earned)} → {pct(after.earned)}{up > 0 ? ` · +${up}` : ''}
              </Text>
              <ExamChart p={after} compact height={90} flash={{ from: { day: after.history.at(-1)!.day, value: cramBefore.earned }, times: 1 }} />
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {tr('Crammed words fade faster, so they’ll come back in your waves soon. That’s expected.', '벼락치기한 단어는 빨리 잊혀서 곧 웨이브에 다시 나와요. 정상이에요.')}
              </Text>
            </Glass>
          )}
        </View>
        <GlowButton label={tr('Done', '완료')} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Make-up finished (Batch 6): the day counts again (Home settles it, same week only) ----------
  if (!card && makeupMode) {
    const name = dayParam ? new Date(Number(dayParam)).toLocaleDateString(isKo() ? 'ko-KR' : 'en-US', { weekday: 'long' }) : null;
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{name ? tr(`${name} made up ✓`, `${name} 보충 끝 ✓`) : tr('That day made up ✓', '그날 보충 끝 ✓')}</Text>
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {tr(`${total} ${total === 1 ? 'card' : 'cards'} that were due ${name ? `on ${name}` : 'then'}. It counts for your streak this week.`,
              `${name ?? '그날'} 할 카드 ${total}장이었어요. 이번 주 연속 기록에 들어가요.`)}
          </Text>
        </View>
        <GlowButton label={backLabel} onPress={() => nav.back()} />
      </View>
      </AuroraBackground>
    );
  }

  // ---------- Nothing was due: the session opened with 0 cards ----------
  if (!card && idle && total === 0) {
    const go = (params: Record<string, string>) => nav.replace({ pathname: '/review', params: { group: group.id, ...unitParam, ...params } });
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <NothingDueScreen info={idle} name={group.name} practiceCount={group.id === 'all' ? 0 : words.length}
          onClose={() => nav.back()}
          onReview={() => go({})}
          onNew={() => go({ mode: 'new', ids: idle.newIds.join(',') })}
          onEasy={() => (wavesMode && waves ? startBonusWave() : go({ start: 'bonus' }))}
          onPractice={() => go({ mode: 'practice' })} />
      </>
    );
  }

  // ---------- New words finished ----------
  // Counts the words really rated, not the cards the session opened with: "I know it" or a deleted word leaves
  // without an answer
  if (!card && newMode) {
    const inSession = new Set(words.map((w) => w.id));
    const live = allWords().filter((w) => inSession.has(w.id)); // with the tracks as they are now
    const learnedIds = reviewedIds.filter((id) => !knownIds.includes(id));
    const fresh = newWordStatus(tonightWords(live)); // not the new words that wait
    const go = (params: Record<string, string>) => nav.replace({ pathname: '/review', params: { group: group.id, ...unitParam, ...params } });
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <NewWordsDone learned={learnedIds.length} knew={knownIds.length}
          limit={fresh.waiting > 0 && fresh.limitReached ? { more: Math.min(5, fresh.waiting), unlock: Math.min(fresh.waiting, fresh.limit) } : null}
          practiceCount={group.id === 'all' ? 0 : live.length} nextIn={nextDueIn(live)} backLabel={backLabel}
          onUndo={undoneDelete}
          onGoOver={() => go({ mode: 'practice', ids: learnedIds.join(',') })}
          onLearnMore={() => go({ mode: 'new', extraNew: String(Math.min(5, fresh.waiting) + Math.max(0, fresh.learnedToday - fresh.limit)) })}
          onPractice={() => go({ mode: 'practice' })} />
      </>
    );
  }

  // ---------- Finished (after at least one card) ----------
  if (!card) {
    const nextIn = nextDueIn(words);
    const newLeft = wavesMode ? newWordsSession(tonightWords(words)).length : 0;
    const r = wavesMode && total > 0 ? readiness() : null; // after this session's answers
    const againIds = practice && idsParam ? idsParam.split(',') : wavesMode ? requiredReviewedToday(words) : [];
    const bonus = !bonusOffered ? []
      : practice && idsParam ? wavesFor().bonus // after going over today's words again
      : waves && phase === 'required' ? waves.bonus
      : [];
    const startBonus = () => {
      if (!waves) {
        nav.replace({ pathname: '/review', params: { group: group.id, ...unitParam, start: 'bonus' } });
        return;
      }
      setPhase('bonus');
      setQueue(bonus.map((w) => w.word));
      setTotal(bonus.length);
      setDoneCount(0);
      setSide('audio');
      setTurn((t) => t + 1);
    };
    return (
      <AuroraBackground variant="session">
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        {/* Scrolls when the optional cards don't fit; centered when they do */}
        <ScrollView style={{ marginHorizontal: -20 }} showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, gap: 14, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12 }}>
        <View style={[styles.center, { flex: undefined, flexGrow: 1 }]}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink }]}>{tr('Great work!', '수고했어요!')}</Text>
          {wavesMode && (
            <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>
              {phase === 'bonus' ? (catchUp ? tr('Catch-up done ✓', '따라잡기 끝 ✓') : tr('Bonus done ✓', '보너스 끝 ✓')) : tr('Done for today ✓', '오늘 할 일 끝 ✓')}
            </Text>
          )}
          <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
            {practice
              ? idsParam
                ? tr(`Went over ${total} word${total === 1 ? '' : 's'} again. Nothing was saved.`, `단어 ${total}개를 다시 했어요. 저장된 건 없어요.`)
                : tr(`Practice done: all ${total} words in ${group.name}. Nothing was saved.`, `연습 끝: ${group.name}의 단어 ${total}개를 모두 했어요. 저장된 건 없어요.`)
              : wavesMode
                ? phase === 'bonus'
                  ? tr(`${total} extra word${total === 1 ? '' : 's'} reviewed.`, `추가 단어 ${total}개를 복습했어요.`)
                  : tr(`You finished today's ${total} important review${total === 1 ? '' : 's'}.`, `오늘의 중요한 복습 ${total}개를 끝냈어요.`)
              : tr(`You finished today's ${total} cards in ${group.name}.`, `${group.name}의 오늘 카드 ${total}장을 끝냈어요.`)}
          </Text>
          {r && <View style={{ alignSelf: 'stretch', marginTop: 4 }}><ReadinessBar r={r} /></View>}
          {wavesMode && phase === 'required' && !!waves?.leftover && waves.budget && (
            <Text style={[styles.hint, { color: c.textSecondary, textAlign: 'center' }]}>
              {tr(`${waves.leftover} at-risk word${waves.leftover === 1 ? '' : 's'} didn’t fit tonight’s ${waves.budget.budgetMin} min. They’re first in the bonus, or back tomorrow.`,
                `잊을 위험이 있는 단어 ${waves.leftover}개가 오늘 밤 ${waves.budget.budgetMin}분 안에 들어가지 못했어요. 보너스에서 먼저 나오거나 내일 다시 나와요.`)}
            </Text>
          )}
          {/* The words of this session again, in the same order (practice: nothing is saved) */}
          {againIds.length > 0 && (
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.capsule, { backgroundColor: c.glassFill, borderColor: c.glassEdge, alignSelf: 'stretch', opacity: pressed ? 0.7 : 1 }]}
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'practice', group: group.id, ...unitParam, ids: againIds.join(',') } })}>
              <Text style={[styles.capsuleText, { color: c.ink }]}>{tr(`Go over ${practice ? 'these' : 'today’s'} ${againIds.length} again`, `${practice ? '이' : '오늘의'} 단어 ${againIds.length}개 다시 하기`)}</Text>
            </Pressable>
          )}
          {/* The optional bonus wave: easy words that are due. Skipping it is never shown anywhere. */}
          {bonus.length > 0 && (
            <Glass radius={26} blur={false} style={{ alignSelf: 'stretch', padding: 16, gap: 10 }}>
              <Text style={{ ...textStyle.button, color: c.ink }}>
                {(() => {
                  const exam = waves ? bonus.filter((w) => waves.exam.has(w.word.id)).length : 0;
                  if (exam) return tr(`${exam} exam word${exam === 1 ? '' : 's'} left · do them tonight?`, `시험 단어 ${exam}개 남음 · 오늘 밤에 할까요?`);
                  const risk = bonus.filter((w) => w.wave < 4).length;
                  const easy = bonus.length - risk;
                  const sec = waves?.budget?.secPerCard ?? 18;
                  const min = Math.max(1, Math.round((bonus.length * sec) / 60));
                  if (isKo()) {
                    const ko = [risk ? `위험한 단어 ${risk}개` : null, easy ? `쉬운 단어 ${easy}개` : null].filter(Boolean).join(' + ');
                    return `시간 있어요? ${ko} · 약 ${min}분`;
                  }
                  const parts = [risk ? `${risk} at-risk` : null, easy ? `${easy} easy` : null].filter(Boolean).join(' + ');
                  return `Got time? ${parts} word${bonus.length === 1 ? '' : 's'} · about ${min} min`;
                })()}
              </Text>
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                {waves && bonus.some((w) => waves.exam.has(w.word.id))
                  ? (() => {
                      const min = Math.max(1, Math.round((bonus.length * (waves.budget?.secPerCard ?? 18)) / 60));
                      return tr(`Optional. Tonight’s exam practice that didn’t fit your review limit · about ${min} min. Going over the limit is fine when you choose it.`,
                        `선택이에요. 복습 한도에 들어가지 못한 오늘 밤의 시험 연습 · 약 ${min}분. 직접 고르면 한도를 넘어도 괜찮아요.`);
                    })()
                  : tr('Optional. Words you still remember well; if they start to slip, they move into tomorrow’s required reviews.', '선택이에요. 아직 잘 기억하는 단어예요. 잊기 시작하면 내일 필수 복습으로 옮겨져요.')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable onPress={startBonus} accessibilityRole="button"
                  style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 22, backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge, opacity: pressed ? 0.7 : 1 })}>
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Keep going', '계속하기')}</Text>
                </Pressable>
                <Pressable onPress={() => setBonusOffered(false)} accessibilityRole="button"
                  style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 22, opacity: pressed ? 0.6 : 1 })}>
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{tr('Not tonight', '오늘은 안 할게요')}</Text>
                </Pressable>
              </View>
            </Glass>
          )}
          <NextReview nextIn={nextIn} />
          {!practice && total > 0 && <MasteryStep replace />}
        </View>
        <View style={{ gap: 10 }}>
          <GlowButton label={backLabel} onPress={() => nav.back()} />
          {newLeft > 0 && (
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.capsule, { backgroundColor: c.glassFill, borderColor: c.glassEdge, alignSelf: 'stretch', opacity: pressed ? 0.7 : 1 }]}
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'new', group: group.id, ...unitParam } })}>
              <Text style={[styles.capsuleText, { color: c.ink }]}>{tr(`Learn ${newLeft} new word${newLeft === 1 ? '' : 's'}`, `새 단어 ${newLeft}개 배우기`)}</Text>
            </Pressable>
          )}
          {/* Every word of a group or unit (not from Home: that would be all of them) */}
          {group.id !== 'all' && !(practice && idsParam) && (
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.capsule, { backgroundColor: c.glassFill, borderColor: c.glassEdge, alignSelf: 'stretch', opacity: pressed ? 0.7 : 1 }]}
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'practice', group: group.id, ...unitParam } })}>
              <Text style={[styles.capsuleText, { color: c.ink }]}>{tr(`Practice all ${words.length} anyway`, `그래도 ${words.length}개 모두 연습하기`)}</Text>
            </Pressable>
          )}
        </View>
        </ScrollView>
      </View>
      </AuroraBackground>
    );
  }

  // "I know it": words you added (not built-in), in Today's review, New words, homework and prep
  const canKnow = !noSave && card.id.startsWith('u') && card.track !== 'known' && (wavesMode || newMode || homework || prepMode);

  // Progress and button hints: homework counts finished words, Review counts cards
  const progressDone = hw ? hw.state.done.length : doneCount;
  let labels: Record<Choice, string> | null = intervals;
  if (hw) {
    const next = Math.min((hw.state.streak[card.id] ?? 0) + 1, hwSettings.correctInARow);
    const okay = next >= hwSettings.correctInARow ? tr('done', '완료') : tr(`${next} of ${hwSettings.correctInARow}`, `${next}/${hwSettings.correctInARow}`);
    const firstSight = !hw.state.seen.includes(card.id);
    labels = {
      repeat: tr(`in ${hwSettings.repeatAfter} cards`, `${hwSettings.repeatAfter}장 뒤`),
      hard: tr(`in ${hwSettings.hardAfter} cards`, `${hwSettings.hardAfter}장 뒤`),
      okay,
      easy: firstSight && hwSettings.easyFirstFinishes ? tr('done', '완료') : okay,
    };
  }

  return (
    <AuroraBackground variant="session">
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Top row: glass ✕, the group in a glass pill, glass ••• (written side only, so the audio side never gives the word away) */}
      <View style={styles.nav}>
        <Glass radius={20} onPress={close} accessibilityRole="button" accessibilityLabel={tr('Close', '닫기')} hitSlop={8}
          style={styles.roundButton}>
          <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
        </Glass>
        <Glass radius={16} style={{ flexShrink: 1, paddingHorizontal: 14, paddingVertical: 7 }}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{group.name}</Text>
        </Glass>
        {/* Each choice first saves a rating that's still waiting (once); the card is then gone, so the choice does nothing */}
        {side === 'written' ? (
          <Glass radius={20} style={styles.roundButton}>
            <Host matchContents>
              <Menu modifiers={[uiLabel(tr('More options', '더 보기'))]}
                label={<UIImage systemName="ellipsis" size={17} color={c.ink} modifiers={[frame({ width: 40, height: 40 }), contentShape(shapes.circle())]} />}>
                {canKnow && <UIButton label={tr('I know it', '알아요')} systemImage="checkmark.circle" onPress={markKnownHere} />}
                <UIButton label={showTranslation ? tr('Hide translation', '번역 숨기기') : tr('Show translation', '번역 보기')} systemImage="character.bubble"
                  onPress={() => { if (!flushHeld()) setShowTranslation((v) => !v); }} />
                <UIButton label={tr('Hint', '힌트')} systemImage="lightbulb" onPress={() => { if (!flushHeld()) nav.push({ pathname: '/hints', params: { ids: card.id } }); }} />
                <UIButton label={tr('Real speech', '실제 말하기')} systemImage="headphones"
                  onPress={() => { if (flushHeld()) return; stopAll(); nav.push({ pathname: '/mastery', params: { id: card.id, from: 'review' } }); }} />
                <UIButton label={tr('Edit word', '단어 수정')} systemImage="pencil" onPress={() => { if (!flushHeld()) nav.push({ pathname: '/edit-word', params: { id: card.id } }); }} />
                <UIButton label={tr('Report a problem', '문제 신고')} systemImage="flag" onPress={() => { if (!flushHeld()) report(); }} />
              </Menu>
            </Host>
            {/* While the bar shows what the rating did: a tap here saves it instead of opening the menu */}
            {memory && <Pressable accessible={false} onPress={() => flushHeld()} style={StyleSheet.absoluteFill} />}
          </Glass>
        ) : <View style={{ width: 40 }} />}
      </View>

      {/* Progress: one part per wave (done = green with a glow, current = drop-blue, later = glass track; no red) */}
      <View style={styles.header}>
        <View style={styles.progressRow}>
          {waves && phase === 'required' ? (
            <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
              {([0, 1, 2, 3] as const).map((w) => {
                const n = waves.required.filter((x) => x.wave === w).length;
                if (!n) return null;
                const done = (doneByWave[w] ?? 0) >= n;
                return (
                  <View key={w} style={[styles.track, { flex: n, backgroundColor: done ? c.good : c.waveIdle, boxShadow: done ? `0 0 10px ${c.goodEdge}` : undefined }]}>
                    {!done && <View style={[styles.fill, { backgroundColor: c.drop, width: `${((doneByWave[w] ?? 0) / n) * 100}%` }]} />}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={[styles.track, { backgroundColor: c.waveIdle }]}>
              <View style={[styles.fill, { backgroundColor: c.drop, width: `${(progressDone / Math.max(1, total)) * 100}%` }]} />
            </View>
          )}
          <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.note, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{progressDone} / {total}{hw ? tr(' done', ' 완료') : ''}</Text>
        </View>
        {waves && (() => {
          const w = waveOf.get(card.id) ?? 4;
          const left = queue.filter((x) => (waveOf.get(x.id) ?? 4) === w).length;
          return (
            <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: phase === 'bonus' ? c.textSecondary : c.drop }]}>
              {phase === 'bonus'
                ? catchUp ? tr(`Catch-up · ${left} left`, `따라잡기 · ${left}개 남음`)
                : waves.exam.has(card.id) ? tr(`Exam words · optional · ${queue.filter((x) => waves.exam.has(x.id)).length} left`, `시험 단어 · 선택 · ${queue.filter((x) => waves.exam.has(x.id)).length}개 남음`)
                : w < 4 ? tr(`Bonus · at risk, didn’t fit tonight · ${left} left`, `보너스 · 위험, 오늘 밤에 못 들어감 · ${left}개 남음`)
                : tr(`Bonus · optional · ${left} left`, `보너스 · 선택 · ${left}개 남음`)
                : w === 0 ? tr(`Exam words · ${left} left`, `시험 단어 · ${left}개 남음`)
                : w === 1 && waves.learnAgain.has(card.id) ? tr(`Wave 1 · ${WAVE_NAMES[1]} · learn again (missed in the mock test) · ${left} left`, `웨이브 1 · ${WAVE_NAMES[1]} · 다시 익히기(모의시험에서 틀림) · ${left}개 남음`)
                : tr(`Wave ${w} · ${WAVE_NAMES[w]}${w === 2 ? ' · one answer each' : ''} · ${left} left`, `웨이브 ${w} · ${WAVE_NAMES[w]}${w === 2 ? ' · 한 번씩만 답해요' : ''} · ${left}개 남음`)}
            </Text>
          );
        })()}
        {newMode && <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.textSecondary }]}>{tr('New words', '새 단어')}</Text>}
        {practice && <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.textSecondary }]}>{tr('Practice mode · ratings aren\'t saved', '연습 모드 · 평가는 저장되지 않아요')}</Text>}
        {testWaves && <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.textSecondary }]}>Test waves · nothing is saved</Text>}
        {prepMode && <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.textSecondary }]}>{tr('Exam prep · counts as a review', '시험 준비 · 복습으로 계산돼요')}</Text>}
        {makeupMode && <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.textSecondary }]}>{tr('Make-up · doesn’t use your daily limit', '보충 · 하루 한도에 포함되지 않아요')}</Text>}
        {cramMode && (() => {
          const left = Math.max(0, cramEnd - clock);
          const mm = Math.floor(left / 60_000), ss = Math.floor((left % 60_000) / 1000);
          const up = cramBefore ? pctNum(cramScore) - pctNum(cramBefore.earned) : 0;
          return (
            <Text maxFontSizeMultiplier={1.3} style={[styles.modeLine, { color: c.drop, fontVariant: ['tabular-nums'] }]}
              accessibilityLabel={tr(`Cram, ${mm} minutes ${ss} seconds left, ${cramExam?.name ?? 'exam'} earned so far ${pct(cramScore)}`, `벼락치기, ${mm}분 ${ss}초 남음, ${cramExam?.name ?? '시험'} 지금까지 ${pct(cramScore)}`)}>
              {left > 0 ? tr(`${mm}:${String(ss).padStart(2, '0')} left`, `${mm}:${String(ss).padStart(2, '0')} 남음`) : tr('Time’s up · last card', '시간 끝 · 마지막 카드')} · {cramExam?.name ?? tr('Exam', '시험')} {pct(cramScore)}{up > 0 ? ` ↑${up}` : ''}
            </Text>
          );
        })()}
      </View>

      {side === 'audio' ? (
        // ---------- 01 · Audio side (YourListening.dc.html) ----------
        <KeyboardAvoidingView style={styles.body} behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Glass radius={34} style={{ paddingVertical: keyboardUp ? 16 : 24, paddingHorizontal: 20, alignItems: 'center', gap: keyboardUp ? 8 : 16 }}>
              {!keyboardUp && <SoundWave seed={card.id} progress={sweep} />}
              <PlayButton size={keyboardUp ? 64 : 104} playing={playing}
                onPress={() => play('word')} accessibilityLabel={tr('Play the word again', '단어 다시 듣기')} />
              {!keyboardUp && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Tap to play again', '눌러서 다시 듣기')}</Text>}
              {!keyboardUp && (
                <View style={styles.row}>
                  {[false, true].map((isSlow) => (
                    <Glass key={String(isSlow)} radius={16} blur={false} selected={slow === isSlow}
                      onPress={() => { setSlow(isSlow); play('word', isSlow); }}
                      accessibilityRole="button" accessibilityState={{ selected: slow === isSlow }}
                      style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
                      <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{isSlow ? '0.75×' : '1×'}</Text>
                    </Glass>
                  ))}
                </View>
              )}
            </Glass>
          </View>

          <View style={{ gap: 10 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Guess the written form', '들은 단어 쓰기')}</Text>
            <TextInput
              value={guess}
              onChangeText={setGuess}
              placeholder={tr('Write the word you heard', '들은 단어를 써 보세요')}
              placeholderTextColor={c.muted}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={flip}
              accessibilityLabel={tr('Guess the written form', '들은 단어 쓰기')}
              style={[styles.input, { color: c.ink, backgroundColor: c.glassFill, borderColor: c.glassEdge, boxShadow: c.glassShadow }]}
            />
            <GlowButton label={tr('Flip', '뒤집기')} size="lg" onPress={flip} />
          </View>
        </KeyboardAvoidingView>
      ) : (
        // ---------- 02 · Written side ----------
        <View style={styles.body}>
          <ScrollView contentContainerStyle={{ alignItems: 'center', gap: 12, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            {/* The word with a small replay button; everything else about the word is under ••• */}
            <View style={styles.wordRow}>
              <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={[styles.word, { color: c.ink, flexShrink: 1, textAlign: 'center' }]}>{card.word}</Text>
              <Glass radius={18} blur={false} onPress={() => play('word')} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('Replay the word', '단어 다시 듣기')}
                style={styles.iconButton}>
                <SymbolView name="speaker.wave.2.fill" size={15} tintColor={c.ink} />
              </Glass>
            </View>
            {!!card.haeyo && <HaeyoPill form={card.haeyo} onPress={playHaeyo} />}
            <Text style={{ ...textStyle.body, color: c.ink, textAlign: 'center' }}>{card.meaning}</Text>

            {/* Your answer: correct = green edge + glow, otherwise amber (never red) */}
            {result && (
              <View style={[styles.answerRow, result === 'Correct'
                ? { backgroundColor: c.goodBg, borderColor: c.goodEdge, boxShadow: `0 0 18px ${c.goodBg}` }
                : { backgroundColor: c.amberBg, borderColor: c.amberEdge }]}>
                <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                  {tr('Your answer', '내 답')}  <Text style={{ ...textStyle.small, color: c.ink }}>{guess.trim()}</Text>
                </Text>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: result === 'Correct' ? c.goodText : c.amberText }}>{result === 'Correct' ? tr('Correct', '정답') : result}</Text>
              </View>
            )}

            <Glass radius={24} blur={false} style={{ alignSelf: 'stretch', padding: 16, gap: 8 }}>
              <View style={styles.exampleHead}>
                <Text style={{ ...typography.label, color: c.muted }}>{tr('Example', '예문')}</Text>
                <Glass radius={18} blur={false} onPress={() => play('sentence')} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('Play sentence', '예문 듣기')}
                  style={styles.iconButton}>
                  <SymbolView name="play.fill" size={13} tintColor={c.ink} />
                </Glass>
              </View>
              <SentenceWithForm sentence={card.sentenceKo} form={card.haeyo} />
              {showTranslation && (
                <Text selectable style={{ ...textStyle.small, color: c.textSecondary }}>
                  {card.sentenceEn || tr('No translation yet. Add one with ••• → Edit word.', '아직 번역이 없어요. ••• → 단어 수정에서 추가하세요.')}
                </Text>
              )}
            </Glass>
          </ScrollView>

          <View style={{ gap: 8, paddingTop: 8 }}>
            {movesSchedule && sched && (
              <MemoryBar key={`${card.id}-${turn}`} days={sched.isNew ? 0 : sched.card.stability} isNew={sched.isNew} result={memory} />
            )}
            <View style={styles.row}>
              <SrsButton amber label={tr('Repeat', '다시')} interval={labels?.repeat ?? ''} onPress={() => tapRating('repeat')} theme={c} />
              <SrsButton amber label={tr('Hard', '어려움')} interval={labels?.hard ?? ''} onPress={() => tapRating('hard')} theme={c} />
              <SrsButton label={tr('Okay', '좋음')} interval={labels?.okay ?? ''} onPress={() => tapRating('okay')} theme={c} />
              <SrsButton label={tr('Easy', '쉬움')} interval={labels?.easy ?? ''} onPress={() => tapRating('easy')} theme={c} />
            </View>
          </View>
          {/* While the bar shows what the rating did: a tap anywhere on the card skips the wait */}
          {memory && <Pressable accessible={false} onPress={() => flushHeld()} style={StyleSheet.absoluteFill} />}
        </View>
      )}
      <UndoToast at="top" onUndo={undoneDelete} />
    </View>
    </AuroraBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  nav: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 10 },
  roundButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  header: { gap: 8, paddingBottom: 8 },
  modeLine: { ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.3 },
  groupLabel: { ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 1 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  body: { flex: 1, justifyContent: 'space-between', paddingVertical: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  hint: { ...textStyle.small },
  row: { flexDirection: 'row', gap: 8 },
  wordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, alignSelf: 'stretch' },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  input: { ...textStyle.body, fontFamily: font.medium, minHeight: 54, borderWidth: 1, borderRadius: 18, borderCurve: 'continuous', paddingHorizontal: 18 },
  capsule: { minHeight: 52, borderRadius: 26, borderCurve: 'continuous', borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  capsuleText: { ...textStyle.small, fontFamily: font.semibold },
  word: { ...textStyle.word }, // the Korean word: 40 Bold
  answerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', alignSelf: 'stretch', borderWidth: 1, borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 10 },
  exampleHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});

// Test waves (development only): today's answered words in their waves (up to 3 a wave), or, before
// any review today, the first studied words split 3 / 3 / 3. Nothing is saved.
const TEST_PER_WAVE = 3;
function testWavesFor(words: Word[]) {
  const ids = requiredReviewedToday(words);
  const waveToday = wavesToday(ids);
  const byId = new Map(words.map((w) => [w.id, w] as const));
  let required: WaveCard[] = ids
    .map((id) => byId.get(id))
    .filter((w): w is Word => !!w)
    .map((word) => ({ word, wave: waveToday.get(word.id) ?? 3, recall: 0 }));
  if (!required.length) {
    const saved = loadSavedCards();
    required = words.filter((w) => saved.has(w.id)).slice(0, TEST_PER_WAVE * 3)
      .map((word, i) => ({ word, wave: (Math.floor(i / TEST_PER_WAVE) + 1) as Wave, recall: 0 }));
  }
  const kept = ([0, 1, 2, 3] as const).flatMap((w) => required.filter((x) => x.wave === w).slice(0, TEST_PER_WAVE));
  return { required: kept, bonus: [] as WaveCard[], leftover: 0, budget: null, limits: null, exam: new Set<string>(), activities: new Map<string, Reason>(), learnAgain: new Set<string>() };
}
