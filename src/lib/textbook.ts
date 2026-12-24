import type { Word } from '../data/words';
import { pausedByHand, setCourseSetting, type CourseLevel } from './course-settings';
import { dataChanged } from './data-version';
import { dayStart, studyDay } from './day';
import { db, loadSavedCards } from './db';
import { awayDays, listEvents } from './events';
import { addExam, getExam, updateExam, type ExamKind } from './exams';
import { allWords, getGroups, inSet } from './groups';
import { finishedHomework, openSession } from './homework';
import { t } from './i18n';
import { queueChange } from './sync';
import { addSet, addUnit, addUserGroup, addUserWord, deleteUserGroup, isUserWord, linkWord, listUserGroups, moveWordHere, setUnitBook } from './user-words';

// A whole textbook course with a plan (Developer tools → Start Sogang Level 4). The course, its units and its
// exams are made at the start; the words wait in SQLite (textbook_days) and come one homework set at a time:
// - on a class day (not a weekend, a day off of the plan, a sick / trip day or a school break), and only when
//   the set before it was finished on an earlier study day. So never two new sets in one night
// - an unfinished set just makes the next one wait. What's left of the plan is laid on the next class days
//   again every time, so the midterm and final move back by as many class days as were lost
// - "review" days and exam days pass by themselves; an exam stops moving once its day is here, or when you
//   change its date yourself
// Dates are kept as text ("2026-12-21"), so a time-zone change doesn't move them. A "day" is a study day (4 AM).
// Deleting the course (deleteUserGroup in user-words.ts) removes the plan too and keeps the words you had before.

export type CourseFile = {
  id: string; name: string; level?: string; defaultStart: string; daysOff: string[]; classWeekdays: string[];
  units: { name: string; book: string | null }[];
  exams: { kind: ExamKind; name: string; day: number; books: string[] }[];
  days: { day: number; kind: DayKind; unit?: string; set?: number; words?: PlanWord[] }[];
};
type PlanWord = { word: string; meaning: string; example?: string; exampleEn?: string; haeyo?: string | null };
type DayKind = 'homework' | 'review' | 'midterm' | 'final';

type Plan = { groupId: string; planId: string; name: string; start: string; weekdays: number[]; daysOff: Set<string> };
export type PlanDay = {
  id: string; day: number; kind: DayKind; unitId: string | null; name: string;
  setId: string | null;      // homework: its set, once it was added
  onDate: string | null;     // the day it was added (homework) or passed (review, exams); null = still to come
  finishedOn: string | null; // homework: the study day its last word was done
  examId: string | null;
  planned: string | null;    // the exam date the plan set last; a different one on the exam = you changed it
};

// ---------- Dates ----------

const two = (n: number) => String(n).padStart(2, '0');
export const dateKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const keyDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayAfter = (key: string) => { const [y, m, d] = key.split('-').map(Number); return dateKey(new Date(y, m - 1, d + 1).getTime()); };
const later = (a: string, b: string | null) => (b !== null && b > a ? b : a);

// When each day still to come falls (by day number). `today` = the study day. Pure: no database.
export function layOut(days: PlanDay[], start: string, today: string, isClass: (key: string) => boolean): Map<number, string> {
  const out = new Map<number, string>();
  const at = days.findIndex((d) => !d.onDate);
  if (at < 0) return out;
  const classDayAfter = (key: string) => {
    let k = dayAfter(key);
    for (let i = 0; i < 400 && !isClass(k); i++) k = dayAfter(k);
    return k;
  };
  const prev = days[at - 1];
  // The next day comes after this one. Not finished yet: at best it's finished tonight
  let last = !prev ? dateKey(keyDate(start) - 12 * 3_600_000)
    : prev.kind !== 'homework' ? prev.onDate!
    : prev.finishedOn ? later(prev.onDate!, prev.finishedOn) : later(prev.onDate!, today);
  for (const d of days.slice(at)) {
    let on = classDayAfter(last);
    if (d.kind === 'homework' && on < today) on = isClass(today) ? today : classDayAfter(today); // can't be added in the past
    out.set(d.day, on);
    last = on;
  }
  return out;
}

