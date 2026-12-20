import type { Word } from '../data/words';
import { getCourseSettings, pausedByHand } from './course-settings';
import { dataVersion } from './data-version';
import { studyDay } from './day';
import { db, loadSavedCards, setPausedHomework } from './db';
import { getGroups, allWords } from './groups';
import { dateKey } from './textbook';
import { listUserGroups } from './user-words';

// While a textbook course is on (lib/textbook.ts: from the day its first set comes through the day of its final), the other
// lists add nothing new: no new words, homework sets or catch-up from them. Their reviews go on as usual, also for
// words half learned in a homework that now waits (setPausedHomework). It ends by itself after the final, or with
// the switch in Course settings (`pauseOthers`). Opening another course and tapping its homework still works.
// Not a course state (course-state.ts): those also decide whether a course's reviews come up.

type Owner = { groupId: string; name: string };
let cache: { key: string; owner: Owner | null } | null = null;

// The course that pauses the others today, or null
export function pausingCourse(): Owner | null {
  const key = `${dataVersion()}|${studyDay()}`;
  if (cache?.key !== key) cache = { key, owner: find() };
  return cache.owner;
}

function find(): Owner | null {
  const plans = db.getAllSync<{ group_id: string }>(
    `SELECT group_id FROM textbook_plans p
     WHERE EXISTS (SELECT 1 FROM textbook_days d WHERE d.group_id = p.group_id AND d.kind = 'homework' AND d.on_date IS NOT NULL) ORDER BY start_date`);
  if (!plans.length) return null;
  const today = dateKey(studyDay());
  for (const p of plans) {
    const group = listUserGroups().find((g) => g.id === p.group_id);
    if (!group || !getCourseSettings(group.id).pauseOthers || pausedByHand(group.id)) continue;
    // The final's own date counts (you may have moved it); without one, the plan's last day
    const last = db.getFirstSync<{ on_date: string | null; exam: number | null }>(
      `SELECT d.on_date, e.exam_date AS exam FROM textbook_days d LEFT JOIN exams e ON e.id = d.exam_id
       WHERE d.group_id = ? ORDER BY d.day DESC LIMIT 1`, [group.id]);
    const end = last?.exam ? dateKey(last.exam) : last?.on_date ?? null;
    if (end === null || end >= today) return { groupId: group.id, name: group.name };
  }
  return null;
}

export function isPaused(groupId: string): boolean {
  const owner = pausingCourse();
  return owner !== null && owner.groupId !== groupId;
}

// Leaves out never-studied words that aren't in the course (a word linked into it stays)
export function withoutPaused(words: Word[]): Word[] {
  const owner = pausingCourse();
  if (!owner) return words;
  const mine = new Set(getGroups().find((g) => g.id === owner.groupId)?.words.map((w) => w.id));
  if (words.every((w) => mine.has(w.id))) return words;
  const cards = loadSavedCards();
  return words.filter((w) => mine.has(w.id) || cards.has(w.id));
}

// (a course you paused: its tricky-word piles too, so a word that's also in another course isn't stuck in them)
setPausedHomework((groupId, kind) => pausedByHand(groupId) || (kind === 'unit' && isPaused(groupId)));

// Home says it once per course, only when it changes something: there are new words waiting in the other lists
const toldKey = (groupId: string) => `coursePause.told.${groupId}`;
export function pauseNews(): Owner | null {
  const owner = pausingCourse();
  if (!owner || localStorage.getItem(toldKey(owner.groupId))) return null;
  const words = allWords();
  return withoutPaused(words).length < words.length ? owner : null;
}
export const pauseTold = (groupId: string) => localStorage.setItem(toldKey(groupId), '1');
