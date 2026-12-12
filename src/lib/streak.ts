import { db } from './db';
import { dayStart } from './exams';

// Day streak on Home (docs/plans/simple-home-and-add.md, Home §1), built so it never brings back
// the "behind" feeling:
// - A day counts when the required waves (or homework) are done. Home marks today when that happens
//   (`markStreakDay`). Days before this feature: any Today's review or homework answer that day.
// - One free rest day per week (Mon–Sun): a single missed day doesn't reset it.
// - A reset shows nothing negative: the pill just starts again at 1 (or isn't shown at 0).
// SQLite streak_days (phone only; filled again from review_log after a restore).

const DAY = 86_400_000;

db.execSync(`
  CREATE TABLE IF NOT EXISTS streak_days (
    day INTEGER PRIMARY KEY NOT NULL   -- local midnight
  );
`);

const BACKFILL_KEY = 'streak.backfilled';
function backfill() {
  if (localStorage.getItem(BACKFILL_KEY)) return;
  const days = db.getAllSync<{ t: number }>(
    `SELECT DISTINCT reviewed_at AS t FROM review_log WHERE mode IN ('review', 'homework')`,
  );
  const unique = new Set(days.map((r) => dayStart(r.t)));
  for (const d of unique) db.runSync('INSERT OR IGNORE INTO streak_days (day) VALUES (?)', [d]);
  localStorage.setItem(BACKFILL_KEY, '1');
}

export function markStreakDay(day = dayStart(Date.now())) {
  db.runSync('INSERT OR IGNORE INTO streak_days (day) VALUES (?)', [day]);
}

function doneDays(): Set<number> {
  backfill();
  return new Set(db.getAllSync<{ day: number }>('SELECT day FROM streak_days').map((r) => r.day));
}

// Monday (local midnight) of the week a day is in
function weekOf(day: number): number {
  const d = new Date(day);
  const back = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - back);
  return dayStart(d.getTime());
}
const prevDay = (day: number) => dayStart(day - DAY / 2); // safe across daylight-saving changes
const nextDay = (day: number) => dayStart(day + DAY * 1.5);

export type Streak = {
  days: number;          // current streak (0 = don't show)
  restUsed: boolean;     // this week's free rest day is used inside the current streak
  longest: number;
  week: boolean[];       // Mon..Sun of this week: done?
  todayDone: boolean;
};

export function streak(): Streak {
  const done = doneDays();
  const today = dayStart(Date.now());
  const todayDone = done.has(today);

  // Walk back from today (today not done yet doesn't break anything: the day isn't over)
  let days = 0;
  const restWeeks = new Set<number>();
  let d = todayDone ? today : prevDay(today);
  for (let i = 0; i < 2000; i++) {
    if (done.has(d)) days++;
    else {
      const w = weekOf(d);
      if (restWeeks.has(w)) break;
      // A rest day only counts between study days: the day before it must be done
      if (!done.has(prevDay(d))) break;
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
      const w = weekOf(x);
      if (!used.has(w) && done.has(nextDay(x))) { used.add(w); continue; }
      run = 0;
      used.clear();
    }
  }

  const monday = weekOf(today);
  const week: boolean[] = [];
  for (let i = 0, x = monday; i < 7; i++, x = nextDay(x)) week.push(done.has(x));

  return { days, restUsed: restWeeks.has(weekOf(today)), longest: Math.max(longest, days), week, todayDone };
}
