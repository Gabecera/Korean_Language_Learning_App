import { isKept } from '../data/words';
import { db, loadSavedCards } from './db';
import { dayStart, studyDay, studyDayEnd } from './day';
import { tripAhead, type CourseEvent } from './events';
import { allWords } from './groups';
import { recallChance, startOfToday } from './scheduler';
import { reviewSecondsPerCard } from './timing';
import { tonightWords, withoutStopped } from './course-state';

// Early words (study schedule Batch 5, docs/plans/study-schedule.md situation 3): on the 1–3 nights before a
// trip (an away event, events.ts tripAhead), the Keep words that would come due while you're away are
// reviewed early, a share a night (what's left ÷ nights left), shakiest on the first trip day first. Their
// own block in night.ts (5 min × Vocab ÷ 45, after Tricky; none on busy or comeback nights). The night's
// pile is fixed the first time it's worked out that day (localStorage `early.tonight`). /review?mode=early
// runs it (normal loop, FSRS updated, logged mode 'early': outside the review limit) and stops at the
// block's limit. What's still due when you come back goes through the comeback limit (comeback.ts).

const KEY = 'early.tonight';
const DAY = 86_400_000;

type Stored = { day: number; trip: string; ids: string[]; limitMin: number };

function stored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    if (!s || s.day !== studyDay()) return null;
    // A course paused tonight: its words leave the pile
    const all = allWords();
    const awake = withoutStopped(all);
    if (awake.length === all.length) return s;
    const ids = new Set(awake.map((w) => w.id));
    return { ...s, ids: s.ids.filter((id) => ids.has(id)) };
  } catch {
    return null;
  }
}

// Keep words due from the trip's first day to the day after it ends, not due tonight, shakiest first
function wordsFor(trip: CourseEvent): string[] {
  const kept = new Set(tonightWords(allWords()).filter(isKept).map((w) => w.id));
  const saved = loadSavedCards();
  const tonightEnd = studyDayEnd();
  const from = trip.date;
  const to = dayStart(trip.endDate + 1.5 * DAY) + DAY; // through the day after it ends
  return [...saved.entries()]
    .filter(([id, c]) => kept.has(id) && c.due >= tonightEnd && c.due >= from && c.due < to)
    .map(([id, c]) => ({ id, r: recallChance(c.fsrs, from) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.id);
}

// Nights left before the trip, tonight included (1–3)
const nightsLeft = (trip: CourseEvent) => Math.max(1, Math.round((trip.date - studyDay()) / DAY));

// Answers logged as Early words tonight
function answeredTonight(): { ids: Set<string>; spentSec: number } {
  const rows = db.getAllSync<{ word_id: string; t: number }>(
    "SELECT word_id, reviewed_at AS t FROM review_log WHERE mode = 'early' AND reviewed_at >= ? ORDER BY reviewed_at", [startOfToday()],
  );
  let spent = 0;
  for (let i = 0; i < rows.length; i++) {
    const g = i === 0 ? 15_000 : rows[i].t - rows[i - 1].t;
    spent += g > 120_000 ? 15_000 : g; // night.ts's rule: gaps over 2 min count 15 s
  }
  return { ids: new Set(rows.map((r) => r.word_id)), spentSec: spent / 1000 };
}

// Tonight's time in Early words (the simulator's night record)
export const earlySpentSec = () => answeredTonight().spentSec;

// What night.ts needs to size the block: seconds tonight's share would take (spent + left)
export function earlyDemand(): number {
  const s = stored();
  const sec = reviewSecondsPerCard();
  if (s) {
    const p = partOf(s);
    return p.spentSec + p.left * sec;
  }
  const trip = tripAhead();
  if (!trip) return 0;
  const ids = wordsFor(trip);
  return Math.ceil(ids.length / nightsLeft(trip)) * sec;
}

export type EarlyPart = { cards: number; left: number; minutes: number; spentSec: number; done: boolean; trip: CourseEvent | null; limitMin: number };

function partOf(s: Stored): EarlyPart {
  const a = answeredTonight();
  const left = s.ids.filter((id) => !a.ids.has(id)).length;
  const closed = a.spentSec >= s.limitMin * 60;
  const sec = reviewSecondsPerCard();
  const done = left === 0 || closed;
  return {
    cards: s.ids.length, left: done ? 0 : left, spentSec: a.spentSec, done, limitMin: s.limitMin,
    minutes: Math.max(1, Math.round((a.spentSec + (done ? 0 : left * sec)) / 60)),
    trip: tripAhead(),
  };
}

// Tonight's Early words (null = none), fixed the first time it's worked out that day; `limitMin` = the
// block's limit tonight (planLimits)
export function earlyTonight(limitMin: number): EarlyPart | null {
  const s = stored();
  if (s) return partOf(s);
  if (limitMin <= 0) return null;
  const trip = tripAhead();
  if (!trip) return null;
  const all = wordsFor(trip);
  const n = Math.min(Math.ceil(all.length / nightsLeft(trip)), Math.floor((limitMin * 60) / Math.max(1, reviewSecondsPerCard())));
  if (n <= 0) return null;
  const next: Stored = { day: studyDay(), trip: trip.id, ids: all.slice(0, n), limitMin };
  localStorage.setItem(KEY, JSON.stringify(next));
  return partOf(next);
}

// The review screen (mode=early): tonight's words not answered yet, and the minutes left in the block
export function earlyLeft(): { ids: string[]; minutesLeft: number } {
  const s = stored();
  if (!s) return { ids: [], minutesLeft: 0 };
  const a = answeredTonight();
  return { ids: s.ids.filter((id) => !a.ids.has(id)), minutesLeft: Math.max(1, s.limitMin - a.spentSec / 60) };
}

// ---------- Get ahead (Batch 5, the Done card's pill) ----------
// Keep words due in the next 2 study days (not tonight), lowest recall first: they follow the easy words in
// "Get ahead · 5 min" (review.tsx &ahead=1)
export const AHEAD_MIN = 5;
export function aheadIds(): string[] {
  // Batch 8: stopped courses (and light ones off their days) left out
  const kept = new Set(tonightWords(allWords()).filter(isKept).map((w) => w.id));
  const saved = loadSavedCards();
  const from = studyDayEnd();
  const to = from + 2 * DAY;
  const now = Date.now();
  return [...saved.entries()]
    .filter(([id, c]) => kept.has(id) && c.due >= from && c.due < to)
    .map(([id, c]) => ({ id, r: recallChance(c.fsrs, now) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.id);
}
