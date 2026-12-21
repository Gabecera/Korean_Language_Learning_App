// What the app's screens do, step by step, calling the same src/lib functions in the same order.
// This file copies only the screens' order of calls (not src/lib logic). Each step names the screen
// code it follows: if that screen changes, change the step here too.

import { advance } from './guards.mjs';
import { recoverInterruptedRestore } from '../../../src/lib/restore';
import { startSync, pushQueue, backupState, fetchAudioFor } from '../../../src/lib/sync';
import { startHanjaPrefetch, prefetchHanja } from '../../../src/lib/hanja';
import { startDevCheck } from '../../../src/lib/dev';
import { startMasteryPrep, prepareMasteryClips } from '../../../src/lib/mastery';
import { addSet, addUserGroup, addUnit, addUserWord, linkCheck, linkWord, moveWordHere } from '../../../src/lib/user-words';
import { ROUND, afterCard, answerAhead, answerMixup, answerPick, finishRound, loadRound, nextItem, saveRound } from '../../../src/lib/free-play';
import { setCourseSetting, getCourseSettings, examSessionSettings } from '../../../src/lib/course-settings';
import { allWords, existingWord, getGroups } from '../../../src/lib/groups';
import { searchWord, examplesFor } from '../../../src/lib/krdict';
import { growth, markGrowthShown, rememberedCount } from '../../../src/lib/growth';
import { today, homeworkPart, startHomeworkHref, startWarmupHref, skipMock, skipQuizMisses, skipWarmup } from '../../../src/lib/today';
import { buildQuestions, buildRetest, finishMockTest, guessReason, recordMockAnswer, retestPlan, saveFixes, startMockTest } from '../../../src/lib/mock-test';
import { trickySnapshot } from '../../../src/lib/tricky';
import { examStatus, forgetExamStatus, windowExam } from '../../../src/lib/exam-status';
import { projection, restoreBoost, startBoost, stopBoost, tonightGain, setPretendShort } from '../../../src/lib/exam-projection';
import { addExam, updateExam, suggestExam, suggestQuiz, dayStart, getExam as getExamById } from '../../../src/lib/exams';
import { saveMisses } from '../../../src/lib/quiz-misses';
import { markStreakDay, streak } from '../../../src/lib/streak';
import { AHEAD_MIN, aheadIds, earlyLeft } from '../../../src/lib/early';
import { addEvent, welcomeBack } from '../../../src/lib/events';
import { answerAfterEnd } from '../../../src/lib/course-state';
import { markTrophySeen, saveExamScore, trophyFor, trophyToShow } from '../../../src/lib/trophy';
import { getCompanionChosen, setCompanion, setCompanionChosen, setNewPerDay, setReviewsPerDay, RELEARN_WINDOW_MS } from '../../../src/lib/settings';
import { variantsFor, dictionaryWordFor, holdAudio } from '../../../src/lib/server-audio';
import { pickVariant } from '../../../src/lib/voice-picker';
import { addReport, heardVoices, hiddenVoices, lastHeardGender, recordHeard } from '../../../src/lib/db';
import { applyRating, buildSession, cardFor, logAnswer, previewIntervals, stillLearning } from '../../../src/lib/scheduler';
import { answer, getSession, markHomeworkDone, pileName, saveSession, startSession, tonight, unitWords } from '../../../src/lib/homework';
import { catchupOverLimit, startCatchupHref } from '../../../src/lib/catchup';
import { ACTIVITY_SEC, noteAnswer } from '../../../src/lib/tricky';
import { finishActivity, saveReason, shouldAsk, trickyRoomSec } from '../../../src/lib/third-miss';
import { todaysWaves } from '../../../src/lib/budget';
import { buildWaves, newWordsSession, wavesToday } from '../../../src/lib/waves';
import { blockSpentSec, closeBlock, markShortNight, SHORT_MIN } from '../../../src/lib/night';
// Blocks closed at their limit (review screen), for the night log (Batch 2)
export const blockClosures = [];
import { reviewSecondsPerCard } from '../../../src/lib/timing';
import { isKept } from '../../../src/data/words';
import { noteGain, thisWeek } from '../../../src/lib/daily-goal';
import { chooseMakeup, homeMakeupLine, makeupLeft, settleMakeups } from '../../../src/lib/makeup';
import { activePlans, extraLeft, extraTonight, fewestMinutes, planKit, planWith, weakDone, allDone } from '../../../src/lib/extra-plan';
import { ALL_CHOICES, MAX_BOOST_MIN, getBoost, getDone } from '../../../src/lib/exam-boost';
import { cramWords, CRAM_COMES_BACK, settleCrams } from '../../../src/lib/cram';
import { db } from '../../../src/lib/db';
import { studyDay } from '../../../src/lib/day';
import { countToday } from '../../../src/lib/db';
import { startOfToday } from '../../../src/lib/scheduler';

export { pushQueue, backupState };
export const reviewsCountedToday = () => countToday(startOfToday()).reviewCount; // what the review limit sees

// ---------- App launch: src/app/_layout.tsx (first useEffect) ----------
export function launch() {
  void recoverInterruptedRestore().finally(startSync);
  startHanjaPrefetch();
  startMasteryPrep();
  // audioModeReady() (expo-audio playback mode) is skipped: no audio in the simulator
  startDevCheck();
}

// ---------- "Choose what grows": src/app/choose-companion.tsx (Home opens it once) ----------
export function chooseCompanion(pick) {
  setCompanion(pick);
  setCompanionChosen();
}

// ---------- Settings → New words a day stepper: src/app/settings.tsx ----------
export function setNewWordsADay(n) {
  setNewPerDay(n);
}
// ---------- Settings → Limit reviews switch on, then the stepper / typed number: settings.tsx changeReviewLimit() ----------
export function setReviewLimit(n) {
  setReviewsPerDay(n);
}

