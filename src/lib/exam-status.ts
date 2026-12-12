import { isKept } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { projection } from './exam-projection';
import { dayStart, daysUntil, examWords, getExam, weakestFirst, type Exam } from './exams';

// The exam window on Home (docs/plans/simple-home-and-add.md, "Exam countdown on home", Part 3c).
// Every exam that isn't a quiz (midterm, final, custom), from the course's prepDays before it
// through exam day. Overlapping windows: only the nearer exam shows. Quizzes get a Next-card line
// the day before instead (today.ts).
//
// Goal = 95% of the exam's studied Keep words ready on exam day (ready = predicted at the course's
// prep target, 85%, or more). Never-studied words are homework's job, so they're not in the goal.
// Forecast = words ready on exam day if you keep doing your nightly waves: everything already
// scheduled (examDayRecall) plus prep words that still have prep reviews planned (they're in Wave 3).
// The numbers come from exam-projection.ts, so the pill and the Exams tab always agree.

export type ExamStatus = {
  exam: Exam;
  days: number;          // until exam day (0 = today)
  total: number;         // studied Keep words in the exam
  goal: number;
  forecast: number;
  ready: number;         // ready on exam day with only what's already scheduled
  short: boolean;        // forecast under the goal
  boost: { on: boolean; minutes: number } | null; // "Add 5 min tonight" (exam-projection.ts)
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
export function forgetExamStatus() {
  cache = null;
}
export function examStatus(): ExamStatus | null {
  if (cache && Date.now() - cache.at < 3000) return cache.value;
  const value = statusOf(windowExam());
  cache = { at: Date.now(), value };
  return value;
}

function statusOf(e: Exam | null): ExamStatus | null {
  if (!e) return null;
  const p = projection(e);
  if (!p) return null;
  return {
    exam: e, days: Math.max(0, p.days), total: p.total, goal: p.goal, forecast: p.forecast, ready: p.ready, short: p.short,
    boost: p.boost && { on: p.boost.on, minutes: p.boost.minutes },
  };
}

// The pill: "Midterm in 9 days · on track ✓" (gray), amber 3 days out or when short, green on exam day
export type PillTone = 'gray' | 'amber' | 'green';
export function examPill(s: ExamStatus): { text: string; tone: PillTone } {
  const name = examTitle(s.exam);
  if (s.days === 0) return { text: `${name} today · 화이팅!`, tone: 'green' };
  const when = s.days === 1 ? `${name} tomorrow` : `${name} in ${s.days} days`;
  if (s.boost?.on) return { text: `${when} · +${s.boost.minutes} min a night ✓`, tone: s.days <= 3 ? 'amber' : 'gray' };
  if (s.short) return { text: s.boost ? `${when} · +${s.boost.minutes} min tonight` : `${when} · a little short`, tone: 'amber' };
  return { text: `${when} · on track ✓`, tone: s.days <= 3 ? 'amber' : 'gray' };
}

// Exam-day warm-up: your 10 shakiest exam words (optional; exam review mode)
export const WARMUP_WORDS = 10;
export function warmupWords(e: Exam): string[] {
  const saved = loadSavedCards();
  return weakestFirst(examWords(e).filter((w) => isKept(w) && saved.has(w.id))).slice(0, WARMUP_WORDS).map((w) => w.id);
}
