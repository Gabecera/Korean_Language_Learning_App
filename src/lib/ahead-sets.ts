import { dayStart, studyDay } from './day';

// A homework set for a later day (Free play's Study ahead, docs/plans/free-play.md): a textbook course's next set,
// added early but dated on its own class day. Until that day it isn't homework: not tonight's, not late-making
// for the set before it, and its minutes and "done" don't count for tonight. On its day it's ordinary homework
// (already finished, or the rest of its pile). Only reads dates: no database, so anything can import it.

// The first moment of tomorrow's date: a set made (created_at) at or after this is for a later day
export function aheadFrom(now = Date.now()): number {
  return dayStart(studyDay(now) + 36 * 3_600_000);
}

// A set's `day` (local midnight) after today's study day
export const isAheadDay = (day: number, now = Date.now()) => day > studyDay(now);

// SQL: homework_sessions rows whose set is for a later day are left out (bind aheadFrom())
export const NOT_AHEAD_SQL = 'unit_id NOT IN (SELECT id FROM homework_sets WHERE created_at >= ?)';