// ---------- + → New group: src/app/add/[kind].tsx (GroupSheet save) ----------
export function newGroup(name, level) {
  const g = addUserGroup(name);
  setCourseSetting(g.id, 'courseLevel', level);
  return g.id;
}
// ---------- Course settings → TARGET GRADE chips: src/app/course-settings.tsx (study schedule Batch 6) ----------
export function setGoalGrade(groupId, grade) {
  setCourseSetting(groupId, 'goalGrade', grade);
}
// ---------- Course settings → MOCK TESTS FOR → Midterm & final switch: src/app/course-settings.tsx (--no-mock) ----------
export function setMockTests(groupId, on) {
  setCourseSetting(groupId, 'mockBig', on);
  setCourseSetting(groupId, 'mockQuizzes', false);
}
// ---------- Course settings → Vocab time stepper: src/app/course-settings.tsx (--adjust) ----------
export function setVocabTime(groupId, minutes) {
  setCourseSetting(groupId, 'vocabBudget', minutes);
}
// ---------- Home's target question → Yes: src/components/home/goal-question.tsx ----------
export function goalYes(q) {
  startBoost(q.exam, q.minutes);
  forgetExamStatus();
}

// ---------- + New unit: src/app/add-words.tsx newUnitHere() ----------
export function newUnit(groupId, name) {
  return addUnit(groupId, name).id;
}

// ---------- Add words, "One word": src/app/add-words.tsx lookUp() → choose() → add() ----------
// Group and unit chosen, set = "today" (setIdForAdd undefined → today's set).
// "<word> is already in <group>" (components/already-in.tsx): the bot taps Move it here, so the class word
// joins this unit with its progress. Returns { word, moved: <group name> }.
export async function addOneWord(groupId, unitId, built, setId) {
  const q = built.word.trim();
  const ex = existingWord(q);
  if (ex) {
    // "Already in …" (components/already-in.tsx, Dec 17): already in this unit = nothing to do; else the main
    // choice "Add to <unit> too" (one word, two units); Move it here only when it can't be linked (a starter word)
    const check = linkCheck(ex.word.id, { groupId, unitId });
    if (check === 'here') return { word: ex.word, here: true };
    if (check === 'yes') {
      linkWord(ex.word.id, groupId, unitId, setId);
      return { word: ex.word, linked: ex.where };
    }
    const m = moveWordHere(ex.word, groupId, unitId, setId);
    const w = getGroups().find((g) => g.id === groupId)?.words.find((x) => x.id === m.id);
    return { word: w ?? { ...ex.word, id: m.id }, moved: ex.groupName };
  }
  const found = await searchWord(q);
  let meaning = '';
  let sentenceKo = '';
  let level;
  if (found[0]) {
    meaning = found[0].en;
    level = found[0].level || undefined;
    const examples = await examplesFor(found[0]);
    sentenceKo = examples[0] ?? '';
  }
  const sentenceEn = built.example_en ?? ''; // the learner types the sentence's translation
  if (!q || !meaning.trim() || !sentenceKo.trim()) return { skipped: `${q}: no meaning or sentence` };
  const track = getCourseSettings(groupId).defaultTrack;
  const w = addUserWord(groupId, { word: q, meaning, sentenceKo, sentenceEn, level, track }, unitId, setId);
  return { word: w };
}

// ---------- A homework set for a later day (the next class's list, given out early) ----------
// The app makes these for a textbook course (textbook.ts addSetAhead: a set dated on its own class day). The
// simulator's courses aren't textbook courses, so a Free play bot gets the next class's list the same way.
export function newSetFor(unitId, at) {
  return addSet(unitId, undefined, at).id;
}

// ---------- Free play: src/app/free-play.tsx (docs/plans/free-play.md Parts 1–2) ----------
// The bot plays for `minutes`: each card from nextItem(), answered from its hidden memory, the clock moving on by
// the card's time; a round of 10 ends with finishRound() (the finish moment's line), then Another round.
// mem = the bot's memory (makeMemory); spelling = Danny's chance to spell what he heard (Type cards).
export async function freePlay(minutes, mem, { secPerCard, spelling = 1, rng = Math.random } = {}) {
  const end = Date.now() + minutes * 60_000;
  let r = loadRound();
  let lastAt = Date.now();
  const out = { cards: 0, right: 0, rounds: [], kinds: {}, ahead: 0 };
  while (Date.now() < end) {
    const n = nextItem(r);
    r = n.round;
    saveRound(r);
    const it = n.item;
    if (!it) break;
    let right;
    let ids = [it.word.id];
    let stronger = [];
    let sec = secPerCard;
    if (it.kind === 'ahead') {
      const { choice } = mem.rate(it.word.id);
      answerAhead(it, choice, null, lastAt);
      right = choice === 'okay' || choice === 'easy';
      sec = secPerCard * 1.5; // listen, Show, read, rate
      out.ahead++;
    } else if (it.kind === 'mixup') {
      ids = [it.word.id, it.other.id];
      right = ids.map((id) => mem.see(id).remembered).every(Boolean);
      stronger = answerMixup(ids, right);
      sec = 60; // side by side + 5 rounds (ACTIVITY_SEC.mixup)
    } else {
      right = mem.see(it.word.id).remembered;
      if (it.kind === 'type' && right && rng() > spelling) right = false; // heard it, spelled it wrong
      if (answerPick(it.word, right, null)) stronger = [it.word.id];
      sec = it.kind === 'type' ? secPerCard * 1.6 : it.kind === 'speech' ? secPerCard * 1.3 : secPerCard;
    }
    await advance(Math.round(sec * 1000));
    r = afterCard(r, right, ids, Date.now() - lastAt);
    if (stronger.length) r = { ...r, stronger: [...new Set([...r.stronger, ...stronger])] };
    lastAt = Date.now();
    saveRound(r);
    out.cards++;
    if (right) out.right++;
    out.kinds[it.kind] = (out.kinds[it.kind] ?? 0) + 1;
    if (r.done >= ROUND) {
      out.rounds.push(finishRound(r));
      r = { ...loadRound(), block: r.block, recent: r.recent }; // Another round
    }
  }
  return out;
}

