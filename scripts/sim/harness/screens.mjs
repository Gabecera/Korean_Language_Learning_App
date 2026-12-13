// What the app's screens do, step by step, calling the same src/lib functions in the same order.
// This file copies only the screens' order of calls (not src/lib logic). Each step names the screen
// code it follows: if that screen changes, change the step here too.

import { advance } from './guards.mjs';
import { recoverInterruptedRestore } from '../../../src/lib/restore';
import { startSync, pushQueue, backupState, fetchAudioFor } from '../../../src/lib/sync';
import { startHanjaPrefetch, prefetchHanja } from '../../../src/lib/hanja';
import { startDevCheck } from '../../../src/lib/dev';
import { startMasteryPrep, prepareMasteryClips } from '../../../src/lib/mastery';
import { addUserGroup, addUnit, addUserWord } from '../../../src/lib/user-words';
import { setCourseSetting, getCourseSettings, examSessionSettings } from '../../../src/lib/course-settings';
import { findWord, getGroups } from '../../../src/lib/groups';
import { searchWord, examplesFor } from '../../../src/lib/krdict';
import { growth } from '../../../src/lib/growth';
import { today, startHomeworkHref, startWarmupHref, skipQuizMisses, skipWarmup } from '../../../src/lib/today';
import { examStatus } from '../../../src/lib/exam-status';
import { streak } from '../../../src/lib/streak';
import { trophyToShow } from '../../../src/lib/trophy';
import { getCompanionChosen, RELEARN_WINDOW_MS } from '../../../src/lib/settings';
import { variantsFor, dictionaryWordFor, holdAudio } from '../../../src/lib/server-audio';
import { pickVariant } from '../../../src/lib/voice-picker';
import { heardVoices, hiddenVoices, lastHeardGender, recordHeard } from '../../../src/lib/db';
import { applyRating, buildSession, cardFor, logAnswer, previewIntervals, stillLearning } from '../../../src/lib/scheduler';
import { answer, getSession, markHomeworkDone, pileName, saveSession } from '../../../src/lib/homework';
import { noteAnswer } from '../../../src/lib/tricky';
import { todaysWaves } from '../../../src/lib/budget';
import { buildWaves, newWordsSession } from '../../../src/lib/waves';
import { isKept } from '../../../src/data/words';

export { pushQueue, backupState };

// ---------- App launch: src/app/_layout.tsx (first useEffect) ----------
export function launch() {
  void recoverInterruptedRestore().finally(startSync);
  startHanjaPrefetch();
  startMasteryPrep();
  // audioModeReady() (expo-audio playback mode) is skipped: no audio in the simulator
  startDevCheck();
}

// ---------- + → New group: src/app/add/[kind].tsx (NewGroup save) ----------
export function newGroup(name, level) {
  const g = addUserGroup(name);
  setCourseSetting(g.id, 'courseLevel', level);
  return g.id;
}

// ---------- + New unit: src/app/add-words.tsx newUnitHere() ----------
export function newUnit(groupId, name) {
  return addUnit(groupId, name).id;
}

// ---------- Add words, "One word": src/app/add-words.tsx lookUp() → choose() → add() ----------
// Group and unit chosen, set = "today" (setIdForAdd undefined → today's set).
export async function addOneWord(groupId, unitId, built) {
  const q = built.word.trim();
  const already = findWord(q);
  if (already) return { skipped: `${q} is already in ${already}` };
  const found = await searchWord(q);
  let meaning = '';
  let sentenceKo = '';
  let level;
  if (found[0]) {
    // choose(found[0]): meaning from the sense, its level, and its first example sentence
    meaning = found[0].en;
    level = found[0].level || undefined;
    const examples = await examplesFor(found[0]);
    sentenceKo = examples[0] ?? '';
  }
  // The learner types the translation of the sentence (the built one)
  const sentenceEn = built.example_en ?? '';
  if (!q || !meaning.trim() || !sentenceKo.trim()) return { skipped: `${q}: no meaning or sentence` };
  const track = getCourseSettings(groupId).defaultTrack;
  const w = addUserWord(groupId, { word: q, meaning, sentenceKo, sentenceEn, level, track }, unitId, undefined);
  return { word: w };
}

