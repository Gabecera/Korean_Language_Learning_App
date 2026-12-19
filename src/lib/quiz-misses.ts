import { isKept } from '../data/words';
import { db, loadSavedCard, saveCard } from './db';
import { forgetProjections } from './exam-projection';
import { daysUntil, examHappenedAt, examWords, getExam, type Exam } from './exams';
import { applyRating, cardFor } from './scheduler';
import { noteAnswer, restoreTricky, trickySnapshot } from './tricky';
import { setTrack } from './user-words';
import { partOn } from './sched-parts';

// Quiz misses (review waves Part 4): after a paper quiz, tap the words you got wrong.
// Each one becomes tricky (source 'quiz') and, if it's a studied Keep word, counts as a Repeat
// in FSRS (review_log mode 'quiz'): it's due right away, so it's in wave 1 tonight or tomorrow.
// Never-studied words only become tricky (homework teaches them first). Quiz-only words keep their
// schedule paused, as everywhere; an Already-know word you missed goes back to Keep first (Batch 6). Saving again only acts on newly ticked words;
// unticking only removes the mark. SQLite quiz_misses remembers the marks (phone only).

db.execSync(`
  CREATE TABLE IF NOT EXISTS quiz_misses (
    exam_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (exam_id, word_id)
  );
`);

// The button shows once the exam is over (its time, or 4 AM the next day: examHappenedAt), or always
// if it has no date
export function canMarkMisses(e: Exam): boolean {
  const at = examHappenedAt(e);
  return at === null || Date.now() >= at;
}

// The exam details page's "Mark missed words" pill: from when the exam is over until the end of the
// 7th day after it (Home's card may have been closed with "I didn't miss any")
export function missedLinkOpen(e: Exam): boolean {
  const at = examHappenedAt(e);
  return at !== null && e.date !== null && Date.now() >= at && daysUntil(e.date) >= -7;
}

export function markedMisses(examId: string): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM quiz_misses WHERE exam_id = ?', [examId]).map((r) => r.word_id));
}

// Every marked miss in every exam (weak-words.ts)
export function allMisses(): { examId: string; wordId: string; at: number }[] {
  return db.getAllSync<{ exam_id: string; word_id: string; at: number }>('SELECT exam_id, word_id, at FROM quiz_misses')
    .map((r) => ({ examId: r.exam_id, wordId: r.word_id, at: r.at }));
}

// Saves the ticked words; returns how many are new and a function that undoes this save
export function saveMisses(examId: string, ids: string[]): { added: number; undo: () => void } {
  const e = getExam(examId);
  const words = e ? examWords(e) : [];
  const keepIds = new Set(words.filter(isKept).map((w) => w.id));
  // Study schedule Batch 6: an "I know it" word you missed goes back to Keep, then counts like the others
  const knownIds = new Set(partOn('known') ? words.filter((w) => w.track === 'known').map((w) => w.id) : []);
  const before = markedMisses(examId);
  const now = Date.now();
  const tick = new Set(ids);
  const added = ids.filter((id) => !before.has(id));
  const removed = [...before].filter((id) => !tick.has(id));
  const restore: (() => void)[] = [];

  for (const id of added) {
    const tricky = trickySnapshot(id);
    const saved = loadSavedCard(id);
    db.runSync('INSERT OR REPLACE INTO quiz_misses (exam_id, word_id, at) VALUES (?, ?, ?)', [examId, id, now]);
    const wasKnown = knownIds.has(id);
    if (wasKnown) {
      setTrack([id], 'keep');
      keepIds.add(id);
    }
    if (saved && keepIds.has(id)) {
      const { card } = cardFor(id);
      applyRating(id, card, false, 'repeat', null, null, 'quiz', examId);
    }
    noteAnswer(id, 'repeat', 'quiz');
    restore.push(() => {
      db.runSync('DELETE FROM quiz_misses WHERE exam_id = ? AND word_id = ?', [examId, id]);
      if (saved) saveCard(id, saved.fsrs, saved.due);
      db.runSync(`DELETE FROM review_log WHERE word_id = ? AND mode = 'quiz' AND reviewed_at >= ?`, [id, now]);
      restoreTricky(id, tricky);
      if (wasKnown) setTrack([id], 'known');
    });
  }
  for (const id of removed) {
    const at = db.getFirstSync<{ at: number }>('SELECT at FROM quiz_misses WHERE exam_id = ? AND word_id = ?', [examId, id])?.at ?? now;
    db.runSync('DELETE FROM quiz_misses WHERE exam_id = ? AND word_id = ?', [examId, id]);
    restore.push(() => db.runSync('INSERT OR REPLACE INTO quiz_misses (exam_id, word_id, at) VALUES (?, ?, ?)', [examId, id, at]));
  }
  forgetProjections(); // a quiz result: later forecasts learn from it
  return { added: added.length, undo: () => { restore.reverse().forEach((r) => r()); forgetProjections(); } };
}

