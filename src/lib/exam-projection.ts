import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { dayStart, daysUntil, listExams, relativeDay, scopeLabel, type Exam } from './exams';
import { PREP, examPrep, type PrepWord } from './prep';
import { listUnits, listUserGroups } from './user-words';

// Progress projection for one exam (Exams tab + exam details page, docs/plans/exams-tab.md).
// The same numbers as Home's exam pill (exam-status.ts):
// - total = the exam's studied Keep words (never-studied words are homework's job)
// - ready = words predicted at the course's prep target or more on exam day with only what's scheduled
// - forecast = ready + pool words that still have prep reviews planned (they come in Wave 3)
// - goal = 95% of total
// Chart lines: You (one point a day, saved in SQLite exam_progress), Forecast (today → exam day,
// rising as the planned prep reviews happen, flat before the prep window), Goal path (start → goal).

export const GOAL_SHARE = 0.95;
const DAY = 86_400_000;
const CHART_DAYS = 30; // the chart never starts more than this many days before the exam

db.execSync(`
  CREATE TABLE IF NOT EXISTS exam_progress (
    exam_id TEXT NOT NULL,
    day INTEGER NOT NULL,               -- local midnight
    ready INTEGER NOT NULL,             -- words ready on exam day (the latest count of the day)
    total INTEGER NOT NULL,             -- studied Keep words that day
    PRIMARY KEY (exam_id, day)
  );
`);

export type Point = { day: number; value: number };

export type Projection = {
  exam: Exam;
  days: number;            // until exam day (0 = today, negative = past)
  total: number;
  notStudied: number;
  ready: number;
  forecast: number;
  goal: number;
  short: boolean;          // forecast under the goal
  planned: number;         // pool words with prep reviews still planned
  pool: PrepWord[];        // still shaky, shakiest first
  hasPrep: boolean;        // this exam gets prep reviews (course settings)
  prepStart: number;       // first prep day (local midnight)
  history: Point[];        // You line, up to today (or exam day for past exams)
  forecastLine: Point[];   // today → exam day
  goalLine: [Point, Point];
  start: number;           // chart's first day
};

// One saved count a day; the first time an exam is seen, earlier at-risk counts from the
// readiness bar (exam_readiness) fill in what they can
function saveToday(e: Exam, ready: number, total: number) {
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
  db.runSync('INSERT OR REPLACE INTO exam_progress (exam_id, day, ready, total) VALUES (?, ?, ?, ?)', [e.id, today, ready, total]);
}

function history(examId: string, upTo: number): Point[] {
  return db.getAllSync<{ day: number; ready: number }>(
    'SELECT day, ready FROM exam_progress WHERE exam_id = ? AND day <= ? ORDER BY day', [examId, upTo],
  ).map((r) => ({ day: r.day, value: r.ready }));
}

const cache = new Map<string, { at: number; date: number | null; value: Projection | null }>();

// null = no date, or none of its words studied yet
export function projection(e: Exam, saved = loadSavedCards()): Projection | null {
  const hit = cache.get(e.id);
  if (hit && hit.date === e.date && Date.now() - hit.at < 3000) return hit.value;
  const value = build(e, saved);
  cache.set(e.id, { at: Date.now(), date: e.date, value });
  return value;
}