// ---------- Home appears: src/app/(tabs)/index.tsx refresh() + useFocusEffect ----------
export function homeFocus() {
  growth();
  const t = today();
  examStatus();
  streak(); // after today(), which marks a finished day
  void prefetchHanja();
  void prepareMasteryClips();
  if (getCompanionChosen()) trophyToShow(); // a trophy would open here; the simulator doesn't open it
  return t;
}

// ---------- Home's main button: src/app/(tabs)/index.tsx go() / skip() ----------
// Returns the review screen's params to open, or null (nothing to open / skipped).
export function go(next) {
  if (next.kind === 'done') return null;
  if (next.kind === 'homework') return paramsOf(startHomeworkHref());
  if (next.kind === 'quiz') {
    skipQuizMisses(next.examId); // "I didn't miss any" (bots don't sit paper quizzes yet)
    return null;
  }
  if (next.kind === 'warmup') return paramsOf(startWarmupHref(next.examId));
  return paramsOf(next.href);
}
export function skip(next) {
  if (next.kind === 'quiz') skipQuizMisses(next.examId);
  if (next.kind === 'warmup') skipWarmup(next.examId);
}

function paramsOf(href) {
  if (!href) return null;
  if (typeof href === 'string') {
    const u = new URL(href, 'sim://app');
    return { pathname: u.pathname, ...Object.fromEntries(u.searchParams) };
  }
  return { pathname: href.pathname, ...(href.params ?? {}) };
}

