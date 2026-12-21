import type { Word } from '../data/words';
import { db, newToday } from './db';
import { studyDay, studyDayEnd } from './day';
import { recallChance, reviewRoom, sessionPieces, startOfToday } from './scheduler';
import { getNewPerDay, getTargetRecall } from './settings';
import { ACTIVITY_SEC, allTricky, pendingActivities, type Reason } from './tricky';
import { learnAgainTonight } from './mock-fixes';
import { t } from './i18n';

// Review waves (docs/plans/review-waves.md, Part 2): Today's review in order of importance.
//   1 · Tricky now   tricky or improving (tricky_words)          required, normal reviews
//   2 · Once tricky  was tricky once, solid now                  required, quick check (1 answer)
//   3 · At risk      recall at 4 AM under the at-risk line       required, normal reviews
//   4 · Bonus        everything else that's due                  optional
// A word is in the first wave it qualifies for; within a wave, the least likely to be remembered
// comes first. Only reviews: today's new words and their learning steps are a separate session.
// Quiz misses (Part 4, lib/quiz-misses.ts) arrive here as tricky words due now, so they're in wave 1.
// Exam words (prep.ts) are wave 0 (study schedule Batch 2): their own block, before
// Tricky, inside the review limit and tonight's minutes (night.ts). A tricky exam word stays in wave 1 or 2.

export type Wave = 0 | 1 | 2 | 3 | 4;
export type RequiredWave = 0 | 1 | 2 | 3;
// Names shown everywhere (plan doc): 0 = exam words, 1 = tricky now, 2 = once tricky (one answer each), 3 = at risk
export const WAVE_NAMES: Record<Wave, string> = {
  0: t('Exam words', '시험 단어'), 1: t('Tricky', '어려운 단어'), 2: t('Quick check', '빠른 확인'), 3: t('Words to keep fresh', '기억 유지'), 4: t('Bonus', '보너스'),
};
export type WaveCard = { word: Word; wave: Wave; recall: number };

// Recall under this = at risk: 85%, or 5 points under Target recall if that's set lower than 90%
export function atRiskLine(): number {
  return Math.min(0.85, getTargetRecall() / 100 - 0.05);
}

