import { isKept, type Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { COUNTDOWN_DAYS, dayStart, daysUntil, studyDay, examWords, getExam, type Exam } from './exams';
import { getGroups } from './groups';
import { examBlockCards } from './night';
import { examDayRecall } from './scheduler';
import { reviewSecondsPerCard } from './timing';
import { activeTricky, nowTricky } from './tricky';
import { studyDayStart } from './day';

// Exam prep (Phase 3 part 2; review waves Part 1; study schedule Batch 3, docs/plans/study-schedule.md):
// a little every night instead of a cram.
//
// For each dated exam in its prep window (prepWindowDays: course setting prepDays before a midterm / final /
// other, quizPrepDays before a quiz when prepQuizzes is on), every studied Keep word in its scope comes up
// at least once before it (Batch 3: the app is too sure of itself; most of the bots' missed exam answers
// were words it thought were safe). Words the app doubts (the pool: under prepTarget on exam day after the
// reviews Today's review already has planned (examDayRecall in scheduler.ts), or tricky / improving now)
// come up twice, on different days. A word answered in any mode in the window counts as shown. Never-
// studied words are left to homework, and "I know it" words are skipped. Tonight's set is the Exam words
// block (wave 0 in waves.ts), at most one night's room (examBlockCards in night.ts) for all exams together.
// The day's set is fixed the first time it's built that day (SQLite prep_days, phone only: it can always
// be rebuilt). Prep is real review: answers update FSRS.

export const PREP = {
  reviewsPerWord: 2,   // prep reviews each at-risk word gets, on different days
  minGapDays: 2,       // days between them (1 when the exam is close)
  secondsPerWord: 20,  // for "about N min"
};

const DAY = 86_400_000;

db.execSync(`
  CREATE TABLE IF NOT EXISTS prep_days (
    day INTEGER PRIMARY KEY NOT NULL,   -- local midnight
    items TEXT NOT NULL                 -- JSON { exams: "id@date,…", items: [{ id: word id, exam: exam id }] }
  );
  CREATE TABLE IF NOT EXISTS exam_readiness (
    exam_id TEXT NOT NULL,
    day INTEGER NOT NULL,               -- local midnight
    at_risk INTEGER NOT NULL,           -- at-risk words that day (the latest count of the day)
    PRIMARY KEY (exam_id, day)
  );
  CREATE TABLE IF NOT EXISTS prep_known (
    exam_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (exam_id, word_id)
  );
`);

// "I know this ✓" on a prep card: the word leaves this exam's prep (phone only)
export function markKnownForPrep(wordId: string, examId: string) {
  db.runSync('INSERT OR REPLACE INTO prep_known (exam_id, word_id, at) VALUES (?, ?, ?)', [examId, wordId, Date.now()]);
}

function knownForPrep(examId: string): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM prep_known WHERE exam_id = ?', [examId]).map((r) => r.word_id));
}

// The exam's prep window in days (study schedule Batch 3): quizzes use quizPrepDays when prepQuizzes is on
// (on by default), everything else prepDays. 0 = no prep.
export function prepWindowDays(e: Exam): number {
  const s = getCourseSettings(e.groupId);
  if (e.kind === 'quiz') return s.prepQuizzes ? s.quizPrepDays : 0;
  return s.prepDays;
}

// Dated exams whose prep window includes today (nearest first). Exam day itself has no prep.
export function prepExams(): Exam[] {
  const today = dayStart(Date.now());
  const ids = db.getAllSync<{ id: string }>('SELECT id FROM exams WHERE exam_date > ? ORDER BY exam_date', [today]);
  return ids
    .map((r) => getExam(r.id))
    .filter((e): e is Exam => {
      if (!e || e.date === null) return false;
      const w = prepWindowDays(e);
      const d = daysUntil(e.date);
      return w > 0 && d >= 1 && d <= w;
    });
}

