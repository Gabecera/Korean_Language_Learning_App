import { getCourseSettings } from './course-settings';
import { letterOf, nextGrade, shareOf, wholePct } from './grades';
import { partOn } from './sched-parts';
import { db, loadSavedCards } from './db';
import { MAX_BOOST_MIN, allBoosts, getBoost, putBoost, removeBoost, wordsPerNight } from './exam-boost';
import { KNOWN_RECALL, type Word } from '../data/words';
import { coversAll, dayStart, daysUntil, examHappenedAt, examMoment, examUnits, examWords, getExam, listExams, relativeDay, scopeLabel, studyDay, type Exam } from './exams';
import { examBlockCards } from './night';
import { PREP, examPrep, prepWindowDays, todaysPrep, type PrepWord } from './prep';
import { examDayRecall, recallChance, replayEarned } from './scheduler';
import { studyDayEnd } from './day';
import { listUnits, listUserGroups, listWordLinks } from './user-words';
import { isDev } from './dev';
import { isKo, locale, shortDate, t } from './i18n';

// Progress projection for one exam (Exams tab + exam details page, docs/plans/exams-tab.md).
// The same numbers as Home's exam pill (exam-status.ts). Bot findings Batch 4: the main number is the
// EXPECTED SCORE = the average predicted recall at exam time over ALL the exam's Keep words in scope
// (never-studied words count 0):
// - scoreNow = with only the reviews already scheduled (each counted as an Okay) → the "You" line, gear
// - score = scoreNow plus the prep reviews still planned for shaky words (they come in Wave 3) → the forecast
// - earned = the plain FSRS recall at exam time with NO more reviews (Batch 6b): what you've earned so far.
//   Every answer raises it (a new word 0 → R, a review grows stability and resets the clock); a skipped day
//   leaves it as it is (the forecast is what drops). On exam day it equals scoreNow. → the "You" line, the Earned bar, gear, THIS WEEK
// - goal = 90% expected score
// All three (and the You and forecast lines) are corrected by scoreBias(): your real results on earlier exams
// vs what the app expected then (docs/plans/exams-tab.md, "Forecast correction"). What's saved stays raw.
// - ready = words predicted at the course's prep target or more ("120 of 150 words solid", a detail line)
// Predictions are made for max(exam time (noon without one), now). On exam day no more reviews are
// assumed: the expected score is the plain FSRS recall at exam time (once it starts, right now). Chart lines (all 0–1): You (one point a day, SQLite
// exam_progress), Forecast (today → exam day, rising as the planned prep happens, flat before the
// prep window), Goal path (start → 90%).

export const GOAL_SHARE = 0.9; // the default target (A); each course picks its own (study schedule Batch 6)
// The share an exam aims at: its course's target grade (Course settings → TARGET GRADE)
export function goalShare(e: { groupId: string }): number {
  return partOn('goal') ? shareOf(getCourseSettings(e.groupId).goalGrade) : GOAL_SHARE;
}
const DAY = 86_400_000;
const CHART_DAYS = 30; // the chart never starts more than this many days before the exam
const BOOST_MIN_NIGHTS = 3; // "+N min a night" stays on at least this many nights once turned on
const PREP_HOUR = 20;  // planned prep reviews are assumed in the evening

db.execSync(`
  CREATE TABLE IF NOT EXISTS exam_progress (
    exam_id TEXT NOT NULL,
    day INTEGER NOT NULL,               -- local midnight
    ready INTEGER NOT NULL,             -- words ready on exam day (the latest count of the day)
    total INTEGER NOT NULL,             -- studied Keep words that day
    PRIMARY KEY (exam_id, day)
  );
`);
// Batch 4: the expected score that day (scoreNow, 0–1) and per unit (JSON { unitId: [recall sum, words] })
const progressColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(exam_progress)').map((c) => c.name);
if (!progressColumns.includes('score')) db.execSync('ALTER TABLE exam_progress ADD COLUMN score REAL');
if (!progressColumns.includes('units')) db.execSync('ALTER TABLE exam_progress ADD COLUMN units TEXT');
// Batch 6b: earned so far (no more reviews assumed), the latest value of the day
if (!progressColumns.includes('earned')) db.execSync('ALTER TABLE exam_progress ADD COLUMN earned REAL');

export type Point = { day: number; value: number };
type UnitSums = Record<string, [number, number]>; // unit id ('' = no unit) → [recall sum, words]

export type Projection = {
  exam: Exam;
  days: number;            // until exam day (0 = today, negative = past)
  words: number;           // Keep words in the exam's scope (the expected Grade's words)
  total: number;           // of those, studied
  notStudied: number;
  ready: number;           // studied words at the prep target or more on exam day ("solid")
  scoreNow: number;        // expected score with what's scheduled (0–1)
  earned: number;          // recall at exam time with no more reviews: earned so far (0–1, Batch 6b)
  score: number;           // expected score with the planned prep too: the forecast (0–1)
  goal: number;            // goalShare(e): the course's target grade
  short: boolean;          // score under the goal
  planned: number;         // pool words with prep reviews still planned
  pool: PrepWord[];        // still shaky, shakiest first
  hasPrep: boolean;        // this exam gets prep reviews (course settings)
  prepStart: number;       // first prep day (local midnight)
  history: Point[];        // You line (earned a day; scoreNow for rows before Batch 6b), up to today (or exam day for past exams)
  forecastLine: Point[];   // today → exam day
  goalLine: Point[];       // start → goal
  start: number;           // chart's first day
  boost: BoostState | null; // "Add 5 min tonight" (null = can't be offered: no prep, not in the window, exam day)
  amber: boolean;          // status color: short, unless the extra minutes on now get there
  milestones: Milestone[]; // the smaller exams on the way (unit quizzes), with their goals (docs/plans/exam-milestones.md)
  bias: number;            // the correction from your real results added to every number above (0 for past exams)
  biasFrom: number;        // how many results it comes from
  rawScore: number;        // the forecast before the correction (what saveExamScore keeps as score_expected)
  units: UnitShare[];      // each unit's part of rawScore, in course order ("Why 82%?" on the exam page)
};

// One unit of the exam: the average recall of its words on exam day, before the correction. id '' = not in a unit
export type UnitShare = { id: string; name: string; share: number; words: number };

function unitShares(e: Exam, sums: UnitSums): UnitShare[] {
  const left = new Map(Object.entries(sums).filter(([, [, n]]) => n > 0));
  const out: UnitShare[] = [];
  for (const u of listUnits(e.groupId)) {
    const x = left.get(u.id);
    if (!x) continue;
    out.push({ id: u.id, name: u.name, share: x[0] / x[1], words: x[1] });
    left.delete(u.id);
  }
  // Words with no unit, and units deleted since
  const rest = [...left.values()].reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  if (rest[1] > 0) out.push({ id: '', name: t('Not in a unit', '단원 없음'), share: rest[0] / rest[1], words: rest[1] });
  return out;
}

