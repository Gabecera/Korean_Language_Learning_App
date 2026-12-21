import { getCourseSettings, pausedByHand } from './course-settings';
import { db } from './db';
import { studyDay } from './day';
import { daysUntil, listExams } from './exams';
import { homeworkDoneToday, tonight } from './homework';
import { t } from './i18n';
import { startOfToday } from './scheduler';
import { reviewSecondsPerCard } from './timing';
import { listUserGroups } from './user-words';
import type { RequiredWave } from './waves';

// Tonight's plan (study schedule Batch 2, docs/plans/study-schedule.md "Decisions"): the night is a list of
// blocks, each with its minutes and a limit. This file is the only place they're worked out:
//   - planLimits(): every review block's limit tonight, from the course's Vocab time (45 min) minus homework
//   - capsFor(): turns the limits into how many cards each wave may hold (buildWaves' `caps`, budget.ts)
//   - nightPlan(): the blocks in tonight's order for Home, the Tonight screen and the end-of-wave moment
// Homework (due tomorrow) is never limited: its minutes come first and the reviews fit into what's left.
// A review block's limit is real: review.tsx closes a block once its time tonight reaches the limit
// (closeBlock), and the cards left wait for tomorrow.

export type BlockKind = 'homework' | 'catchup' | 'early' | 'exam' | 'mock' | 'tricky' | 'check' | 'fresh' | 'extra';
type ReviewKind = Exclude<BlockKind, 'homework' | 'extra'>; // extra = the planner's minutes (extra-plan.ts): no limit to work out

// Limits in minutes for a 45-minute night; they scale with the course's Vocab time
const NIGHT = 45;
const BASE: Record<ReviewKind, number> = { exam: 10, mock: 0, tricky: 10, check: 3, fresh: 7, catchup: 5, early: 5 };
// The mock test (docs/plans/mock-test.md Part 3, lib/mock-plan.ts): its own minutes, not scaled and never given up to
// homework. The night of the mock test it takes the Exam words block's place; the retest night it comes after it.
export const AHEAD = { fresh: 4, tricky: 7 }; // when the course is ahead (study schedule Batch 6)
const TRICKY_MAX = 10;                 // Tricky never goes over this, even with minutes passed on
const TEST_TOMORROW_EXAM_MIN = 5;      // homework fills the night but there's a test tomorrow
const CATCHUP_TEST_MIN = 10;           // Catch-up's limit when a test within 3 days needs its words (Batch 4)
// When homework is long, the reviews give up their minutes in this order
const GIVE_UP: ReviewKind[] = ['fresh', 'check', 'early', 'catchup', 'tricky', 'exam'];

export const WAVE_OF: Record<ReviewKind, RequiredWave | null> = { exam: 0, mock: null, tricky: 1, check: 2, fresh: 3, catchup: null, early: null };
const KIND_OF: Record<RequiredWave, ReviewKind> = { 0: 'exam', 1: 'tricky', 2: 'check', 3: 'fresh' };

export const BLOCK_NAMES: Record<BlockKind, string> = {
  homework: t('Homework', '숙제'),
  catchup: t('Catch-up', '밀린 단어'),
  early: t('Early words', '미리 할 단어'),
  exam: t('Exam words', '시험 단어'),
  mock: t('Mock test', '모의시험'),
  tricky: t('Tricky', '어려운 단어'),
  check: t('Quick check', '빠른 확인'),
  fresh: t('Words to keep fresh', '기억 유지'),
  extra: t('Extra words', '추가 단어'),
};

