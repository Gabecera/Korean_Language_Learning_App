import { isKept } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { dayStart, daysUntil, examWords, getExam, weakestFirst, type Exam } from './exams';
import { PREP, examPrep } from './prep';

// The exam window on Home (docs/plans/simple-home-and-add.md, "Exam countdown on home", Part 3c).
// Every exam that isn't a quiz (midterm, final, custom), from the course's prepDays before it
// through exam day. Overlapping windows: only the nearer exam shows. Quizzes get a Next-card line
// the day before instead (today.ts).
//
// Goal = 95% of the exam's studied Keep words ready on exam day (ready = predicted at the course's
// prep target, 85%, or more). Never-studied words are homework's job, so they're not in the goal.
// Forecast = words ready on exam day if you keep doing your nightly waves: everything already
// scheduled (examDayRecall) plus prep words that still have prep reviews planned (they're in Wave 3).

export const GOAL_SHARE = 0.95;

export type ExamStatus = {
  exam: Exam;
  days: number;          // until exam day (0 = today)
  total: number;         // studied Keep words in the exam
  goal: number;
  forecast: number;
  ready: number;         // ready on exam day with only what's already scheduled
  short: boolean;        // forecast under the goal
};

const KIND: Record<string, string> = { midterm: 'Midterm', final: 'Final' };
export const examTitle = (e: Exam) => KIND[e.kind] ?? e.name;

// The nearest non-quiz exam whose window includes today
export function windowExam(): Exam | null {
  const today = dayStart(Date.now());
  const rows = db.getAllSync<{ id: string }>(
    `SELECT id FROM exams WHERE exam_date >= ? AND kind != 'quiz' ORDER BY exam_date, created_at`, [today],
  );
  for (const r of rows) {
    const e = getExam(r.id);
    if (!e || e.date === null) continue;
    const s = getCourseSettings(e.groupId);
    if (s.prepDays === 0) continue;
    const d = daysUntil(e.date);
    if (d >= 0 && d <= s.prepDays && examWords(e).some(isKept)) return e;
  }
  return null;
}

// Home asks for this a few times as it appears; predicting every exam word is slow-ish, so the
// answer is kept for a few seconds
let cache: { at: number; value: ExamStatus | null } | null = null;
export function examStatus(): ExamStatus | null {
  if (cache && Date.now() - cache.at < 3000) return cache.value;
  const value = statusOf(windowExam());
  cache = { at: Date.now(), value };
  return value;
}

function statusOf(e: Exam | null): ExamStatus | null {
  if (!e || e.date === null) return null;
  const p = examPrep(e, loadSavedCards());
  const total = p.total - p.notStudied;
  if (total <= 0) return null;
  const ready = total - p.pool.length;
  const planned = p.pool.filter((w) => w.reps < PREP.reviewsPerWord).length; // still getting prep reviews
  const forecast = Math.min(total, ready + planned);
  const goal = Math.ceil(total * GOAL_SHARE);
  return { exam: e, days: Math.max(0, daysUntil(e.date)), total, goal, forecast, ready, short: forecast < goal };
}

// The pill: "Midterm in 9 days · on track ✓" (gray), amber 3 days out or when short, green on exam day
export type PillTone = 'gray' | 'amber' | 'green';
export function examPill(s: ExamStatus): { text: string; tone: PillTone } {
  const name = examTitle(s.exam);
  if (s.days === 0) return { text: `${name} today · 화이팅!`, tone: 'green' };
  const when = s.days === 1 ? `${name} tomorrow` : `${name} in ${s.days} days`;
  if (s.short) return { text: `${when} · +5 min tonight`, tone: 'amber' };
  return { text: `${when} · on track ✓`, tone: s.days <= 3 ? 'amber' : 'gray' };
}

// Until the exam details sheet (3c-2): what the pill's tap shows
export function forecastSummary(s: ExamStatus): string {
  const date = new Date(s.exam.date!).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const line = s.days === 0
    ? `Today. ${s.ready} of ${s.total} studied words are ready.`
    : s.short
      ? `${date}. A little short: about ${s.forecast} of ${s.goal} words ready by exam day. A few extra minutes on your shakiest words gets you there.`
      : `${date}. On track: about ${s.forecast} of ${s.total} words ready by exam day (goal ${s.goal}). Keep doing your nightly waves. No cramming needed.`;
  return line;
}

// Exam-day warm-up: your 10 shakiest exam words (optional; exam review mode)
export const WARMUP_WORDS = 10;
export function warmupWords(e: Exam): string[] {
  const saved = loadSavedCards();
  return weakestFirst(examWords(e).filter((w) => isKept(w) && saved.has(w.id))).slice(0, WARMUP_WORDS).map((w) => w.id);
}