// A milestone on the way to a midterm / final: a smaller exam before it whose units are all inside it.
// Dec 13: in the big exam's own terms, so the diamonds climb toward 90%: goal = the big exam's average you
// need by that day = 90% × (its words in the units covered so far ÷ all its words). With 3 of 12 units done
// that's about 23%, then 38% … then 90% on exam day. value = the big exam's own line that day (past: what you
// had; later: the forecast), so a diamond under the line is reached.
export type Milestone = {
  exam: Exam;
  day: number;             // its date (local midnight)
  short: string;           // chart label: "Q3"
  scope: string;           // "Unit 3" / "4A"
  goal: number;            // the big exam's average needed by this day (goalShare × covered words ÷ all words)
  value: number | null;    // the big exam's line that day: past = what you had, later = the forecast
  past: boolean;
  ok: boolean;             // value reaches the goal; once the quiz has a real score: `adjusted` reaches it
  real: number | null;     // your real result on that quiz (realScore), past only
  expected: number | null; // N: the quiz's own expected score on its day (raw), past quizzes with a real score only
  adjusted: number | null; // R = X × S ÷ N (Dec 15, Gabe's formula): the big exam's readiness that day (X = value),
                           // scaled by how your real quiz score (S = real) compared with what the app expected (N)
  units: string[];         // the units covered by milestones so far
  words: number;           // Keep words in those units
  total: number;           // the big exam's Keep words (the goal's and value's denominator)
};

// Extra minutes a night (Part 3c-3, docs/plans/exam-boost.md; Batch 6: any 0–30 on a slider)
export type BoostState = {
  on: boolean;
  minutes: number;         // on: the chosen minutes; off: the offer (the fewest that reach the goal, else 30)
  forecast: number;        // expected score with them (0–1)
  reachable: boolean;      // that forecast reaches the goal
  tonight: number;         // words in tonight's round
  line: Point[];           // the chart's "With +5 min" line
  offToday: boolean;       // switched itself off today: back on track
  // For the slider (boostAt / minutesNeeded): what each studied word gains from 2 more reviews, biggest gain first
  // (also the order tonight's extra words are picked in, boostLeftToday)
  gains: { id: string; unit: string; gain: number }[];
  base: number;            // the forecast without extra minutes (= score)
  n: number;               // words the expected score is over
  nights: number;          // tonight through the night before the exam
  needed: number | null;   // the fewest minutes (1–30) that reach the goal; null = even 30 doesn't
};

