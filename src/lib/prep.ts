import { isKept, type Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { COUNTDOWN_DAYS, dayStart, daysUntil, examWords, getExam, trickyInExam, type Exam } from './exams';
import { getGroups } from './groups';
import { examDayRecall } from './scheduler';
import { activeTricky, nowTricky } from './tricky';

// Exam prep (Phase 3 part 2; fixed in review waves Part 1, docs/plans/review-waves.md):
// a little every day instead of a cram.
//
// For each dated exam in its prep window (course setting prepDays before it; quizzes only if
// prepQuizzes), the pool = words in its units that are still under prepTarget % on the exam date
// AFTER the reviews Today's review already has planned for them (examDayRecall in scheduler.ts
// counts each as an Okay), plus every word that is tricky or improving now. Once-tricky words that
// are solid now only join if they're at risk. Words you've never studied are left out (that's
// homework's job), and so are words you marked "I know this" on a prep card (prep_known, per exam).
// Each pool word gets PREP.reviewsPerWord reviews on different days, a few days apart. A day with
// any answer in Today's review or prep counts as one, so a word due in Today's review is never
// shown twice. Each day's set = remaining reviews ÷ days left (skipped days are re-spread), capped
// so it never becomes a scary total. Sets of several exams are merged into one.
// The day's set is fixed the first time it's built that day (SQLite prep_days, phone only:
// it can always be rebuilt). Prep is real review: answers update FSRS (mode 'prep').

export const PREP = {
  reviewsPerWord: 2,   // prep reviews each at-risk word gets, on different days
  minGapDays: 2,       // days between them (1 when the exam is close)
  secondsPerWord: 20,  // for "about N min"
  minDailyCap: 15,     // a day's set is never capped below this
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

// Dated exams whose prep window includes today (nearest first). Exam day itself has no prep.
export function prepExams(): Exam[] {
  const today = dayStart(Date.now());
  const ids = db.getAllSync<{ id: string }>('SELECT id FROM exams WHERE exam_date > ? ORDER BY exam_date', [today]);
  return ids
    .map((r) => getExam(r.id))
    .filter((e): e is Exam => {
      if (!e || e.date === null) return false;
      const s = getCourseSettings(e.groupId);
      if (s.prepDays === 0 || (e.kind === 'quiz' && !s.prepQuizzes)) return false;
      const d = daysUntil(e.date);
      return d >= 1 && d <= s.prepDays;
    });
}

// Days (local midnight) with an answer in Today's review or prep, per word, since `since`
function repDays(since: number): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const r of db.getAllSync<{ word_id: string; reviewed_at: number }>(
    `SELECT word_id, reviewed_at FROM review_log WHERE mode IN ('review', 'prep') AND reviewed_at >= ?`, [since],
  )) {
    if (!out.has(r.word_id)) out.set(r.word_id, new Set());
    out.get(r.word_id)!.add(dayStart(r.reviewed_at));
  }
  return out;
}

export type PrepWord = { word: Word; recall: number; tricky: boolean; reps: number; lastRep: number | null };

export type ExamPrep = {
  exam: Exam;
  total: number;        // words in the exam
  notStudied: number;   // never studied: left to homework
  notKept: number;      // Quiz-only and Already-know words: exam review covers them, prep doesn't
  pool: PrepWord[];     // at-risk words (below target on exam day after normal reviews, or tricky/improving now)
  atRisk: number;       // pool words that still need prep reviews
  forecast: number;     // average chance of remembering on exam day if you keep doing Today's review, 0–1 (never studied = 0)
  daysLeft: number;     // prep days left, today included
};