function build(e: Exam, saved: ReturnType<typeof loadSavedCards>): Projection | null {
  if (e.date === null) return null;
  const examDay = dayStart(e.date);
  const today = dayStart(Date.now());
  const days = daysUntil(examDay);
  const s = getCourseSettings(e.groupId);
  const hasPrep = s.prepDays > 0 && (e.kind !== 'quiz' || s.prepQuizzes);
  const prepStart = examDay - s.prepDays * DAY;

  // A past exam: frozen at exam day (its saved counts only)
  if (days < 0) {
    const h = history(e.id, examDay);
    const last = h.at(-1);
    const row = last && db.getFirstSync<{ total: number }>('SELECT total FROM exam_progress WHERE exam_id = ? AND day = ?', [e.id, last.day]);
    if (!last || !row || row.total <= 0) return null;
    const goal = Math.ceil(row.total * GOAL_SHARE);
    return {
      exam: e, days, total: row.total, notStudied: 0, ready: last.value, forecast: last.value, goal,
      short: last.value < goal, planned: 0, pool: [], hasPrep, prepStart,
      history: h, forecastLine: [], goalLine: [{ day: h[0].day, value: h[0].value }, { day: examDay, value: goal }], start: h[0].day,
    };
  }

  const p = examPrep(e, saved);
  const total = p.total - p.notStudied;
  if (total <= 0) return null;
  const ready = total - p.pool.length;
  const planned = hasPrep && days > 0 ? p.pool.filter((w) => w.reps < PREP.reviewsPerWord).length : 0;
  const forecast = Math.min(total, ready + planned);
  const goal = Math.ceil(total * GOAL_SHARE);
  saveToday(e, ready, total);

  const h = history(e.id, today).filter((pt) => pt.day >= examDay - CHART_DAYS * DAY);
  const start = Math.min(h[0]?.day ?? today, today);

  // Forecast: planned words become ready evenly over the prep days left (exam day has no prep)
  const firstPrep = Math.max(today, prepStart);
  const prepDaysLeft = Math.max(1, Math.round((examDay - firstPrep) / DAY));
  const forecastLine: Point[] = [];
  for (let d = today; d <= examDay; d += DAY) {
    const done = d <= firstPrep ? 0 : Math.min(1, Math.round((d - firstPrep) / DAY) / prepDaysLeft);
    forecastLine.push({ day: d, value: Math.round(ready + planned * done) });
  }
  if (forecastLine.length) forecastLine[forecastLine.length - 1].value = forecast;

  const first = h[0] ?? { day: today, value: ready };
  const pool = [...p.pool].sort((a, b) => Number(b.tricky) - Number(a.tricky) || a.recall - b.recall);
  return {
    exam: e, days, total, notStudied: p.notStudied, ready, forecast, goal, short: forecast < goal,
    planned, pool, hasPrep, prepStart, history: h.length ? h : [{ day: today, value: ready }],
    forecastLine, goalLine: [{ day: first.day, value: first.value }, { day: examDay, value: goal }], start,
  };
}

// "On track for 95% by Dec 30" / "A little short: about 680 of 713 words"
export function statusText(p: Projection): { title: string; detail: string } {
  const date = new Date(p.exam.date!).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (p.days < 0) {
    return p.short
      ? { title: `${p.ready} of ${p.total} words ready on exam day`, detail: 'Exam done. 수고했어요!' }
      : { title: `Reached ${Math.round(GOAL_SHARE * 100)}% by exam day ✓`, detail: `${p.ready} of ${p.total} words ready. 수고했어요!` };
  }
  if (p.days === 0) return { title: `${p.ready} of ${p.total} words ready today`, detail: '화이팅! A short warm-up of your shakiest words is on Home.' };
  if (p.short) {
    return {
      title: `A little short: about ${p.forecast} of ${p.goal} words`,
      detail: p.hasPrep
        ? 'A few extra minutes a night on your shakiest words gets you there.'
        : 'Prep reviews are off for this exam. Exam review on its words gets you there.',
    };
  }
  return { title: `On track for ${Math.round(GOAL_SHARE * 100)}% by ${date}`, detail: 'Keep doing your nightly waves. No cramming needed.' };
}

// ---------- Titles ----------

const KO: Partial<Record<Exam['kind'], string>> = { midterm: '중간고사', final: '기말고사' };
const EN: Partial<Record<Exam['kind'], string>> = { midterm: 'Midterm', final: 'Final' };

// "중간고사 · Midterm"; quizzes and other exams use their own name
export function examHeading(e: Exam): string {
  const ko = KO[e.kind];
  return ko ? `${ko} · ${e.name || EN[e.kind]}` : e.name || 'Exam';
}

// "Wed, Dec 30 · in 18 days · Sogang 4A · 1과–5과"
export function examSubtitle(e: Exam, groupName?: string): string {
  const parts: string[] = [];
  if (e.date !== null) {
    parts.push(new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
    parts.push(relativeDay(e.date));
  } else parts.push('No date yet');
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