// One saved count a day; the first time an exam is seen, earlier at-risk counts from the
// readiness bar (exam_readiness) fill in what they can (no score: not drawn)
function saveToday(e: Exam, ready: number, total: number, score: number, units: UnitSums, earned: number) {
  const today = dayStart(Date.now());
  const seen = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM exam_progress WHERE exam_id = ?', [e.id])?.n ?? 0;
  if (!seen) {
    for (const r of db.getAllSync<{ day: number; at_risk: number }>(
      'SELECT day, at_risk FROM exam_readiness WHERE exam_id = ? AND day < ?', [e.id, today],
    )) {
      db.runSync('INSERT OR IGNORE INTO exam_progress (exam_id, day, ready, total) VALUES (?, ?, ?, ?)',
        [e.id, r.day, Math.max(0, total - r.at_risk), total]);
    }
  }
  db.runSync('INSERT OR REPLACE INTO exam_progress (exam_id, day, ready, total, score, units, earned) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [e.id, today, ready, total, score, JSON.stringify(units), earned]);
}

// Past days the chart never saved (Dec 13): an exam's chart only saves from the first day it's worked out, so
// the days before (and any day the app wasn't opened) are rebuilt from the answer log (scheduler.ts
// replayEarned): each evening's Earned so far, from the first answer to any of its words, at most
// CHART_DAYS before the exam. Saved like a normal day (score = earned; no per-unit sums), so it's done once.
// Runs at most once a study day per exam (localStorage examHistory.<id>).
function backfillHistory(e: Exam, wordIds: string[], examAt: number) {
  const today = dayStart(Date.now());
  const key = `examHistory.${e.id}`;
  if (localStorage.getItem(key) === String(today)) return;
  localStorage.setItem(key, String(today));
  if (!wordIds.length) return;
  const examDay = dayStart(e.date!);
  const first = db.getFirstSync<{ t: number | null }>(
    `SELECT MIN(reviewed_at) AS t FROM review_log WHERE word_id IN (${wordIds.map(() => '?').join(',')})`, wordIds,
  )?.t;
  if (!first) return;
  const have = new Set(db.getAllSync<{ day: number }>(
    'SELECT day FROM exam_progress WHERE exam_id = ? AND earned IS NOT NULL', [e.id],
  ).map((r) => r.day));
  const days: number[] = [];
  const last = Math.min(today - DAY / 2, examDay - DAY / 2);
  for (let d = Math.max(dayStart(first), examDay - CHART_DAYS * DAY); d <= last; d = dayStart(d + DAY + DAY / 2)) {
    if (!have.has(d)) days.push(d);
  }
  if (!days.length) return;
  const values = replayEarned(wordIds, days.map((d) => studyDayEnd(d + DAY / 2)), examAt, getCourseSettings(e.groupId).examChangesSchedule);
  const n = wordIds.length;
  days.forEach((d, i) => {
    db.runSync(
      `INSERT INTO exam_progress (exam_id, day, ready, total, score, earned) VALUES (?, ?, 0, ?, ?, ?)
       ON CONFLICT(exam_id, day) DO UPDATE SET earned = excluded.earned, score = COALESCE(exam_progress.score, excluded.score)`,
      [e.id, d, n, values[i], values[i]],
    );
  });
}

type ProgressRow = { day: number; ready: number; total: number; score: number | null; units: string | null; earned: number | null };
function progressRows(examId: string, upTo: number): ProgressRow[] {
  return db.getAllSync<ProgressRow>(
    'SELECT day, ready, total, score, units, earned FROM exam_progress WHERE exam_id = ? AND day <= ? ORDER BY day', [examId, upTo],
  );
}

const cache = new Map<string, { at: number; date: number | null; value: Projection | null }>();

// After a real result changes (a score typed in, quiz misses saved): every number is worked out again
export function forgetProjections() {
  cache.clear();
  biasCache.clear();
  for (const fn of forgetListeners) fn();
}
// Others that keep numbers made from real results (course-plan.ts) forget them too
const forgetListeners: (() => void)[] = [];
export const onForgetProjections = (fn: () => void) => forgetListeners.push(fn);

// ---------- Forecast correction from your real results ----------
// FSRS's recall is an average over many learners; how a student actually does on a paper exam can sit well
// above or below it, and fairly steadily (simulator run 22: Danny 0 points off, Tom 36 points too high).
// So every exam that's over and has a real result teaches the app your own gap:
// - a midterm / final / other with a score typed in: score vs score_expected (the exam-day expected score)
// - a quiz with its missed words marked (or "I didn't miss any"): 1 − missed ÷ its words, vs its exam-day
//   expected score (the past exam's frozen projection)
// bias = Σ k·gap ÷ (Σ k + 0.5), k = 0.8 per newer result (recent ones count more; the first result moves
// the numbers by ⅔ of its gap), capped at ±BIAS_CAP. One correction for you, across courses. An exam only
// learns from results of exams before its day.
export type ExamResult = { exam: Exam; day: number; real: number; expected: number; gap: number };
const BIAS_DECAY = 0.8;
const BIAS_PRIOR = 0.5;
const BIAS_CAP = 0.35;
const biasCache = new Map<number, { at: number; value: { bias: number; from: number } }>();

const quizSkipped = (id: string) => localStorage.getItem(`home.quizNoMisses.${id}`) === '1'; // today.ts skipQuizMisses
function quizMissCount(id: string): number | null {
  try {
    return db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM quiz_misses WHERE exam_id = ?', [id])?.n ?? 0;
  } catch {
    return 0; // the table isn't made yet: no marks
  }
}

// Every exam that's over and has a real result, oldest first; only exams before `before` (local midnight)
// when given. Their expected score is always the raw one (an exam's own projection never asks for exams on or
// after its day, so this can't loop).
// Your real result on an exam that's over, 0–1: the score you typed (midterm / final / other), or for a quiz
// 1 − missed ÷ its words once you marked missed words (or "I didn't miss any"). null = no result yet.
export function realScore(e: Exam): number | null {
  if (e.kind !== 'quiz') return e.score !== null ? e.score / 100 : null;
  const missed = quizMissCount(e.id);
  if (!missed && !quizSkipped(e.id)) return null; // nothing marked
  const n = quizWordsAt(e).length;
  return n > 0 ? Math.max(0, 1 - (missed ?? 0) / n) : null;
}
// The quiz's words as they were when it was taken: words added to its units afterwards weren't on it
// (a unit's later sets used to lower a quiz's real score from 80% to 90%... or raise it). Built-in words count.
export function quizWordsAt(e: Exam) {
  const over = examHappenedAt(e) ?? Infinity;
  const added = new Map(db.getAllSync<{ id: string; created_at: number }>('SELECT id, created_at FROM user_words').map((r) => [r.id, r.created_at] as const));
  // A word linked into one of the quiz's units joined it on the day it was linked (one word in two units)
  const scope = new Set(examUnits(e, listUnits(e.groupId)).map((u) => u.id));
  const linkAt = new Map(listWordLinks().map((l) => [l.id, l.createdAt] as const));
  const joined = (w: Word) => {
    if (!w.places) return added.get(w.id) ?? 0;
    const at = w.places
      .filter((p) => (p.unitId ? scope.has(p.unitId) : coversAll(e)))
      .map((p) => (p.linkId ? linkAt.get(p.linkId) ?? 0 : added.get(w.id) ?? 0));
    return at.length ? Math.min(...at) : 0;
  };
  return examWords(e).filter((w) => joined(w) <= over);
}
// 0.85 → "85%": a real result, shown as it is (not capped at 99% like predictions)
// Rounded down, like pctNum, so the number never passes the letter next to it
export const realPct = (x: number) => `${wholePct(x)}%`;

// Just the real results of exams that are over, oldest first, without the expected score (no projection: cheap).
// course-plan.ts (study schedule Batch 6) only needs these.
export function realResults(): { exam: Exam; day: number; real: number }[] {
  const now = Date.now();
  const out: { exam: Exam; day: number; real: number }[] = [];
  for (const g of listUserGroups()) {
    for (const e of listExams(g.id)) {
      const over = examHappenedAt(e);
      if (e.date === null || over === null || over > now) continue;
      const real = realScore(e);
      if (real !== null) out.push({ exam: e, day: dayStart(e.date), real });
    }
  }
  return out.sort((a, b) => a.day - b.day);
}

export function examResults(before = Infinity): ExamResult[] {
  const now = Date.now();
  const out: ExamResult[] = [];
  for (const g of listUserGroups()) {
    for (const e of listExams(g.id)) {
      const over = examHappenedAt(e);
      if (e.date === null || over === null || over > now || dayStart(e.date) >= before) continue;
      const real = realScore(e);
      if (real === null) continue;
      let expected: number | null = e.kind === 'quiz' ? null : e.scoreExpected;
      if (expected === null) expected = projection(e)?.rawScore ?? null; // past: frozen at exam day
      if (expected === null) continue;
      out.push({ exam: e, day: dayStart(e.date), real, expected, gap: real - expected });
    }
  }
  return out.sort((a, b) => a.day - b.day);
}

// The correction for an exam on `examDay` (from results of exams before that day)
export function scoreBias(examDay: number): { bias: number; from: number } {
  const hit = biasCache.get(examDay);
  if (hit && Date.now() - hit.at < 3000) return hit.value;
  const rs = examResults(examDay);
  let sum = 0;
  let weight = 0;
  rs.forEach((r, i) => {
    const k = BIAS_DECAY ** (rs.length - 1 - i);
    sum += k * r.gap;
    weight += k;
  });
  const bias = rs.length ? Math.max(-BIAS_CAP, Math.min(BIAS_CAP, sum / (weight + BIAS_PRIOR))) : 0;
  const value = { bias, from: rs.length };
  biasCache.set(examDay, { at: Date.now(), value });
  return value;
}

// Development only (Settings → Developer tools): pretend every exam is a little short, so "Add 5 min tonight"
// can be tried without a real shortfall. Every studied word counts as stuck, so the extra minutes can help.
const PRETEND_KEY = 'dev.examShort';
export const getPretendShort = () => isDev() && localStorage.getItem(PRETEND_KEY) === '1';
export function setPretendShort(on: boolean) {
  if (on) localStorage.setItem(PRETEND_KEY, '1');
  else localStorage.removeItem(PRETEND_KEY);
  forgetProjections();
}

// The milestones of exam e (none for quizzes): see Milestone. `valueAt(day)` = the big exam's line that day
// (history for past days, the forecast later); `total` = its Keep words.
function milestonesFor(e: Exam, unitsWith: UnitSums, total: number, valueAt: (day: number) => number | null): Milestone[] {
  const G = goalShare(e);
  if (e.kind === 'quiz' || e.date === null || total <= 0) return [];
  const examDay = dayStart(e.date);
  const units = listUnits(e.groupId);
  const inside = new Set(examUnits(e, units).map((u) => u.id));
  const smaller = listExams(e.groupId)
    .filter((m) => m.id !== e.id && m.date !== null && dayStart(m.date) < examDay && !coversAll(m))
    .map((m) => ({ m, ids: examUnits(m, units).map((u) => u.id) }))
    .filter(({ ids }) => ids.length > 0 && ids.every((id) => inside.has(id)))
    .sort((a, b) => a.m.date! - b.m.date!);
  if (!smaller.length) return [];
  const today = dayStart(Date.now());
  const covered = new Set<string>();
  let quizNo = 0; // the last quiz label used
  return smaller.map(({ m, ids }) => {
    ids.forEach((id) => covered.add(id));
    const day = dayStart(m.date!);
    const value = valueAt(day);
    // The last number in its name ("Quiz 1A-2" → 2, "Quiz 7" → 7) while that keeps going up, else the next
    // number: after Q8 comes Q9, also when a new book's quizzes start again at 1
    const num = Number(m.name.match(/\d+/g)?.at(-1) ?? 0);
    if (m.kind === 'quiz') quizNo = num > quizNo && num < 100 ? num : quizNo + 1;
    const short = m.kind === 'quiz' ? `Q${quizNo}` : m.name.slice(0, 3);
    const words = [...covered].reduce((a, id) => a + (unitsWith[id]?.[1] ?? 0), 0);
    const goal = G * Math.min(1, words / total);
    const past = day < today;
    const real = past ? realScore(m) : null; // a quiz you marked: judged on its own score, not the app's guess
    const expected = real === null ? null : (m.kind === 'quiz' ? null : m.scoreExpected) ?? projection(m)?.rawScore ?? null;
    const adjusted = real !== null && expected && value !== null ? Math.min(1, (value * real) / expected) : null;
    const ok = adjusted !== null ? adjusted >= goal - 1e-9 : value !== null && value >= goal - 1e-9;
    return { exam: m, day, short, scope: scopeLabel(m, units), goal, value, past, ok, real, expected, adjusted, units: [...covered], words, total };
  });
}

// The next milestone still to come (null when all are past or there are none)
export const nextMilestone = (p: Projection): Milestone | null => p.milestones.find((m) => !m.past) ?? null;

// "Q3 · 38%": a milestone's chart pill
export const milestoneTag = (m: Milestone): string => `${m.short} · ${pct(m.goal)}`;

// null = no date, or none of its words studied yet. fresh = skip the 3-second cache (right after answers)
export function projection(e: Exam, saved = loadSavedCards(), fresh = false): Projection | null {
  const hit = cache.get(e.id);
  if (!fresh && hit && hit.date === e.date && Date.now() - hit.at < 3000) return hit.value;
  const value = build(e, saved);
  cache.set(e.id, { at: Date.now(), date: e.date, value });
  return value;
}

// `count` review times spread evenly over the days from..to (local midnights), in the evening
function spread(count: number, from: number, to: number): number[] {
  if (count <= 0 || to < from) return [];
  const days = Math.round((to - from) / DAY) + 1;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = count === 1 ? Math.floor((days - 1) / 2) : Math.round((i * (days - 1)) / (count - 1));
    const d = new Date(from + k * DAY);
    d.setHours(PREP_HOUR, 0, 0, 0);
    out.push(d.getTime());
  }
  return out;
}