// ---------- Add words, "Paste a list": src/components/paste-list.tsx (look up each row → addAll) ----------
// Rows already in a group show "Already in <group>": the bot taps Move it here on each.
export async function pasteList(groupId, unitId, builtWords) {
  const track = getCourseSettings(groupId).defaultTrack;
  const rows = [];
  const refused = [];
  const moved = [];
  for (const b of builtWords) {
    const ex = existingWord(b.word);
    if (ex) {
      // Same choices as one word (Add to … too first)
      const check = linkCheck(ex.word.id, { groupId, unitId });
      if (check === 'here') continue;
      if (check === 'yes') {
        linkWord(ex.word.id, groupId, unitId);
        moved.push({ word: b.word, where: ex.where, id: ex.word.id, linked: true });
        continue;
      }
      const m = moveWordHere(ex.word, groupId, unitId, undefined);
      moved.push({ word: b.word, where: ex.groupName, id: m.id });
      continue;
    }
    const senses = await searchWord(b.word);
    const s = senses[0];
    if (!s) continue;
    const examples = await examplesFor(s);
    if (!examples.length) continue;
    rows.push({ word: b.word, meaning: s.en, sentenceKo: examples[0], level: s.level || undefined, track });
  }
  // addAll(): one addUserWord per ticked row. The clock stays frozen for the whole loop: newId() (lib/new-id.ts)
  // must give every word its own id even when they're all made in the same millisecond.
  const words = rows.map((r) =>
    addUserWord(groupId, { word: r.word, meaning: r.meaning.trim(), sentenceKo: r.sentenceKo.trim(), sentenceEn: '', level: r.level, track: r.track }, unitId, undefined),
  );
  return { words, refused, moved };
}

// ---------- + → Add quiz: src/app/add/[kind].tsx QuizSheet (the bot edits name, date, time and units) ----------
// time = minutes after midnight (the "Has a time" row, components/exam-time.tsx), or null
export function addQuiz(groupId, { name, date, time = null, unitIds }) {
  const draft = { ...suggestQuiz(groupId), name, date: dayStart(date), time, unitIds, books: [] };
  return addExam(groupId, { ...draft, name: draft.name.trim() || suggestQuiz(groupId).name });
}
// ---------- Course ⋯ → Add exam: src/app/exam.tsx (new midterm / final / other) ----------
export function addBigExam(groupId, kind, { name, date, time = null, unitIds }) {
  const draft = { ...suggestExam(groupId, kind), name, date: dayStart(date), time, unitIds, books: [] };
  if (!draft.name.trim()) return null;
  return addExam(groupId, draft);
}

// ---------- Course → exam flag → Edit exam: src/app/exam.tsx save() with a new date (study schedule Batch 3) ----------
export function moveExam(examId, date) {
  const e = getExamById(examId);
  if (!e) return false;
  updateExam(examId, { name: e.name, kind: e.kind, date: dayStart(date), time: e.time, unitIds: e.unitIds, books: e.books });
  return true;
}

// ---------- Mark missed words: src/app/quiz-misses.tsx save() ----------
export function markMisses(examId, ids) {
  const { added } = saveMisses(examId, ids);
  void pushQueue();
  // Check 21 (Batch 6): no missed word stays "I know it"
  const track = new Map(allWords().map((w) => [w.id, w.track]));
  return { added, knownLeft: ids.filter((id) => track.get(id) === 'known').length };
}

// ---------- Exam details → Plan extra study → "Add N min a night": src/app/exam-plan.tsx save() ----------
// minutes: the planner's slider set to this many (else the fewest that reach the goal)
export function boostIfOffered(e, minutes) {
  const p = projection(e);
  if (p?.boost && !p.boost.on && p.short) {
    const m = minutes ?? p.boost.minutes;
    startBoost(e, m);
    forgetExamStatus();
    return m;
  }
  return 0;
}

// ---------- Settings → Developer tools → "Pretend exams are a little short" (src/app/dev-tools.tsx) ----------
// The simulator is a release build (__DEV__ false), so it signs in as the developer account the way the app's
// dev flag works (localStorage dev.account), then flips the switch
export function pretendShort(on) {
  localStorage.setItem('dev.account', on ? '1' : '0');
  setPretendShort(on);
}

// ---------- Progress opens: src/app/progress.tsx load() (THIS WEEK) ----------
export function progressScreen() {
  noteGain(true);
  return thisWeek();
}

// ---------- Home's make-up line (study schedule Batch 5): src/components/home/makeup-card.tsx MakeupLine ----------
// A lone missed day is spread over 3 nights by itself (settleMakeups → autoSpread); tap = Make it up now
export function makeUpNow(m) {
  chooseMakeup(m.day, 'now');
  return { pathname: '/review', group: 'all', mode: 'makeup', day: String(m.day) };
}

// ---------- Exam details → Cram → "How long?" → Start: src/app/cram.tsx ----------
export function cramStart(examId, minutes) {
  return { pathname: '/review', mode: 'cram', exam: examId, min: String(minutes) };
}