// ---------- Time spent per block tonight ----------
// Each answer in Today's review counts the gap since the answer before it (any wave), as spentTodaySec
// does: at most 2 minutes, and a session's first answer counts 15 s.
const AWAY_MS = 2 * 60_000;
const FIRST_MS = 15_000;
export function blockSpentSec(): Record<RequiredWave, number> {
  const since = startOfToday();
  const answers = db.getAllSync<{ t: number; wave: number }>(
    `SELECT reviewed_at AS t, wave FROM review_log WHERE mode = 'review' AND wave IS NOT NULL AND reviewed_at >= ? ORDER BY reviewed_at`,
    [since],
  );
  // Third-miss activities (study schedule Batch 7) are Tricky time: each counts its own seconds, and the next
  // answer's gap starts when it ended
  const acts = db.getAllSync<{ t: number; sec: number }>(
    'SELECT finished_at AS t, seconds AS sec FROM tricky_activities WHERE finished_at >= ? ORDER BY finished_at',
    [since],
  );
  const rows: { t: number; wave: number; sec?: number }[] = acts.length
    ? [...answers, ...acts.map((a) => ({ t: a.t, wave: 1, sec: a.sec }))].sort((a, b) => a.t - b.t)
    : answers;
  const out: Record<RequiredWave, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (let i = 0; i < rows.length; i++) {
    const w = rows[i].wave;
    const own = rows[i].sec;
    if (own !== undefined) {
      out[1] += own;
      continue;
    }
    const g = i === 0 ? FIRST_MS : rows[i].t - rows[i - 1].t;
    if (w >= 0 && w <= 3) out[w as RequiredWave] += (g > AWAY_MS ? FIRST_MS : g) / 1000;
  }
  return out;
}

// ---------- Blocks closed tonight (their limit was reached) ----------
const CLOSED_KEY = 'night.closed';
export function closedWaves(): Set<RequiredWave> {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? 'null') as { day: number; waves: RequiredWave[] } | null;
    return new Set(v && v.day === studyDay() ? v.waves : []);
  } catch {
    return new Set();
  }
}
export function closeBlock(wave: RequiredWave) {
  const waves = closedWaves();
  waves.add(wave);
  localStorage.setItem(CLOSED_KEY, JSON.stringify({ day: studyDay(), waves: [...waves] }));
}

// ---------- Only 5 minutes (study schedule Batch 5) ----------
// Home's "Only 5 minutes" link runs 5 minutes of the top block (review.tsx &short=1). After it the night is
// short: the day counts for the streak, homework left stays open (it's due tomorrow), and the reviews not
// done stay due: tomorrow's block limits take them, most at-risk first. localStorage night.short = the day.
const SHORT_KEY = 'night.short';
export const SHORT_MIN = 5;
export function markShortNight() {
  localStorage.setItem(SHORT_KEY, String(studyDay()));
}
export function shortNightToday(): boolean {
  return Number(localStorage.getItem(SHORT_KEY) ?? 0) === studyDay();
}

// ---------- Limits ----------
export type NightKind = 'normal' | 'busy' | 'comeback' | 'rest'; // rest = no course active (Batch 8, course-state.ts)
export type Limits = {
  kind: NightKind;
  order: ReviewKind[];                    // the review blocks tonight, in order
  limitMin: Record<ReviewKind, number>;   // each block's limit (minutes passed on included)
  plannedMin: Record<ReviewKind, number>; // what each block is planned to take tonight (≤ its limit)
  homeworkMin: number;
  nightMin: number;                       // the night's limit (Vocab time, or a busy night's)
  testTomorrow: boolean;
};

// Any dated exam (quiz included) tomorrow
export function testTomorrow(): boolean {
  for (const g of listUserGroups()) if (!pausedByHand(g.id)) for (const e of listExams(g.id)) if (e.date !== null && daysUntil(e.date) === 1) return true;
  return false;
}

// Homework tonight: a set done today (its real minutes) or tonight's set still to do
export function homeworkMinutes(): number {
  const done = homeworkDoneToday();
  if (done) return Math.max(1, done.minutes);
  return tonight()?.minutes ?? 0;
}

