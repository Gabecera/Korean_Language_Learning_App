import { isKept, type Word } from '../data/words';
import { db, loadSavedCards } from './db';
import { examWords, weakestFirst, type Exam } from './exams';
import { allWords } from './groups';
import { usesWord } from './korean-match';
import { newId } from './new-id';
import { applyRating, cardFor, stillLearning, type Choice } from './scheduler';
import { getCourseSettings } from './course-settings';
import { dayStart, studyDay } from './day';
import { deleteFixes, nextDay, plannedFixSec, saveFix, type FixReason } from './mock-fixes';
import { trickyLimitSec } from './night';
import { PREP } from './prep';
import { queueChange } from './sync';
import { trickyRoomSec } from './third-miss';
import { reviewSecondsPerCard } from './timing';
import { ACTIVITY_SEC, getRow, noteAnswer, pendingActivities, restoreTricky, saveRow, type TrickyRow } from './tricky';

// Mock test (docs/plans/mock-test.md, Part 1): a short practice test before a midterm or final. Real practice:
// every answer updates FSRS like a review (logged `prep` + the exam id, as "Fix your weak words" does), so the
// expected grade moves with it. Questions: ~70% listening (hear the word, pick its meaning from 4), ~30% writing
// (see the meaning, type the Korean). Phone only: SQLite mock_tests / mock_answers.

export const MOCK = {
  secPerQuestion: 20,         // "about N questions" and the soft per-question bar
  lengths: [5, 10, 15] as const,
  defaultMinutes: 10,
  writeShare: 0.3,            // the rest is listening
};
export type MockMinutes = (typeof MOCK.lengths)[number];
export const questionsFor = (minutes: number) => Math.round((minutes * 60) / MOCK.secPerQuestion);

db.execSync(`
  CREATE TABLE IF NOT EXISTS mock_tests (
    id TEXT PRIMARY KEY NOT NULL,
    exam_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- 'first' | 'retest' (Part 3)
    minutes INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,             -- null = left early (its answers still count)
    asked INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    score_before REAL,               -- expected score (0–1) when it started
    score_after REAL                 -- and when it ended
  );
  CREATE TABLE IF NOT EXISTS mock_answers (
    test_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- 'listen' | 'write'
    correct INTEGER NOT NULL,
    ms INTEGER NOT NULL,             -- from the question appearing to the answer
    answer TEXT,                     -- the meaning picked, or what was typed ('' = I don't know)
    at INTEGER NOT NULL
  );
`);

// ---------- Which words ----------

// Studied Keep words in the exam's scope, weakest first. Never-studied, Quiz-only and "I know it" words are
// left out (old prep "I know this" rows too).
export function mockWords(e: Exam): Word[] {
  const saved = loadSavedCards();
  const known = new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM prep_known WHERE exam_id = ?', [e.id]).map((r) => r.word_id));
  return weakestFirst(examWords(e).filter((w) => isKept(w) && saved.has(w.id) && !known.has(w.id)));
}

// ---------- Questions ----------

const shuffle = <T,>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// choices = meanings (listening only); choiceIds = the word each meaning belongs to, in the same order
export type Question = { word: Word; kind: 'listen' | 'write'; choices: string[]; choiceIds: string[] };