// ---------- --ava-plan: the planner as it opens (exam-plan.tsx: everything ticked, the slider where it starts) → Add ----------
// Returns what its bars promised, word by word
export function planExtra(e, t) {
  const kit = planKit(e, new Set(t.reviewIds));
  if (!kit) return null;
  const weak = planWith(kit, ALL_CHOICES, 0).weakTotal > 0;
  const minutes = Math.min(MAX_BOOST_MIN, fewestMinutes(kit, ALL_CHOICES, weak ? weakDone : allDone) ?? MAX_BOOST_MIN) || 5;
  const r = planWith(kit, ALL_CHOICES, minutes);
  const seen = new Map([...kit.weak, ...kit.past].map((x) => [x.id, x.seen]));
  for (const id of r.picks.flat()) seen.set(id, seen.get(id) + 1);
  const promise = {
    minutes, times: kit.times, nights: kit.nights.length, weakTotal: r.weakTotal, pastTotal: r.pastTotal,
    weak: kit.weak.filter((x) => seen.get(x.id) >= kit.times).map((x) => x.id),
    past: kit.past.filter((x) => seen.get(x.id) >= 1).map((x) => x.id),
    bars: [r.weakCovered, r.pastCovered], since: Date.now(),
  };
  startBoost(e, minutes, ALL_CHOICES);
  forgetExamStatus();
  return promise;
}
// Undo (Part 4), tried on tonight's real plan: Change → Undo and Turn off → Undo bring back the minutes, the choices
// and tonight's words; words done tonight count toward changed minutes; no answer, card or tricky row changes.
// Leaves everything as it was. Returns the problems found.
export function tryUndo(e, t) {
  const reviews = new Set(t.reviewIds);
  const saved = JSON.stringify(getBoost(e.id));
  const left = JSON.stringify(extraLeft(e.id));
  const rows = () => JSON.stringify([db.getFirstSync('SELECT COUNT(*) AS n, MAX(id) AS m FROM review_log'), db.getAllSync('SELECT * FROM cards ORDER BY word_id'), db.getAllSync('SELECT * FROM tricky_words ORDER BY word_id')]);
  const study = rows();
  const b = getBoost(e.id);
  const done = (b.ids ?? []).filter((id) => !extraLeft(e.id).includes(id));
  const out = [];
  const same = (what) => {
    if (JSON.stringify(getBoost(e.id)) !== saved) out.push(`${what}: the plan isn't what it was`);
    extraTonight(reviews);
    if (JSON.stringify(extraLeft(e.id)) !== left) out.push(`${what}: tonight's words aren't what they were`);
    if (rows() !== study) out.push(`${what}: answers, cards or tricky words changed`);
  };
  const counts = (what, minutes) => {
    extraTonight(reviews);
    const ids = getBoost(e.id)?.ids ?? [];
    const cap = Math.max(1, Math.floor((minutes * 60) / reviewSecondsPerCard()));
    if (!done.every((id) => ids.includes(id))) out.push(`${what}: words done tonight don't count`);
    if (ids.length > Math.max(cap, done.length)) out.push(`${what}: ${ids.length} words, room for ${cap}`);
  };
  for (const [m, choice] of [[Math.min(MAX_BOOST_MIN, b.minutes + 7), ALL_CHOICES], [1, { weak: true, past: false, units: null }]]) {
    const before = startBoost(e, m, choice);
    counts(`Change to ${m} min`, m);
    restoreBoost(e, before);
    same(`Undo of Change to ${m} min`);
  }
  const before = stopBoost(e);
  if (extraTonight(reviews).some((x) => x.exam.id === e.id)) out.push('Turn off: tonight still has extra words');
  if (done.length && getDone(e.id, studyDay()).length < done.length) out.push('Turn off forgot what was done tonight');
  const none = startBoost(e, b.minutes, ALL_CHOICES); // added again the same night
  counts('Turn off, then Add', b.minutes);
  restoreBoost(e, none);
  if (getBoost(e.id)) out.push('Undo of Add: the plan is still on');
  restoreBoost(e, before);
  same('Undo of Turn off');
  return { done: done.length, left: JSON.parse(left).length, problems: out };
}

// Check 11: tonight's extra words (extra-plan.ts), at the night's first look: never more than the minutes hold, and
// never a word tonight's reviews ask too
export function boostNight(t) {
  const reviews = new Set(t.reviewIds);
  return activePlans().filter(({ b }) => b.day === studyDay()).map(({ exam, b }) => ({
    exam: exam.name, minutes: b.minutes, want: Math.max(1, Math.floor((b.minutes * 60) / reviewSecondsPerCard())), got: b.ids.length,
    twice: b.ids.filter((id) => reviews.has(id)).length,
  }));
}

// ---------- Settings → report a problem (the app's own reports): lib/db.ts addReport ----------
export function fileReport(detail) {
  addReport({ kind: 'other', detail });
}

// ---------- Away days: group page ⋯ → Add exam or event → Away (src/app/event.tsx save()) ----------
// from / to = local midnights of the first and last day
export function addAwayEvent(groupId, { name, from, to }) {
  return addEvent(groupId, { kind: 'away', name, date: from, endDate: to });
}
// Batch 8: the course page's Add exam or event → School break (event.tsx kind=break)
export function addBreakEvent(groupId, { name, from, to }) {
  return addEvent(groupId, { kind: 'break', name, date: from, endDate: to });
}
// Batch 8: Home's course-end card (components/home/course-end-card.tsx): light review or stop
export function answerCourseEnd(groupId, answer) {
  answerAfterEnd(groupId, answer);
}

// ---------- Home appears: src/app/(tabs)/index.tsx refresh() + useFocusEffect ----------
// needsCompanion: Home would open "Choose what grows" now.
export function homeFocus({ first = false } = {}) {
  const filled = settleMakeups(); // refresh(): a finished make-up fills its day in, before the streak is read
  settleCrams(); // Home focus: words crammed for an exam that's over come back within 3 days
  const g = growth();
  if (g.next) markGrowthShown(g.next); // a new stage or step plays its moment on Home (growth-moment.tsx)
  const t0 = performance.now(); // real time (the fake clock leaves performance alone): how long today() takes
  const t = today();
  const todayMs = performance.now() - t0;
  const ex = examStatus();
  const st = streak(); // after today(), which marks a finished day
  const welcome = welcomeBack(); // Home's "Welcome back" greeting (the first day after away days)
  void prefetchHanja();
  void prepareMasteryClips();
  const makeup = homeMakeupLine(); // "Tuesday is spread over 3 nights · +4 min" (Batch 5)
  if (first) noteGain(); // after the screen appears (setTimeout in the app); the bots only on a session's first look
  const needsCompanion = !getCompanionChosen();
  const trophy = needsCompanion ? null : trophyToShow(); // Home opens /trophy (the bot goes through trophyScreen)
  return { t, g, ex, st, welcome, needsCompanion, trophy, todayMs, makeup, filled };
}

