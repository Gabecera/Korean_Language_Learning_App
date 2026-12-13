import { isKept, type Word } from '../data/words';
import { loadSavedCards } from './db';
import { daysUntil, examMoment, examWords, type Exam } from './exams';
import { examDayRecall } from './scheduler';

// Cram (Batch 6, docs/plans/progress-minutes-cram.md §4): a timed session on one exam's words, lowest
// exam-day recall first. A missed word comes back a few cards later until it's right; it stops when the
// time is up (after the current card). Answers are real study: logged mode 'cram' (with the exam id) and
// scheduled like any review, but never counted against the daily review limit (countToday counts 'review'
// only). Words crammed in a hurry fade faster, so they come back in the waves soon after; that's expected.
// Words never studied are left to homework.

export const CRAM_MINUTES = [10, 20, 30] as const;
export const CRAM_DEFAULT_MIN = 20;
export const CRAM_BELOW = 0.8;   // "N midterm words below 80% first"
export const CRAM_CHIP_DAYS = 7; // Home's exam pill gets a Cram chip in the last 7 days
export const CRAM_COMES_BACK = 3; // a miss comes back after this many other cards

type Ranked = { word: Word; recall: number };

function ranked(e: Exam): Ranked[] {
  if (e.date === null) return [];
  const saved = loadSavedCards();
  const at = Math.max(examMoment(e) ?? e.date, Date.now());
  return examWords(e)
    .filter((w) => isKept(w) && saved.has(w.id))
    .map((word) => ({ word, recall: examDayRecall(saved.get(word.id)!.fsrs, at) }))
    .sort((a, b) => a.recall - b.recall);
}

// The session's words, shakiest first
export function cramWords(e: Exam): Word[] {
  return ranked(e).map((r) => r.word);
}

// How many are under 80% on exam day
export function cramBelow(e: Exam): number {
  return ranked(e).filter((r) => r.recall < CRAM_BELOW).length;
}

// The details page's Cram button: a dated exam not over yet, with studied words
export function cramOffered(e: Exam | null): boolean {
  if (!e || e.date === null || daysUntil(e.date) < 0) return false;
  const saved = loadSavedCards();
  return examWords(e).some((w) => isKept(w) && saved.has(w.id));
}

// Home's chip: the last 7 days before the exam (exam day included)
export function cramChip(e: Exam | null): boolean {
  return !!e && e.date !== null && daysUntil(e.date) >= 0 && daysUntil(e.date) <= CRAM_CHIP_DAYS && cramOffered(e);
}