// Since `since`, per word: the study days it was answered on (any mode but a paper quiz's marked misses:
// a word answered in any block counts as shown, Batch 3), its last answer, and whether that was a miss
type Seen = { days: Set<number>; last: number; missed: boolean };
function seenSince(since: number): Map<string, Seen> {
  const out = new Map<string, Seen>();
  for (const r of db.getAllSync<{ word_id: string; reviewed_at: number; rating: number; mode: string }>(
    'SELECT word_id, reviewed_at, rating, mode FROM review_log WHERE reviewed_at >= ? ORDER BY reviewed_at', [since],
  )) {
    let x = out.get(r.word_id);
    if (!x) out.set(r.word_id, (x = { days: new Set(), last: 0, missed: false }));
    if (r.mode !== 'quiz') x.days.add(studyDay(r.reviewed_at));
    x.last = r.reviewed_at;
    x.missed = r.rating <= 2; // Repeat / Hard, not right since (a marked quiz miss counts too)
  }
  return out;
}

// Each word's last answer ever (for "longest unseen first")
function lastAnswered(): Map<string, number> {
  return new Map(db.getAllSync<{ word_id: string; t: number }>('SELECT word_id, MAX(reviewed_at) AS t FROM review_log GROUP BY word_id')
    .map((r) => [r.word_id, r.t]));
}

// Words first answered since `since` (learned recently)
function learnedSince(since: number): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM review_log GROUP BY word_id HAVING MIN(reviewed_at) >= ?', [since])
    .map((r) => r.word_id));
}

// need = prep reviews it should get in the window: 2 for a word the app doubts, 1 for every other studied word
export type PrepWord = { word: Word; recall: number; tricky: boolean; reps: number; lastRep: number | null; need: number; lastSeen: number };

export type ExamPrep = {
  exam: Exam;
  total: number;        // words in the exam
  words: Word[];        // its Keep words (the expected score's words, exam-projection.ts)
  notStudied: number;   // never studied: left to homework
  notKept: number;      // Quiz-only and Already-know words: exam review covers them, prep doesn't
  pool: PrepWord[];     // at-risk words (below target on exam day after normal reviews, or tricky/improving now)
  unseen: PrepWord[];   // every other studied word not shown since the window started (Batch 3): 1 review each
  shown: number;        // studied words shown in the window so far
  studied: number;      // studied Keep words (not "I know it")
  missed: Set<string>;  // words missed in the window and not right since
  atRisk: number;       // pool words that still need prep reviews
  forecast: number;     // average chance of remembering on exam day if you keep doing Today's review, 0–1 (never studied = 0)
  daysLeft: number;     // prep days left, today included
  windowStart: number;  // the window's first day (local midnight)
};

// One exam's prep picture right now
export function examPrep(e: Exam, saved = loadSavedCards()): ExamPrep {
  const s = getCourseSettings(e.groupId);
  const examDay = e.date ?? Date.now();
  const windowStart = dayStart(examDay - Math.max(1, prepWindowDays(e)) * DAY);
  const seen = seenSince(windowStart);
  const last = lastAnswered();
  const active = activeTricky();
  const known = knownForPrep(e.id);
  const all = examWords(e);
  const words = all.filter(isKept);
  let notStudied = 0;
  let recallSum = 0;
  let shown = 0;
  let studied = 0;
  const pool: PrepWord[] = [];
  const unseen: PrepWord[] = [];
  const missed = new Set<string>();
  for (const w of words) {
    const card = saved.get(w.id);
    if (!card) {
      notStudied++;
      continue;
    }
    const recall = examDayRecall(card.fsrs, examDay);
    recallSum += recall;
    if (known.has(w.id)) continue;
    studied++;
    const x = seen.get(w.id);
    const days = [...(x?.days ?? [])];
    if (days.length) shown++;
    if (x?.missed) missed.add(w.id);
    const tricky = active.has(w.id);
    const item = { word: w, recall, tricky, reps: days.length, lastRep: days.length ? Math.max(...days) : null, lastSeen: last.get(w.id) ?? 0 };
    if (recall < s.prepTarget / 100 || tricky) pool.push({ ...item, need: PREP.reviewsPerWord });
    else if (!days.length) unseen.push({ ...item, need: 1 });
  }
  return {
    exam: e, total: words.length, words, notStudied, notKept: all.length - words.length, pool, unseen, shown, studied, missed,
    atRisk: pool.filter((p) => p.reps < PREP.reviewsPerWord).length,
    forecast: words.length ? recallSum / words.length : 1,
    daysLeft: Math.max(1, daysUntil(examDay)),
    windowStart,
  };
}