// ---------- The trophy moment: src/app/trophy.tsx (marked seen as it opens; "How did it go?" first) ----------
// score = the real score typed in (0–100), or null = Skip. Returns the trophy as it then shows.
export function trophyScreen(examId, score) {
  markTrophySeen(examId);
  if (score != null) saveExamScore(examId, score);
  const e = getExamById(examId);
  return e ? trophyFor(e) : null;
}

// ---------- Home's main button: src/app/(tabs)/index.tsx go() / skip() ----------
// Check 19 (study schedule Batch 4): every homework session the bot starts holds every word of its set
export const homeworkStarts = []; // { date, set, setWords, sessionWords }
function noteHomeworkStart(hw, session) {
  if (!hw || hw.sessionId || !session) return;
  const s = getSession(session);
  homeworkStarts.push({ at: Date.now(), set: hw.unitId, title: hw.title, setWords: unitWords(hw.groupId, hw.unitId).length, sessionWords: s ? new Set(s.state.words).size : 0 });
}
// short = Home's "Only 5 minutes" link (Batch 5): the same session with &short=1
export function go(next, short = false) {
  const p = goTo(next);
  return p && short ? { ...p, short: '1' } : p;
}
function goTo(next) {
  if (next.kind === 'done') return null;
  if (next.kind === 'homework') {
    const hw = tonight();
    const p = paramsOf(startHomeworkHref());
    noteHomeworkStart(hw, p?.session);
    return p;
  }
  if (next.kind === 'catchup') return paramsOf(startCatchupHref()); // Home's Catch-up block (Batch 4)
  if (next.kind === 'warmup') return paramsOf(startWarmupHref(next.examId));
  if (next.kind === 'quiz') return paramsOf(next.href); // /quiz-misses: see markMisses
  return paramsOf(next.href);
}
export function skip(next) {
  if (next.kind === 'quiz') skipQuizMisses(next.examId);
  if (next.kind === 'warmup') skipWarmup(next.examId);
  skipMock(next); // Not tonight on the mock test / retest
}
// Tonight's homework started directly (as from its set's page), whatever Home suggests
export function homeworkDirect() {
  const hw = tonight();
  if (!hw) return null;
  const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
  noteHomeworkStart(hw, session);
  return { pathname: '/review', mode: 'homework', group: hw.groupId, unit: hw.unitId, session };
}
// Home's "Or: Tricky · 3 cards" line under the homework button: tonight's waves, homework left for later
export const orWaves = () => ({ pathname: '/review', group: 'all' });

export function paramsOf(href) {
  if (!href) return null;
  if (typeof href === 'string') {
    const u = new URL(href, 'sim://app');
    return { pathname: u.pathname, ...Object.fromEntries(u.searchParams) };
  }
  return { pathname: href.pathname, ...(href.params ?? {}) };
}

// ---------- Tonight's mock test or retest: src/app/mock-test.tsx (Start, each answer, then the results' fixes) ----------
// The bot answers from memory like a card: Repeat = wrong ("I don't know"), Hard = right but slower than 20 s. In the
// retest's timed round a slow answer runs out of time (a miss).
export async function mockTest(next, decide) {
  const e = getExamById(next.examId);
  if (!e) return null;
  const retest = next.test === 'retest';
  const minutes = Number(paramsOf(next.href)?.min) || 10;
  const plan = retest ? retestPlan(e) : null;
  const questions = plan ? buildRetest(e, plan) : buildQuestions(e, minutes);
  if (!questions.length) return null;
  const before = projection(e, undefined, true)?.score ?? null;
  const startedAt = Date.now();
  const endAt = startedAt + minutes * 60_000;
  const testId = startMockTest(e.id, minutes, before, retest ? 'retest' : 'first');
  const answered = [];
  for (const q of questions) {
    const { choice } = decide(q.word, { mode: 'mock', wave: null, isNew: false });
    const ms = choice === 'hard' ? 24_000 : choice === 'easy' ? 4_000 : choice === 'okay' ? 7_000 : 9_000;
    const timedOut = !!q.timed && ms > 20_000;
    await advance(timedOut ? 20_000 : ms);
    const right = choice !== 'repeat' && !timedOut;
    recordMockAnswer(testId, e.id, q, right, timedOut ? 20_000 : ms, right ? (q.kind === 'listen' ? q.word.meaning : q.word.word) : '', null);
    const timeUp = Date.now() >= endAt;
    answered.push({ q, right, answer: right ? q.word.meaning : '', ms, timeUp: timeUp || timedOut });
    if (timeUp) break; // the clock ran out: the question on screen was the last
  }
  const after = projection(e, undefined, true)?.score ?? null;
  finishMockTest(testId, after);
  const missed = answered.filter((a) => !a.right);
  const snap = new Map(missed.map((a) => [a.q.word.id, trickySnapshot(a.q.word.id)]));
  const entries = missed.map((a) => {
    const g = guessReason(a, startedAt);
    return { wordId: a.q.word.id, reason: g.reason, guess: g.reason, other: g.other };
  });
  saveFixes(testId, e, entries, snap);
  return {
    retest, asked: answered.length, correct: answered.length - missed.length, before, after,
    reasons: entries.reduce((m, x) => ({ ...m, [x.reason]: (m[x.reason] ?? 0) + 1 }), {}),
    answers: answered.map((a) => ({ id: a.q.word.id, choice: a.right ? (a.ms > 20_000 ? 'hard' : 'okay') : 'repeat' })),
  };
}

// review.tsx lettersOff(): how many letters (syllables) apart a typed guess is (copied: it isn't exported)
function lettersOff(a, b) {
  const x = [...a.trim()];
  const y = [...b.trim()];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
}

