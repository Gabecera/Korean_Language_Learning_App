import { isKept, type Word } from '../data/words';
import { getCourseSettings, pausedByHand, setAfterEnd, type AfterEnd } from './course-settings';
import { aheadFrom } from './ahead-sets';
import { dataVersion } from './data-version';
import { db, loadSavedCards } from './db';
import { dayStart, studyDay, studyDayEnd } from './day';
import { withoutPaused } from './course-pause';
import { breakOn, type CourseEvent } from './events';
import { listExams, type Exam } from './exams';
import { getGroups, placesOf } from './groups';
import { courseHasHomework } from './homework';
import { recallChance } from './scheduler';
import { resumeTextbook } from './textbook';
import { allTricky } from './tricky';
import { isUserGroup, listUserGroups } from './user-words';
import { atRiskLine } from './waves';

// Breaks and the end of a course (study schedule Batch 8). Each course you made has a state for tonight:
// - active: everything as usual
// - break: a School break event of this course covers today (lib/events.ts). No new words, no homework,
//   catch-up or exam words; its due reviews stay in the night
// - ask: the course's last dated exam is a final, the day after it or later, no later exam, no set made
//   after it and no homework left. Home asks once: "Keep a light review" or "Stop for now"; until then it
//   acts like a break
// - light: its words come up only on Mon, Wed and Fri (no new words, no homework)
// - stop: its words are paused (nothing deleted). "Start again" on the course page, or a new exam or
//   set after the final, makes it active again. Or you paused it yourself (Pause course, any time, also plain
//   folders and built-in lists): then it stays paused until Study again. Its exams, presentations and extra study
//   rest too (pausedByHand in course-settings.ts, used where those are picked)
// When no course is active (only courses with words count) the night is a rest night: 6 minutes of
// review on a break, 5 on a light day, nothing otherwise (night.ts kind 'rest').

export type CourseState = 'active' | 'break' | 'ask' | 'light' | 'stop';
export const LIGHT_DAYS = [1, 3, 5]; // Mon, Wed, Fri
export const BREAK_MIN = 6;
export const LIGHT_MIN = 5;

export type CourseStatus = { state: CourseState; final: Exam | null; breakEvent: CourseEvent | null };

let cache: { key: string; map: Map<string, CourseStatus> } | null = null;
const cacheKey = () => `${dataVersion()}|${studyDay()}|${Math.floor(Date.now() / 3000)}`;

// The course's last final, when it's over (the day after it or later) and nothing comes after it
export function finishedFinal(groupId: string, today = studyDay()): Exam | null {
  const dated = listExams(groupId).filter((e) => e.date !== null);
  const last = dated.at(-1);
  if (!last || last.kind !== 'final' || last.date! >= today) return null;
  const setAfter = db.getFirstSync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM homework_sets s JOIN units u ON u.id = s.unit_id WHERE u.group_id = ? AND s.created_at >= ?',
    [groupId, dayStart(last.date! + 1.5 * 86_400_000)],
  );
  return (setAfter?.n ?? 0) > 0 ? null : last;
}

function compute(groupId: string): CourseStatus {
  const today = studyDay();
  const breakEvent = breakOn(groupId, today);
  const final = finishedFinal(groupId, today);
  if (pausedByHand(groupId)) return { state: 'stop', final, breakEvent };
  if (final && !courseHasHomework(groupId)) {
    const s = getCourseSettings(groupId);
    const answer: AfterEnd = s.afterEndExam === final.id ? s.afterEnd : '';
    if (answer === 'light') return { state: 'light', final, breakEvent };
    if (answer === 'stop') return { state: 'stop', final, breakEvent };
    if (answer === '') return { state: breakEvent ? 'break' : 'ask', final, breakEvent };
  }
  return { state: breakEvent ? 'break' : 'active', final, breakEvent };
}

export function courseStatus(groupId: string): CourseStatus {
  const key = cacheKey();
  if (cache?.key !== key) cache = { key, map: new Map() };
  let s = cache.map.get(groupId);
  if (!s) {
    s = isUserGroup(groupId) ? compute(groupId) : { state: pausedByHand(groupId) ? 'stop' : 'active', final: null, breakEvent: null };
    cache.map.set(groupId, s);
  }
  return s;
}

