import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { isKept, type Word } from '../data/words';
import { countToday, db, loadSavedCard, loadSavedCards, logReview, newToday, saveCard, wordsInOpenHomework, type LogMode } from './db';
import { studyDay, studyDayEnd, studyDayStart } from './day';
import { getNewPerDay, getReviewsPerDay, getTargetRecall } from './settings';
import { comebackCap } from './comeback';
import { t } from './i18n';

// FSRS: the same scheduling method Anki uses. One per Target recall value: Settings' value, or a course's
// stepped-up one after a bad grade (study schedule Batch 6, lib/course-plan.ts). Target recall only changes how
// far apart reviews are planned; recall itself (retrievability) doesn't depend on it.
const made = new Map<number, ReturnType<typeof fsrs>>();
function scheduler(wordId?: string) {
  const recall = (wordId && recallFor?.(wordId)) || getTargetRecall();
  let s = made.get(recall);
  if (!s) made.set(recall, (s = fsrs(generatorParameters({ enable_fuzz: true, request_retention: recall / 100 }))));
  return s;
}
// A word's course Target recall (null = Settings' value); registered by course-plan.ts at import
let recallFor: ((wordId: string) => number | null) | null = null;
export function setRecallFor(fn: (wordId: string) => number | null) {
  recallFor = fn;
}

export type Choice = 'repeat' | 'hard' | 'okay' | 'easy';
const GRADE: Record<Choice, Grade> = {
  repeat: Rating.Again,
  hard: Rating.Hard,
  okay: Rating.Good,
  easy: Rating.Easy,
};

function revive(json: string): Card {
  const c = JSON.parse(json);
  return { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined };
}

// The start of today's study day (4 AM rule, lib/day.ts): 4 AM, so last night's answers after midnight
// belong to last night. A time, not a day key: for keys (localStorage marks) use studyDay()
export function startOfToday(): number {
  return studyDayStart();
}

// The scheduler's state for a word (a fresh card if you've never seen it)
export function cardFor(wordId: string): { card: Card; isNew: boolean } {
  const saved = loadSavedCard(wordId);
  return saved ? { card: revive(saved.fsrs), isNew: false } : { card: createEmptyCard(new Date()), isNew: true };
}

export function formatInterval(ms: number): string {
  const m = Math.round(Math.max(0, ms) / 60000);
  if (m < 1) return t('<1m', '1분 미만');
  if (m < 60) return t(`${m}m`, `${m}분`);
  const h = Math.round(m / 60);
  if (h < 24) return t(`${h}h`, `${h}시간`);
  const d = Math.round(h / 24);
  if (d < 30) return t(`${d}d`, `${d}일`);
  const mo = Math.round(d / 30);
  if (mo < 12) return t(`${mo}mo`, `${mo}개월`);
  return t(`${(d / 365).toFixed(1)}y`, `${(d / 365).toFixed(1)}년`);
}

// What each button would do right now, e.g. { repeat: '1m', hard: '6m', okay: '10m', easy: '4d' }
export function previewIntervals(card: Card, wordId?: string): Record<Choice, string> {
  const now = new Date();
  const preview = scheduler(wordId).repeat(card, now);
  const out = {} as Record<Choice, string>;
  for (const choice of Object.keys(GRADE) as Choice[]) {
    out[choice] = formatInterval(preview[GRADE[choice]].card.due.getTime() - now.getTime());
  }
  return out;
}

// How long you'd remember the word after each button (FSRS stability, in days), for the memory bar on the
// written side. Only a preview: nothing is saved.
export function previewStability(card: Card, wordId?: string): Record<Choice, number> {
  const preview = scheduler(wordId).repeat(card, new Date());
  const out = {} as Record<Choice, number>;
  for (const choice of Object.keys(GRADE) as Choice[]) out[choice] = preview[GRADE[choice]].card.stability;
  return out;
}

// Answer listeners (Batch 6c, lib/week-points.ts): told about every rating that changes a card, with the
// card before (null = a new word) and after. Registered at import, so scheduler.ts imports nothing back.
export type AnswerEvent = { wordId: string; before: Card | null; after: Card; mode: LogMode; wave: number | null; isNew: boolean; at: number };
const answerListeners: ((e: AnswerEvent) => void)[] = [];
export function onAnswer(fn: (e: AnswerEvent) => void) {
  answerListeners.push(fn);
}

// Recall of a card at a moment (FSRS retrievability), for a card already in memory
export function recallAt(card: Card, at: number): number {
  try {
    return steadyScheduler().retrievability(card, new Date(at));
  } catch {
    return 0;
  }
}