// One night's Exam words room in cards (study schedule Batch 3, prep.ts spreads an exam's words by it): the
// block's limit for the course's Vocab time, at your real pace. Long homework can
// still shrink the block on a given night; the words that don't fit wait in the optional bonus.
export function examBlockCards(groupId: string): number {
  const min = BASE.exam * (getCourseSettings(groupId).vocabBudget / NIGHT);
  return Math.max(1, Math.floor((min * 60) / Math.max(1, reviewSecondsPerCard())));
}

// The Tricky block's usual limit for a course's Vocab time, in seconds (the mock test's fixes plan by it)
export function trickyLimitSec(groupId: string): number {
  return BASE.tricky * (getCourseSettings(groupId).vocabBudget / NIGHT) * 60;
}

// demandSec = what each review block would take tonight in full (time already spent + cards left)
export function planLimits(o: {
  nightMin: number; vocabMin: number; homeworkMin: number; kind: NightKind; demandSec: Record<ReviewKind, number>;
  testTomorrow: boolean; catchupTest?: boolean; ahead?: boolean;
}): Limits {
  const scale = o.vocabMin / NIGHT;
  const hasExam = o.demandSec.exam > 0;
  const mock: ReviewKind[] = o.demandSec.mock > 0 ? ['mock'] : [];
  // Normal: Catch-up after Tricky (a short night still gets its most-missed words). Busy night: homework, exam
  // words, Tricky, then stop. Back after 2+ days: Catch-up first (Batch 4). Early words before a trip (Batch 5):
  // after Tricky on a normal night only
  const order: ReviewKind[] = o.kind === 'normal'
    ? [...(hasExam ? ['exam' as const] : []), ...mock, 'tricky', 'early', 'catchup', 'check', 'fresh']
    : o.kind === 'comeback' ? ['catchup', 'exam', 'tricky']
    // Rest night (Batch 8: every course on a break or over): nightMin is the few minutes allowed; the long-homework
    // cut below trims the blocks to it (Keep fresh first), and unused minutes pass on
    : o.kind === 'rest' ? [...(hasExam ? ['exam' as const] : []), 'tricky', 'check', 'fresh']
    : ['exam', 'tricky'];
  const lim: Record<ReviewKind, number> = { exam: 0, mock: 0, tricky: 0, check: 0, fresh: 0, catchup: 0, early: 0 };
  // Ahead (study schedule Batch 6, course-plan.ts: the last 2 real grades at or above the target): Keep fresh and
  // Tricky get less. Exam words, Catch-up and Early words never do.
  const base = (k: ReviewKind) => (k === 'mock' ? o.demandSec.mock / 60 : k === 'catchup' && o.catchupTest ? CATCHUP_TEST_MIN : o.ahead && k in AHEAD ? AHEAD[k as 'fresh' | 'tricky'] : BASE[k]);
  for (const k of order) lim[k] = base(k) * scale;
  let avail = Math.max(0, o.nightMin - o.homeworkMin);
  if (avail <= 0) {
    // Homework fills the night: no reviews, except a few exam words before a test
    for (const k of order) lim[k] = k === 'mock' ? lim[k] : 0;
    if (o.testTomorrow) lim.exam = TEST_TOMORROW_EXAM_MIN * scale;
    avail = lim.exam + lim.mock;
  }
  // Long homework: the reviews give up minutes, Keep fresh first
  let over = order.reduce((a, k) => a + lim[k], 0) - avail;
  for (const k of GIVE_UP) {
    if (over <= 0) break;
    const cut = Math.min(lim[k], over);
    lim[k] -= cut;
    over -= cut;
  }
  // Minutes a block doesn't need pass to the next one (Tricky never over its maximum)
  const limitMin = { ...lim };
  const plannedMin: Record<ReviewKind, number> = { exam: 0, mock: 0, tricky: 0, check: 0, fresh: 0, catchup: 0, early: 0 };
  let carry = 0;
  for (const k of order) {
    if (k === 'mock') {
      // Its own minutes: it neither takes the minutes passed on nor passes any
      limitMin.mock = plannedMin.mock = lim.mock;
      continue;
    }
    const room = lim[k] + carry;
    const cap = k === 'tricky' ? Math.min(room, TRICKY_MAX * scale) : room;
    const need = o.demandSec[k] / 60;
    plannedMin[k] = Math.min(need, cap);
    limitMin[k] = cap;
    carry = room - plannedMin[k];
  }
  return { kind: o.kind, order, limitMin, plannedMin, homeworkMin: o.homeworkMin, nightMin: o.nightMin, testTomorrow: o.testTomorrow };
}