function build(e: Exam, saved: ReturnType<typeof loadSavedCards>): Projection | null {
  const G = goalShare(e);
  if (e.date === null) return null;
  const examDay = dayStart(e.date);
  const today = dayStart(Date.now());
  const days = daysUntil(examDay);
  const windowDays = prepWindowDays(e);
  const hasPrep = windowDays > 0;
  const prepStart = examDay - windowDays * DAY;

  // A past exam: frozen at exam day (its saved counts only)
  if (days < 0) {
    const rows = progressRows(e.id, examDay);
    const last = rows.at(-1);
    if (!last || last.total <= 0) return null;
    const scored = rows.filter((r) => r.score !== null);
    // Rows from before Batch 4 have no score: then the old ready share stands in
    const h: Point[] = scored.length ? scored.map((r) => ({ day: r.day, value: r.earned ?? r.score! })) : rows.map((r) => ({ day: r.day, value: r.total ? r.ready / r.total : 0 }));
    const final = h.at(-1)!.value;
    // Its milestones too (the quizzes on the way, what you had on each): word counts per unit from the last
    // saved day; days the chart never saved have no value
    let unitsLast: UnitSums = {};
    try { unitsLast = JSON.parse([...rows].reverse().find((r) => r.units)?.units ?? '{}') as UnitSums; } catch {}
    const counted = Object.values(unitsLast).reduce((a, u) => a + u[1], 0);
    const valueAt = (day: number) => [...h].reverse().find((pt) => pt.day <= day)?.value ?? null;
    const milestones = milestonesFor(e, unitsLast, counted, valueAt).filter((m) => m.day >= h[0].day);
    const goalLine: Point[] = [{ day: h[0].day, value: Math.min(h[0].value, milestones[0]?.goal ?? G) }];
    for (const m of milestones) if (m.day > h[0].day) goalLine.push({ day: m.day, value: m.goal });
    goalLine.push({ day: examDay, value: G });
    return {
      exam: e, days, words: last.total, total: last.total, notStudied: 0, ready: last.ready, scoreNow: final, earned: final, score: final,
      goal: G, short: final < G, planned: 0, pool: [], hasPrep, prepStart, boost: null,
      amber: (realScore(e) ?? final) < G, // your real score decides the color once it's in
      history: h, forecastLine: [], goalLine, start: h[0].day,
      milestones, bias: 0, biasFrom: 0, rawScore: final, units: unitShares(e, unitsLast),
    };
  }

  const p = examPrep(e, saved);
  const total = p.total - p.notStudied;
  if (total <= 0) return null;
  const ready = total - p.pool.length;
  const now = Date.now();
  const moment = examMoment(e)!;
  const at = Math.max(moment, now);
  // On exam day no more reviews are assumed (an overdue word isn't counted as reviewed before the exam):
  // the plain FSRS recall at exam time, or right now once it has started
  const examDay_ = days === 0;
  const predict = (fsrs: string, extra: number[] = []) => (examDay_ ? recallChance(fsrs, at) : examDayRecall(fsrs, at, now, extra));

  // Planned prep: each pool word's remaining prep reviews, spread over the prep days left
  const firstPrep = Math.max(today, prepStart);
  const lastPrep = examDay - DAY;
  const planning = hasPrep && days > 0;
  const poolBy = new Map(p.pool.map((w) => [w.word.id, w]));
  const planned = planning ? p.pool.filter((w) => w.reps < PREP.reviewsPerWord).length : 0;
  // Batch 3: every other studied word not shown in the window yet gets 1 prep review, as many as the Exam
  // words block has room for before the exam (longest unseen first, as prep.ts picks them)
  const poolLeft = p.pool.reduce((a, w) => a + Math.max(0, w.need - w.reps), 0);
  const unseenRoom = planning ? Math.max(0, examBlockCards(e.groupId, 0) * days - poolLeft) : 0;
  const unseenPlanned = new Set([...p.unseen].sort((a, b) => a.lastSeen - b.lastSeen).slice(0, unseenRoom).map((w) => w.word.id));

  type Scored = { id: string; unit: string; fsrs: string | null; now: number; withPrep: number; earned: number };
  const scored: Scored[] = p.words.map((w) => {
    const card = saved.get(w.id);
    if (!card) return { id: w.id, unit: w.unitId ?? '', fsrs: null, now: 0, withPrep: 0, earned: 0 };
    const r = predict(card.fsrs);
    const pw = poolBy.get(w.id);
    const left = planning && pw ? Math.max(0, PREP.reviewsPerWord - pw.reps) : unseenPlanned.has(w.id) ? 1 : 0;
    return { id: w.id, unit: w.unitId ?? '', fsrs: card.fsrs, now: r, earned: examDay_ ? r : recallChance(card.fsrs, at), withPrep: left ? predict(card.fsrs, spread(left, firstPrep, lastPrep)) : r };
  });
  // Words marked "I know it" count as known (KNOWN_RECALL), so marking one never lowers the grade. No card:
  // never in the pool, the slider's gains or the shaky lists
  for (const w of examWords(e)) {
    if (w.track === 'known') scored.push({ id: w.id, unit: w.unitId ?? '', fsrs: null, now: KNOWN_RECALL, withPrep: KNOWN_RECALL, earned: KNOWN_RECALL });
  }
  const n = Math.max(1, scored.length);
  const rawNow = scored.reduce((a, x) => a + x.now, 0) / n;
  const rawEarned = Math.min(rawNow, scored.reduce((a, x) => a + x.earned, 0) / n);
  const rawScore = scored.reduce((a, x) => a + x.withPrep, 0) / n;
  // The correction from your real results (see scoreBias); what's saved below stays raw
  const { bias, from: biasFrom } = scoreBias(examDay);
  const adj = (v: number) => Math.max(0, Math.min(1, v + bias));
  const scoreNow = adj(rawNow);
  const earned = Math.min(scoreNow, adj(rawEarned));
  const pretend = getPretendShort();
  const score = pretend ? Math.min(adj(rawScore), G - 0.04) : adj(rawScore); // (can be under today's: test only)
  const unitsNow: UnitSums = {};
  const unitsWith: UnitSums = {};
  for (const x of scored) {
    const a = (unitsNow[x.unit] ??= [0, 0]);
    a[0] += x.now; a[1]++;
    const b = (unitsWith[x.unit] ??= [0, 0]);
    b[0] += x.withPrep; b[1]++;
  }
  // Exam day's saved count is what the trophy uses: with a time, it stops at the exam (studying after it
  // doesn't count); without one the app can't know, so the day's last count stands
  if (!(days === 0 && e.time !== null && now >= moment)) saveToday(e, ready, total, rawNow, unitsNow, rawEarned);
  noteDayStart(e.id, scoreNow);
  backfillHistory(e, p.words.map((w) => w.id), moment);

  const rows = progressRows(e.id, today);
  const h = rows.filter((r) => r.score !== null && r.day >= examDay - CHART_DAYS * DAY).map((r) => ({ day: r.day, value: adj(r.earned ?? r.score!) }));
  const start = Math.min(h[0]?.day ?? today, today);

  // Forecast: the planned prep lifts the score evenly over the prep days left (exam day has no prep)
  const prepDaysLeft = Math.max(1, Math.round((examDay - firstPrep) / DAY));
  const ramp = (d: number) => (d <= firstPrep ? 0 : Math.min(1, Math.round((d - firstPrep) / DAY) / prepDaysLeft));
  const forecastLine: Point[] = [];
  // From what you've earned today to the forecast on exam day: the scheduled reviews close the gap evenly
  // (Batch 6b), and the planned prep lifts it as before
  const span = Math.max(1, Math.round((examDay - today) / DAY));
  for (let d = today; d <= examDay; d += DAY) {
    const t = Math.min(1, Math.round((d - today) / DAY) / span);
    forecastLine.push({ day: d, value: earned + (scoreNow - earned) * t + (score - scoreNow) * ramp(d) });
  }
  if (forecastLine.length) forecastLine[forecastLine.length - 1].value = score;

  const first = h[0] ?? { day: today, value: earned };
  const pool = [...p.pool].sort((a, b) => Number(b.tricky) - Number(a.tricky) || a.recall - b.recall);
  const short = score < G;

  // Extra minutes: they can fix "stuck" words (had their prep reviews, still shaky; the forecast
  // doesn't plan more for them). Like prep, each gets 2 more reviews on different days.
  let boost: BoostState | null = null;
  const saved_ = getBoost(e.id);
  // Dec 15: quizzes without prep get the slider too (same window: prep days before the quiz). With no prep
  // reviews planned, every shaky pool word is "stuck": the extra minutes are its only extra reviews
  // Dec 15 (later): any exam with a day or more left gets the slider, however far away. Before the prep
  // window no word has had its prep reviews, so every shaky pool word counts as stuck then too
  const offerable = days >= 1;
  if (saved_) {
    if (saved_.offDay !== undefined) {
      if (saved_.offDay !== today) removeBoost(e.id); // yesterday's "back on track" note is done
    } else if (!offerable) removeBoost(e.id);      // exam day, or out of the window
    // Back on track: off, and the card says so today. Not before it's been on 3 nights (study schedule
    // Batch 3): the evening's homework could lift the forecast past the goal the night it was turned on,
    // and the student got none of the extra words (Rosa: 95% with them, 75% without)
    else if (!short && today - dayStart(saved_.since) >= BOOST_MIN_NIGHTS * DAY) putBoost(e.id, { ...saved_, offDay: today });
  }
  const b = getBoost(e.id);
  if (offerable) {
    // What two more reviews do for each studied word, biggest gain first. Dec 15: every studied word counts,
    // not only shaky pool words done with prep: before, early in the prep window that was no word at all and
    // the slider moved the Expected Grade by 0; then only pool words (75–85% already) counted, so +10 min
    // used them all up and +30 min changed nothing more. A word still in prep gets its 2 extra reviews on top
    // of the prep reviews left (spread over the prep days); any other word, 2 more from tonight
    const twice = spread(2, today, lastPrep);
    const gains = scored
      .filter((x) => x.fsrs !== null)
      .map((x) => {
        const left = planning ? Math.max(0, PREP.reviewsPerWord - (poolBy.get(x.id)?.reps ?? 0)) : 0;
        const extra = left && poolBy.has(x.id) ? [...spread(left, firstPrep, lastPrep), ...twice].sort((a, b) => a - b) : twice;
        return { id: x.id, unit: x.unit, gain: Math.max(0, predict(x.fsrs!, extra) - x.withPrep) };
      })
      .filter((g) => g.gain >= 0.005) // half a point or more: words already sure don't take up minutes
      .sort((a, b2) => b2.gain - a.gain);
    const nights = days; // tonight through the night before the exam
    const kit = { goal: G, gains, base: score, n, nights, pretend, forecastLine, today };
    let needed: number | null = null;
    for (let m = 1; m <= MAX_BOOST_MIN && needed === null; m++) if (forecastWith(kit, m) >= G) needed = m;
    const on = !!b && !b.offDay;
    const minutes = on ? b!.minutes : needed ?? MAX_BOOST_MIN;
    const bf = forecastWith(kit, minutes);
    boost = {
      on, minutes, forecast: bf, reachable: bf >= G, line: lineWith(kit, bf), offToday: b?.offDay === today,
      tonight: on && b!.day === today && b!.ids ? b!.ids.length : wordsPerNight(minutes),
      gains, base: score, n, nights, needed,
    };
  }
  // Milestones (unit quizzes on the way): the goal path reaches 90% at the first one and stays there
  const historyPts = h.length ? h : [{ day: today, value: earned }];
  // The big exam's line on a day: the last saved day up to it (past), else the forecast for that day
  const valueAt = (day: number): number | null => {
    if (day < today) return [...historyPts].reverse().find((pt) => pt.day <= day)?.value ?? null;
    return forecastLine.find((pt) => pt.day >= day)?.value ?? score;
  };
  const milestones = milestonesFor(e, unitsWith, scored.length, valueAt);
  // The goal path climbs through the milestones' goals to 90% on exam day
  const later = milestones.filter((m) => m.day > first.day);
  const goalLine: Point[] = [{ day: first.day, value: Math.min(first.value, later[0]?.goal ?? G) }];
  for (const m of later) goalLine.push({ day: m.day, value: m.goal });
  goalLine.push({ day: examDay, value: G });
  return {
    exam: e, days, words: scored.length, total, notStudied: p.notStudied, ready, scoreNow, earned, score, goal: G, short,
    planned, pool, hasPrep, prepStart, history: historyPts,
    forecastLine, goalLine, start, milestones, bias, biasFrom, rawScore, units: unitShares(e, unitsWith),
    boost, amber: short && !(boost?.on && boost.reachable),
  };
}

