import { db } from './db';
import { studyDay } from './day';
import { getReviewsPerDay } from './settings';

// Comeback spreading (bot findings Batch 3): after 2+ study days with no studying at all (away days
// included), today's reviews are capped at about 1.5× your usual day, so the pile spreads over a few
// nights. Only when you haven't set a review limit yourself: your own limit always wins.
// The cap works like a limit (scheduler.ts reviewRoom): most at-risk words first, the bonus cut first.
// It's decided once per study day (so it doesn't move during the night) and lasts until the first day
// the due reviews fit under it. Phone only: localStorage review.comeback.
// Only the first night back is a short night (night.ts: Catch-up, Exam words, Tricky, then stop); the nights
// after it keep the cap but run in the normal order, so Quick check and Keep fresh get done and the pile can
// shrink (study schedule Batch 4: Marcus stayed on Tricky-only nights for two months).
// It also ends after 3 study nights (Batch 5): a cap under what comes due each night could otherwise grow the
// pile forever (Danny, 2,290 words: 22 nights and ~370 cards waiting in the simulator).

const KEY = 'review.comeback';
const DAY_MS = 86_400_000;
const MIN_CAP = 30;
const FACTOR = 1.5;
const USUAL_DAYS = 14;
const GAP_DAYS = 2; // study days with no studying in between
const MAX_NIGHTS = 3; // study nights it lasts at most (study schedule Batch 5)

type State = { day: number; cap: number; active: boolean; start?: number }; // start = the night back

function read(): State | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as State) : null;
  } catch {
    return null;
  }
}

// Days between two study days (local midnights), safe across daylight-saving changes
const daysBetween = (a: number, b: number) => Math.round((b - a) / DAY_MS);

// Study nights with any answer from `start` up to (not including) `today`
function nightsStudiedSince(start: number, today: number): number {
  const rows = db.getAllSync<{ t: number }>('SELECT reviewed_at AS t FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ?', [start, today]);
  return new Set(rows.map((r) => studyDay(r.t))).size;
}

// Your usual day: Today's review answers (not new words) per studied day, over the 14 study days up to `last`
function usualDay(last: number): number {
  const from = last - (USUAL_DAYS - 1) * DAY_MS - 2 * 3_600_000; // a little early: daylight saving
  const rows = db.getAllSync<{ word_id: string; reviewed_at: number; was_new: number }>(
    `SELECT word_id, reviewed_at, was_new FROM review_log WHERE mode = 'review' AND reviewed_at >= ?`,
    [from],
  );
  const studied = new Set<number>();
  const reviews = new Map<number, Set<string>>();
  const fresh = new Map<number, Set<string>>();
  for (const r of rows) {
    const d = studyDay(r.reviewed_at);
    if (d < from || d > last) continue;
    studied.add(d);
    const into = r.was_new ? fresh : reviews;
    if (!into.has(d)) into.set(d, new Set());
    into.get(d)!.add(r.word_id);
  }
  if (!studied.size) return 0;
  let total = 0;
  for (const [d, ids] of reviews) {
    const newToday = fresh.get(d);
    for (const id of ids) if (!newToday?.has(id)) total++;
  }
  return total / studied.size;
}

// The cap for today, or null (no comeback). dueReviews = reviews due right now (before the cap).
export function comebackCap(dueReviews: number): number | null {
  if (getReviewsPerDay() !== null) {
    if (read()) localStorage.removeItem(KEY);
    return null;
  }
  const today = studyDay();
  const saved = read();
  if (saved && saved.day === today) return saved.active ? saved.cap : null;

  let cap: number | null = saved?.active ? saved.cap : null;
  let start = saved?.active ? saved.start : undefined;
  if (cap !== null && start !== undefined && nightsStudiedSince(start, today) >= MAX_NIGHTS) {
    cap = null;
    start = undefined;
  }
  if (cap === null && !saved?.active) {
    // The last answer before today (any mode: homework and exams are studying too)
    const last = db.getFirstSync<{ t: number | null }>('SELECT MAX(reviewed_at) AS t FROM review_log WHERE reviewed_at < ?', [today]);
    if (last?.t) {
      const lastDay = studyDay(last.t);
      if (daysBetween(lastDay, today) - 1 >= GAP_DAYS) {
        cap = Math.max(MIN_CAP, Math.round(FACTOR * usualDay(lastDay)));
        start = today;
      }
    }
  }
  // It ends (or never starts) once the pile fits under the cap
  const active = cap !== null && dueReviews > cap;
  localStorage.setItem(KEY, JSON.stringify({ day: today, cap: cap ?? 0, active, start: active ? start : undefined } satisfies State));
  return active ? cap : null;
}

// The first night back while the cap is on: night.ts's short comeback order
export function firstNightBack(): boolean {
  const s = read();
  return comebackToday() && s?.start === studyDay();
}

// Home: "Welcome back · catching up over a few nights" while the cap is on today
export function comebackToday(): boolean {
  const s = read();
  return !!s && s.day === studyDay() && s.active && getReviewsPerDay() === null;
}