// buildWaves' caps: given the cards left in each wave, how many fit each block's limit tonight. Sets
// `out.limits` (what night.ts worked out) for nightPlan.
export function capsFor(o: {
  nightMin: number; vocabMin: number; homeworkMin: number; kind: () => NightKind; secPerCard: number;
  catchup?: () => { sec: number; testSoon: boolean };
  early?: () => number;
  mock?: () => number;
  ahead?: boolean;
}, out: { limits: Limits | null }) {
  return (demand: Record<RequiredWave, number>): Partial<Record<RequiredWave, number>> => {
    const spent = blockSpentSec();
    const closed = closedWaves();
    const sec = Math.max(1, o.secPerCard);
    const demandSec: Record<ReviewKind, number> = { exam: 0, mock: 0, tricky: 0, check: 0, fresh: 0, catchup: 0, early: 0 };
    for (const w of [0, 1, 2, 3] as const) demandSec[KIND_OF[w]] = spent[w] + demand[w] * sec;
    const cu = o.catchup?.() ?? { sec: 0, testSoon: false };
    demandSec.catchup = cu.sec;
    demandSec.early = o.early?.() ?? 0;
    demandSec.mock = o.mock?.() ?? 0;
    const limits = planLimits({
      nightMin: o.nightMin, vocabMin: o.vocabMin, homeworkMin: o.homeworkMin, kind: o.kind(), demandSec,
      testTomorrow: testTomorrow(), catchupTest: cu.testSoon, ahead: o.ahead,
    });
    out.limits = limits;
    const caps: Partial<Record<RequiredWave, number>> = {};
    for (const w of [0, 1, 2, 3] as const) {
      const k = KIND_OF[w];
      caps[w] = closed.has(w) ? 0 : Math.max(0, Math.round((limits.limitMin[k] * 60 - spent[w]) / sec));
    }
    return caps;
  };
}

// ---------- Tonight's blocks ----------
export type Block = {
  kind: BlockKind;
  exam?: string;               // extra words / mock test: the exam they're for (one block per exam)
  wave: RequiredWave | null;   // the review wave (null = homework / catch-up / early / extra words)
  name: string;
  cards: number;               // done tonight + still to do
  left: number;
  minutes: number;             // planned for tonight (spent + left), at least 1
  spentMin: number;            // real time so far tonight
  limitMin: number | null;     // null = no limit (homework)
  done: boolean;
  closed: boolean;             // its limit was reached: the rest waits
};
// limitMin = the night's limit with the planner's extra minutes included; baseMin = without them (Vocab time, or a busy
// night's)
// A block's key in a list
export const blockKey = (b: Block) => b.kind + (b.exam ?? '');
export type NightPlan = { blocks: Block[]; totalMin: number; limitMin: number; baseMin: number; kind: NightKind };

const mins = (sec: number) => Math.max(1, Math.round(sec / 60));

