import { getCourseSettings } from './course-settings';
import { db } from './db';
import { dayStart, daysUntil } from './exams';
import { queueChange } from './sync';

// Course calendar items (review waves Part 5): projects and presentations, a name and a day.
// The nights before one (course setting busyNights, default 2) are busy nights: less vocab time
// (busyBudget, homework + wave 1 only) and no writing. The weekend after a busy night offers an
// optional Catch-up. SQLite course_events (made in db.ts), backed up to Supabase
// user_course_events (outbox kind 'event').

export type EventKind = 'project' | 'presentation';
export const EVENT_KINDS: { value: EventKind; label: string }[] = [
  { value: 'project', label: 'Project' },
  { value: 'presentation', label: 'Presentation' },
];
export type CourseEvent = { id: string; groupId: string; kind: EventKind; name: string; date: number };

type Row = { id: string; group_id: string; kind: string; name: string; event_date: number };
const toEvent = (r: Row): CourseEvent => ({
  id: r.id, groupId: r.group_id, kind: r.kind === 'project' ? 'project' : 'presentation', name: r.name, date: r.event_date,
});
const DAY = 86_400_000;

export const eventLabel = (k: EventKind) => EVENT_KINDS.find((x) => x.value === k)?.label ?? 'Event';

export function listEvents(groupId: string): CourseEvent[] {
  return db.getAllSync<Row>('SELECT * FROM course_events WHERE group_id = ? ORDER BY event_date, created_at', [groupId]).map(toEvent);
}

export function getEvent(id: string): CourseEvent | null {
  const r = db.getFirstSync<Row>('SELECT * FROM course_events WHERE id = ?', [id]);
  return r ? toEvent(r) : null;
}

export type EventInput = { kind: EventKind; name: string; date: number };

export function addEvent(groupId: string, e: EventInput): string {
  const id = `ev${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  db.runSync(
    'INSERT INTO course_events (id, group_id, kind, name, event_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, groupId, e.kind, e.name.trim(), dayStart(e.date), now, now],
  );
  queueChange('event', id, 'upsert');
  return id;
}

export function updateEvent(id: string, e: EventInput) {
  db.runSync('UPDATE course_events SET kind = ?, name = ?, event_date = ?, updated_at = ? WHERE id = ?',
    [e.kind, e.name.trim(), dayStart(e.date), Date.now(), id]);
  queueChange('event', id, 'upsert');
}

export function deleteEvent(id: string) {
  db.runSync('DELETE FROM course_events WHERE id = ?', [id]);
  queueChange('event', id, 'delete');
}

// Tonight is a busy night: the nearest project / presentation in any course that's
// 1..busyNights days away (its own course's setting). A busy class makes the whole night busy.
export function busyTonight(): CourseEvent | null {
  const today = dayStart(Date.now());
  const rows = db.getAllSync<Row>(
    'SELECT * FROM course_events WHERE event_date > ? AND event_date <= ? ORDER BY event_date, created_at',
    [today, today + 3 * DAY], // 3 = the most busyNights allows
  );
  const r = rows.find((x) => {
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
  return db.getAllSync<{ group_id: string }>('SELECT group_id FROM course_events WHERE event_date > ? AND event_date <= ?', [today - 7 * DAY, today])
    .some((r) => {
      const s = getCourseSettings(r.group_id);
      return s.weekendCatchUp && s.busyNights > 0;
    });
}

// "Presentation Thu" / "Project tomorrow"
export function eventWhen(e: CourseEvent): string {
  const d = daysUntil(e.date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  return new Date(e.date).toLocaleDateString(undefined, { weekday: 'short' });
}

// Catch-up "Not today" (localStorage, set up in supabase.ts)
const SKIP_KEY = 'catchup.notToday';
export const catchUpSkipped = () => Number(localStorage.getItem(SKIP_KEY) ?? 0) === dayStart(Date.now());
export const skipCatchUpToday = () => localStorage.setItem(SKIP_KEY, String(dayStart(Date.now())));