// Prep reviews an exam still needs in its window
const repsLeft = (p: ExamPrep) => p.pool.reduce((n, w) => n + Math.max(0, w.need - w.reps), 0) + p.unseen.length;

// "380 of 600 words fit before the exam" (exam details): shown so far + one night's Exam words room × the
// nights left (tonight included), at most every studied word. The slider's minutes add their words a night
// (`fitWith`, so the line follows the slider without reading the database again).
export type PrepFit = { studied: number; seen: number; nights: number; room: number; secPerCard: number };
export function prepFit(e: Exam): PrepFit | null {
  if (e.date === null || prepWindowDays(e) === 0 || daysUntil(e.date) < 1) return null;
  const p = examPrep(e);
  if (!p.studied) return null;
  const unseenNow = p.unseen.length + p.pool.filter((w) => w.reps === 0).length;
  return { studied: p.studied, seen: p.studied - unseenNow, nights: daysUntil(e.date), room: examBlockCards(e.groupId, 0), secPerCard: reviewSecondsPerCard() };
}
export const fitWith = (f: PrepFit, extraMin: number) =>
  Math.min(f.studied, f.seen + (f.room + Math.floor((extraMin * 60) / Math.max(1, f.secPerCard))) * f.nights);

export type PrepItem = { id: string; exam: string };