// ---------- Reading ----------

function listPlans(): Plan[] {
  const names = new Map(listUserGroups().map((g) => [g.id, g.name])); // without a course waiting to be deleted
  return db.getAllSync<{ group_id: string; plan_id: string; start_date: string; weekdays: string; days_off: string }>('SELECT * FROM textbook_plans')
    .filter((r) => names.has(r.group_id))
    .map((r) => ({ groupId: r.group_id, planId: r.plan_id, name: names.get(r.group_id)!, start: r.start_date,
      weekdays: JSON.parse(r.weekdays) as number[], daysOff: new Set(JSON.parse(r.days_off) as string[]) }));
}

// (Without the words: they're only read when a set is added)
function listDays(groupId: string): PlanDay[] {
  return db.getAllSync<PlanDay>(
    `SELECT id, day, kind, unit_id AS unitId, name, set_id AS setId, on_date AS onDate, finished_on AS finishedOn, exam_id AS examId, planned
     FROM textbook_days WHERE group_id = ? ORDER BY day`, [groupId]);
}

function classDays(p: Plan): (key: string) => boolean {
  const off = new Set([...awayDays()].map(dateKey));
  for (const e of listEvents(p.groupId)) {
    if (e.kind === 'break') for (let k = dateKey(e.date); k <= dateKey(e.endDate); k = dayAfter(k)) off.add(k);
  }
  return (key) => p.weekdays.includes(new Date(keyDate(key)).getDay()) && !p.daysOff.has(key) && !off.has(key);
}

const hasPlans = () => !!db.getFirstSync('SELECT 1 FROM textbook_plans LIMIT 1');

// ---------- Every day ----------

