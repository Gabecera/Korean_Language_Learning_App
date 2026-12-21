import { isKept } from '../data/words';
import { getCourseSettings, pausedByHand } from './course-settings';
import { db, loadSavedCards } from './db';
import { dayStart, studyDay } from './day';
import { examWords, listExams, type Exam } from './exams';
import { t } from './i18n';
import { homeworkSecondsPerWord } from './timing';
import { listUserGroups } from './user-words';

// Mock test Part 3 (docs/plans/mock-test.md): when the mock test and its retest come, as one block of tonight's
// plan (night.ts kind `mock`). This file only answers "which one tonight?"; it never imports mock-test.ts, so
// budget.ts can read it without an import loop.
//   - the mock test: 7 nights before a dated midterm or final (4 before a quiz, when the course has them on), in
//     place of that night's Exam words block. Not tonight moves it a night, never past 3 nights before the exam.
//   - the retest: 2 nights before (3 when that night already holds a night's worth of homework), about 5 minutes.
//     Not tonight moves it a night, never past the night before.
// Skipping is never marked anywhere: a mock that didn't happen just isn't offered any more, and the retest then
// asks your weakest words instead.

export type MockKind = 'first' | 'retest';

export const MOCK_PLAN = {
  firstBefore: 7,       // nights before a midterm / final
  quizFirstBefore: 4,   // before a quiz (most come a week apart)
  firstLatest: 3,       // Not tonight never moves the mock test closer than this
  retestBefore: 2,
  retestMin: 5,
  minWords: 5,          // fewer studied words in scope = no mock test
  secPerQuestion: 20,   // as mock-test.ts MOCK.secPerQuestion
};

// The tests themselves (made here so this file can read them before mock-test.ts is loaded). Phone only.
db.execSync(`
  CREATE TABLE IF NOT EXISTS mock_tests (
    id TEXT PRIMARY KEY NOT NULL,
    exam_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- 'first' | 'retest'
    minutes INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,             -- null = left early (its answers still count)
    asked INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    score_before REAL,               -- expected score (0–1) when it started
    score_after REAL                 -- and when it ended
  );
  CREATE TABLE IF NOT EXISTS mock_answers (
    test_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- 'listen' | 'write'
    correct INTEGER NOT NULL,
    ms INTEGER NOT NULL,             -- from the question appearing to the answer
    answer TEXT,                     -- the meaning picked, or what was typed ('' = I don't know)
    at INTEGER NOT NULL
  );
`);

const DAY = 86_400_000;
const nextDay = (day: number) => dayStart(day + DAY + 12 * 3_600_000);
// Study nights from tonight to the exam's day (7 = a week before)
const nightsLeft = (e: Exam) => Math.round((dayStart(e.date!) - studyDay()) / DAY);

export const questionsIn = (minutes: number) => Math.round((minutes * 60) / MOCK_PLAN.secPerQuestion);

// The course's "Mock tests for" switches
export function mockOn(e: Exam): boolean {
  const s = getCourseSettings(e.groupId);
  if (e.kind === 'midterm' || e.kind === 'final') return s.mockBig;
  if (e.kind === 'quiz') return s.mockQuizzes;
  return false;
}

// A test of this kind with at least one answer → its study day and score
export type TakenTest = { id: string; day: number; minutes: number; asked: number; correct: number; startedAt: number };
export function takenTest(examId: string, kind: MockKind): TakenTest | null {
  const r = db.getFirstSync<{ id: string; started_at: number; finished_at: number | null; minutes: number; asked: number; correct: number }>(
    `SELECT id, started_at, finished_at, minutes, asked, correct FROM mock_tests
     WHERE exam_id = ? AND kind = ? AND asked > 0 ORDER BY started_at DESC LIMIT 1`, [examId, kind],
  );
  if (!r) return null;
  // Minutes it really took (an early end is shorter), at least 1
  const took = r.finished_at ? Math.max(1, Math.min(r.minutes, Math.round((r.finished_at - r.started_at) / 60_000))) : r.minutes;
  return { id: r.id, day: studyDay(r.started_at), minutes: took, asked: r.asked, correct: r.correct, startedAt: r.started_at };
}

// Not tonight / skipped, per exam (localStorage mock.<exam id>; phone only). A day = not before that study night.
type Moves = { first?: number; retest?: number; firstSkip?: boolean; retestSkip?: boolean };
const key = (examId: string) => `mock.${examId}`;
function moves(examId: string): Moves {
  try {
    return (JSON.parse(localStorage.getItem(key(examId)) ?? 'null') as Moves | null) ?? {};
  } catch {
    return {};
  }
}

// Studied Keep words in the exam's scope (mock-test.ts asks from these)
function studiedCount(e: Exam): number {
  const saved = loadSavedCards();
  return examWords(e).filter((w) => isKept(w) && saved.has(w.id)).length;
}

