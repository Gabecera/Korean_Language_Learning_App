// Days (bot findings Batch 2).
// dayStart = the calendar day: exam dates, homework set days, events, prep windows.
// studyDay = the day your studying counts for. It starts at 4 AM, so a session from 11:58 PM to
// 12:25 AM counts for the night it started: streak days, new words and reviews today, waves and
// homework done today, answers per day, time spent today.
// Both return a local midnight (ms).

const STUDY_DAY_STARTS_H = 4;

// Midnight at the start of a day
export function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Midnight of the study day `ms` belongs to (before 4 AM = the day before)
export function studyDay(ms: number = Date.now()): number {
  return dayStart(ms - STUDY_DAY_STARTS_H * 3_600_000);
}

// When the study day `ms` belongs to starts: 4 AM on its date (ms). Use this, not studyDay(), as the lower bound
// for "since the start of tonight": studyDay() is midnight, which would also take in last night's answers
// from after midnight
export function studyDayStart(ms: number = Date.now()): number {
  const d = new Date(studyDay(ms));
  d.setHours(STUDY_DAY_STARTS_H, 0, 0, 0);
  return d.getTime();
}

// When the study day `ms` belongs to ends: 4 AM after it (ms)
export function studyDayEnd(ms: number = Date.now()): number {
  const next = dayStart(studyDay(ms) + 36 * 3_600_000); // the next midnight (safe across a DST change)
  return next + STUDY_DAY_STARTS_H * 3_600_000;
}

// For SQLite: date(reviewed_at / 1000 - STUDY_DAY_SQL_SHIFT, 'unixepoch', 'localtime') = the study day's date
export const STUDY_DAY_SQL_SHIFT = STUDY_DAY_STARTS_H * 3600;