// budgetSec: time left tonight for review (lib/budget.ts; null = no budget, e.g. Study on a group).
// Wave 1 always fits; then wave 2 and 3 cards are taken in order while they fit (secPerCard each).
// The ones that don't fit are `leftover`: offered first in the bonus, otherwise back in tomorrow's waves.
// wave1Only (busy nights, lib/events.ts): waves 2–3 all go to leftover.
// opts (Today's review only, budget.ts todaysWaves; bot findings Batch 3):
//   exam(dueIds) = tonight's exam words (prep.ts), given the due wave 1–3 ids. They join
//     wave 3 (a due one keeps wave 1 or 2) BEFORE the review limit, so the limit covers them too. Exam
//     words past the limit become `examExtra`: the first cards of the bonus (wave 4), offered on Home as
//     "12 exam words left · do them tonight?". Exam words never use up the time budget.
//   wholePile = these are all your reviews, so a comeback cap may apply (lib/comeback.ts).
//   hold = cards kept out (a "make it up now" session waiting for them, lib/makeup.ts)
//   caps(demand) (Today's review, night.ts; study schedule Batch 2): given how many cards each required wave
//     has tonight, how many it may hold (its minutes); the rest are leftover. Replaces budgetSec / wave1Only.
export type WaveOpts = {
  exam?: (dueIds: Set<string>) => { ids: string[] };
  wholePile?: boolean;
  hold?: Set<string>;
  caps?: (demand: Record<RequiredWave, number>) => Partial<Record<RequiredWave, number>>;
};
// activities (study schedule Batch 7, third-miss.ts): words whose third-miss activity is planned for tonight. They
// join wave 1 first (also when not due) and the activity takes the card's place (Gabe, Dec 16); each counts as its
// minutes in cards.
export function buildWaves(allWords: Word[], budgetSec: number | null = null, secPerCard = 0, wave1Only = false, opts: WaveOpts = {}): {
  required: WaveCard[]; leftover: WaveCard[]; bonus: WaveCard[]; examExtra: number; activities: Map<string, Reason>; learnAgain: Set<string>;
} {
  const pieces = sessionPieces(allWords);
  const { saved, counts } = pieces;
  const reviews = opts.hold?.size ? pieces.reviews.filter((w) => !opts.hold?.has(w.id)) : pieces.reviews;
  const tricky = allTricky();
  const line = atRiskLine();
  const now = Date.now();
  // Recall is measured at the end of the study day (4 AM), not this minute, so a word that slips under the
  // line later tonight is in wave 3 from the start and a cleared wave doesn't refill (Batch 6b)
  const at = studyDayEnd(now);
  const cards: WaveCard[] = reviews.map((word) => {
    const recall = recallChance(saved.get(word.id)!.fsrs, at);
    const status = tricky.get(word.id)?.status;
    const wave: Wave = status === 'tricky' || status === 'improving' ? 1 : status ? 2 : recall < line ? 3 : 4;
    return { word, wave, recall };
  });
  // Tricky order (Batch 2): words that have waited 3+ nights first, then the most missed, then lowest recall
  const today = studyDay(now);
  const waited3 = (id: string) => (today - studyDay(saved.get(id)?.due ?? now)) / 86_400_000 >= 3 ? 1 : 0;
  const dueRequired = cards.filter((c) => c.wave < 4).length; // due reviews in waves 1–3 (the comeback cap's test)
  // Tonight's exam words: a due one moves up from the bonus to wave 3; one that isn't due is added
  // Tonight's third-miss activities (Batch 7) are tonight's wave 1 too, also when not due: the exam words
  // must never pick them, or an activity would take an extra word's place
  const pending = pendingActivities();
  const exam = opts.exam?.(new Set([...cards.filter((c) => c.wave < 4).map((c) => c.word.id), ...pending.keys()])) ?? { ids: [] };
  const examIds = new Set(exam.ids);
  if (examIds.size) {
    const due = new Set(cards.map((c) => c.word.id));
    for (const c of cards) if (examIds.has(c.word.id) && c.wave >= 3) c.wave = 0;
    const byId = new Map(allWords.map((w) => [w.id, w] as const));
    for (const id of examIds) {
      const word = byId.get(id);
      if (!word || due.has(id)) continue;
      cards.push({ word, wave: 0, recall: saved.has(id) ? recallChance(saved.get(id)!.fsrs, at) : 0 });
    }
  }
  // Third-miss activities (Batch 7): wave 1, first
  const activities = new Map<string, Reason>();
  if (pending.size) {
    const byId = new Map(allWords.map((w) => [w.id, w] as const));
    for (const [id, reason] of pending) {
      const word = byId.get(id);
      if (!word || opts.hold?.has(id)) continue;
      activities.set(id, reason);
      const c = cards.find((x) => x.word.id === id);
      if (c) c.wave = 1;
      else cards.push({ word, wave: 1, recall: saved.has(id) ? recallChance(saved.get(id)!.fsrs, at) : 0 });
    }
  }
  // Mock test fixes (mock-fixes.ts): a word never really learned comes back as a learn-again card in wave 1 on its
  // planned night, also when not due. A normal card (rated, FSRS updated); it counts as one card in Tricky's minutes.
  const learnAgain = new Set<string>();
  const learn = learnAgainTonight();
  if (learn.size) {
    const byId = new Map(allWords.map((w) => [w.id, w] as const));
    for (const id of learn) {
      const word = byId.get(id);
      if (!word || activities.has(id) || opts.hold?.has(id)) continue;
      learnAgain.add(id);
      const c = cards.find((x) => x.word.id === id);
      if (c) c.wave = 1;
      else cards.push({ word, wave: 1, recall: saved.has(id) ? recallChance(saved.get(id)!.fsrs, at) : 0 });
    }
  }
  const isAct = (id: string) => (activities.has(id) ? 2 : learnAgain.has(id) ? 1 : 0);
  // An activity takes about a minute or two: it counts as that many cards against wave 1's minutes
  const weight = (c: WaveCard) => (activities.has(c.word.id) ? Math.max(1, Math.ceil(ACTIVITY_SEC[activities.get(c.word.id)!] / Math.max(1, secPerCard || 15))) : 1);
  cards.sort((a, b) => a.wave - b.wave
    || (a.wave === 1 ? isAct(b.word.id) - isAct(a.word.id) || waited3(b.word.id) - waited3(a.word.id) || (tricky.get(b.word.id)?.miss_count ?? 0) - (tricky.get(a.word.id)?.miss_count ?? 0) : 0)
    || a.recall - b.recall);
  // Settings' review limit (off by default; or a comeback cap): the bonus is cut first, then wave 3 from the end.
  // The comeback cap is judged on tonight's required reviews (waves 1–3 before exam words join), not the
  // optional Easy words: counting those kept the catch-up on all term for a student who skips them (Batch 1)
  const room = reviewRoom(counts.reviewCount, opts.wholePile ? dueRequired : undefined);
  const kept: WaveCard[] = [];
  const examExtra: WaveCard[] = [];
  for (const c of cards) {
    if (kept.length < room) kept.push(c);
    else if (examIds.has(c.word.id)) {
      examExtra.push({ ...c, wave: 4 });
    }
  }
  const required: WaveCard[] = [];
  const leftover: WaveCard[] = [];
  if (opts.caps) {
    // Tonight's minutes per block (night.ts): each required wave holds up to its cap, make-up cards too (Batch 5)
    const demand: Record<RequiredWave, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const c of kept) if (c.wave < 4) demand[c.wave as RequiredWave] += weight(c);
    const caps = opts.caps(demand);
    const used: Record<RequiredWave, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const c of kept.filter((x) => x.wave < 4)) {
      const w = c.wave as RequiredWave;
      if (used[w] < (caps[w] ?? Infinity)) {
        required.push(c);
        used[w] += weight(c);
      } else leftover.push(c);
    }
    return { required, leftover, bonus: [...examExtra, ...kept.filter((c) => c.wave === 4)], examExtra: examExtra.length, activities: keptActs(required), learnAgain: keptLearn(required) };
  }
  let used = 0;
  for (const c of kept.filter((x) => x.wave < 4)) {
    if (examIds.has(c.word.id)) required.push(c); // exam words don't use up tonight's time
    else if (c.wave === 1 || (!wave1Only && (budgetSec === null || used + secPerCard <= budgetSec))) {
      required.push(c);
      used += secPerCard;
    } else leftover.push(c);
  }
  return { required, leftover, bonus: [...examExtra, ...kept.filter((c) => c.wave === 4)], examExtra: examExtra.length, activities: keptActs(required), learnAgain: keptLearn(required) };

  function keptLearn(req: WaveCard[]): Set<string> {
    return new Set(req.filter((c) => learnAgain.has(c.word.id)).map((c) => c.word.id));
  }

  // Only the activities that made it into tonight's waves (one that didn't fit waits for tomorrow)
  function keptActs(req: WaveCard[]): Map<string, Reason> {
    return new Map(req.filter((c) => activities.has(c.word.id)).map((c) => [c.word.id, activities.get(c.word.id)!] as const));
  }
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