// Save your rating and return the card's next state
export function applyRating(
  wordId: string,
  card: Card,
  isNew: boolean,
  choice: Choice,
  voiceId: string | null,
  guessOff: number | null,
  mode: LogMode = 'review',
  examId: string | null = null,
  wave: number | null = null,
): Card {
  const { card: next } = scheduler(wordId).next(card, new Date(), GRADE[choice]);
  saveCard(wordId, JSON.stringify(next), next.due.getTime());
  logReview(wordId, GRADE[choice], isNew, voiceId, guessOff, mode, examId, wave);
  const event: AnswerEvent = { wordId, before: isNew ? null : card, after: next, mode, wave, isNew, at: Date.now() };
  for (const fn of answerListeners) {
    try { fn(event); } catch { /* a listener never breaks an answer */ }
  }
  return next;
}

// Only notes the answer (for stats); the word's schedule doesn't change
export function logAnswer(
  wordId: string, choice: Choice, voiceId: string | null, guessOff: number | null, mode: LogMode, examId: string | null = null,
) {
  logReview(wordId, GRADE[choice], false, voiceId, guessOff, mode, examId);
}

// How likely you are to remember a saved card right now (0–1, from FSRS); overdue cards score lower
export function recallChance(fsrsJson: string, now: number): number {
  try {
    return scheduler().retrievability(revive(fsrsJson), new Date(now));
  } catch {
    return 0;
  }
}

// Past days of an exam chart (Dec 13): replays each word's logged answers through FSRS, with the rules the
// app used when they were given (homework moves a word only while it's still learning, mastery checks only a
// graduated word, exam review only if the course lets it, writing never), and returns for each moment in
// `ends` the average recall at `at` (the exam) with no more reviews = that evening's Earned so far.
// Never-answered words count 0. An approximation: Target recall is today's, and words count from today's scope.
export function replayEarned(wordIds: string[], ends: number[], at: number, examChanges: boolean): number[] {
  const sums = ends.map(() => 0);
  if (!wordIds.length || !ends.length) return sums;
  const s = steadyScheduler();
  const logs = new Map<string, { rating: number; mode: string; t: number }[]>();
  for (let i = 0; i < wordIds.length; i += 500) {
    const ids = wordIds.slice(i, i + 500);
    for (const r of db.getAllSync<{ word_id: string; rating: number; mode: string; t: number }>(
      `SELECT word_id, rating, mode, reviewed_at AS t FROM review_log WHERE word_id IN (${ids.map(() => '?').join(',')}) ORDER BY reviewed_at, id`, ids,
    )) {
      const list = logs.get(r.word_id) ?? [];
      list.push(r);
      logs.set(r.word_id, list);
    }
  }
  const moves = (mode: string, card: Card) =>
    mode === 'homework' ? card.state === State.New || card.state === State.Learning
    : mode === 'mastery' ? card.state === State.Review || card.state === State.Relearning
    : mode === 'exam' ? examChanges
    : mode !== 'writing';
  for (const list of logs.values()) {
    let card: Card | null = null;
    let k = 0;
    ends.forEach((end, j) => {
      for (; k < list.length && list[k].t < end && list[k].t < at; k++) {
        const r = list[k];
        const c: Card = card ?? createEmptyCard(new Date(r.t));
        if (!moves(r.mode, c) || r.rating < 1 || r.rating > 4) continue;
        try { card = s.next(c, new Date(r.t), r.rating as Grade).card; } catch { /* a bad row is skipped */ }
      }
      if (card) {
        try { sums[j] += s.retrievability(card, new Date(Math.max(at, end))); } catch { /* counts 0 */ }
      }
    });
  }
  return sums.map((x) => x / wordIds.length);
}

// Same settings without fuzz, so a prediction gives the same answer every time
let steady: { recall: number; s: ReturnType<typeof fsrs> } | null = null;
function steadyScheduler() {
  const recall = getTargetRecall();
  if (steady?.recall !== recall) steady = { recall, s: fsrs(generatorParameters({ enable_fuzz: false, request_retention: recall / 100 })) };
  return steady.s;
}

// Chance of remembering a word on exam day if you keep doing Today's review: every review it
// has scheduled before then is counted as an Okay (an overdue one happens now), then the recall
// on exam day is predicted from there. (Exam prep, lib/prep.ts.)
// `extra` = more planned reviews (exam prep) at these times, also counted as Okay. A review counts
// when it's planned before `examDay` (the moment the recall is predicted for); the expected score
// (exam-projection.ts) predicts for max(exam time, now), so nothing lands after it there.
export function examDayRecall(fsrsJson: string, examDay: number, now = Date.now(), extra: number[] = []): number {
  try {
    const s = steadyScheduler();
    let card = revive(fsrsJson);
    const planned = [...extra].sort((a, b) => a - b);
    for (let i = 0; i < 40; i++) {
      const due = card.due.getTime();
      const useExtra = planned.length > 0 && planned[0] < due;
      const t = useExtra ? planned[0] : due;
      if (t >= examDay) break;
      if (useExtra) planned.shift();
      card = s.next(card, new Date(Math.max(t, now)), Rating.Good).card;
    }
    return s.retrievability(card, new Date(examDay));
  } catch {
    return 0;
  }
}

