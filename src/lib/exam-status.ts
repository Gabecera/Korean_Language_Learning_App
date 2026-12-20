import { isKept } from '../data/words';
import { getCourseSettings, pausedByHand } from './course-settings';
import { db, loadSavedCards } from './db';
import { dataVersion } from './data-version';
import { pct, projection } from './exam-projection';
import { dayStart, daysUntil, examWords, getExam, weakestFirst, type Exam } from './exams';
import { t } from './i18n';

// The exam window on Home (docs/plans/simple-home-and-add.md, "Exam countdown on home", Part 3c).
// Every exam that isn't a quiz (midterm, final, custom), from the course's prepDays before it
// through exam day. Overlapping windows: only the nearer exam shows. Quizzes get a Next-card line
// the day before instead (today.ts).
//
// The number is the expected score (bot findings Batch 4): the average predicted recall at exam time
// over all the exam's Keep words (never studied = 0), with everything already scheduled plus the prep
// reviews still planned (they're in Wave 3). Goal = 90%. The numbers come from exam-projection.ts, so
// the pill and the Exams tab always agree.

export type ExamStatus = {
  exam: Exam;
  days: number;          // until exam day (0 = today)
  score: number;         // expected score on exam day (0–1), the forecast
  scoreNow: number;      // with only what's already scheduled
  earned: number;        // earned so far, no more reviews assumed (gear, buds; Batch 6b)
  goal: number;          // 0.9
  short: boolean;        // score under the goal
  boost: { on: boolean; minutes: number } | null; // "Add 5 min tonight" (exam-projection.ts)
};

const KIND: Record<string, string> = { midterm: t('Midterm', '중간고사'), final: t('Final', '기말고사') };
export const examTitle = (e: Exam) => KIND[e.kind] ?? e.name;

// The nearest non-quiz exam whose window includes today
export function windowExam(): Exam | null {
  const today = dayStart(Date.now());
  const rows = db.getAllSync<{ id: string }>(
    `SELECT id FROM exams WHERE exam_date >= ? AND kind != 'quiz' ORDER BY exam_date, created_at`, [today],
  );
  for (const r of rows) {
    const e = getExam(r.id);
    if (!e || e.date === null || pausedByHand(e.groupId)) continue;
    const s = getCourseSettings(e.groupId);
    if (s.prepDays === 0) continue;
    const d = daysUntil(e.date);
    if (d >= 0 && d <= s.prepDays && examWords(e).some(isKept)) return e;
  }
  return null;
}

// Home asks for this a few times as it appears; predicting every exam word is slow-ish, so the
// answer is kept for a few seconds
let cache: { at: number; version: number; value: ExamStatus | null } | null = null;
export function forgetExamStatus() {
  cache = null;
}
export function examStatus(): ExamStatus | null {
  if (cache && cache.version === dataVersion() && Date.now() - cache.at < 3000) return cache.value;
  const value = statusOf(windowExam());
  cache = { at: Date.now(), version: dataVersion(), value };
  return value;
}

function statusOf(e: Exam | null): ExamStatus | null {
  if (!e) return null;
  const p = projection(e);
  if (!p) return null;
  return {
    exam: e, days: Math.max(0, p.days), score: p.score, scoreNow: p.scoreNow, earned: p.earned, goal: p.goal, short: p.short,
    boost: p.boost && { on: p.boost.on, minutes: p.boost.minutes },
  };
}

// The pill: "Midterm in 9 days · 92% ✓" (gray), amber 3 days out or when short, green on exam day
export type PillTone = 'gray' | 'amber' | 'green';
export function examPill(s: ExamStatus): { text: string; tone: PillTone } {
  const name = examTitle(s.exam);
  if (s.days === 0) return { text: t(`${name} today · good luck!`, `오늘 ${name} · 화이팅!`), tone: 'green' };
  const when = s.days === 1 ? t(`${name} tomorrow`, `내일 ${name}`) : t(`${name} in ${s.days} days`, `${name} D-${s.days}`);
  const score = pct(s.score);
  if (s.boost?.on) return { text: `${when} · ${score} · ` + t(`+${s.boost.minutes} min a night ✓`, `매일 밤 +${s.boost.minutes}분 ✓`), tone: s.days <= 3 ? 'amber' : 'gray' };
  if (s.short) return { text: s.boost ? `${when} · ${score} · ` + t(`+${s.boost.minutes} min tonight`, `오늘 밤 +${s.boost.minutes}분`) : `${when} · ${score}`, tone: 'amber' };
  return { text: `${when} · ${score} ✓`, tone: s.days <= 3 ? 'amber' : 'gray' };
}

// Exam-day warm-up: your 10 shakiest exam words (optional; exam review mode)
export const WARMUP_WORDS = 10;
export function warmupWords(e: Exam): string[] {
  const saved = loadSavedCards();
  return weakestFirst(examWords(e).filter((w) => isKept(w) && saved.has(w.id))).slice(0, WARMUP_WORDS).map((w) => w.id);
}