export const courseState = (groupId: string): CourseState => courseStatus(groupId).state;
export const isActive = (groupId: string) => courseState(groupId) === 'active';
export const lightDay = (day = studyDay()) => LIGHT_DAYS.includes(new Date(day).getDay());

// Tonight's words: stopped courses' words out, light courses' words out on other days, and never-studied
// words of any course that isn't active out (no new words, homework or catch-up from it). While a textbook course
// is on, the other lists' never-studied words too (course-pause.ts)
export function tonightWords(words: Word[], light = lightDay()): Word[] {
  const all = withoutAhead(withoutPaused(words));
  const states = restingWords();
  if (!states) return all;
  const cards = loadSavedCards();
  return all.filter((w) => {
    const st = states.get(w.id) ?? 'active';
    if (st === 'active') return true;
    if (st === 'stop') return false;
    if (st === 'light' && !light) return false;
    return cards.has(w.id);
  });
}

// A never-studied word whose every place is a set for a later day (lib/ahead-sets.ts: a textbook course's sets
// added early, or all at once) comes on its own night as homework, or earlier through Study ahead in Free play
// or that set's page; never as tonight's new words
let aheadCache: { key: string; sets: Set<string> } | null = null;
function withoutAhead(words: Word[]): Word[] {
  const key = `${dataVersion()}|${studyDay()}`;
  if (aheadCache?.key !== key) {
    const rows = db.getAllSync<{ id: string }>('SELECT id FROM homework_sets WHERE created_at >= ?', [aheadFrom()]);
    aheadCache = { key, sets: new Set(rows.map((r) => r.id)) };
  }
  const sets = aheadCache.sets;
  if (!sets.size) return words;
  const cards = loadSavedCards();
  return words.filter((w) => cards.has(w.id) || placesOf(w).some((p) => p.setId === null || !sets.has(p.setId)));
}

// Leaves out the words that are only in stopped courses (make-ups, real-speech checks…)
export function withoutStopped(words: Word[]): Word[] {
  const states = restingWords();
  return states ? words.filter((w) => states.get(w.id) !== 'stop') : words;
}

// Each word's state: the most awake of the courses it's in, so a word that's also in a course you study keeps
// coming. null = every course is active (Home asks a few times per look)
const AWAKE: CourseState[] = ['active', 'break', 'ask', 'light', 'stop'];
function restingWords(): Map<string, CourseState> | null {
  const groups = getGroups().map((g) => ({ g, state: courseState(g.id) }));
  if (groups.every((x) => x.state === 'active')) return null;
  const out = new Map<string, CourseState>();
  for (const { g, state } of groups) {
    for (const w of g.words) {
      const had = out.get(w.id);
      if (!had || AWAKE.indexOf(state) < AWAKE.indexOf(had)) out.set(w.id, state);
    }
  }
  return out;
}

// The night when no course is active: minutes of review allowed, and why. Null = a normal night.
export type RestNight = { min: number; why: 'break' | 'ask' | 'light' | 'off'; until: number | null };
export function restNight(light = lightDay()): RestNight | null {
  const groups = getGroups().filter((g) => isUserGroup(g.id) && g.words.length > 0);
  if (!groups.length) return null;
  // Built-in words you study (Starter words) are always "active"
  if (getGroups().some((g) => !isUserGroup(g.id) && g.words.length > 0 && courseState(g.id) !== 'stop')) return null;
  const states = groups.map((g) => courseStatus(g.id));
  if (states.some((s) => s.state === 'active')) return null;
  const breaks = states.filter((s) => s.state === 'break');
  if (breaks.length) {
    const until = breaks.map((s) => s.breakEvent?.endDate ?? null).filter((d): d is number => d !== null);
    return { min: BREAK_MIN, why: 'break', until: until.length === breaks.length ? Math.max(...until) : null };
  }
  // A course waiting for its answer after the final gets the break's few minutes until then
  if (states.some((s) => s.state === 'ask')) return { min: BREAK_MIN, why: 'ask', until: null };
  if (states.some((s) => s.state === 'light') && light) return { min: LIGHT_MIN, why: 'light', until: null };
  return { min: 0, why: 'off', until: null };
}

