import { getCourseSettings, pausedByHand } from './course-settings';
import { db } from './db';
import { dayStart, studyDay } from './day';
import { queueChange } from './sync';
import { newId } from './new-id';
import { t } from './i18n';

// Course calendar items (review waves Part 5): projects and presentations, a name and a day.
// The nights before one (course setting busyNights, default 2) are busy nights: less vocab time
// (busyBudget, homework + wave 1 only) and no writing. The weekend after a busy night offers an
// optional Catch-up. SQLite course_events (made in db.ts), backed up to Supabase
// user_course_events (outbox kind 'event').
// Away days (bot findings Batch 2, SQL 25): kind 'away' ("Sick", "Trip") from `date` to `endDate`.
// They're personal, not per course (any course's away event counts): they don't break the streak or
// use the rest day (lib/streak.ts), and Home says "Welcome back" the day you come back. Nothing else changes.
// School breaks (study schedule Batch 8, SQL 28): kind 'break' from `date` to `endDate`, per course. That course
// gets no new words and no homework (lib/course-state.ts); the streak works as normal.

export type EventKind = 'project' | 'presentation' | 'away' | 'break';
export const EVENT_KINDS: { value: EventKind; label: string }[] = [
  { value: 'project', label: t('Project', '프로젝트') },
  { value: 'presentation', label: t('Presentation', '발표') },
  { value: 'away', label: t('Away (sick, trip)', '자리 비움 (병가, 여행)') },
  { value: 'break', label: t('School break', '방학') },
];
// Kinds with From / Until days
export const hasEndDate = (k: EventKind) => k === 'away' || k === 'break';
export const AWAY_NAMES = [t('Sick', '병가'), t('Trip', '여행')];
// endDate = the last day (local midnight); the same as date for a one-day event
export type CourseEvent = { id: string; groupId: string; kind: EventKind; name: string; date: number; endDate: number };

type Row = { id: string; group_id: string; kind: string; name: string; event_date: number; end_date: number | null };
const KINDS = new Set<string>(EVENT_KINDS.map((k) => k.value));
const toEvent = (r: Row): CourseEvent => ({
  id: r.id, groupId: r.group_id, kind: (KINDS.has(r.kind) ? r.kind : 'presentation') as EventKind, name: r.name,
  date: r.event_date, endDate: Math.max(r.event_date, r.end_date ?? r.event_date),
});
const DAY = 86_400_000;

export const eventLabel = (k: EventKind) => (k === 'away' ? t('Away', '자리 비움') : EVENT_KINDS.find((x) => x.value === k)?.label ?? t('Event', '일정'));

export function listEvents(groupId: string): CourseEvent[] {
  return db.getAllSync<Row>('SELECT * FROM course_events WHERE group_id = ? ORDER BY event_date, created_at', [groupId]).map(toEvent);
}

export function getEvent(id: string): CourseEvent | null {
  const r = db.getFirstSync<Row>('SELECT * FROM course_events WHERE id = ?', [id]);
  return r ? toEvent(r) : null;
}

// endDate: away days and breaks only (the last day; missing or earlier than date = one day)
export type EventInput = { kind: EventKind; name: string; date: number; endDate?: number | null };

const endOf = (e: EventInput): number | null => {
  if (!hasEndDate(e.kind) || e.endDate == null) return null;
  const end = dayStart(e.endDate);
  return end > dayStart(e.date) ? end : null;
};

export function addEvent(groupId: string, e: EventInput): string {
  const id = newId('ev');
  const now = Date.now();
  db.runSync(
    'INSERT INTO course_events (id, group_id, kind, name, event_date, end_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, groupId, e.kind, e.name.trim(), dayStart(e.date), endOf(e), now, now],
  );
  queueChange('event', id, 'upsert');
  return id;
}

export function updateEvent(id: string, e: EventInput) {
  db.runSync('UPDATE course_events SET kind = ?, name = ?, event_date = ?, end_date = ?, updated_at = ? WHERE id = ?',
    [e.kind, e.name.trim(), dayStart(e.date), endOf(e), Date.now(), id]);
  queueChange('event', id, 'upsert');
}

export function deleteEvent(id: string) {
  db.runSync('DELETE FROM course_events WHERE id = ?', [id]);
  queueChange('event', id, 'delete');
}