// ---------- The minutes slider (Batch 6) ----------

type BoostKit = { goal: number; gains: { id: string; unit: string; gain: number }[]; base: number; n: number; nights: number; pretend?: boolean; forecastLine: Point[]; today: number };

// The forecast with m extra minutes a night: like prep, each fixed stuck word gets 2 more reviews, so
// m minutes fix wordsPerNight(m) × nights ÷ 2 of them, shakiest first
function forecastWith(k: BoostKit, m: number): number {
  if (m <= 0) return k.base;
  const fix = Math.min(k.gains.length, Math.floor((wordsPerNight(m) * k.nights) / PREP.reviewsPerWord));
  const gain = k.gains.slice(0, fix).reduce((a, g) => a + g.gain, 0) / k.n;
  return Math.min(1, k.pretend ? Math.max(k.base + gain, k.goal + 0.01) : k.base + gain);
}

// The chart's "With +N min" line: the forecast line plus the gain, growing night by night
function lineWith(k: BoostKit, bf: number): Point[] {
  const extra = bf - k.base;
  return k.forecastLine.map((pt, i) => ({
    day: pt.day,
    value: i === k.forecastLine.length - 1 ? bf : pt.value + (extra * Math.round((pt.day - k.today) / DAY)) / Math.max(1, k.nights),
  }));
}

