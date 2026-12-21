import { db } from './db';
import { dayStart, studyDay } from './day';

// Mock test Part 2 (docs/plans/mock-test.md): each word missed in a mock test is sorted under one reason, with
// one fix. This file only keeps the fixes (SQLite mock_fixes, phone only) and answers what waves.ts and prep.ts
// need; it imports nothing but the database, so both can read it without an import loop. The guessing,
// planning and saving are in mock-test.ts.
//   learn   Never learned  → a learn-again card in the Tricky block on its planned night this week (waves.ts)
//   forgot  Forgot         → 2 extra reviews on different days before the exam, through the prep pool (prep.ts)
//   mixup   Mixed up       → tricky_words.confused_with + a side-by-side activity in the Tricky block (third-miss)
//   time    Ran out of time or misread → a timed round in the retest (Part 3); nothing tonight

export type FixReason = 'learn' | 'forgot' | 'mixup' | 'time';

db.execSync(`
  CREATE TABLE IF NOT EXISTS mock_fixes (
    test_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    reason TEXT NOT NULL,       -- FixReason, as it is now (you can change it)
    guess TEXT NOT NULL,        -- the app's guess
    other_id TEXT,              -- mixup: the word picked or typed instead
    day INTEGER NOT NULL,       -- learn / mixup: the study day it's planned for; forgot / time: the test's study day
    at INTEGER NOT NULL,        -- saved (answers before this don't count as its review)
    PRIMARY KEY (test_id, word_id)
  );
`);

const DAY = 86_400_000;

// Learn-again cards planned for tonight or earlier, not answered since (one that didn't fit last night is still
// waiting). Only while the exam isn't over. An answer counts from the start of the planned night.
export function learnAgainTonight(): Set<string> {
  const today = studyDay();
  const rows = db.getAllSync<{ word_id: string }>(
    `SELECT f.word_id FROM mock_fixes f
     WHERE f.reason = 'learn' AND f.day <= ?
       AND NOT EXISTS (SELECT 1 FROM exams e WHERE e.id = f.exam_id AND e.exam_date IS NOT NULL AND e.exam_date < ?)
       AND NOT EXISTS (SELECT 1 FROM review_log r WHERE r.word_id = f.word_id AND r.mode IN ('review', 'prep', 'homework')
                       AND r.reviewed_at >= MAX(f.at, f.day + ?))`,
    [today, dayStart(Date.now()), 4 * 3_600_000],
  );
  return new Set(rows.map((r) => r.word_id));
}

// Words forgotten in this exam's mock tests → the study day of the test (the latest one). prep.ts gives each
// 2 more reviews on different days after it.
export function mockForgot(examId: string): Map<string, number> {
  const rows = db.getAllSync<{ word_id: string; day: number }>(
    `SELECT word_id, MAX(day) AS day FROM mock_fixes WHERE exam_id = ? AND reason = 'forgot' GROUP BY word_id`, [examId],
  );
  return new Map(rows.map((r) => [r.word_id, r.day] as const));
}

// Tricky-block seconds the mock fixes have planned on a study day (learn-again cards + mix-up activities), other
// than one test's own (it's planning itself again)
export function plannedFixSec(day: number, exceptTest: string, learnSec: number, mixupSec: number): number {
  const rows = db.getAllSync<{ reason: string; n: number }>(
    `SELECT reason, COUNT(*) AS n FROM mock_fixes WHERE day = ? AND test_id != ? AND reason IN ('learn', 'mixup') GROUP BY reason`,
    [day, exceptTest],
  );
  return rows.reduce((a, r) => a + r.n * (r.reason === 'learn' ? learnSec : mixupSec), 0);
}

export function deleteFixes(testId: string) {
  db.runSync('DELETE FROM mock_fixes WHERE test_id = ?', [testId]);
}

export function saveFix(f: { testId: string; wordId: string; examId: string; reason: FixReason; guess: FixReason; otherId: string | null; day: number }) {
  db.runSync(
    'INSERT OR REPLACE INTO mock_fixes (test_id, word_id, exam_id, reason, guess, other_id, day, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [f.testId, f.wordId, f.examId, f.reason, f.guess, f.otherId, f.day, Date.now()],
  );
}

// The next study day (safe across a DST change)
export const nextDay = (day: number) => dayStart(day + DAY + 12 * 3_600_000);