function change(id: string, values: Partial<Record<'set_id' | 'on_date' | 'finished_on' | 'planned' | 'moved', string>>) {
  const cols = Object.keys(values);
  db.runSync(`UPDATE textbook_days SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...Object.values(values), id]);
  queueChange('textday', id, 'upsert');
}

// The study day a set's last word was done (studied anywhere, or through homework); null = something is left.
// A set that was deleted or emptied counts as done the day it was added.
function setFinishedOn(groupId: string, d: PlanDay): string | null {
  const words = getGroups().find((g) => g.id === groupId)?.words.filter((w) => inSet(w, d.setId!) && w.track !== 'known') ?? [];
  if (!words.length) return d.onDate;
  const exists = new Set(words.map((w) => w.id));
  if (openSession(groupId, d.setId!)?.state.queue.some((id) => exists.has(id))) return null;
  const cards = loadSavedCards();
  const homework = finishedHomework();
  if (words.some((w) => !cards.has(w.id) && !homework.has(w.id))) return null;
  // When: each word's first answer (or its homework, for an answer-less one), the latest of them; or the
  // first time the whole set's homework was finished, if that was later
  const marks = words.map(() => '?').join(', ');
  const ids = words.map((w) => w.id);
  const at = new Map<string, number>();
  for (const r of db.getAllSync<{ id: string; at: number }>(
    `SELECT word_id AS id, MIN(reviewed_at) AS at FROM review_log WHERE word_id IN (${marks}) GROUP BY word_id
     UNION ALL SELECT word_id, finished_at FROM homework_done WHERE word_id IN (${marks})`, [...ids, ...ids],
  )) at.set(r.id, Math.min(at.get(r.id) ?? Infinity, r.at));
  const session = db.getFirstSync<{ at: number | null }>(
    `SELECT MIN(finished_at) AS at FROM homework_sessions WHERE group_id = ? AND unit_id = ? AND kind = 'unit'`, [groupId, d.setId])?.at;
  const when = Math.max(session ?? 0, ...at.values());
  return when > 0 ? later(d.onDate!, dateKey(studyDay(when))) : d.onDate;
}

// Adds today's set when it's time, and moves the exams. Called by today() (Home, reminders) and the course page;
// cheap when there's nothing to do.
export function advanceTextbooks(now = Date.now()) {
  if (!hasPlans()) return;
  for (const p of listPlans()) {
    if (pausedByHand(p.groupId)) continue; // no sets, and its exams don't move, until Study again (resumeTextbook)
    try {
      db.withTransactionSync(() => advance(p, now));
    } catch (e) {
      dataChanged(); // rolled back: forget words read in between
      console.warn('Textbook plan', e instanceof Error ? e.message : e); // tried again next time
    }
  }
}

// Study again after a pause: the plan goes on from today. The last day that was done counts as done yesterday, so a
// midterm or review day that fell in the pause isn't skipped, and everything left moves later.
export function resumeTextbook(groupId: string, now = Date.now()) {
  if (!hasPlans() || !listPlans().some((p) => p.groupId === groupId)) return;
  const prev = listDays(groupId).filter((d) => d.onDate).at(-1);
  if (!prev) return;
  const yesterday = dateKey(studyDay(now) - 12 * 3_600_000);
  if (prev.kind !== 'homework') change(prev.id, { on_date: later(prev.onDate!, yesterday) });
  else {
    const done = prev.finishedOn ?? setFinishedOn(groupId, prev);
    if (done) change(prev.id, { finished_on: later(done, yesterday) });
  }
}

function advance(p: Plan, now: number) {
  const today = dateKey(studyDay(now));
  const days = listDays(p.groupId);
  for (const d of days) {
    if (d.kind !== 'homework' || !d.onDate || d.finishedOn) continue;
    d.finishedOn = setFinishedOn(p.groupId, d);
    if (d.finishedOn) change(d.id, { finished_on: d.finishedOn });
  }
  const dates = layOut(days, p.start, today, classDays(p));
  // Exams first, so one that's today is already on today's date
  for (const d of days) {
    const on = dates.get(d.day);
    if (!on || !d.examId || d.planned === on) continue;
    const e = getExam(d.examId);
    if (!e || e.date === null || dateKey(e.date) !== d.planned) continue; // deleted, or you chose its date
    updateExam(e.id, { ...e, date: keyDate(on) });
    change(d.id, { planned: on });
  }
  for (const d of days) {
    const on = dates.get(d.day);
    if (!on) continue;
    if (on > today) break;
    if (d.kind === 'homework') { addTodaysSet(p, d, today, now); break; } // one a night
    change(d.id, { on_date: on });
  }
}

// `today` = the day the set is for (Free play's Study ahead: a later class day, `at` = noon that day)
function addTodaysSet(p: Plan, d: PlanDay, today: string, now: number, at?: number): string | null {
  if (!d.unitId || !db.getFirstSync('SELECT 1 FROM units WHERE id = ?', [d.unitId])) { // you deleted the unit: skip its sets
    change(d.id, { on_date: today, finished_on: today });
    return null;
  }
  const words = JSON.parse(db.getFirstSync<{ words: string }>('SELECT words FROM textbook_days WHERE id = ?', [d.id])?.words ?? '[]') as PlanWord[];
  // Opened after midnight: the set belongs to the evening before
  const set = addSet(d.unitId, d.name, at ?? (dayStart(now) === keyDate(today) ? now : keyDate(today) + 12 * 3_600_000));
  const bySpelling = new Map<string, Word[]>();
  for (const w of allWords()) bySpelling.set(w.word.trim(), [...(bySpelling.get(w.word.trim()) ?? []), w]);
  const moved: Record<string, string> = {};
  for (const w of words) {
    const mine = bySpelling.get(w.word.trim())?.find((x) => sameMeaning(x.meaning, w.meaning));
    if (mine && isUserWord(mine.id)) linkWord(mine.id, p.groupId, d.unitId, set.id); // same word, same progress
    else if (mine) moved[moveWordHere(mine, p.groupId, d.unitId, set.id).id] = mine.id; // a starter word: put back if the course is removed
    else addUserWord(p.groupId, { word: w.word, meaning: w.meaning, sentenceKo: w.example ?? '', sentenceEn: w.exampleEn ?? '', haeyo: w.haeyo ?? null }, d.unitId, set.id);
  }
  change(d.id, { set_id: set.id, on_date: today, ...(Object.keys(moved).length ? { moved: JSON.stringify(moved) } : {}) });
  return set.id;
}

// ---------- Free play: Study ahead (docs/plans/free-play.md) ----------
// The next set of the plan, added now but dated on the class day it would come anyway (so nothing moves: not the
// sets after it, not the exams). Only when every set so far is finished and the next day of the plan is homework
// (a review or exam day in between stops it), and at most AHEAD_SETS of them wait. A set finished early is done
// on its own night (setFinishedOn: later(onDate, …)); until that night it isn't homework (lib/ahead-sets.ts).
// Returns the new set's id, or null.
export const AHEAD_SETS = 3;
export function addSetAhead(groupId: string, now = Date.now()): string | null {
  if (!hasPlans() || pausedByHand(groupId)) return null;
  const p = listPlans().find((x) => x.groupId === groupId);
  if (!p) return null;
  advanceTextbooks(now); // today's own set first, if it's time
  const today = dateKey(studyDay(now));
  let added = null as string | null; // (set inside the transaction)
  try {
    db.withTransactionSync(() => {
      const days = listDays(groupId);
      for (const d of days) {
        if (d.kind !== 'homework' || !d.onDate || d.finishedOn) continue;
        d.finishedOn = setFinishedOn(groupId, d);
        if (!d.finishedOn) return; // a set isn't finished yet: no new one
        change(d.id, { finished_on: d.finishedOn });
      }
      if (days.filter((d) => d.kind === 'homework' && d.onDate && d.onDate > today).length >= AHEAD_SETS) return;
      const dates = layOut(days, p.start, today, classDays(p));
      const next = days.find((d) => dates.has(d.day));
      const on = next ? dates.get(next.day)! : null;
      if (!next || next.kind !== 'homework' || !on || on <= today) return;
      added = addTodaysSet(p, next, on, now, keyDate(on) + 12 * 3_600_000);
    });
  } catch (e) {
    dataChanged();
    console.warn('Study ahead', e instanceof Error ? e.message : e);
    return null;
  }
  if (added) dataChanged();
  return added;
}

// "to get along (well)" and "get along, be friendly" are the same word; "pear" and "boat" aren't. Careful on
// purpose: one whole meaning has to be the same, or (2+ words) be inside the other. Not sure = not the same.
const SMALL = new Set(['to', 'be', 'a', 'an', 'the', 'of', 'is', 'sb', 'sth', 'someone', 'something', 'one', 's']);
export function sameMeaning(a: string, b: string): boolean {
  const parts = (m: string) => m.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[,;/·]|\bor\b/)
    .map((g) => new Set((g.match(/[a-z가-힣]+/g) ?? []).filter((x) => !SMALL.has(x)))).filter((s) => s.size > 0);
  const inside = (x: Set<string>, y: Set<string>) => [...x].every((v) => y.has(v));
  const B = parts(b);
  return parts(a).some((x) => B.some((y) => (x.size === y.size || Math.min(x.size, y.size) >= 2) && (x.size <= y.size ? inside(x, y) : inside(y, x))));
}

// ---------- Starting and removing ----------

// The day the first set comes if you start on `start` (local midnight): a weekend or day off moves it on
export function firstSetDate(course: CourseFile, start: string): number {
  const p: Plan = { groupId: '', planId: course.id, name: course.name, start, weekdays: weekdayNumbers(course), daysOff: new Set(course.daysOff) };
  const days = [...course.days].sort((a, b) => a.day - b.day)
    .map((d): PlanDay => ({ id: '', day: d.day, kind: d.kind, unitId: null, name: '', setId: null, onDate: null, finishedOn: null, examId: null, planned: null }));
  const first = days.find((d) => d.kind === 'homework')!;
  return keyDate(layOut(days, start, dateKey(studyDay()), classDays(p)).get(first.day)!);
}
const weekdayNumbers = (course: CourseFile) => course.classWeekdays.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(d));

// ---------- Add all words now (Developer tools) ----------
// Every set still to come, at once. Each one is dated on the class day the plan gives it today, so it's still
// that night's homework, and before its day it's a set for a later day (Study ahead in Free play, or open it on
// the course page). Review and exam days get their dates too, so nothing is laid out again after this: the dates
// stay put like a real class (an unfinished set turns late and its words come back as Catch-up), and the midterm
// and final don't move. Returns how many sets were added.
export function addAllSets(groupId: string, now = Date.now()): number {
  if (!hasPlans() || pausedByHand(groupId)) return 0;
  const p = listPlans().find((x) => x.groupId === groupId);
  if (!p) return 0;
  advanceTextbooks(now); // today's own set and the exam dates first
  const today = dateKey(studyDay(now));
  let added = 0;
  try {
    db.withTransactionSync(() => {
      const days = listDays(groupId);
      for (const d of days) {
        if (d.kind !== 'homework' || !d.onDate || d.finishedOn) continue;
        d.finishedOn = setFinishedOn(groupId, d);
        if (d.finishedOn) change(d.id, { finished_on: d.finishedOn });
      }
      const dates = layOut(days, p.start, today, classDays(p));
      for (const d of days) {
        const on = dates.get(d.day);
        if (!on) continue;
        if (d.kind !== 'homework') { change(d.id, { on_date: on }); continue; }
        if (addTodaysSet(p, d, on, now, on > today ? keyDate(on) + 12 * 3_600_000 : undefined)) added++;
      }
    });
  } catch (e) {
    dataChanged();
    throw e;
  }
  dataChanged();
  return added;
}

export function textbookGroup(planId: string): string | null {
  return listPlans().find((p) => p.planId === planId)?.groupId ?? null;
}

// Makes the course, or returns the one that's already there (never a second one)
export function startTextbook(course: CourseFile, start: string): { groupId: string; already: boolean } {
  const there = textbookGroup(course.id);
  if (there) return { groupId: there, already: true };
  // Deleted a moment ago (Undo was still possible): finish that first
  const old = db.getFirstSync<{ group_id: string }>('SELECT group_id FROM textbook_plans WHERE plan_id = ?', [course.id])?.group_id;
  if (old) {
    db.runSync('DELETE FROM pending_group_deletes WHERE group_id = ?', [old]);
    deleteUserGroup(old);
  }
  let groupId = '';
  db.withTransactionSync(() => {
    const now = Date.now();
    groupId = addUserGroup(course.name).id;
    if (course.level) setCourseSetting(groupId, 'courseLevel', course.level as CourseLevel);
    const units = new Map(course.units.map((u) => {
      const unit = addUnit(groupId, u.name);
      if (u.book) setUnitBook(unit.id, u.book);
      return [u.name, unit.id] as const;
    }));
    db.runSync('INSERT INTO textbook_plans (group_id, plan_id, start_date, weekdays, days_off, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [groupId, course.id, start, JSON.stringify(weekdayNumbers(course)), JSON.stringify(course.daysOff), now]);
    queueChange('textbook', groupId, 'upsert');
    const p = listPlans().find((x) => x.groupId === groupId)!;
    const blank = (d: CourseFile['days'][number]): PlanDay => ({
      id: `${groupId}-${two(d.day)}`, day: d.day, kind: d.kind, unitId: d.unit ? units.get(d.unit) ?? null : null,
      name: d.set ? t(`Set ${d.set}`, `세트 ${d.set}`) : '', setId: null, onDate: null, finishedOn: null, examId: null, planned: null,
    });
    const days = [...course.days].sort((a, b) => a.day - b.day);
    const dates = layOut(days.map(blank), start, dateKey(studyDay(now)), classDays(p));
    for (const d of days) {
      const b = blank(d);
      const e = course.exams.find((x) => x.day === d.day);
      if (e) {
        b.planned = dates.get(d.day)!;
        const name = e.kind === 'midterm' ? t('Midterm', '중간고사') : e.kind === 'final' ? t('Final', '기말고사') : e.name;
        b.examId = addExam(groupId, { name, kind: e.kind, date: keyDate(b.planned), unitIds: [], books: e.books });
      }
      db.runSync('INSERT INTO textbook_days (id, group_id, day, kind, unit_id, name, words, exam_id, planned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [b.id, groupId, b.day, b.kind, b.unitId, b.name, JSON.stringify(d.words ?? []), b.examId, b.planned]);
      queueChange('textday', b.id, 'upsert');
    }
  });
  advanceTextbooks();
  return { groupId, already: false };
}

// ---------- What screens show ----------

export type TextbookStatus = {
  added: number; sets: number;                        // homework sets added so far, and in all
  next: { date: number; kind: DayKind } | null;       // what comes next (local midnight); null = the plan is over
  waiting: boolean;                                   // the set before it isn't finished yet
  nextWords: number;                                  // how many words that set has (0 = not a set)
  unitId: string | null;                              // the unit you're on
  laterUnits: Set<string>;                            // units with sets still to come
};
export function textbookStatus(groupId: string): TextbookStatus | null {
  if (!hasPlans()) return null;
  const p = listPlans().find((x) => x.groupId === groupId);
  if (!p) return null;
  const days = listDays(groupId);
  const dates = layOut(days, p.start, dateKey(studyDay()), classDays(p));
  const homework = days.filter((d) => d.kind === 'homework');
  const added = homework.filter((d) => d.onDate);
  const next = days.find((d) => dates.has(d.day));
  return {
    added: added.length, sets: homework.length,
    next: next ? { date: keyDate(dates.get(next.day)!), kind: next.kind } : null,
    waiting: !!added.length && !added[added.length - 1].finishedOn,
    nextWords: next?.kind !== 'homework' ? 0
      : db.getFirstSync<{ n: number }>('SELECT json_array_length(words) AS n FROM textbook_days WHERE id = ?', [next.id])?.n ?? 0,
    laterUnits: new Set(homework.filter((d) => !d.onDate && d.unitId).map((d) => d.unitId!)),
    unitId: added[added.length - 1]?.unitId ?? homework[0]?.unitId ?? null,
  };
}

// A new set is planned for that study day (reminders: the night isn't empty, but its minutes aren't known yet)
export function textbookSetOn(day: number): boolean {
  if (!hasPlans()) return false;
  const key = dateKey(day);
  return listPlans().some((p) => {
    if (pausedByHand(p.groupId)) return false;
    const s = textbookStatus(p.groupId);
    return s?.next?.kind === 'homework' && dateKey(s.next.date) === key;
  });
}

// For "Remove course?": how many of its words go, and how many stay because you had them before
export function textbookWords(groupId: string): { added: number; kept: number } {
  const since = db.getFirstSync<{ at: number }>('SELECT created_at AS at FROM textbook_plans WHERE group_id = ?', [groupId])?.at ?? 0;
  const moved = db.getAllSync<{ moved: string }>('SELECT moved FROM textbook_days WHERE group_id = ? AND moved IS NOT NULL', [groupId])
    .reduce((n, r) => n + Object.keys(JSON.parse(r.moved) as object).length, 0);
  const total = getGroups().find((g) => g.id === groupId)?.words.length ?? 0;
  const own = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM user_words WHERE group_id = ? AND created_at >= ?', [groupId, since])?.n ?? 0;
  const added = Math.max(0, own - moved);
  return { added, kept: Math.max(0, total - added) };
}