// Tonight is a busy night: the nearest project / presentation in any course that's
// 1..busyNights days away (its own course's setting). A busy class makes the whole night busy.
export function busyTonight(at = Date.now()): CourseEvent | null {
  const today = dayStart(at);
  const rows = db.getAllSync<Row>(
    "SELECT * FROM course_events WHERE kind IN ('project', 'presentation') AND event_date > ? AND event_date <= ? ORDER BY event_date, created_at",
    [today, today + 3 * DAY], // 3 = the most busyNights allows
  );
  const r = rows.find((x) => {
    if (pausedByHand(x.group_id)) return false;
    const nights = getCourseSettings(x.group_id).busyNights;
    return nights > 0 && x.event_date <= today + nights * DAY;
  });
  return r ? toEvent(r) : null;
}

// Saturday or Sunday after a week with a busy night (an event in any course in the last 7 days,
// its course has busy nights and catch-up on), and not a busy night itself
export function catchUpDay(): boolean {
  const weekday = new Date().getDay();
  if (weekday !== 0 && weekday !== 6) return false;
  if (busyTonight()) return false;
  const today = dayStart(Date.now());
  return db.getAllSync<{ group_id: string }>("SELECT group_id FROM course_events WHERE kind IN ('project', 'presentation') AND event_date > ? AND event_date <= ?", [today - 7 * DAY, today])
    .some((r) => {
      const s = getCourseSettings(r.group_id);
      return s.weekendCatchUp && s.busyNights > 0 && !pausedByHand(r.group_id);
    });
}

// Catch-up "Not today" (localStorage, set up in supabase.ts)
const SKIP_KEY = 'catchup.notToday';
export const catchUpSkipped = () => Number(localStorage.getItem(SKIP_KEY) ?? 0) === dayStart(Date.now());
export const skipCatchUpToday = () => localStorage.setItem(SKIP_KEY, String(dayStart(Date.now())));

// ---------- Away days ----------

function awayEvents(): CourseEvent[] {
  return db.getAllSync<Row>("SELECT * FROM course_events WHERE kind = 'away' ORDER BY event_date, created_at").map(toEvent);
}

// The nearest away stretch starting 1–3 days after tonight (study schedule Batch 5: Early words before a
// trip). None on the day it starts, or while you're away.
export function tripAhead(): CourseEvent | null {
  const today = studyDay();
  if (awayDays().has(today)) return null;
  return awayEvents().find((e) => e.date > today && e.date <= dayStart(today + 3.5 * DAY)) ?? null;
}

// Every away day (local midnight), across all courses
export function awayDays(): Set<number> {
  const out = new Set<number>();
  for (const e of awayEvents()) {
    for (let d = e.date; d <= e.endDate; d = dayStart(d + DAY * 1.5)) out.add(d); // 1.5: safe across daylight-saving changes
  }
  return out;
}

// "Welcome back" on Home: an away stretch ended 1–7 days ago and today isn't an away day. Shown on the
// first study day Home opens after it, for the rest of that day (localStorage home.welcomeBack = <id>:<day>).
const WELCOME_KEY = 'home.welcomeBack';
export function welcomeBack(): CourseEvent | null {
  const today = studyDay();
  const away = awayDays();
  if (away.has(today)) return null;
  const e = awayEvents().filter((x) => x.endDate < today && x.endDate >= today - 7 * DAY).at(-1);
  if (!e) return null;
  const [id, day] = (localStorage.getItem(WELCOME_KEY) ?? '').split(':');
  if (id === e.id) return Number(day) === today ? e : null;
  localStorage.setItem(WELCOME_KEY, `${e.id}:${today}`);
  return e;
}

// ---------- School breaks ----------

// This course's break that covers the study day `day` (local midnight), if any
export function breakOn(groupId: string, day = studyDay()): CourseEvent | null {
  const r = db.getFirstSync<Row>(
    "SELECT * FROM course_events WHERE group_id = ? AND kind = 'break' AND event_date <= ? AND COALESCE(end_date, event_date) >= ? ORDER BY event_date LIMIT 1",
    [groupId, day, day],
  );
  return r ? toEvent(r) : null;
}

// "Nov 4–8", "Nov 28–Dec 2" or "Nov 4"
export function awayRange(e: CourseEvent): string {
  const f = (ms: number, month: boolean) => new Date(ms).toLocaleDateString('en-US', month ? { month: 'short', day: 'numeric' } : { day: 'numeric' });
  if (e.endDate === e.date) return f(e.date, true);
  const sameMonth = new Date(e.date).getMonth() === new Date(e.endDate).getMonth();
  return `${f(e.date, true)}–${f(e.endDate, !sameMonth)}`;
}