const kitOf = (p: Projection): BoostKit | null => p.boost
  ? { goal: p.goal, gains: p.boost.gains, base: p.boost.base, n: p.boost.n, nights: p.boost.nights, pretend: getPretendShort(), forecastLine: p.forecastLine, today: dayStart(Date.now()) }
  : null;

// A milestone with m minutes: its units' stuck words, as many as the nights until it allow
function milestoneWith(p: Projection, ms: Milestone, m: number): Milestone {
  if (!p.boost || ms.past || ms.value === null || m <= 0 || ms.total <= 0) return ms;
  const nights = Math.max(0, Math.round((ms.day - dayStart(Date.now())) / DAY));
  const fix = Math.floor((wordsPerNight(m) * nights) / PREP.reviewsPerWord);
  // Over the whole exam, like the line: the stuck words fixed by that day, shakiest first
  const gain = p.boost.gains.slice(0, fix).reduce((a, g) => a + g.gain, 0) / ms.total;
  const value = Math.min(1, ms.value + gain);
  return { ...ms, value, ok: value >= ms.goal - 1e-9 };
}

export type BoostView = { minutes: number; forecast: number; gain: number; line: Point[]; milestones: Milestone[]; reachable: boolean };

// What the page shows while the slider is at m (no saving, no rebuilding)
export function boostAt(p: Projection, m: number): BoostView | null {
  const k = kitOf(p);
  if (!k) return null;
  const forecast = forecastWith(k, m);
  return {
    minutes: m, forecast, gain: forecast - k.base, line: lineWith(k, forecast),
    milestones: p.milestones.map((ms) => milestoneWith(p, ms, m)), reachable: forecast >= p.goal,
  };
}

// The fewest extra minutes (0–30) that reach a milestone's goal, or the exam's (no milestone); null = even 30 won't
export function minutesNeeded(p: Projection, ms: Milestone | null = null): number | null {
  const k = kitOf(p);
  if (!k) return null;
  for (let m = 0; m <= MAX_BOOST_MIN; m++) {
    if (ms ? milestoneWith(p, ms, m).ok : forecastWith(k, m) >= p.goal) return m;
  }
  return null;
}

// "Quiz 3 Fri needs +7 min a night" / "Even 30 min won't quite reach 90% by Dec 18. It would get you to 86%."
export function needsLine(p: Projection): string | null {
  // Dec 15: about the exam's own Expected Grade, not the next milestone: the minutes that reach the next
  // letter Grade above the forecast (A at 90% while short)
  const k = kitOf(p);
  if (!p.boost || !k) return null;
  const target = nextGrade(p.score);
  if (!target) return null; // A+ already
  const date = shortDate(p.exam.date!);
  const name = examHeadingShort(p.exam);
  let m: number | null = null;
  for (let x = 1; x <= MAX_BOOST_MIN && m === null; x++) if (forecastWith(k, x) >= target.at - 1e-9) m = x;
  const goal = `${target.key} · ${Math.round(target.at * 100)}%`;
  if (m !== null) return t(`+${m} min a night: ${name} Expected Grade ${goal} by ${date}`, `매일 밤 +${m}분: ${date}까지 ${name} 예상 성적 ${goal}`);
  const best = forecastWith(k, MAX_BOOST_MIN);
  return t(`Even ${MAX_BOOST_MIN} min won’t quite reach ${goal} by ${date}. It would get you to ${letterOf(best)} · ${pct(best)}.`,
    `매일 ${MAX_BOOST_MIN}분을 더해도 ${date}까지 ${goal}에는 조금 못 미쳐요. ${letterOf(best)} · ${pct(best)}까지 오를 수 있어요.`);
}

// "Midterm" / "중간고사", or the exam's own name
export const examHeadingShort = (e: Exam) => (isKo() ? KO[e.kind] : EN[e.kind]) ?? e.name;

// ---------- Gear checkpoints and tonight's gain (Part 3c-4, docs/plans/exam-gear-buds.md) ----------

// Earned so far (the details page's bar; Batch 6b, was scoreNow). Each checkpoint reached = one
// piece of gear (plant: a bud opens). It can drop back after misses or when words are added: then it's just not earned, no message.
// Dec 15: one per letter grade (C 70 · B 80 · A 90 · A+ 95, lib/grades.ts); was Shield 70 · Helmet 85 · Sword 95
export const CHECKPOINTS = [
  { key: 'shield', label: t('Shield', '방패'), at: 0.7, grade: 'C' },
  { key: 'helmet', label: t('Helmet', '투구'), at: 0.8, grade: 'B' },
  { key: 'sword', label: t('Sword', '검'), at: 0.9, grade: 'A' },
  { key: 'banner', label: t('Banner', '깃발'), at: 0.95, grade: 'A+' },
] as const;
export type GearKey = (typeof CHECKPOINTS)[number]['key'];

export const gearShare = (p: Pick<Projection, 'earned'>) => p.earned;
export const earnedGear = (share: number) => CHECKPOINTS.map((cp) => share >= cp.at);

// The first count of each day, per exam (localStorage, phone only): "tonight" starts there
type DayStart = { day: number; score?: number }; // (older entries had ready/total: ignored)
const START_KEY = 'examReady.start';
function dayStarts(): Record<string, DayStart> {
  try {
    return JSON.parse(localStorage.getItem(START_KEY) ?? '{}') as Record<string, DayStart>;
  } catch {
    return {};
  }
}
function noteDayStart(examId: string, score: number) {
  const today = dayStart(Date.now());
  const all = dayStarts();
  if (all[examId]?.day === today) return;
  for (const id of Object.keys(all)) if (all[id].day !== today) delete all[id]; // only today's are needed
  all[examId] = { day: today, score };
  localStorage.setItem(START_KEY, JSON.stringify(all));
}

export type TonightGain = {
  exam: Exam;
  before: number;          // Expected now at the start of today (0–1)
  after: number;           // now
  earned: GearKey[];       // checkpoints crossed tonight, not announced before
};

const PREVIEW_GAIN_KEY = 'dev.readyGain';
export const getPreviewGain = () => isDev() && localStorage.getItem(PREVIEW_GAIN_KEY) === '1';
export function setPreviewGain(on: boolean) {
  if (on) localStorage.setItem(PREVIEW_GAIN_KEY, '1');
  else localStorage.removeItem(PREVIEW_GAIN_KEY);
}

const SHOWN_KEY = 'examReady.shown'; // the day the bar was last shown: once a night
const gearKey = (examId: string) => `examGear.${examId}`;

