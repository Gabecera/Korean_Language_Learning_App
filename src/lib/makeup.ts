import { isKept } from '../data/words';
import { db, loadSavedCards } from './db';
import { dayStart, studyDay } from './day';
import { addEvent } from './events';
import { getGroups } from './groups';
import { recallChance } from './scheduler';
import { markMadeUp, weekDays, type WeekDay } from './streak';
import { reviewSecondsPerCard } from './timing';
import { listUserGroups } from './user-words';
import { isKo } from './i18n';

// Make-up for missed days (Batch 6, docs/plans/progress-minutes-cram.md §2).
// A study day this week that was missed (not away, not the free rest day) can be made up:
//   - now: /review?mode=makeup&day= (answers logged mode 'makeup': real study, but outside the review limit)
//   - spread: a third of the cards a night join Wave 3 for 3 nights (lib/waves.ts `extra`, never cut by the limit)
//   - or the day is marked away (an away event, lib/events.ts) and needs nothing.
// The day's list is frozen the first time it's looked at: the Keep cards that were due that day and still
// are, shakiest first. Once you choose to make it up, those cards are held out of Today's waves (so tonight's
// waves don't quietly do it). Finished = every card answered since; then the day counts for the streak, but
// only inside the same Mon–Sun week (streak.ts markMadeUp). Rows from earlier weeks are dropped (the cards go
// back to the normal waves), so a make-up never turns into old debt. SQLite makeup_days, phone only.

const DAY = 86_400_000;
export const SPREAD_NIGHTS = 3;

db.execSync(`
  CREATE TABLE IF NOT EXISTS makeup_days (
    day INTEGER PRIMARY KEY NOT NULL,  -- the missed day (local midnight)
    ids TEXT NOT NULL,                 -- JSON: word ids, shakiest first
    plan TEXT,                         -- null = not chosen yet, 'now', 'spread'
    from_day INTEGER,                  -- spread: the first night (study day)
    created_at INTEGER NOT NULL,
    done_at INTEGER
  );
`);

type Row = { day: number; ids: string; plan: string | null; from_day: number | null; created_at: number; done_at: number | null };
export type MakeupPlan = 'now' | 'spread';
export type Makeup = {
  day: number;
  name: string;            // "Tuesday"
  plan: MakeupPlan | null;
  ids: string[];           // the whole list
  left: string[];          // not answered yet
  minutes: number;         // for what's left
  perNight: number;        // spread: minutes a night
};

const weekdayName = (day: number) => new Date(day).toLocaleDateString(isKo() ? 'ko-KR' : 'en-US', { weekday: 'long' });
const DISMISS_KEY = 'makeup.notNow';
const NIGHT_KEY = 'makeup.night'; // spread: tonight's cards, fixed for the night { [day]: { night, ids } }

function rows(): Row[] {
  return db.getAllSync<Row>('SELECT * FROM makeup_days ORDER BY day');
}

function mondayOfThisWeek(): number {
  return weekDays()[0].day;
}

// Drop rows from earlier weeks (their cards go back to the normal waves)
function dropOldWeeks() {
  db.runSync('DELETE FROM makeup_days WHERE day < ?', [mondayOfThisWeek()]);
}

function answeredSince(ids: string[], since: number): Set<string> {
  if (!ids.length) return new Set();
  const marks = ids.map(() => '?').join(',');
  return new Set(db.getAllSync<{ word_id: string }>(
    `SELECT DISTINCT word_id FROM review_log WHERE reviewed_at >= ? AND word_id IN (${marks})`, [since, ...ids],
  ).map((r) => r.word_id));
}