// Phrases (경력을 쌓다) and grammar patterns (-는 반면에) are hard to type from an English meaning: listening only
const typeable = (w: Word) => !/\s/.test(w.word.trim()) && !w.word.trim().startsWith('-');
const isVerbLike = (w: Word) => w.word.trim().endsWith('다');
const meaningKey = (m: string) => m.toLowerCase().replace(/^to\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const syllables = (s: string) => new Set([...s].filter((ch) => ch >= '가' && ch <= '힣'));

// 3 wrong meanings from your own words, similar ones first: same kind of word (…다 or not), shares a syllable,
// in the same exam. Never one with the same meaning as the answer (or as each other).
function wrongChoices(w: Word, pool: Word[], inExam: Set<string>): Word[] {
  const key = meaningKey(w.meaning);
  const mine = syllables(w.word);
  const scored = pool
    .filter((x) => x.id !== w.id && x.word !== w.word && x.meaning.trim() && meaningKey(x.meaning) !== key)
    .map((x) => {
      let score = Math.random() * 1.5; // a little variety, so the same three don't always come
      if (isVerbLike(x) === isVerbLike(w)) score += 2;
      if ([...syllables(x.word)].some((s) => mine.has(s))) score += 2;
      if (inExam.has(x.id)) score += 1;
      return { x, score };
    })
    .sort((a, b) => b.score - a.score);
  const out: Word[] = [];
  const used = new Set([key]);
  for (const { x } of scored) {
    if (out.length >= 3) break;
    const k = meaningKey(x.meaning);
    if (used.has(k)) continue;
    used.add(k);
    out.push(x);
  }
  return out;
}

// The test's questions: the weakest `count` words, shuffled; every ~3rd one (30%) is writing
export function buildQuestions(e: Exam, minutes: number): Question[] {
  const words = mockWords(e).slice(0, questionsFor(minutes));
  const inExam = new Set(examWords(e).map((w) => w.id));
  const pool = allWords();
  return shuffle(words).map((word, i) => {
    const write = Math.floor((i + 1) * MOCK.writeShare) > Math.floor(i * MOCK.writeShare) && typeable(word);
    if (write) return { word, kind: 'write', choices: [], choiceIds: [] };
    const wrong = wrongChoices(word, pool, inExam);
    // Too few words to make choices (a tiny list): ask it as writing instead, when it can be typed
    if (wrong.length < 1 && typeable(word)) return { word, kind: 'write', choices: [], choiceIds: [] };
    const picks = shuffle([word, ...wrong]);
    return { word, kind: 'listen', choices: picks.map((x) => x.meaning), choiceIds: picks.map((x) => x.id) };
  });
}

// ---------- Grading ----------

const norm = (s: string | undefined) => (s ?? '').normalize('NFC').replace(/[\s.,!?~'"…·()]/g, '');

// Writing: the word itself (spaces and punctuation ignored), its 해요체 form, a form usesWord accepts that's
// about as long as the word (먹어요 for 먹다; not a whole sentence, not just the stem), or another of your words
// with exactly the same meaning
export function writeIsRight(typed: string, w: Word): boolean {
  const a = norm(typed);
  if (!a) return false;
  const base = norm(w.word);
  if (a === base || (w.haeyo && a === norm(w.haeyo))) return true;
  if (a.length >= base.length && a.length <= base.length + 3 && usesWord(typed.trim(), w.word)) return true;
  const key = meaningKey(w.meaning);
  return allWords().some((x) => x.id !== w.id && meaningKey(x.meaning) === key && (norm(x.word) === a || (!!x.haeyo && norm(x.haeyo) === a)));
}

// Right in time = Okay, right but slower than the soft limit = Hard, wrong = Repeat
export function choiceFor(right: boolean, ms: number): Choice {
  if (!right) return 'repeat';
  return ms <= MOCK.secPerQuestion * 1000 ? 'okay' : 'hard';
}

// ---------- Saving ----------

export function startMockTest(examId: string, minutes: number, before: number | null, kind: 'first' | 'retest' = 'first'): string {
  const id = newId('mt');
  db.runSync('INSERT INTO mock_tests (id, exam_id, kind, minutes, started_at, score_before) VALUES (?, ?, ?, ?, ?, ?)',
    [id, examId, kind, minutes, Date.now(), before]);
  return id;
}

// One answer: FSRS + the answer log (prep, this exam), tricky history, then the mock test's own row
export function recordMockAnswer(testId: string, examId: string, q: Question, right: boolean, ms: number, answer: string, voiceId: string | null) {
  const choice = choiceFor(right, ms);
  const { card, isNew } = cardFor(q.word.id);
  noteAnswer(q.word.id, choice, 'prep', 0, isNew || stillLearning(card));
  applyRating(q.word.id, card, isNew, choice, voiceId, null, 'prep', examId);
  db.runSync('INSERT INTO mock_answers (test_id, word_id, kind, correct, ms, answer, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [testId, q.word.id, q.kind, right ? 1 : 0, Math.round(ms), answer, Date.now()]);
  db.runSync('UPDATE mock_tests SET asked = asked + 1, correct = correct + ? WHERE id = ?', [right ? 1 : 0, testId]);
}

export function finishMockTest(testId: string, after: number | null) {
  db.runSync('UPDATE mock_tests SET finished_at = ?, score_after = ? WHERE id = ?', [Date.now(), after, testId]);
}

// ---------- Part 2: why you missed it, and one fix each ----------
// The app sorts each missed word under one reason (guessReason); you can change it (saveFixes again). Every fix
// goes into review blocks, inside the night's limits (night.ts), never into homework:
//   learn   a learn-again card in the Tricky block on a night this week (waves.ts, mock-fixes.ts)
//   forgot  2 extra reviews on different days before the exam (the prep pool, prep.ts → Exam words block)
//   mixup   the pair saved as tricky_words.confused_with + a side-by-side activity in the Tricky block (mixup-rounds.ts)
//   time    a timed round in the retest (Part 3): nothing added before then

export type { FixReason } from './mock-fixes';
export const MISREAD_MS = 2000;   // a wrong answer this fast = misread
const LEARN_SHOWINGS = 2;         // a learn-again card: about 2 showings (a miss comes back once)
const FIX_SHARE = 0.5;            // the fixes use at most half of a night's Tricky minutes
const DAY = 86_400_000;

// timeUp = the whole-test clock ran out while this question was on screen
export type MissedAnswer = { q: Question; answer: string; ms: number; timeUp: boolean };
export type FixEntry = { wordId: string; reason: FixReason; guess: FixReason; other: Word | null };

// The word you picked (its meaning) or typed instead, when it's another of your words: a likely mix-up
export function otherWordFor(q: Question, answer: string): Word | null {
  if (!answer) return null;
  if (q.kind === 'listen') {
    const id = q.choiceIds[q.choices.indexOf(answer)];
    return id && id !== q.word.id ? allWords().find((w) => w.id === id) ?? null : null;
  }
  const a = norm(answer);
  return allWords().find((w) => w.id !== q.word.id && w.word !== q.word.word && (norm(w.word) === a || (!!w.haeyo && norm(w.haeyo) === a))) ?? null;
}

// Its set's homework was due before the test and the word never went through it
function homeworkSkipped(w: Word, before: number): boolean {
  if (!w.setId) return false;
  const set = db.getFirstSync<{ created_at: number }>('SELECT created_at FROM homework_sets WHERE id = ?', [w.setId]);
  if (!set || dayStart(set.created_at) >= dayStart(before)) return false;
  return !db.getFirstSync('SELECT 1 FROM homework_done WHERE word_id = ?', [w.id]);
}

// The app's guess, in this order: ran out of time or misread (the clock ran out on it, or a wrong answer in under
// 2 s) → mixed up (you picked or typed another of your words) → forgot (2+ good reviews before the test, and its
// homework wasn't skipped) → never learned (0–1 good reviews, or its homework was skipped)
export function guessReason(a: MissedAnswer, startedAt: number): { reason: FixReason; other: Word | null } {
  const other = otherWordFor(a.q, a.answer);
  if (a.timeUp || (!!a.answer && a.ms < MISREAD_MS)) return { reason: 'time', other };
  if (other) return { reason: 'mixup', other };
  const good = db.getFirstSync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM review_log WHERE word_id = ? AND reviewed_at < ? AND rating >= 3 AND mode != 'quiz'`, [a.q.word.id, startedAt],
  )?.n ?? 0;
  return { reason: good >= 2 && !homeworkSkipped(a.q.word, startedAt) ? 'forgot' : 'learn', other };
}

export type FixPlan = {
  days: Map<string, number>;                // learn / mixup: the study day it's planned for
  nightly: { day: number; sec: number }[];  // what the fixes add each night, tonight first (only nights with some)
  nightMin: number;                         // the course's night (Vocab time, 45 min)
};

// Saves every fix of a test as the reasons are now (call again after a change: it starts over from the tricky rows
// as they were right after the test, `before`). Tricky-block fixes (mix-ups from tonight, learn-again cards from
// tomorrow) are spread over the nights before the exam, at most a week, using at most half of each night's Tricky
// minutes (tonight: what the block still has after the activities already planned); a night that's full passes
// them to the next one. Forgot words go to the prep pool, which spaces their 2 reviews itself.
export function saveFixes(testId: string, exam: Exam, entries: FixEntry[], before: Map<string, TrickyRow | null>): FixPlan {
  for (const [id, row] of before) {
    const now = getRow(id);
    if (JSON.stringify(now) !== JSON.stringify(row)) restoreTricky(id, row);
  }
  deleteFixes(testId);

  const today = studyDay();
  const examDay = exam.date !== null ? dayStart(exam.date) : null;
  // Nights before the exam, at most this week
  const nights: number[] = [today];
  for (let d = nextDay(today); nights.length < 7 && (examDay === null || d < examDay); d = nextDay(d)) nights.push(d);
  const sec = Math.max(1, reviewSecondsPerCard());
  const learnSec = LEARN_SHOWINGS * sec;
  const mixSec = ACTIVITY_SEC.mixup;
  const share = FIX_SHARE * trickyLimitSec(exam.groupId);
  const mine = new Set(entries.map((e) => e.wordId));
  let otherActs = 0;
  for (const [id, r] of pendingActivities()) if (!mine.has(id)) otherActs += ACTIVITY_SEC[r];
  const used = new Map<number, number>();
  const room = (d: number) => {
    let cap = share - plannedFixSec(d, testId, learnSec, mixSec);
    if (d === today) cap = Math.min(cap, trickyRoomSec() - otherActs);
    return cap - (used.get(d) ?? 0);
  };
  const place = (cost: number, from: number[]): number => {
    const list = from.length ? from : nights;
    const d = list.find((x) => room(x) >= cost) ?? list[list.length - 1];
    used.set(d, (used.get(d) ?? 0) + cost);
    return d;
  };

  const days = new Map<string, number>();
  const at = Date.now();
  for (const e of entries.filter((x) => x.reason === 'mixup')) {
    const day = place(mixSec, nights);
    days.set(e.wordId, day);
    // A word still in its first learning steps isn't in the tricky history yet: a mix-up puts it there
    const row: TrickyRow = getRow(e.wordId) ?? {
      word_id: e.wordId, status: 'tricky', source: 'prep', miss_count: 1, first_marked_at: at, last_missed_at: at,
      correct_days: 0, last_correct_at: null, last_seen_at: at, misses_since_ask: 0, reason: null, asked_at: null, activity_day: null, confused_with: null,
    };
    saveRow({ ...row, reason: 'mixup', misses_since_ask: 0, asked_at: at, activity_day: day, confused_with: e.other?.id ?? row.confused_with });
    queueChange('tricky', e.wordId, 'upsert');
  }
  for (const e of entries.filter((x) => x.reason === 'learn')) days.set(e.wordId, place(learnSec, nights.slice(1)));
  for (const e of entries) {
    saveFix({ testId, wordId: e.wordId, examId: exam.id, reason: e.reason, guess: e.guess, otherId: e.reason === 'mixup' ? e.other?.id ?? null : null, day: days.get(e.wordId) ?? today });
  }

  // Forgot: the prep pool gives 2 reviews on different days, 2 days apart (1 when the exam is close); only an estimate
  // of which nights, for the minutes
  if (examDay !== null) {
    const left = Math.round((examDay - today) / DAY);
    const gap = left >= 4 ? PREP.minGapDays : 1;
    const ahead = nights.slice(1);
    const forgot = ahead.length ? entries.filter((x) => x.reason === 'forgot').length : 0;
    for (let i = 0; i < forgot; i++) {
      for (let k = 1; k <= PREP.reviewsPerWord; k++) {
        const d = ahead[Math.min(ahead.length - 1, k * gap - 1)];
        used.set(d, (used.get(d) ?? 0) + sec);
      }
    }
  }
  const nightly = [...used].filter(([, v]) => v > 0).sort((a, b) => a[0] - b[0]).map(([day, v]) => ({ day, sec: v }));
  return { days, nightly, nightMin: getCourseSettings(exam.groupId).vocabBudget };
}