// The night's blocks in order. `left` / `answered` = review cards per wave (todaysWaves' required, and
// today's answers by wave); `homework` = tonight's homework part (null = none).
export function nightPlan(o: {
  limits: Limits | null; left: Map<number, number>; answered: Map<number, number>; secPerCard: number;
  homework: { cards: number; left: number; minutes: number; done: boolean } | null;
  catchup?: { cards: number; left: number; minutes: number; spentSec: number; done: boolean } | null;
  early?: { cards: number; left: number; minutes: number; spentSec: number; done: boolean } | null;
  extra?: { exam: string; name: string; cards: number; left: number; minutes: number; spentSec: number; done: boolean }[];
  mock?: { exam: string; name: string; questions: number; minutes: number; done: boolean } | null;
}): NightPlan {
  const spent = blockSpentSec();
  const closed = closedWaves();
  const reviews: Block[] = [];
  const order = o.limits?.order ?? ['tricky', 'check', 'fresh'];
  for (const k of order) {
    const w = WAVE_OF[k];
    if (k === 'mock') {
      // The mock test or its retest (lib/mock-plan.ts): cards = its questions
      const m = o.mock;
      if (m) {
        reviews.push({
          kind: 'mock', exam: m.exam, wave: null, name: m.name, cards: m.questions, left: m.done ? 0 : m.questions, minutes: Math.max(1, m.minutes),
          spentMin: m.done ? m.minutes : 0, limitMin: m.minutes, done: m.done, closed: false,
        });
      }
      continue;
    }
    if (w === null) {
      // Catch-up (Batch 4, lib/catchup.ts): a homework-style pile, its time from the session. Early words
      // (Batch 5, lib/early.ts): tonight's share of the words due during a trip
      const p = k === 'catchup' ? o.catchup : k === 'early' ? o.early : null;
      if (p && p.cards > 0) {
        reviews.push({
          kind: k, wave: null, name: BLOCK_NAMES[k], cards: p.cards, left: p.left, minutes: p.minutes,
          spentMin: Math.round(p.spentSec / 60), limitMin: o.limits ? Math.round(o.limits.limitMin[k]) : null, done: p.done, closed: false,
        });
      }
      continue;
    }
    const l = o.left.get(w) ?? 0;
    const cards = l + (o.answered.get(w) ?? 0);
    if (cards === 0) continue;
    const isClosed = closed.has(w);
    reviews.push({
      kind: k, wave: w, name: BLOCK_NAMES[k], cards, left: isClosed ? 0 : l,
      minutes: mins(spent[w] + (isClosed ? 0 : l) * o.secPerCard),
      spentMin: Math.round(spent[w] / 60), limitMin: o.limits ? Math.round(o.limits.limitMin[k]) : null,
      done: l === 0 || isClosed, closed: isClosed && l > 0,
    });
  }
  const blocks: Block[] = [];
  const hw = o.homework;
  const hwBlock: Block | null = hw
    ? { kind: 'homework', wave: null, name: BLOCK_NAMES.homework, cards: hw.cards, left: hw.left, minutes: hw.minutes, spentMin: hw.done ? hw.minutes : 0, limitMin: null, done: hw.done, closed: false }
    : null;
  // The night before a test: exam words are "Last words" (prep.ts) and come first, then homework
  if (o.limits?.testTomorrow && reviews[0]?.kind === 'exam') reviews[0].name = t('Last words', '마지막 단어');
  if (hwBlock && o.limits?.testTomorrow && reviews[0]?.kind === 'exam') blocks.push(reviews.shift()!, hwBlock);
  else if (hwBlock) blocks.push(hwBlock);
  blocks.push(...reviews);
  // The planner's extra words (extra-plan.ts), last: one line per exam, on top of the night's minutes
  const extra = (o.extra ?? []).map((x): Block => ({
    kind: 'extra', exam: x.exam, wave: null, name: x.name, cards: x.cards, left: x.left, minutes: x.minutes,
    spentMin: Math.round(x.spentSec / 60), limitMin: null, done: x.done, closed: false,
  }));
  blocks.push(...extra);
  return {
    blocks,
    totalMin: blocks.reduce((a, b) => a + b.minutes, 0),
    limitMin: o.limits ? o.limits.nightMin + extra.reduce((a, b) => a + b.minutes, 0) : NIGHT,
    baseMin: o.limits ? o.limits.nightMin : NIGHT,
    kind: o.limits?.kind ?? 'normal',
  };
}
