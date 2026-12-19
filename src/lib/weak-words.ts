import { isKept, type Word } from '../data/words';
import { studyDay } from './day';
import { db } from './db';
import { examHappenedAt, examWords, getExam, type Exam } from './exams';
import { allMisses } from './quiz-misses';
import { allTricky } from './tricky';

// Weak words: the one meaning used everywhere (the exam page, Dec 18). Of the words an exam covers (Keep words):
// 1. missed: marked as missed on a quiz or test, and not right on 2 different days since. A day is right when
//    the first answer that day was Okay or Easy: a miss fixed two minutes later doesn't count.
// 2. tricky: tricky right now (tricky.ts; improving and solid words aren't)
export const RIGHT_DAYS = 2;

export type WeakWord = { word: Word; why: 'missed' | 'tricky' };

// Words still missed, with when: the newest test each one was missed on
export function stillMissed(): Map<string, number> {
  const missedAt = new Map<string, number>();
  const overAt = new Map<string, number | null>(); // exam id → when it was over
  for (const m of allMisses()) {
    if (!overAt.has(m.examId)) {
      const e = getExam(m.examId);
      overAt.set(m.examId, e ? examHappenedAt(e) : null);
    }
    const at = overAt.get(m.examId) ?? m.at; // deleted or undated: when it was marked
    missedAt.set(m.wordId, Math.max(missedAt.get(m.wordId) ?? 0, at));
  }
  if (!missedAt.size) return missedAt;
  const rightDays = new Map<string, number>();
  const lastDay = new Map<string, number>(); // only each day's first answer is looked at
  for (const r of db.getAllSync<{ word_id: string; rating: number; reviewed_at: number }>(
    `SELECT word_id, rating, reviewed_at FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ? ORDER BY reviewed_at`,
    [Math.min(...missedAt.values())],
  )) {
    const since = missedAt.get(r.word_id);
    if (since === undefined || r.reviewed_at < since) continue;
    const day = studyDay(r.reviewed_at);
    if (lastDay.get(r.word_id) === day) continue;
    lastDay.set(r.word_id, day);
    if (r.rating >= 3) rightDays.set(r.word_id, (rightDays.get(r.word_id) ?? 0) + 1);
  }
  for (const [id, n] of rightDays) if (n >= RIGHT_DAYS) missedAt.delete(id);
  return missedAt;
}

// The exam's weak words: missed on tests first (the newest test first), then tricky now (most missed first)
export function weakWords(e: Exam): WeakWord[] {
  const missed = stillMissed();
  const tricky = allTricky();
  const words = examWords(e).filter(isKept);
  const misses = (w: Word) => tricky.get(w.id)?.miss_count ?? 0;
  return [
    ...words.filter((w) => missed.has(w.id))
      .sort((a, b) => missed.get(b.id)! - missed.get(a.id)! || misses(b) - misses(a))
      .map((word) => ({ word, why: 'missed' as const })),
    ...words.filter((w) => !missed.has(w.id) && tricky.get(w.id)?.status === 'tricky')
      .sort((a, b) => misses(b) - misses(a))
      .map((word) => ({ word, why: 'tricky' as const })),
  ];
}