// Still being learned: never studied, or in its first learning steps (not yet "graduated" to
// reviews days apart). Homework feeds these answers to the scheduler; graduated words it leaves alone.
export function stillLearning(card: Card): boolean {
  return card.state === State.New || card.state === State.Learning;
}

// From a saved card's JSON (as in loadSavedCards)
function savedStillLearning(json: string): boolean {
  try {
    return stillLearning(revive(json));
  } catch {
    return false;
  }
}

// How many more reviews today (no limit unless you set one in Settings). Without one, a comeback after
// 2+ days off caps today at about 1.5× your usual day (lib/comeback.ts); dueReviews = every review due
// now (Today's review across all groups only: a group's Study passes nothing, so it never decides it).
export function reviewRoom(reviewCount: number, dueReviews?: number): number {
  const limit = getReviewsPerDay() ?? (dueReviews === undefined ? null : comebackCap(dueReviews));
  return limit === null ? Infinity : Math.max(0, limit - reviewCount);
}

// Today's cards for a group: due reviews first, then new words, within the daily limits.
// Today's new words that are due again (still learning) always come back: they don't use up the review limit.
// Words waiting in an unfinished homework session that are still being learned are left out:
// they're being learned there (words you already knew stay in Today's review as usual).
// Only Keep words: Quiz-only and Already-know words are never scheduled long-term (their progress is kept, paused).
export function buildSession(allWords: Word[], extraNew = 0): Word[] {
  const now = Date.now();
  const today = startOfToday();
  const saved = loadSavedCards();
  const held = wordsInOpenHomework();
  const kept = allWords.filter(isKept);
  const words = held.size
    ? kept.filter((w) => !held.has(w.id) || (saved.has(w.id) && !savedStillLearning(saved.get(w.id)!.fsrs)))
    : kept;
  const { newCount, reviewCount } = countToday(today);
  const startedToday = newToday(today);
  const end = studyDayEnd(now);
  const due = words
    .filter((w) => saved.has(w.id) && dueTonight(saved.get(w.id)!, now, end))
    .sort((a, b) => saved.get(a.id)!.due - saved.get(b.id)!.due);
  const learning = due.filter((w) => startedToday.has(w.id));
  const reviews = due.filter((w) => !startedToday.has(w.id)).slice(0, reviewRoom(reviewCount));
  const fresh = words.filter((w) => !saved.has(w.id)).slice(0, Math.max(0, getNewPerDay() + extraNew - newCount));
  return [...learning, ...reviews, ...fresh];
}

// Due tonight (Batch 6b): a review card (days between reviews) counts as due for the whole study day it
// falls due in, not from the minute FSRS picked (the time of day you last reviewed it). Otherwise cards
// last reviewed at 11:20 PM turn up only at 11:20 PM, so a wave you cleared at 10:55 refills while you
// do homework, and the watering can comes back. Learning and relearning steps (minutes apart) keep their
// exact time.
function dueTonight(card: { fsrs: string; due: number }, now: number, end: number): boolean {
  if (card.due <= now) return true;
  if (card.due >= end) return false;
  try {
    const s = (JSON.parse(card.fsrs) as { state?: number }).state;
    return s === State.Review;
  } catch {
    return false;
  }
}

// The pieces of today's session, before limits (review waves Part 2 splits them):
// reviews = due words studied before today; learning = today's new words that are due again;
// fresh = words never studied. Keep words only; words waiting in unfinished homework are left out.
export function sessionPieces(allWords: Word[]) {
  const now = Date.now();
  const today = startOfToday();
  const saved = loadSavedCards();
  const held = wordsInOpenHomework();
  const kept = allWords.filter(isKept);
  const words = held.size
    ? kept.filter((w) => !held.has(w.id) || (saved.has(w.id) && !savedStillLearning(saved.get(w.id)!.fsrs)))
    : kept;
  const startedToday = newToday(today);
  const end = studyDayEnd(now);
  const due = words.filter((w) => saved.has(w.id) && dueTonight(saved.get(w.id)!, now, end));
  return {
    saved,
    reviews: due.filter((w) => !startedToday.has(w.id)),
    learning: due.filter((w) => startedToday.has(w.id)).sort((a, b) => saved.get(a.id)!.due - saved.get(b.id)!.due),
    fresh: words.filter((w) => !saved.has(w.id)),
    counts: countToday(today),
  };
}

// When the next card in this group comes due (null if none are saved yet)
export function nextDueIn(words: Word[]): number | null {
  const saved = loadSavedCards();
  const dues = words.filter(isKept).map((w) => saved.get(w.id)?.due).filter((d): d is number => d !== undefined);
  return dues.length ? Math.min(...dues) - Date.now() : null;
}

// Why a group has no new cards today: unseen words waiting vs. today's new-word limit
export function newWordStatus(words: Word[]) {
  const saved = loadSavedCards();
  const waiting = words.filter((w) => isKept(w) && !saved.has(w.id)).length;
  const { newCount } = countToday(startOfToday());
  const limit = getNewPerDay();
  return { waiting, learnedToday: newCount, limit, limitReached: newCount >= limit };
}
