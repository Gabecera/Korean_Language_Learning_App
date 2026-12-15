import { db } from './db';
import { studyDay } from './day';

// Day streak on Home (docs/plans/simple-home-and-add.md, Home §1), built so it never brings back
// the "behind" feeling:
// - A day counts when the required waves (or homework) are done. Home marks today when that happens
//   (`markStreakDay`). Days before this feature: any Today's review or homework answer that day.
// - One free rest day per week (Mon–Sun): a single missed day doesn't reset it.
// - Days are study days: they start at 4 AM (lib/day.ts), so a session past midnight counts for its night.
// - Away days (events of kind 'away', lib/events.ts) that weren't studied are skipped: they don't
//   count, don't break the streak and don't use the rest day (bot findings Batch 2).
// - A reset shows nothing negative: the pill just starts again at 1 (or isn't shown at 0).
// SQLite streak_days (phone only; filled again from review_log after a restore), keyed by date (dateKey).

const DAY = 86_400_000;

// Streak days are dates, not moments: a day's key is UTC midnight of its date (2026-09-27 → Date.UTC(2026, 8, 27)),
// so flying to another time zone doesn't move your days (bot findings Batch 2: Danny's streak dropped to 0 in Busan).
// day = a local midnight (studyDay(), an event date) → that date's key
export function dateKey(day: number): number {
  const d = new Date(day);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

db.execSync(`
  CREATE TABLE IF NOT EXISTS streak_days (
    day INTEGER PRIMARY KEY NOT NULL   -- the date's key (UTC midnight of the date, dateKey())
  );
`);
// made_up = 1: a missed day filled in later by a make-up (Batch 6, lib/makeup.ts), same week only
if (!db.getAllSync<{ name: string }>('PRAGMA table_info(streak_days)').some((c) => c.name === 'made_up')) {
  db.execSync('ALTER TABLE streak_days ADD COLUMN made_up INTEGER NOT NULL DEFAULT 0');
}

// Rows saved before date keys were local midnights: turned into date keys once
const KEYS_KEY = 'streak.dateKeys';
function convertOldKeys() {
  if (localStorage.getItem(KEYS_KEY)) return;
  const old = db.getAllSync<{ day: number }>('SELECT day FROM streak_days').map((r) => r.day);
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM streak_days');
    for (const d of old) db.runSync('INSERT OR IGNORE INTO streak_days (day) VALUES (?)', [dateKey(d)]);
  });
  localStorage.setItem(KEYS_KEY, '1');
}

const BACKFILL_KEY = 'streak.backfilled';
function backfill() {
  convertOldKeys();
  if (localStorage.getItem(BACKFILL_KEY)) return;
  const days = db.getAllSync<{ t: number }>(
    `SELECT DISTINCT reviewed_at AS t FROM review_log WHERE mode IN ('review', 'homework')`,
  );
  const unique = new Set(days.map((r) => dateKey(studyDay(r.t))));
  for (const d of unique) db.runSync('INSERT OR IGNORE INTO streak_days (day) VALUES (?)', [d]);
  localStorage.setItem(BACKFILL_KEY, '1');
}

// day = a local midnight (default: today's study day)
export function markStreakDay(day = studyDay()) {
  convertOldKeys();
  db.runSync('INSERT OR IGNORE INTO streak_days (day) VALUES (?)', [dateKey(day)]);
}

// A missed day made up later (lib/makeup.ts): it counts for the streak like a studied day, but only while
// it's still the same Mon–Sun week (so a make-up never turns into old debt). day = a local midnight.
export function markMadeUp(day: number): boolean {
  convertOldKeys();
  const key = dateKey(day);
  if (weekOf(key) !== weekOf(dateKey(studyDay()))) return false;
  db.runSync('INSERT INTO streak_days (day, made_up) VALUES (?, 1) ON CONFLICT(day) DO NOTHING', [key]);
  return true;
}

function madeUpDays(): Set<number> {
  return new Set(db.getAllSync<{ day: number }>('SELECT day FROM streak_days WHERE made_up = 1').map((r) => r.day));
}

function doneDays(): Set<number> {
  backfill();
  return new Set(db.getAllSync<{ day: number }>('SELECT day FROM streak_days').map((r) => r.day));
}

// Date keys have no daylight-saving changes: a day is exactly DAY
const prevDay = (key: number) => key - DAY;
const nextDay = (key: number) => key + DAY;

// Away days (date keys). Plain SQL, like events.ts awayDays(): importing events.ts here would
// make an import loop through sync.ts
function awayDays(): Set<number> {
  const out = new Set<number>();
  for (const r of db.getAllSync<{ from: number; to: number | null }>(
    "SELECT event_date AS \"from\", end_date AS \"to\" FROM course_events WHERE kind = 'away'",
  )) {
    const from = dateKey(r.from);
    const to = Math.max(from, dateKey(r.to ?? r.from));
    for (let d = from; d <= to; d = nextDay(d)) out.add(d);
  }
  return out;
}