// Today's set (built once a day, then the same all day), merged across exams in prep (study schedule Batch 3).
// Every studied word of the exam comes up at least once in its window (the ones the app doubts twice), as
// the Exam words block (wave 0), at most one night's room (examBlockCards) for all exams together, nearest
// exam first; a word shared by two exams is asked once. Nights left = days until the exam:
//   4+ : what's still needed ÷ (nights left − 3): tricky now, then doubted words, then the longest unseen
//   3, 2: words missed in the window first, then the rest of what's needed
//   1  : "Last words" (setting prepNightBefore): words learned in the last 4 days, then the longest unseen
// Rebuilt the same day if the exams in prep change (one added, a date moved…).
export function todaysPrep(): PrepItem[] {
  const today = studyDay();
  const exams = prepExams();
  if (!exams.length) return [];
  // v3 = study schedule Batch 3 rules (a set saved by older rules is rebuilt once)
  const key = 'v3|' + exams.map((e) => `${e.id}@${e.date}`).join(',');
  const stored = db.getFirstSync<{ items: string }>('SELECT items FROM prep_days WHERE day = ?', [today]);
  if (stored) {
    try {
      const saved = JSON.parse(stored.items) as { exams: string; items: PrepItem[] };
      if (saved.exams === key) {
        const exists = new Set(getGroups().flatMap((g) => g.words.map((w) => w.id)));
        return saved.items.filter((i) => exists.has(i.id) && getExam(i.exam));
      }
    } catch {}
  }
  const saved = loadSavedCards();
  const answeredToday = answeredSince(studyDayStart());
  const now = nowTricky();
  const items: PrepItem[] = [];
  const taken = new Set<string>();
  let room = examBlockCards(exams[0].groupId, 0); // "+N min a night" brings its own words (exam-projection.ts)
  for (const e of exams) {
    if (room <= 0) break;
    const p = examPrep(e, saved);
    const s = getCourseSettings(e.groupId);
    const nights = Math.max(1, daysUntil(e.date!));
    const gap = (nights >= 4 ? PREP.minGapDays : 1) * DAY;
    const free = (w: PrepWord) => !taken.has(w.word.id) && !answeredToday.has(w.word.id);
    const take = (list: PrepWord[], n: number) => {
      for (const w of list) {
        if (n <= 0 || room <= 0) break;
        if (!free(w)) continue;
        items.push({ id: w.word.id, exam: e.id });
        taken.add(w.word.id);
        room--;
        n--;
      }
    };
    // What's still needed, in order: tricky now, then doubted words (second reviews first), then longest unseen
    const doubted = p.pool
      .filter((w) => w.reps < w.need && (w.lastRep === null || today - w.lastRep >= gap))
      .sort((a, b) =>
        Number(now.has(b.word.id)) - Number(now.has(a.word.id))
        || b.reps - a.reps
        || a.recall - b.recall);
    const unseen = [...p.unseen].sort((a, b) => a.lastSeen - b.lastSeen);
    const needed = [...doubted, ...unseen];
    const byId = new Map([...p.pool, ...p.unseen].map((w) => [w.word.id, w] as const));
    if (nights === 1 && s.prepNightBefore) {
      // Last words: learned in the last 4 days (in scope, studied), then the longest unseen
      const recent = learnedSince(today - 4 * DAY);
      const fresh = p.words.filter((w) => recent.has(w.id) && saved.has(w.id))
        .map((w) => byId.get(w.id) ?? { word: w, recall: 1, tricky: false, reps: 0, lastRep: null, need: 1, lastSeen: 0 });
      take(fresh, room);
      take(needed, room);
    } else if (nights <= 3) {
      const missed = p.words.filter((w) => p.missed.has(w.id) && saved.has(w.id))
        .map((w) => byId.get(w.id) ?? { word: w, recall: 1, tricky: false, reps: 0, lastRep: null, need: 1, lastSeen: 0 });
      take(missed, room);
      take(needed, Math.ceil(repsLeft(p) / nights));
    } else {
      take(needed, Math.ceil(repsLeft(p) / (nights - 3)));
    }
  }
  db.runSync('INSERT OR REPLACE INTO prep_days (day, items) VALUES (?, ?)', [today, JSON.stringify({ exams: key, items })]);
  db.runSync('DELETE FROM prep_days WHERE day < ?', [today - 7 * DAY]); // keep a week
  return items;
}

// Words answered (Today's review or prep) since a time
function answeredSince(t: number): Set<string> {
  return new Set(
    db.getAllSync<{ word_id: string }>(`SELECT DISTINCT word_id FROM review_log WHERE mode IN ('review', 'prep') AND reviewed_at >= ?`, [t])
      .map((r) => r.word_id),
  );
}

// Today's prep words not answered yet, in order
export function prepLeftToday(): PrepItem[] {
  const answered = answeredSince(studyDayStart());
  return todaysPrep().filter((i) => !answered.has(i.id));
}

// For Home: the nearest exam in prep, today's set, and the night-before pass
export type PrepCard = {
  exams: Exam[];        // exams whose words are in today's set (nearest first)
  nearest: ExamPrep;    // forecast of the nearest exam in prep
  total: number;        // today's set
  left: number;         // not answered yet today
  minutes: number;
  nightBefore: string[]; // the day before an exam (setting on): its words tricky now
};

