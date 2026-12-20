import type { Href } from 'expo-router';

import { isKept } from '../data/words';
import { isPaused } from './course-pause';
import { isActive, tonightWords } from './course-state';
import { loadSavedCards } from './db';
import { examWords, type Exam } from './exams';
import { courseHomework, getSession, startSession, unitWords } from './homework';
import { newWordsSession } from './waves';

// The exam page's "Learn 6 new words": the exam's words you've never studied, the ones you can learn right now.
// The course's next homework when it has some of them, else a New words session with exactly these words (within
// the daily limit). null = none, or none today (limit reached, course on a break). `open` makes the homework
// session, so call it only on the tap.
export function examNewWords(e: Exam): { count: number; open: () => Href } | null {
  if (!isActive(e.groupId) || isPaused(e.groupId)) return null;
  const saved = loadSavedCards();
  const words = examWords(e).filter((w) => isKept(w) && !saved.has(w.id));
  if (!words.length) return null;
  const fresh = new Set(words.map((w) => w.id));

  const hw = courseHomework(e.groupId);
  if (hw) {
    const pile = hw.sessionId ? getSession(hw.sessionId)?.state.queue ?? [] : unitWords(e.groupId, hw.key).map((w) => w.id);
    const count = pile.filter((id) => fresh.has(id)).length;
    if (count) {
      return {
        count,
        open: () => ({ pathname: '/review', params: { mode: 'homework', group: e.groupId, unit: hw.key, session: hw.sessionId ?? startSession(e.groupId, hw.key, pile) } }),
      };
    }
  }
  const ids = newWordsSession(tonightWords(words)).map((w) => w.id).filter((id) => fresh.has(id));
  return ids.length ? { count: ids.length, open: () => ({ pathname: '/review', params: { mode: 'new', group: e.groupId, ids: ids.join(',') } }) } : null;
}