// Monday (date key) of the week a day is in
function weekOf(key: number): number {
  const back = (new Date(key).getUTCDay() + 6) % 7; // Mon = 0
  return key - back * DAY;
}

export type Streak = {
  days: number;          // current streak (0 = don't show)
  restUsed: boolean;     // this week's free rest day is used inside the current streak
  longest: number;
  week: boolean[];       // Mon..Sun of this week: done? (made-up days included)
  weekKinds: DayKind[];  // Mon..Sun of this week, in more detail (weekDays())
  todayDone: boolean;
};

// One day of this week (Batch 6): studied, made up later, the free rest day, missed, away, today, still to come
export type DayKind = 'done' | 'madeUp' | 'rest' | 'missed' | 'away' | 'today' | 'future';
export type WeekDay = { day: number; key: number; kind: DayKind }; // day = local midnight

// Mon..Sun of this week. The rest day is the first missed day whose day before (away days skipped) was
// studied, as in streak(): one a week. Later missed days are 'missed' (Home offers a make-up for those).
export function weekDays(): WeekDay[] {
  const today = dateKey(studyDay());
  return weekFrom(weekOf(today), today, doneDays(), madeUpDays(), awayDays());
}

// The last `weeks` Mon–Sun weeks, oldest first, each worked out like weekDays() (Profile's streak
// calendar). Every week has its own free rest day.
export function recentWeeks(weeks: number): WeekDay[][] {
  const done = doneDays();
  const madeUp = madeUpDays();
  const away = awayDays();
  const today = dateKey(studyDay());
  const out: WeekDay[][] = [];
  for (let i = weeks - 1; i >= 0; i--) out.push(weekFrom(weekOf(today) - i * 7 * DAY, today, done, madeUp, away));
  return out;
}

function weekFrom(monday: number, today: number, done: Set<number>, madeUp: Set<number>, away: Set<number>): WeekDay[] {
  const out: WeekDay[] = [];
  let restTaken = false;
  for (let i = 0, k = monday; i < 7; i++, k = nextDay(k)) {
    const d = new Date(k);
    const day = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
    let kind: DayKind;
    if (k > today) kind = 'future';
    else if (madeUp.has(k)) kind = 'madeUp';
    else if (done.has(k)) kind = 'done';
    else if (away.has(k)) kind = 'away';
    else if (k === today) kind = 'today';
    else {
      let b = prevDay(k);
      for (let j = 0; j < 400 && !done.has(b) && away.has(b); j++) b = prevDay(b);
      if (!restTaken && done.has(b)) {
        restTaken = true;
        kind = 'rest';
      } else kind = 'missed';
    }
    out.push({ day, key: k, kind });
  }
  return out;
}

export function streak(): Streak {
  const done = doneDays();
  const away = awayDays();
  const today = dateKey(studyDay());
  const todayDone = done.has(today);
  const skipped = (d: number) => !done.has(d) && away.has(d); // an away day you didn't study
  // The nearest day before / after `d` that isn't a skipped away day (stops after 400 days)
  const before = (d: number) => { let x = prevDay(d); for (let i = 0; i < 400 && skipped(x); i++) x = prevDay(x); return x; };
  const after = (d: number) => { let x = nextDay(d); for (let i = 0; i < 400 && skipped(x); i++) x = nextDay(x); return x; };

  // Walk back from today (today not done yet doesn't break anything: the day isn't over)
  let days = 0;
  const restWeeks = new Set<number>();
  let d = todayDone ? today : prevDay(today);
  for (let i = 0; i < 2000; i++) {
    if (done.has(d)) days++;
    else if (!away.has(d)) {
      const w = weekOf(d);
      if (restWeeks.has(w)) break;
      // A rest day only counts between study days: the day before it (away days skipped) must be done
      if (!done.has(before(d))) break;
      restWeeks.add(w);
    }
    d = prevDay(d);
  }

  // Longest, with the same rule, scanning forward through all history
  let longest = 0;
  const sorted = [...done].sort((a, b) => a - b);
  if (sorted.length) {
    let run = 0;
    const used = new Set<number>();
    for (let x = sorted[0]; x <= today; x = nextDay(x)) {
      if (done.has(x)) { run++; longest = Math.max(longest, run); continue; }
      if (away.has(x)) continue;
      const w = weekOf(x);
      if (!used.has(w) && done.has(after(x))) { used.add(w); continue; }
      run = 0;
      used.clear();
    }
  }

  const monday = weekOf(today);
  const week: boolean[] = [];
  for (let i = 0, x = monday; i < 7; i++, x = nextDay(x)) week.push(done.has(x));

  return { days, restUsed: restWeeks.has(weekOf(today)), longest: Math.max(longest, days), week, weekKinds: weekDays().map((w) => w.kind), todayDone };
}

// The first studied day (date key), or null: Profile's calendar leaves days before it blank
export function firstStreakKey(): number | null {
  backfill();
  return db.getFirstSync<{ k: number | null }>('SELECT MIN(day) AS k FROM streak_days')?.k ?? null;
}