// ---------- The review screen: src/app/review.tsx ----------
// decide(card, info) → { choice, guess? }   ('repeat' | 'hard' | 'okay' | 'easy'; guess = typed answer)
// opts: { deadline (ms: the bot closes the screen then), secPerCard, takeBonus(): bool at the last wave's moment }
// Returns { answers, moments, closed }: closed = left before the end.
export async function review(p, decide, opts = {}) {
  if (p.pathname !== '/review') throw new Error(`Opening ${p.pathname} isn't simulated yet`);
  const { mode, group: groupId, unit: unitId, extraNew, session: sessionId, exam: examId, ids: idsParam, start: startAt, catchup, day: dayParam, min: minParam, ahead, short: shortParam } = p;
  const secPerCard = opts.secPerCard ?? 8;
  const practice = mode === 'practice';
  const homework = mode === 'homework';
  const examMode = mode === 'exam';
  const prepMode = mode === 'prep';
  const newMode = mode === 'new';
  const makeupMode = mode === 'makeup';
  const cramMode = mode === 'cram';
  const earlyMode = mode === 'early';
  const extraMode = mode === 'extra'; // the planner's extra words (review.tsx mode=extra)
  const extraIds = extraMode ? extraLeft(examId) : [];
  const short = shortParam === '1';
  const shortEnd = Date.now() + SHORT_MIN * 60_000;
  let shortEnded = false;
  const early = earlyMode ? earlyLeft() : { ids: [], minutesLeft: 0 };
  const earlyEnd = Date.now() + early.minutesLeft * 60_000;
  if (prepMode) throw new Error('review mode=prep: Home never offers it (exam prep is inside wave 3), so it isn\'t simulated');
  if (mode && !['practice', 'homework', 'exam', 'new', 'makeup', 'cram', 'early', 'extra'].includes(mode)) throw new Error(`review mode=${mode} isn't simulated yet`);
  const cramExam = cramMode && examId ? getExamById(examId) : null;
  const cramEnd = Date.now() + Math.max(1, Number(minParam ?? 20)) * 60_000;
  const logMode = cramMode ? 'cram' : makeupMode ? 'makeup' : earlyMode ? 'early' : extraMode ? 'prep' : 'review';
  const pile = homework || examMode;
  let hw = pile && sessionId ? getSession(sessionId) : null;
  const hwSettings = examMode ? examSessionSettings(groupId ?? '') : getCourseSettings(groupId ?? '');
  let lastAnswerAt = Date.now(); // useEffect on open

  const groups = getGroups();
  const wholeGroup =
    groupId && groupId !== 'all'
      ? (groups.find((g) => g.id === groupId) ?? groups[0])
      : { id: 'all', name: 'All groups', words: allWords() };
  if (unitId && unitId !== 'none') pileName(wholeGroup.id, unitId);
  const makeupIds = new Set(makeupMode && dayParam ? makeupLeft(Number(dayParam)) : []);
  const group = makeupMode
    ? { id: 'all', words: wholeGroup.words.filter((w) => makeupIds.has(w.id)) }
    : earlyMode
    ? { id: 'all', words: wholeGroup.words.filter((w) => early.ids.includes(w.id)) }
    : extraMode
    ? { id: 'all', words: wholeGroup.words.filter((w) => extraIds.includes(w.id)) }
    : cramMode
    ? { id: cramExam?.groupId ?? 'all', words: cramExam ? cramWords(cramExam) : [] }
    : unitId
    ? { id: wholeGroup.id, words: wholeGroup.words.filter((w) => (unitId === 'none' ? !w.unitId : w.unitId === unitId || w.setId === unitId)) }
    : wholeGroup;
  const words = group.words;

  // Today's review in waves
  const wavesMode = !practice && !pile && !prepMode && !newMode && !makeupMode && !cramMode && !earlyMode && !extraMode;
  const noSave = practice;
  const catchUp = catchup === '1';
  let waves = null;
  if (wavesMode) {
    const w = group.id === 'all' && !unitId ? todaysWaves(words) : { ...buildWaves(words), budget: null };
    // Exam words past the review limit come first (review.tsx wavesFor, bot findings Batch 3)
    let bonus = [...w.bonus.slice(0, w.examExtra), ...w.leftover, ...w.bonus.slice(w.examExtra)];
    if (catchUp && w.budget) bonus = bonus.slice(0, Math.max(1, Math.floor((w.budget.catchUpMin * 60) / Math.max(1, w.budget.secPerCard))));
    // Get ahead (Batch 5): then the words due in the next 2 days, up to 5 minutes
    if (ahead === '1' && w.budget) {
      const cap = Math.max(1, Math.floor((AHEAD_MIN * 60) / Math.max(1, w.budget.secPerCard)));
      if (bonus.length < cap) {
        const have = new Set([...bonus, ...w.required].map((c) => c.word.id));
        const byId = new Map(words.map((x) => [x.id, x]));
        for (const id of aheadIds()) {
          const word = byId.get(id);
          if (word && !have.has(id)) bonus.push({ word, wave: 4, recall: 0 });
          if (bonus.length >= cap) break;
        }
      }
      bonus = bonus.slice(0, cap);
    }
    waves = { required: w.required, bonus, budget: w.budget, limits: w.limits ?? null, exam: new Set(w.bonus.slice(0, w.examExtra).map((c) => c.word.id)), activities: w.activities };
  } else if (practice && idsParam) {
    // Going over today's reviews again: the same waves as today, nothing saved
    const ids = idsParam.split(',');
    const waveToday = wavesToday(ids);
    if (waveToday.size) {
      const byId = new Map(words.map((w) => [w.id, w]));
      const required = ids.map((id) => byId.get(id)).filter(Boolean).map((word) => ({ word, wave: waveToday.get(word.id) ?? 3, recall: 0 }));
      required.sort((a, b) => a.wave - b.wave);
      waves = { required, bonus: [], budget: null, exam: new Set() };
    }
  }
  const waveOf = new Map(waves ? [...waves.required, ...waves.bonus].map((w) => [w.word.id, w.wave]) : []);
  let phase = waves && startAt === 'bonus' ? 'bonus' : 'required';
  const firstChoice = new Map();
  let rememberedAt = wavesMode ? rememberedCount() : 0;
  // The third miss (study schedule Batch 7): activities in place of their card in wave 1
  const activities = new Map(wavesMode && !noSave ? (waves?.activities ?? []) : []);
  // A bot has no real reason: one fixed per word and night (the same in paired runs), Not sure now and then
  const REASONS = ['hear', 'meaning', 'mixup', 'slow', 'unsure'];
  const reasonFor = (id) => {
    let h = studyDay();
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 1_000_003;
    return REASONS[h % REASONS.length];
  };

  let queue;
  let heldBack = [];
  if (pile) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w]));
    queue = (hw?.state.queue ?? []).map((id) => byId.get(id)).filter(Boolean);
    // --split-homework: only the pile's first `part` words tonight; the rest stay in the saved pile
    if (opts.part && homework) { heldBack = queue.slice(opts.part).map((w) => w.id); queue = queue.slice(0, opts.part); }
  } else if (waves) queue =(startAt === 'bonus' ? waves.bonus : waves.required).map((w) => w.word);
  else if (makeupMode) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w]));
    queue = [...makeupIds].map((id) => byId.get(id)).filter(Boolean);
  } else if (earlyMode) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w]));
    queue = early.ids.map((id) => byId.get(id)).filter(Boolean);
  } else if (extraMode) {
    const byId = new Map(wholeGroup.words.map((w) => [w.id, w]));
    queue = extraIds.map((id) => byId.get(id)).filter(Boolean);
  } else if (cramMode) queue = group.words;
  else if (newMode) queue = newWordsSession(words, Number(extraNew ?? 0));
  else if (practice && idsParam) {
    const byId = new Map(words.map((w) => [w.id, w]));
    queue = idsParam.split(',').map((id) => byId.get(id)).filter(Boolean);
  } else queue = practice ? words : buildSession(words, Number(extraNew ?? 0));

  // Session start: hold and fetch its recordings (fakes: nothing to download)
  const release = holdAudio(queue.map((w) => w.id));
  void fetchAudioFor(queue.map((w) => w.id));

  // review.tsx waveMoment(): what the end-of-wave moment works out (and the once-a-night exam gain)
  const moments = [];
  let examYes = false;
  function waveMoment(wave, nextQueue) {
    if (waves?.budget?.secPerCard == null) reviewSecondsPerCard();
    homeworkPart();
    const rescued = practice ? 0 : [...firstChoice].filter(([id, ch]) => waveOf.get(id) === wave && (ch === 'okay' || ch === 'easy')).length;
    const now = practice ? 0 : rememberedCount();
    const gained = practice ? 0 : Math.max(0, now - rememberedAt);
    if (!practice) rememberedAt = now;
    const nextWave = nextQueue.length ? (waveOf.get(nextQueue[0].id) ?? null) : null;
    const last = wave !== 4 && nextWave === null;
    examStatus();
    growth();
    const exam = last && !practice ? tonightGain(windowExam()) : null;
    const m = { wave, last, rescued, gained, practice, exam };
    moments.push(m);
    return m;
  }

  const answers = [];
  let closed = false;
  let guard = 0;
  while (queue.length) {
    if (++guard > 5000) throw new Error('review: more than 5000 cards in one session');
    if (opts.deadline && Date.now() >= opts.deadline) {
      closed = true; // time's up: the bot closes the screen (homework is saved after every card)
      break;
    }
    const card = queue[0];
    // review.tsx: a third-miss activity takes the card's place (it isn't rated) and its minutes count in Tricky. The
    // bot sees and hears the word in it: one showing for its memory, the same as one normal review (no bonus, no
    // penalty; it really gets 3–5). Nothing is saved for it but its time.
    if (activities.has(card.id)) {
      const reason = activities.get(card.id);
      const startedAt = Date.now();
      decide(card, { mode: 'activity', wave: 1, isNew: false });
      await advance(ACTIVITY_SEC[reason] * 1000);
      finishActivity(card.id, reason, startedAt, { sim: true });
      activities.delete(card.id);
      let nextQueue = queue.slice(1);
      if (wavesMode && phase === 'required' && !noSave && waves?.limits) {
        if (blockSpentSec()[1] >= waves.limits.limitMin.tricky * 60 && nextQueue.some((w) => waveOf.get(w.id) === 1)) {
          closeBlock(1);
          nextQueue = nextQueue.filter((w) => waveOf.get(w.id) !== 1);
          blockClosures.push({ wave: 1, at: Date.now() });
        }
      }
      queue = nextQueue;
      if (phase === 'required' && nextQueue.length > 0 && !nextQueue.some((w) => waveOf.get(w.id) === 1)) { waveMoment(1, nextQueue); continue; }
      if (nextQueue.length === 0) { waveMoment(1, []); break; }
      continue;
    }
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
    const { choice, guess } = decide(card, { mode: mode ?? 'review', wave, isNew: sched.isNew });
    const guessOff = guess?.trim() ? lettersOff(guess, card.word) : null;
    answers.push({ id: card.id, word: card.word, choice, mode: mode ?? 'review', wave, guessOff });
    // Going over the review limit by choice (check 4): the exam words offered past it
    if (!noSave && waves && phase === 'bonus' && waves.exam.has(card.id)) examYes = true;

    // rate(choice)
    if (hw) {
      if (!isKept(card)) {
        logAnswer(card.id, choice, v?.id ?? null, guessOff, examMode ? 'exam' : 'homework', examMode ? (examId ?? null) : null);
      } else if (examMode) {
        if (hwSettings.examChangesSchedule) applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, guessOff, 'exam', examId ?? null);
        else logAnswer(card.id, choice, v?.id ?? null, guessOff, 'exam', examId ?? null);
      } else if (sched.isNew || stillLearning(sched.card)) {
        applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, guessOff, 'homework');
      } else {
        logAnswer(card.id, choice, v?.id ?? null, guessOff, 'homework');
      }
      const now = Date.now();
      const answered = answer({ ...hw.state, queue: queue.map((w) => w.id) }, card.id, choice, hwSettings, now, lastAnswerAt);
      const { wordDone } = answered;
      // Catch-up (Batch 4) stops at its limit, as in review.tsx
      const state = hw.kind === 'catchup' && catchupOverLimit(answered.state.activeMs) ? { ...answered.state, queue: [] } : answered.state;
      lastAnswerAt = now;
      noteAnswer(card.id, choice, examMode ? 'exam' : 'homework', state.misses[card.id] ?? 0);
      if (wordDone && homework) markHomeworkDone(card.id);
      saveSession(hw.id, heldBack.length ? { ...state, queue: [...state.queue, ...heldBack] } : state);
      hw = { ...hw, state };
      const byId = new Map(queue.map((w) => [w.id, w]));
      queue = state.queue.map((id) => byId.get(id)).filter(Boolean);
      // The third miss (Batch 7): the question after the card (the activity waits for the Tricky block)
      if (!noSave && shouldAsk(card.id, state.queue)) {
        await advance(8000); // reading the question
        saveReason(card.id, reasonFor(card.id), trickyRoomSec());
      }
      // Only 5 minutes (Batch 5): time's up = stop; the homework stays open
      if (short && now >= shortEnd && queue.length) { shortEnded = true; break; }
      continue;
    }
    const [current, ...rest] = queue;
    let nextQueue = rest;
    const quickCheck = wave === 2;
    if (wavesMode && !firstChoice.has(card.id)) firstChoice.set(card.id, choice);
    if (!noSave) noteAnswer(card.id, quickCheck && choice === 'hard' ? 'repeat' : choice, 'review', 0, sched.isNew || stillLearning(sched.card));
    const comesBackSoon = noSave
      ? choice === 'repeat' && !quickCheck
      : applyRating(card.id, sched.card, sched.isNew, choice, v?.id ?? null, guessOff, logMode, cramMode || extraMode ? (examId ?? null) : null, wave !== null && phase === 'bonus' ? 4 : wave).due.getTime() - Date.now() <= RELEARN_WINDOW_MS && !quickCheck;
    if (cramMode) {
      // Cram: a miss comes back a few cards later until it's right; time up = that was the last card
      if (choice === 'repeat' || choice === 'hard') nextQueue = [...rest.slice(0, CRAM_COMES_BACK), current, ...rest.slice(CRAM_COMES_BACK)];
      if (Date.now() >= cramEnd) nextQueue = [];
    } else if (comesBackSoon) nextQueue = [...rest.slice(0, 2), current, ...rest.slice(2)];
    // Early words (Batch 5) stop at the block's limit tonight
    if (earlyMode && Date.now() >= earlyEnd) nextQueue = [];
    // Only 5 minutes (Batch 5): time's up = stop after this card
    if (short && Date.now() >= shortEnd && nextQueue.length) { shortEnded = true; break; }
    // review.tsx: a block closes once its time tonight reaches its limit (night.ts, study schedule Batch 2)
    if (wavesMode && phase === 'required' && wave !== null && wave < 4 && !noSave && waves?.limits) {
      const k = ['exam', 'tricky', 'check', 'fresh'][wave];
      if (blockSpentSec()[wave] >= waves.limits.limitMin[k] * 60 && nextQueue.some((w) => waveOf.get(w.id) === wave)) {
        closeBlock(wave);
        nextQueue = nextQueue.filter((w) => waveOf.get(w.id) !== wave);
        blockClosures.push({ wave, at: Date.now() });
      }
    }
    // review.tsx answerAsk (Batch 7): the question, then the activity joins tonight's Tricky wave if it's still ahead
    if (!noSave && shouldAsk(card.id, nextQueue.map((w) => w.id))) {
      await advance(8000); // reading the question
      const reason = reasonFor(card.id);
      const inWaves = wavesMode && !!waves?.limits;
      const tonight = saveReason(card.id, reason, trickyRoomSec(inWaves ? waves.limits.limitMin.tricky : undefined));
      if (tonight && inWaves && phase === 'required' && wave !== null && wave <= 1) {
        const rest = nextQueue.filter((w) => w.id !== card.id);
        const firstLater = rest.findIndex((w) => (waveOf.get(w.id) ?? 4) >= 1);
        const i = wave === 1 ? 0 : firstLater === -1 ? rest.length : firstLater;
        nextQueue = [...rest.slice(0, i), card, ...rest.slice(i)];
        waveOf.set(card.id, 1);
        activities.set(card.id, reason);
      }
    }
    queue = nextQueue;
    // Last card of a wave with another after it: "Wave n done ✓" → Next
    if (wave !== null && phase === 'required' && nextQueue.length > 0 && !nextQueue.some((w) => waveOf.get(w.id) === wave)) {
      waveMoment(wave, nextQueue);
      continue;
    }
    // The last required wave, or the bonus, just ended
    if ((wavesMode || practice) && nextQueue.length === 0 && (phase === 'bonus' || wave !== null)) {
      const m = waveMoment(phase === 'bonus' ? 4 : wave, []);
      // "Optional: easy words · N min" on the last wave's moment: startBonusWave()
      if (m.last && wavesMode && phase === 'required' && waves.bonus.length && opts.takeBonus?.()) {
        phase = 'bonus';
        queue = waves.bonus.map((w) => w.word);
        continue;
      }
      break;
    }
  }
  release();
  // The short-night screen (review.tsx): the night counts for the streak, the rest moves on
  if (shortEnded) { markShortNight(); markStreakDay(); }
  return { answers, moments, closed, examYes, shortEnded, hwLeft: shortEnded && hw ? new Set(hw.state.queue).size : 0 };
}