// One exam's prep picture right now
export function examPrep(e: Exam, saved = loadSavedCards()): ExamPrep {
  const s = getCourseSettings(e.groupId);
  const examDay = e.date ?? Date.now();
  const windowStart = examDay - s.prepDays * DAY;
  const reps = repDays(windowStart);
  const active = activeTricky();
  const known = knownForPrep(e.id);
  const all = examWords(e);
  const words = all.filter(isKept);
  let notStudied = 0;
  let recallSum = 0;
  const pool: PrepWord[] = [];
  for (const w of words) {
    const card = saved.get(w.id);
    if (!card) {
      notStudied++;
      continue;
    }
    const recall = examDayRecall(card.fsrs, examDay);
    recallSum += recall;
    const tricky = active.has(w.id);
    if ((recall < s.prepTarget / 100 || tricky) && !known.has(w.id)) {
      const days = [...(reps.get(w.id) ?? [])].filter((d) => d >= dayStart(windowStart));
      pool.push({ word: w, recall, tricky, reps: days.length, lastRep: days.length ? Math.max(...days) : null });
    }
  }
  return {
    exam: e, total: words.length, notStudied, notKept: all.length - words.length, pool,
    atRisk: pool.filter((p) => p.reps < PREP.reviewsPerWord).length,
    forecast: words.length ? recallSum / words.length : 1,
    daysLeft: Math.max(1, daysUntil(examDay)),
  };
}

export type PrepItem = { id: string; exam: string };

// Today's set (built once a day, then the same all day), merged across exams in prep.
// Rebuilt the same day only if the exams in prep change (one added, a date moved…).
export function todaysPrep(): PrepItem[] {
  const today = dayStart(Date.now());
  const exams = prepExams();
  if (!exams.length) return [];
  // v2 = review waves Part 1 rules (a set saved by older rules is rebuilt once)
  const key = 'v2|' + exams.map((e) => `${e.id}@${e.date}`).join(',');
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
  const endOfToday = today + DAY;
  const answeredToday = answeredSince(today);
  const now = nowTricky();
  const items: PrepItem[] = [];
  const taken = new Set<string>();
  for (const e of exams) {
    const p = examPrep(e, saved);
    const s = getCourseSettings(e.groupId);
    const gap = (p.daysLeft >= 4 ? PREP.minGapDays : 1) * DAY;
    const remaining = p.pool.reduce((n, w) => n + Math.max(0, PREP.reviewsPerWord - w.reps), 0);
    const cap = Math.max(PREP.minDailyCap, Math.ceil((p.pool.length * PREP.reviewsPerWord) / Math.max(1, s.prepDays)) * 2);
    const target = Math.min(cap, Math.ceil(remaining / p.daysLeft));
    const ready = p.pool
      .filter((w) =>
        w.reps < PREP.reviewsPerWord && !taken.has(w.word.id) && !answeredToday.has(w.word.id)
        && (w.lastRep === null || today - w.lastRep >= gap)
        && (saved.get(w.word.id)?.due ?? Infinity) >= endOfToday) // due today: Today's review covers it
      .sort((a, b) =>
        b.reps - a.reps // second reviews first
        || Number(now.has(b.word.id)) - Number(now.has(a.word.id)) // then words tricky now
        || a.recall - b.recall); // then the least likely to be remembered
    for (const w of ready.slice(0, target)) {
      items.push({ id: w.word.id, exam: e.id });
      taken.add(w.word.id);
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
  const answered = answeredSince(dayStart(Date.now()));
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

export function prepCard(): PrepCard | null {
  const exams = prepExams();
  if (!exams.length) return null;
  const items = todaysPrep();
  const answered = answeredSince(dayStart(Date.now()));
  const left = items.filter((i) => !answered.has(i.id)).length;
  const nearest = examPrep(exams[0]);
  const night = exams[0].date !== null && daysUntil(exams[0].date) === 1 && getCourseSettings(exams[0].groupId).prepNightBefore
    ? trickyInExam(exams[0]).now
    : [];
  const inSet = new Set(items.map((i) => i.exam));
  return {
    exams: exams.filter((e) => inSet.has(e.id)).length ? exams.filter((e) => inSet.has(e.id)) : [exams[0]],
    nearest, total: items.length, left,
    minutes: Math.max(1, Math.round((left * PREP.secondsPerWord) / 60)),
    nightBefore: night,
  };
}

// "Dec 22: about 88% of 420 words remembered · 31 at risk · 9 days of prep left"
export function forecastLine(p: ExamPrep): string {
  const date = p.exam.date !== null
    ? new Date(p.exam.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : 'Exam day';
  const parts = [
    `${date}: about ${Math.round(p.forecast * 100)}% of ${p.total} words remembered`,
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