// For the last wave's "Watered today ✓": tonight's gain for the Home pill's exam, at most once a
// day, and only when it went up by 1 point or more. Nothing negative, ever.
export function tonightGain(e: Exam | null): TonightGain | null {
  if (!e) return null;
  const today = dayStart(Date.now());
  const p = projection(e, loadSavedCards(), true);
  // Development only (Settings → Developer tools): show it every time, as if tonight added 6%
  if (getPreviewGain() && p && p.days >= 0) {
    const after = gearShare(p);
    const before = Math.max(0, after - 0.06);
    return { exam: e, before, after, earned: CHECKPOINTS.filter((cp) => before < cp.at && after >= cp.at).map((cp) => cp.key) };
  }
  if (Number(localStorage.getItem(SHOWN_KEY)) === today) return null;
  const start = dayStarts()[e.id];
  if (!p || p.days < 0 || !start || start.day !== today || start.score === undefined) return null;
  const before = start.score;
  const after = gearShare(p);
  if (pctNum(after) - pctNum(before) < 1) return null;
  const announced = new Set((localStorage.getItem(gearKey(e.id)) ?? '').split(',').filter(Boolean));
  const earned = CHECKPOINTS.filter((cp) => before < cp.at && after >= cp.at && !announced.has(cp.key)).map((cp) => cp.key);
  localStorage.setItem(SHOWN_KEY, String(today));
  if (earned.length) localStorage.setItem(gearKey(e.id), [...announced, ...earned].join(','));
  return { exam: e, before, after, earned };
}

// Turn the extra minutes on/off (the details page). The cached projection is dropped so the page redraws.
// Study schedule Batch 6: the target-grade question, "You're on track for a B. Add 5 minutes a night to reach
// an A?" Shown while the forecast is under the course's target, the extra minutes are offered but off, and No
// wasn't tapped for this exam and target letter. `tonightMin` / `nightMin` = tonight's plan and the night's
// minutes (Vocab time): when the minutes needed don't fit (or even 30 don't reach it), it only says so.
export type GoalAsk = { exam: Exam; text: string; minutes: number; canAdd: boolean; key: string };
export function goalQuestion(p: Projection, tonightMin: number, nightMin: number): GoalAsk | null {
  if (!partOn('goal') || !p.short || !p.boost || p.boost.on || p.days < 1) return null;
  const goal = getCourseSettings(p.exam.groupId).goalGrade;
  const key = `goalAsk.${p.exam.id}.${goal}`;
  if (localStorage.getItem(key)) return null;
  const now = letterOf(p.score);
  const m = p.boost.minutes;
  if (!p.boost.reachable || tonightMin + m > nightMin) {
    return { exam: p.exam, minutes: m, canAdd: false, key, text: t(`You're on track for ${article(now)} ${now}. ${article(goal, true)} ${goal} would need more than your ${nightMin} minutes a night.`, `지금은 ${now}를 받을 것 같아요. ${goal}를 받으려면 매일 밤 ${nightMin}분보다 더 필요해요.`) };
  }
  return { exam: p.exam, minutes: m, canAdd: true, key, text: t(`You're on track for ${article(now)} ${now}. Add ${m} ${m === 1 ? 'minute' : 'minutes'} a night to reach ${article(goal)} ${goal}?`, `지금은 ${now}를 받을 것 같아요. 매일 밤 ${m}분 더 해서 ${goal}를 목표로 할까요?`) };
}
const article = (letter: string, cap = false) => (/^[AEF]/.test(letter) ? (cap ? 'An' : 'an') : (cap ? 'A' : 'a'));
export const dismissGoalQuestion = (q: GoalAsk) => localStorage.setItem(q.key, String(Date.now()));

export function startBoost(e: Exam, minutes: number) {
  putBoost(e.id, { minutes, since: Date.now() });
  cache.delete(e.id);
}
export function stopBoost(e: Exam) {
  removeBoost(e.id);
  cache.delete(e.id);
}

// Tonight's extra words for every exam with the minutes on, not answered yet (budget.ts puts them in
// Wave 3, like prep). Picked once a day in the slider's order (biggest gain from 2 more reviews first);
// never words in `exclude` (tonight's waves) or today's prep set.
export function boostLeftToday(exclude: Set<string>): { id: string; exam: string }[] {
  const all = allBoosts();
  if (!Object.keys(all).length) return [];
  const today = studyDay(); // tonight's words stay the same past midnight
  const taken = new Set([...exclude, ...todaysPrep().map((i) => i.id)]);
  const out: { id: string; exam: string }[] = [];
  for (const id of Object.keys(all)) {
    const e = getExam(id);
    if (!e) {
      removeBoost(id);
      continue;
    }
    const p = projection(e); // may switch it off
    const b = getBoost(id);
    if (!p?.boost?.on || !b) continue;
    let ids = b.day === today && b.ids ? b.ids : null;
    if (!ids) {
      ids = p.boost.gains.map((g) => g.id).filter((w) => !taken.has(w)).slice(0, wordsPerNight(b.minutes));
      putBoost(id, { ...b, day: today, ids });
    }
    for (const w of ids) {
      if (!taken.has(w)) out.push({ id: w, exam: id });
      taken.add(w);
    }
  }
  const answered = new Set(db.getAllSync<{ word_id: string }>(
    `SELECT DISTINCT word_id FROM review_log WHERE mode IN ('review', 'prep', 'cram', 'makeup', 'early') AND reviewed_at >= ?`, [today],
  ).map((r) => r.word_id));
  return out.filter((i) => !answered.has(i.id));
}

const examWord = (e: Exam) => (isKo() ? KO[e.kind] ?? (e.kind === 'quiz' ? '퀴즈' : '시험') : (EN[e.kind] ?? (e.kind === 'quiz' ? 'quiz' : 'exam')).toLowerCase());

// 0.92 → 92. A predicted or earned exam number never shows above 99: recall is never certain, and
// "100%" after a cram looked like a promise the real scores (84–92%) didn't keep. Real scores you
// type in are shown as they are.
// Rounded down (Dec 18): 89.6% is "B · 89%", never "B · 90%"
export const pctNum = (x: number) => Math.min(99, wholePct(x));
// 0.92 → "92%" (capped at 99%, see pctNum)
export const pct = (x: number) => `${pctNum(x)}%`;