// ---------- The review screen: src/app/review.tsx ----------
// choose(card, info) → 'repeat' | 'hard' | 'okay' | 'easy'. secPerCard = time spent on each card.
// Returns the answers given: [{ id, word, choice, mode, wave }].
export async function review(p, choose, secPerCard = 8) {
  if (p.pathname !== '/review') throw new Error(`Opening ${p.pathname} isn't simulated yet`);
  const { mode, group: groupId, unit: unitId, extraNew, session: sessionId, exam: examId, start: startAt } = p;
  const practice = mode === 'practice';
  const homework = mode === 'homework';
  const examMode = mode === 'exam';
  const prepMode = mode === 'prep';
  const newMode = mode === 'new';
  if (practice || prepMode || p.catchup || p.ids) throw new Error(`review mode ${JSON.stringify(p)} isn't simulated yet`);
  const pile = homework || examMode;
  let hw = pile && sessionId ? getSession(sessionId) : null;
  const hwSettings = examMode ? examSessionSettings(groupId ?? '') : getCourseSettings(groupId ?? '');
  let lastAnswerAt = Date.now(); // useEffect on open

  const groups = getGroups();
  const wholeGroup =
    groupId && groupId !== 'all'
      ? (groups.find((g) => g.id === groupId) ?? groups[0])
      : { id: 'all', name: 'All groups', words: groups.flatMap((g) => g.words) };
  if (unitId && unitId !== 'none') pileName(wholeGroup.id, unitId);
  const group = unitId
    ? { id: wholeGroup.id, words: wholeGroup.words.filter((w) => (unitId === 'none' ? !w.unitId : w.unitId === unitId || w.setId === unitId)) }
    : wholeGroup;
  const words = group.words;

  const wavesMode = !practice && !pile && !prepMode && !newMode;
  let waves = null;
  if (wavesMode) {
    const w = group.id === 'all' && !unitId ? todaysWaves(words) : { ...buildWaves(words), budget: null };
    waves = { required: w.required, bonus: [...w.leftover, ...w.bonus] };
  }
  const waveOf = new Map(waves ? [...waves.required, ...waves.bonus].map((w) => [w.word.id, w.wave]) : []);
  const phase = waves && startAt === 'bonus' ? 'bonus' : 'required';

  let queue;
  if (pile) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w]));
    queue = (hw?.state.queue ?? []).map((id) => byId.get(id)).filter(Boolean);
  } else if (waves) queue = (startAt === 'bonus' ? waves.bonus : waves.required).map((w) => w.word);
  else if (newMode) queue = newWordsSession(words, Number(extraNew ?? 0));
  else queue = buildSession(words, Number(extraNew ?? 0));

  // Session start: hold and fetch its recordings (fakes: nothing to download)
  const release = holdAudio(queue.map((w) => w.id));
  void fetchAudioFor(queue.map((w) => w.id));

  const answers = [];
  let guard = 0;
  while (queue.length) {
    if (++guard > 5000) throw new Error('review: more than 5000 cards in one session');
    const card = queue[0];
    // New card effect: voices minus hidden ones, pick a speaker, note it as heard
    const hidden = hiddenVoices(card.id);
    const variants = variantsFor(card.id).filter((v) => !hidden.has(v.id));
    const sched = cardFor(card.id);
    previewIntervals(sched.card);
    const heard = heardVoices(card.id);
    let v = pickVariant(variants, heard, lastHeardGender());
    const dictId = `${card.id}-dictionary`;
    const dictWord = v ? dictionaryWordFor(card.id) : null;
    if (v && dictWord && heard.length >= 3 && !heard.slice(-3).includes(dictId) && !hidden.has(dictId)) {
      v = { ...v, id: dictId, label: `Dictionary · sentence ${v.label}`, word: dictWord };
    }
    if (v) recordHeard(card.id, v.id, v.gender);

    await advance(secPerCard * 1000); // listening, guessing, flipping
    const wave = waveOf.get(card.id) ?? null;
    const choice = choose(card, { mode: mode ?? 'review', wave, isNew: sched.isNew });
    answers.push({ id: card.id, word: card.word, choice, mode: mode ?? 'review', wave });

    // rate(choice)
    if (hw) {
      if (!isKept(card)) {
        logAnswer(card.id, choice, v?.id ?? null, null, examMode ? 'exam' : 'homework', examMode ? (examId ?? null) : null);
      } else if (examMode) {
        if (hwSettings.examChangesSchedule) applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, null, 'exam', examId ?? null);
        else logAnswer(card.id, choice, v?.id ?? null, null, 'exam', examId ?? null);
      } else if (sched.isNew || stillLearning(sched.card)) {
        applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, null, 'homework');
      } else {
        logAnswer(card.id, choice, v?.id ?? null, null, 'homework');
      }
      const now = Date.now();
      const { state, wordDone } = answer({ ...hw.state, queue: queue.map((w) => w.id) }, card.id, choice, hwSettings, now, lastAnswerAt);
      lastAnswerAt = now;
      noteAnswer(card.id, choice, examMode ? 'exam' : 'homework', state.misses[card.id] ?? 0);
      if (wordDone && homework) markHomeworkDone(card.id);
      saveSession(hw.id, state);
      hw = { ...hw, state };
      const byId = new Map(queue.map((w) => [w.id, w]));
      queue = state.queue.map((id) => byId.get(id)).filter(Boolean);
      continue;
    }
    const [current, ...rest] = queue;
    let nextQueue = rest;
    const quickCheck = wave === 2;
    noteAnswer(card.id, quickCheck && choice === 'hard' ? 'repeat' : choice, 'review', 0, sched.isNew || stillLearning(sched.card));
    const due = applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, null, 'review', null, wave).due.getTime();
    if (due - Date.now() <= RELEARN_WINDOW_MS && !quickCheck) nextQueue = [...rest.slice(0, 2), current, ...rest.slice(2)];
    queue = nextQueue;
    // End of a wave with another after it: the moment's "Next: <wave>" (the bot keeps going).
    // End of the last required wave: the moment's "Done" (the bot doesn't take the optional bonus).
    if (wavesMode && queue.length === 0 && (phase === 'bonus' || wave)) break;
  }
  release();
  return answers;
}
