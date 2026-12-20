import { isKept, type Word } from '../data/words';
import { pausedByHand } from './course-settings';
import { db, loadSavedCards, saveCard } from './db';
import { daysUntil, examHappenedAt, examMoment, examWords, getExam, listExams, type Exam } from './exams';
import { listUserGroups } from './user-words';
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
  if (!e || e.date === null || daysUntil(e.date) < 0 || pausedByHand(e.groupId)) return false;
  const saved = loadSavedCards();
  return examWords(e).some((w) => isKept(w) && saved.has(w.id));
}

// Home's chip: the last 7 days before the exam (exam day included)
export function cramChip(e: Exam | null): boolean {
  return !!e && e.date !== null && daysUntil(e.date) >= 0 && daysUntil(e.date) <= CRAM_CHIP_DAYS && cramOffered(e);
}

// Home's Cram button (Dec 15): the day before an exam and exam day (until it's over), any kind, the nearest
// first (a midterm / final before a quiz on the same day)
export function cramToday(now = Date.now()): Exam | null {
  const found: Exam[] = [];
  for (const g of listUserGroups()) {
    for (const e of listExams(g.id)) {
      if (e.date === null) continue;
      const d = daysUntil(e.date);
      if (d < 0 || d > 1 || (examHappenedAt(e) ?? Infinity) <= now || !cramOffered(e)) continue;
      found.push(e);
    }
  }
  found.sort((a, b) => a.date! - b.date! || Number(a.kind === 'quiz') - Number(b.kind === 'quiz'));
  return found[0] ?? null;
}

// ---------- After the exam (check 14) ----------
// A cram is short-term study: several Okays in one night push a word weeks out, but that memory fades fast.
// Once an exam is over, every word crammed for it is due no later than 3 days after the exam (never later
// than its normal due date). Done once per exam (SQLite cram_settled, phone only). Run on Home focus.
export const CRAM_BACK_DAYS = 3;
db.execSync('CREATE TABLE IF NOT EXISTS cram_settled (exam_id TEXT PRIMARY KEY NOT NULL, at INTEGER NOT NULL)');

export function settleCrams(now = Date.now()): number {
  const exams = db.getAllSync<{ exam_id: string }>(
    `SELECT DISTINCT exam_id FROM review_log WHERE mode = 'cram' AND exam_id IS NOT NULL
     AND exam_id NOT IN (SELECT exam_id FROM cram_settled)`);
  let moved = 0;
  for (const { exam_id } of exams) {
    const e = getExam(exam_id);
    const over = e ? examHappenedAt(e) : null;
    if (e && (over === null || now < over)) continue; // not over yet (or no date: wait for one)
    if (e && over !== null) {
      const limit = over + CRAM_BACK_DAYS * 86_400_000;
      const words = db.getAllSync<{ word_id: string }>(
        "SELECT DISTINCT word_id FROM review_log WHERE mode = 'cram' AND exam_id = ?", [exam_id]);
      db.withTransactionSync(() => {
        for (const { word_id } of words) {
          const row = db.getFirstSync<{ fsrs: string; due: number }>('SELECT fsrs, due FROM cards WHERE word_id = ?', [word_id]);
          if (!row || row.due <= limit) continue;
          const card = JSON.parse(row.fsrs);
          card.due = new Date(limit).toISOString();
          saveCard(word_id, JSON.stringify(card), limit);
          moved++;
        }
      });
    }
    db.runSync('INSERT OR REPLACE INTO cram_settled (exam_id, at) VALUES (?, ?)', [exam_id, now]);
  }
  return moved;
}