// Home's card: the first course waiting for an answer after its final
export function courseToAsk(): { groupId: string; name: string; final: Exam } | null {
  for (const g of listUserGroups()) {
    const s = courseStatus(g.id);
    if (s.state === 'ask' && s.final) return { groupId: g.id, name: g.name, final: s.final };
  }
  return null;
}

// Saves the answer (Home's card, the course page's Start again). Returns the old answer for Undo.
export function answerAfterEnd(groupId: string, answer: AfterEnd): () => void {
  const before = getCourseSettings(groupId);
  const final = courseStatus(groupId).final ?? finishedFinal(groupId);
  setAfterEnd(groupId, answer, final?.id ?? '');
  cache = null;
  return () => {
    setAfterEnd(groupId, before.afterEnd, before.afterEndExam);
    cache = null;
  };
}

// Pause course: the stop state, any time. Only the setting changes: nothing is deleted and no word's schedule is
// touched. Returns the undo.
export function pauseCourse(groupId: string): () => void {
  const before = getCourseSettings(groupId);
  setAfterEnd(groupId, 'stop', '');
  const undoBack = markBack(groupId, null);
  cache = null;
  return () => {
    undoBack();
    setAfterEnd(groupId, before.afterEnd, before.afterEndExam);
    cache = null;
  };
}

// Study again, after Pause course or "Stop for now". A final that's over counts as answered, so Home doesn't ask
// about it again. Returns the undo.
export function studyAgain(groupId: string): () => void {
  const before = getCourseSettings(groupId);
  const final = isUserGroup(groupId) ? finishedFinal(groupId) : null;
  if (before.afterEnd === 'stop') resumeTextbook(groupId);
  setAfterEnd(groupId, final ? 'again' : '', final?.id ?? '');
  const undoBack = before.afterEnd === 'stop' ? markBack(groupId, Date.now()) : () => {};
  cache = null;
  return () => {
    undoBack();
    setAfterEnd(groupId, before.afterEnd, before.afterEndExam);
    cache = null;
  };
}

// ---------- Coming back ----------
// After Study again most of the course is due at once. Its words keep their schedule and come back inside the
// night's normal limits, most likely forgotten first (waves.ts, night.ts). Until the ones tonight's required reviews would
// take (tricky, or likely forgotten; the easy ones are optional) have been answered, no screen says how many wait: no due number in the Library, and Study on the course
// page gives one night's share (review.tsx). Phone only: localStorage course.back = { group id: when }.
const BACK_KEY = 'course.back';
function backs(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BACK_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function markBack(groupId: string, at: number | null): () => void {
  const was = backs()[groupId] ?? null;
  const set = (v: number | null) => {
    const all = backs();
    if (v === null) delete all[groupId];
    else all[groupId] = v;
    localStorage.setItem(BACK_KEY, JSON.stringify(all));
  };
  set(at);
  return () => set(was);
}

// The courses still catching up (an answer always moves a word's due date past the day you came back). Caught up
// once = over for good, so the number doesn't come and go
export function comingBack(): Set<string> {
  const all = Object.entries(backs());
  if (!all.length) return new Set();
  const cards = loadSavedCards();
  const groups = new Map(getGroups().map((g) => [g.id, g] as const));
  const tricky = allTricky();
  const line = atRiskLine();
  const end = studyDayEnd(Date.now());
  const out = new Set<string>();
  for (const [id, at] of all) {
    const waits = groups.get(id)?.words.some((w) => {
      const card = isKept(w) ? cards.get(w.id) : undefined;
      return !!card && card.due <= at && (tricky.has(w.id) || recallChance(card.fsrs, end) < line);
    });
    if (waits) out.add(id);
    else markBack(id, null);
  }
  return out;
}
