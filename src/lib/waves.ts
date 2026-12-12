import type { Word } from '../data/words';
import { db, newToday } from './db';
import { recallChance, reviewRoom, sessionPieces, startOfToday } from './scheduler';
import { getNewPerDay, getTargetRecall } from './settings';
import { allTricky } from './tricky';

// Review waves (docs/plans/review-waves.md, Part 2): Today's review in order of importance.
//   1 · Tricky now   tricky or improving (tricky_words)          required, normal reviews
//   2 · Once tricky  was tricky once, solid now                  required, quick check (1 answer)
//   3 · At risk      recall right now under the at-risk line     required, normal reviews
//   4 · Bonus        everything else that's due                  optional
// A word is in the first wave it qualifies for; within a wave, the least likely to be remembered
// comes first. Only reviews: today's new words and their learning steps are a separate session.
// Quiz misses (Part 4, lib/quiz-misses.ts) arrive here as tricky words due now, so they're in wave 1.
// Exam prep words join wave 3 in budget.ts todaysWaves (Part 3c).

export type Wave = 1 | 2 | 3 | 4;
// Names shown everywhere (plan doc): 1 = tricky now, 2 = once tricky (one answer each), 3 = at risk
export const WAVE_NAMES: Record<Wave, string> = { 1: 'Tricky', 2: 'Quick check', 3: 'Words to keep fresh', 4: 'Bonus' };
export type WaveCard = { word: Word; wave: Wave; recall: number };

// Recall under this = at risk: 85%, or 5 points under Target recall if that's set lower than 90%
export function atRiskLine(): number {
  return Math.min(0.85, getTargetRecall() / 100 - 0.05);
}

// budgetSec: time left tonight for review (lib/budget.ts; null = no budget, e.g. Study on a group).
// Wave 1 always fits; then wave 2 and 3 cards are taken in order while they fit (secPerCard each).
// The ones that don't fit are `leftover`: offered first in the bonus, otherwise back in tomorrow's waves.
// wave1Only (busy nights, lib/events.ts): waves 2–3 all go to leftover.
export function buildWaves(allWords: Word[], budgetSec: number | null = null, secPerCard = 0, wave1Only = false): { required: WaveCard[]; leftover: WaveCard[]; bonus: WaveCard[] } {
  const { saved, reviews, counts } = sessionPieces(allWords);
  const tricky = allTricky();
  const line = atRiskLine();
  const now = Date.now();
  const cards: WaveCard[] = reviews.map((word) => {
    const recall = recallChance(saved.get(word.id)!.fsrs, now);
    const status = tricky.get(word.id)?.status;
    const wave: Wave = status === 'tricky' || status === 'improving' ? 1 : status ? 2 : recall < line ? 3 : 4;
    return { word, wave, recall };
  });
  cards.sort((a, b) => a.wave - b.wave || a.recall - b.recall);
  // Settings' review limit (off by default): the bonus is cut first, then wave 3 from the end
  const room = reviewRoom(counts.reviewCount);
  const kept = cards.slice(0, room);
  const required: WaveCard[] = [];
  const leftover: WaveCard[] = [];
  let used = 0;
  for (const c of kept.filter((x) => x.wave < 4)) {
    if (c.wave === 1 || (!wave1Only && (budgetSec === null || used + secPerCard <= budgetSec))) {
      required.push(c);
      used += secPerCard;
    } else leftover.push(c);
  }
  return { required, leftover, bonus: kept.filter((c) => c.wave === 4) };
}

// The New words session (/review?mode=new): today's new words that are due again (learning
// steps; never limited), then never-studied words up to the daily new-word limit (+ extra)
export function newWordsSession(allWords: Word[], extraNew = 0): Word[] {
  const { learning, fresh, counts } = sessionPieces(allWords);
  return [...learning, ...fresh.slice(0, Math.max(0, getNewPerDay() + extraNew - counts.newCount))];
}

// The required reviews you did today (waves 1–3, in the order you first answered them), for
// "Go over today's N again". Answers from before waves existed (wave empty) count too; bonus
// answers and today's new words don't. Only words in `allWords` (the group or unit on screen).
export function requiredReviewedToday(allWords: Word[]): string[] {
  const today = startOfToday();
  const inScope = new Set(allWords.map((w) => w.id));
  const startedToday = newToday(today);
  return db
    .getAllSync<{ word_id: string }>(
      `SELECT word_id FROM review_log
       WHERE mode = 'review' AND reviewed_at >= ? AND (wave IS NULL OR wave <= 3)
       GROUP BY word_id ORDER BY MIN(reviewed_at)`,
      [today],
    )
    .map((r) => r.word_id)
    .filter((id) => inScope.has(id) && !startedToday.has(id));
}

// Which wave each word was in today (its lowest), for going over today's words again in waves.
// Words answered before waves existed have no wave: they count as wave 3 if any other word has one.
export function wavesToday(wordIds: string[]): Map<string, Wave> {
  const rows = db.getAllSync<{ word_id: string; wave: number }>(
    `SELECT word_id, MIN(wave) AS wave FROM review_log WHERE mode = 'review' AND reviewed_at >= ? AND wave IS NOT NULL GROUP BY word_id`,
    [startOfToday()],
  );
  const known = new Map(rows.map((r) => [r.word_id, r.wave as Wave] as const));
  if (!wordIds.some((id) => known.has(id))) return new Map();
  return new Map(wordIds.map((id) => [id, known.get(id) ?? 3] as const));
}

// "1: 5 · 2: 3 · 3: 8 · bonus: 21" (Settings → Developer tools)
export function waveSummary(allWords: Word[], budgetSec: number | null = null, secPerCard = 0, wave1Only = false): string {
  const { required, leftover, bonus } = buildWaves(allWords, budgetSec, secPerCard, wave1Only);
  const n = (w: Wave) => required.filter((c) => c.wave === w).length;
  return `1 tricky now: ${n(1)} · 2 once tricky: ${n(2)} · 3 at risk: ${n(3)} · didn't fit: ${leftover.length} · bonus: ${bonus.length}`;
}