// The cards due during `day` that still are: due then and not answered since (so the due date didn't move)
function dueThatDay(day: number): string[] {
  const kept = new Set(getGroups().flatMap((g) => g.words.filter(isKept).map((w) => w.id)));
  const saved = loadSavedCards();
  const now = Date.now();
  const end = dayStart(day + DAY + DAY / 2);
  return [...saved.entries()]
    .filter(([id, c]) => kept.has(id) && c.due >= day && c.due < end && c.due <= now)
    .map(([id, c]) => ({ id, r: recallChance(c.fsrs, now) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.id);
}

function rowFor(day: number): Row | null {
  return db.getFirstSync<Row>('SELECT * FROM makeup_days WHERE day = ?', [day]);
}

// The day's row, made (list frozen) the first time
function ensureRow(day: number): Row {
  const r = rowFor(day);
  if (r) return r;
  const ids = dueThatDay(day);
  const now = Date.now();
  db.runSync('INSERT OR IGNORE INTO makeup_days (day, ids, created_at) VALUES (?, ?, ?)', [day, JSON.stringify(ids), now]);
  return rowFor(day)!;
}

function toMakeup(r: Row): Makeup {
  const ids = JSON.parse(r.ids) as string[];
  const done = answeredSince(ids, r.created_at);
  const left = ids.filter((id) => !done.has(id));
  const sec = reviewSecondsPerCard();
  const minutes = Math.max(1, Math.round((left.length * sec) / 60));
  return {
    day: r.day, name: weekdayName(r.day), plan: (r.plan as MakeupPlan | null) ?? null, ids, left, minutes,
    perNight: Math.max(1, Math.round((Math.ceil(left.length / SPREAD_NIGHTS) * sec) / 60)),
  };
}

// Missed days this week that could still be made up (Home: the newest; Progress: any missed column)
function missedDays(includeRest: boolean): WeekDay[] {
  return weekDays().filter((d) => d.kind === 'missed' || (includeRest && d.kind === 'rest'));
}

// Home's card: the newest missed day this week with cards to make up and no choice made yet (or "now" chosen
// and not finished). Not now = hidden for today.
export function homeMakeup(): Makeup | null {
  dropOldWeeks();
  if (Number(localStorage.getItem(DISMISS_KEY) ?? 0) === studyDay()) return null;
  for (const d of missedDays(false).reverse()) {
    const r = ensureRow(d.day);
    if (r.done_at !== null || r.plan === 'spread') continue;
    const m = toMakeup(r);
    if (m.left.length) return m;
  }
  return null;
}

// For a missed column on Progress (null = nothing left to make up)
export function makeupFor(day: number): Makeup | null {
  dropOldWeeks();
  if (!missedDays(true).some((d) => d.day === day)) return null;
  const r = ensureRow(day);
  if (r.done_at !== null) return null;
  const m = toMakeup(r);
  return m.left.length ? m : null;
}

export function notNowMakeup() {
  localStorage.setItem(DISMISS_KEY, String(studyDay()));
}

export function chooseMakeup(day: number, plan: MakeupPlan) {
  ensureRow(day);
  db.runSync('UPDATE makeup_days SET plan = ?, from_day = ? WHERE day = ?', [plan, plan === 'spread' ? studyDay() : null, day]);
}

// "Was sick or traveling? Mark as away": an away event for that day (any course: away days are personal)
export function markDayAway(day: number) {
  const g = listUserGroups()[0];
  if (g) addEvent(g.id, { kind: 'away', name: 'Sick', date: day });
  db.runSync('DELETE FROM makeup_days WHERE day = ?', [day]);
}

// What's left of a make-up (the review screen's mode=makeup)
export function makeupLeft(day: number): string[] {
  const r = rowFor(day);
  return r ? toMakeup(r).left : [];
}

// Cards held out of Today's waves: the cards of a make-up you chose (now or spread) not answered yet, so
// tonight's waves don't quietly do them. A spread one's share for tonight comes back in through `spreadTonight()`.
// A make-up not chosen yet holds nothing (ignoring the card changes nothing).
export function heldForMakeup(): Set<string> {
  const out = new Set<string>();
  for (const r of rows()) {
    if (r.done_at !== null || r.plan === null || r.day < mondayOfThisWeek()) continue;
    for (const id of toMakeup(r).left) out.add(id);
  }
  return out;
}

// Spread make-ups: tonight's share (a third of the list the first night, then what's left ÷ nights left),
// fixed for the night
export function spreadTonight(): string[] {
  const today = studyDay();
  let saved: Record<string, { night: number; ids: string[] }> = {};
  try {
    saved = JSON.parse(localStorage.getItem(NIGHT_KEY) ?? '{}');
  } catch {}
  const out: string[] = [];
  const next: typeof saved = {};
  for (const r of rows()) {
    if (r.plan !== 'spread' || r.done_at !== null || r.day < mondayOfThisWeek()) continue;
    const m = toMakeup(r);
    let ids = saved[r.day]?.night === today ? saved[r.day].ids : null;
    if (!ids) {
      const night = Math.min(SPREAD_NIGHTS - 1, Math.round((today - (r.from_day ?? today)) / DAY));
      ids = m.left.slice(0, Math.ceil(m.left.length / (SPREAD_NIGHTS - night)));
    }
    next[r.day] = { night: today, ids };
    const left = new Set(m.left);
    out.push(...ids.filter((id) => left.has(id)));
  }
  localStorage.setItem(NIGHT_KEY, JSON.stringify(next));
  return out;
}

// Home focus: a make-up whose cards are all answered is done → that day counts for the streak (same week only)
export function settleMakeups(): number[] {
  dropOldWeeks();
  const filled: number[] = [];
  for (const r of rows()) {
    if (r.done_at !== null || r.plan === null) continue;
    const m = toMakeup(r);
    if (m.left.length) continue;
    db.runSync('UPDATE makeup_days SET done_at = ? WHERE day = ?', [Date.now(), r.day]);
    if (markMadeUp(r.day)) filled.push(r.day);
  }
  return filled;
}