// "On track: about 92% by Dec 30" / "A little short: about 84% (goal 90%)"
export function statusText(p: Projection): { title: string; detail: string } {
  const date = shortDate(p.exam.date!);
  const goal = pct(p.goal);
  if (p.days < 0) {
    const r = realScore(p.exam);
    // Your real score, once it's in, is the headline: reached = 90% or more; under it, no congratulations,
    // just what happens next (the forecast aims lower, missed words come first)
    if (r !== null && r >= p.goal - 1e-9) {
      return { title: t(`Your Grade ${letterOf(r)} · ${realPct(r)} · goal reached ✓`, `내 성적 ${letterOf(r)} · ${realPct(r)} · 목표 달성 ✓`), detail: t(`The app expected ${pct(p.score)}. Great work!`, `앱의 예상은 ${pct(p.score)}였어요. 수고했어요!`) };
    }
    if (r !== null) {
      const marked = (quizMissCount(p.exam.id) ?? 0) > 0;
      return {
        // The goal moved to the detail (Dec 15): a passing Grade shouldn't read like a warning
        title: t(`Your Grade ${letterOf(r)} · ${realPct(r)}`, `내 성적 ${letterOf(r)} · ${realPct(r)}`),
        detail: t(`Goal A · ${goal}. The app expected ${pct(p.score)}, so it now aims ${r < p.score ? 'lower' : 'higher'} for your next exams.`, `목표 A · ${goal}. 앱은 ${pct(p.score)}를 예상했어요. 그래서 다음 시험부터는 예상을 ${r < p.score ? '낮춰' : '높여'} 잡아요.`)
          + (marked ? t(' Your missed words are tricky now and come first in your reviews.', ' 틀린 단어는 어려운 단어가 되어 복습에 먼저 나와요.')
            : t(' Mark the words you missed so they come first in your reviews.', ' 틀린 단어를 표시하면 복습에 먼저 나와요.')),
      };
    }
    // No real grade yet (Dec 15): say how to add it, so the real result can show here
    const add = p.exam.kind === 'quiz'
      ? t(' Mark the words you missed to see your real Grade here.', ' 틀린 단어를 표시하면 실제 성적이 여기 나와요.')
      : t(' Add your real Grade in Edit exam to see it here.', ' 시험 편집에서 실제 성적을 넣으면 여기 나와요.');
    // The title says plainly that the real Grade is missing; what the app expected goes in the detail
    return {
      title: t('Exam done · your Grade isn’t in yet', '시험 끝 · 아직 성적이 없어요'),
      detail: t(`The app expected ${letterOf(p.score)} · ${pct(p.score)} on exam day.`, `앱의 시험 날 예상은 ${letterOf(p.score)} · ${pct(p.score)}였어요.`) + add,
    };
  }
  if (p.days === 0) return { title: t(`Expected Grade today: ${pct(p.score)}`, `오늘 예상 성적: ${pct(p.score)}`), detail: t('Good luck!', '화이팅!') };
  // Words never studied count 0: the extra minutes can't help them, homework does
  const unstudied = p.notStudied > 0 ? t(` ${p.notStudied} ${p.notStudied === 1 ? 'word isn’t' : 'words aren’t'} studied yet: homework brings ${p.notStudied === 1 ? 'it' : 'them'} in.`,
    ` 아직 공부하지 않은 단어 ${p.notStudied}개는 숙제로 배우게 돼요.`) : '';
  const b = p.boost;
  if (b?.on) {
    const tonight = b.tonight ? t(`Tonight: ${b.tonight} shaky ${examWord(p.exam)} words in your words to keep fresh.`, `오늘 밤: 불안한 ${examWord(p.exam)} 단어 ${b.tonight}개가 기억 유지에 들어 있어요.`)
      : t('Tonight’s extra words are done ✓', '오늘 밤 추가 단어 완료 ✓');
    return b.reachable
      ? { title: t(`On track with +${b.minutes} min a night: about ${pct(b.forecast)}`, `매일 밤 +${b.minutes}분으로 순조로워요: 약 ${pct(b.forecast)}`), detail: tonight }
      : { title: t(`About ${pct(b.forecast)} with +${b.minutes} min (goal ${goal})`, `+${b.minutes}분으로 약 ${pct(b.forecast)} (목표 ${goal})`), detail: tonight + t(' Your shakiest words come first.', ' 가장 불안한 단어부터 나와요.') + unstudied };
  }
  if (p.short) {
    const title = t(`A little short: about ${pct(p.score)} (goal ${goal})`, `조금 부족해요: 약 ${pct(p.score)} (목표 ${goal})`);
    if (b) {
      return {
        title,
        detail: b.reachable
          ? t(`${b.minutes} extra minutes a night on your shakiest ${examWord(p.exam)} words gets you to about ${pct(b.forecast)}.`, `매일 밤 ${b.minutes}분씩 불안한 ${examWord(p.exam)} 단어를 더 하면 약 ${pct(b.forecast)}까지 올라요.`)
          : t(`Even ${b.minutes} min won’t quite reach ${goal} by ${date}. It would get you to ${pct(b.forecast)}.`, `${b.minutes}분을 더해도 ${date}까지 ${goal}에는 조금 못 미쳐요. ${pct(b.forecast)}까지 오를 수 있어요.`) + unstudied,
      };
    }
    return {
      title,
      detail: (!p.hasPrep
        ? t('Prep reviews are off for this exam. Exam review on its words helps.', '이 시험은 대비 복습이 꺼져 있어요. 시험 단어 복습이 도움이 돼요.')
        : t(`Prep starts ${shortDate(p.prepStart)}: a few minutes a night on your shakiest words.`, `${shortDate(p.prepStart)}부터 대비 시작: 매일 밤 몇 분씩 불안한 단어를 복습해요.`)) + unstudied,
    };
  }
  if (b?.offToday) return { title: t(`Back on track: about ${pct(p.score)} by ${date}`, `다시 순조로워요: ${date}까지 약 ${pct(p.score)}`), detail: t('So the extra minutes are off ✓ Keep doing your nightly waves.', '그래서 추가 시간은 껐어요 ✓ 매일 밤 웨이브만 계속하세요.') };
  return { title: t(`On track: about ${pct(p.score)} by ${date}`, `순조로워요: ${date}까지 약 ${pct(p.score)}`), detail: t('Keep doing your nightly waves. No cramming needed.', '매일 밤 웨이브만 계속하세요. 벼락치기는 필요 없어요.') };
}

// ---------- Titles ----------

const KO: Partial<Record<Exam['kind'], string>> = { midterm: '중간고사', final: '기말고사' };
const EN: Partial<Record<Exam['kind'], string>> = { midterm: 'Midterm', final: 'Final' };

// "중간고사 · Midterm"; quizzes and other exams use their own name
export function examHeading(e: Exam): string {
  const ko = KO[e.kind];
  if (ko && isKo()) return e.name && e.name !== EN[e.kind] && e.name !== ko ? `${ko} · ${e.name}` : ko;
  return ko ? `${ko} · ${e.name || EN[e.kind]}` : e.name || t('Exam', '시험');
}

// "Wed, Dec 30 · in 18 days · Sogang 4A · 1과–5과"
export function examSubtitle(e: Exam, groupName?: string): string {
  const parts: string[] = [];
  if (e.date !== null) {
    parts.push(new Date(e.date).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' }));
    parts.push(relativeDay(e.date));
  } else parts.push(t('No date yet', '날짜 없음'));
  const group = groupName ?? listUserGroups().find((g) => g.id === e.groupId)?.name;
  if (group) parts.push(group);
  parts.push(scopeLabel(e, listUnits(e.groupId)));
  return parts.join(' · ');
}

// Every exam in every course, split for the Exams tab
export function allExams(): { upcoming: Exam[]; undated: Exam[]; past: Exam[]; groupNames: Map<string, string> } {
  const groups = listUserGroups();
  const exams = groups.flatMap((g) => listExams(g.id));
  const today = dayStart(Date.now());
  const byDate = (a: Exam, b: Exam) => a.date! - b.date!;
  return {
    upcoming: exams.filter((e) => e.date !== null && e.date >= today).sort(byDate),
    undated: exams.filter((e) => e.date === null),
    past: exams.filter((e) => e.date !== null && e.date < today).sort((a, b) => byDate(b, a)),
    groupNames: new Map(groups.map((g) => [g.id, g.name])),
  };
}
