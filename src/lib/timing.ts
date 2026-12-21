import { db } from './db';
import { startOfToday } from './scheduler';
import { aheadFrom, NOT_AHEAD_SQL } from './ahead-sets';

// How long things really take you (review waves Part 3), from your own answers.
// Gaps over 2 minutes don't count (you were away).

const AWAY_MS = 2 * 60_000;
const DAY = 86_400_000;
export const FALLBACK = { reviewAnswerSec: 15, showingsPerReview: 1.2 };

// Seconds per review card in Today's review: the typical (median) gap between answers over the
// last 14 days, × 1.2 for cards that come back after Repeat. 15 s per answer until there are 30 gaps.
export function reviewSecondsPerCard(): number {
  const times = db
    .getAllSync<{ t: number }>(`SELECT reviewed_at AS t FROM review_log WHERE mode = 'review' AND reviewed_at >= ? ORDER BY reviewed_at`, [Date.now() - 14 * DAY])
    .map((r) => r.t);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const g = times[i] - times[i - 1];
    if (g > 0 && g <= AWAY_MS) gaps.push(g);
  }
  if (gaps.length < 30) return FALLBACK.reviewAnswerSec * FALLBACK.showingsPerReview;
  gaps.sort((a, b) => a - b);
  return (gaps[Math.floor(gaps.length / 2)] / 1000) * FALLBACK.showingsPerReview;
}

// Seconds per homework word: your homework time ÷ words finished (last 30 days), or `fallback`
// (the course's "Time per word") until 20 words have been through homework
export function homeworkSecondsPerWord(fallback: number): number {
  let ms = 0;
  let words = 0;
  for (const r of db.getAllSync<{ state: string }>(
    `SELECT state FROM homework_sessions WHERE kind IN ('unit', 'tricky') AND updated_at >= ?`, [Date.now() - 30 * DAY],
  )) {
    try {
      const s = JSON.parse(r.state) as { activeMs?: number; done?: string[] };
      ms += s.activeMs ?? 0;
      words += s.done?.length ?? 0;
    } catch {}
  }
  return words >= 20 ? ms / 1000 / words : fallback;
}

// Vocab time spent today, in seconds: homework (sessions worked on today) + Today's review in
// waves (bonus included). Each review answer counts the gap since the one before (max 2 min).
export function spentTodaySec(): number {
  const today = startOfToday();
  let ms = 0;
  for (const r of db.getAllSync<{ state: string; started_at: number }>(
    // (not a set studied ahead in Free play: that time is free time, not tonight's)
    `SELECT state, started_at FROM homework_sessions WHERE kind IN ('unit', 'tricky') AND updated_at >= ? AND ${NOT_AHEAD_SQL}`, [today, aheadFrom()],
  )) {
    try {
      // A session started on an earlier day: only part of it was today (count half, roughly)
      const active = (JSON.parse(r.state) as { activeMs?: number }).activeMs ?? 0;
      ms += r.started_at >= today ? active : active / 2;
    } catch {}
  }
  const times = db
    .getAllSync<{ t: number }>(`SELECT reviewed_at AS t FROM review_log WHERE mode = 'review' AND wave IS NOT NULL AND reviewed_at >= ? ORDER BY reviewed_at`, [today])
    .map((r) => r.t);
  const first = FALLBACK.reviewAnswerSec * 1000;
  for (let i = 0; i < times.length; i++) {
    const g = i === 0 ? first : times[i] - times[i - 1];
    ms += g > AWAY_MS ? first : g;
  }
  return ms / 1000;
}