// "Dec 22: about 88% of 420 words remembered · 31 at risk · 9 days of prep left"
export function forecastLine(p: ExamPrep): string {
  const date = p.exam.date !== null
    ? new Date(p.exam.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : 'Exam day';
  const parts = [
    `${date}: about ${Math.min(99, Math.round(p.forecast * 100))}% of ${p.total} words remembered`,
    `${p.atRisk} at risk`,
    `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} of prep left`,
  ];
  if (p.notStudied > 0) parts.push(`${p.notStudied} not studied yet → Homework`);
  if (p.notKept > 0) parts.push(`${p.notKept} quiz-only/known → exam review`);
  return parts.join(' · ');
}

// Readiness bar (review waves Part 3): for the nearest dated exam within its prep window (or
// COUNTDOWN_DAYS), the share of its words predicted at or above the prep target on exam day
// (never-studied words count as not ready yet), and the at-risk count (= the prep pool) since
// the first day it was shown. Each day's count is kept in SQLite exam_readiness (phone only).
// If the count goes up (skipped days), there's no bad news: "Back on track in N days at this pace".

export type Readiness = {
  exam: Exam;
  days: number;              // days until the exam (0 = today)
  share: number;             // 0–1, words ready on exam day
  total: number;
  atRisk: number;            // now
  first: number | null;      // the first count shown for this exam (null = today is the first day)
  backInDays: number | null; // set when at-risk words went up since the best day
};

export function readinessExam(): Exam | null {
  const today = dayStart(Date.now());
  for (const r of db.getAllSync<{ id: string }>('SELECT id FROM exams WHERE exam_date >= ? ORDER BY exam_date, created_at', [today])) {
    const e = getExam(r.id);
    if (!e || e.date === null) continue;
    const s = getCourseSettings(e.groupId);
    if (daysUntil(e.date) > Math.max(COUNTDOWN_DAYS, s.prepDays)) return null; // sorted: the rest are later
    if (examWords(e).some(isKept)) return e;
  }
  return null;
}

export function readiness(e: Exam | null = readinessExam()): Readiness | null {
  if (!e || e.date === null) return null;
  const p = examPrep(e);
  if (!p.total) return null;
  const today = dayStart(Date.now());
  const atRisk = p.pool.length;
  db.runSync('INSERT OR REPLACE INTO exam_readiness (exam_id, day, at_risk) VALUES (?, ?, ?)', [e.id, today, atRisk]);
  db.runSync('DELETE FROM exam_readiness WHERE day < ?', [today - 90 * DAY]);
  const earlier = db.getAllSync<{ day: number; at_risk: number }>(
    'SELECT day, at_risk FROM exam_readiness WHERE exam_id = ? AND day < ? ORDER BY day', [e.id, today],
  );
  const first = earlier.length ? earlier[0].at_risk : null;
  let backInDays: number | null = null;
  if (earlier.length) {
    const best = Math.min(...earlier.map((r) => r.at_risk));
    if (atRisk > best) {
      // Pace = at-risk words cleared a day so far, else what's needed a day to clear them by exam day
      const sinceFirst = Math.max(1, Math.round((today - earlier[0].day) / DAY));
      const cleared = (earlier[0].at_risk - best) / sinceFirst;
      const pace = cleared > 0 ? cleared : atRisk / Math.max(1, daysUntil(e.date));
      backInDays = Math.max(1, Math.ceil((atRisk - best) / Math.max(0.5, pace)));
    }
  }
  return {
    exam: e, days: Math.max(0, daysUntil(e.date)),
    share: (p.total - p.notStudied - atRisk) / p.total,
    total: p.total, atRisk, first, backInDays,
  };
}

// "Midterm readiness · 9 days · at-risk words 68 → 31"
export function readinessLabel(r: Readiness): string {
  const when = r.days === 0 ? 'today' : r.days === 1 ? 'tomorrow' : `${r.days} days`;
  const risk = r.backInDays !== null
    ? `Back on track in ${r.backInDays} day${r.backInDays === 1 ? '' : 's'} at this pace`
    : r.first !== null && r.first !== r.atRisk
      ? `at-risk words ${r.first} → ${r.atRisk}`
      : `at-risk words ${r.atRisk}`;
  return `${r.exam.name} readiness · ${when} · ${risk}`;
}