// Homework already known for a study night (a textbook course's planned set, or a set made for that day and not
// done yet), in minutes
function homeworkMinOn(e: Exam, day: number): number {
  const s = getCourseSettings(e.groupId);
  const d = new Date(day);
  const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let words = 0;
  try {
    for (const r of db.getAllSync<{ words: string }>(
      `SELECT words FROM textbook_days WHERE kind = 'homework' AND on_date = ? AND finished_on IS NULL AND set_id IS NULL`, [k],
    )) words += (JSON.parse(r.words) as unknown[]).length;
  } catch {
    // no textbook course on this phone
  }
  words += db.getFirstSync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM user_words w JOIN homework_sets s ON s.id = w.set_id
     WHERE s.created_at >= ? AND s.created_at < ? AND NOT EXISTS (SELECT 1 FROM homework_done d WHERE d.word_id = w.id)`,
    [day, nextDay(day)],
  )?.n ?? 0;
  return (words * homeworkSecondsPerWord(s.secondsPerWord)) / 60;
}

// The retest's night: 2 nights before the exam, or 3 when the night 2 before already has a night's worth of homework
function retestNight(e: Exam): number {
  const examDay = dayStart(e.date!);
  const two = dayStart(examDay - MOCK_PLAN.retestBefore * DAY + 12 * 3_600_000);
  const three = dayStart(two - DAY + 12 * 3_600_000);
  if (studyDay() <= three) {
    const night = getCourseSettings(e.groupId).vocabBudget;
    if (homeworkMinOn(e, two) >= night - MOCK_PLAN.retestMin) return three;
  }
  return two;
}

export type MockTonight = { exam: Exam; kind: MockKind; minutes: number; questions: number; done: boolean };

// One test a night is due for this exam tonight, or null
function dueFor(e: Exam): MockTonight | null {
  if (e.date === null || !mockOn(e)) return null;
  const n = nightsLeft(e);
  const today = studyDay();
  if (n < 1 || n > Math.max(MOCK_PLAN.firstBefore, MOCK_PLAN.quizFirstBefore)) return null; // cheap checks first: Home runs this often
  const m = moves(e.id);
  const count = studiedCount(e);
  if (count < MOCK_PLAN.minWords) return null;
  const first = takenTest(e.id, 'first');
  // The mock test: from a week before (4 nights before a quiz) to 3 nights before
  const from = e.kind === 'quiz' ? MOCK_PLAN.quizFirstBefore : MOCK_PLAN.firstBefore;
  if (!first && !m.firstSkip && n <= from && n >= MOCK_PLAN.firstLatest && (m.first ?? 0) <= today) {
    const minutes = getCourseSettings(e.groupId).mockMinutes;
    const questions = Math.min(count, questionsIn(minutes));
    return { exam: e, kind: 'first', minutes: Math.min(minutes, Math.max(1, Math.ceil((questions * MOCK_PLAN.secPerQuestion) / 60))), questions, done: false };
  }
  // The retest: from its night to the night before, never the same night as the mock test
  if (n >= 1 && !m.retestSkip && !takenTest(e.id, 'retest') && today >= retestNight(e) && (m.retest ?? 0) <= today && (!first || first.day < today)) {
    const questions = Math.min(count, questionsIn(MOCK_PLAN.retestMin));
    return { exam: e, kind: 'retest', minutes: Math.min(MOCK_PLAN.retestMin, Math.max(1, Math.ceil((questions * MOCK_PLAN.secPerQuestion) / 60))), questions, done: false };
  }
  return null;
}

// Tonight's mock block: a test taken tonight (done, with the minutes it took), else the one due for the nearest
// exam. At most one a night. Paused courses have none.
export function mockTonight(): MockTonight | null {
  const today = studyDay();
  const exams: Exam[] = [];
  for (const g of listUserGroups()) {
    if (pausedByHand(g.id)) continue;
    for (const e of listExams(g.id)) if (e.date !== null && dayStart(e.date) > today) exams.push(e);
  }
  exams.sort((a, b) => a.date! - b.date!);
  for (const e of exams) {
    for (const kind of ['first', 'retest'] as const) {
      const done = takenTest(e.id, kind);
      if (done && done.day === today) return { exam: e, kind, minutes: done.minutes, questions: done.asked, done: true };
    }
  }
  for (const e of exams) {
    const due = dueFor(e);
    if (due) return due;
  }
  return null;
}

// Not tonight: the next night, or skipped when that would be too close to the exam (nothing is marked as missed)
export function mockNotTonight(examId: string, kind: MockKind, examDate: number) {
  const m = moves(examId);
  const n = Math.round((dayStart(examDate) - studyDay()) / DAY);
  const latest = kind === 'first' ? MOCK_PLAN.firstLatest : 1;
  if (n - 1 < latest) {
    if (kind === 'first') m.firstSkip = true;
    else m.retestSkip = true;
  } else if (kind === 'first') m.first = nextDay(studyDay());
  else m.retest = nextDay(studyDay());
  localStorage.setItem(key(examId), JSON.stringify(m));
}

export const mockName = (kind: MockKind) => (kind === 'first' ? t('Mock test', '모의시험') : t('Retest', '재시험'));
