import { isKept, type Word } from '../data/words';
import { db, loadSavedCards } from './db';
import { examWords, weakestFirst, type Exam } from './exams';
import { allWords } from './groups';
import { usesWord } from './korean-match';
import { newId } from './new-id';
import { applyRating, cardFor, stillLearning, type Choice } from './scheduler';
import { noteAnswer } from './tricky';

// Mock test (docs/plans/mock-test.md, Part 1): a short practice test before a midterm or final. Real practice:
// every answer updates FSRS like a review (logged `prep` + the exam id, as "Fix your weak words" does), so the
// expected grade moves with it. Questions: ~70% listening (hear the word, pick its meaning from 4), ~30% writing
// (see the meaning, type the Korean). Phone only: SQLite mock_tests / mock_answers.

export const MOCK = {
  secPerQuestion: 20,         // "about N questions" and the soft per-question bar
  lengths: [5, 10, 15] as const,
  defaultMinutes: 10,
  writeShare: 0.3,            // the rest is listening
};
export type MockMinutes = (typeof MOCK.lengths)[number];
export const questionsFor = (minutes: number) => Math.round((minutes * 60) / MOCK.secPerQuestion);

db.execSync(`
  CREATE TABLE IF NOT EXISTS mock_tests (
    id TEXT PRIMARY KEY NOT NULL,
    exam_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- 'first' | 'retest' (Part 3)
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

// ---------- Which words ----------

// Studied Keep words in the exam's scope, weakest first. Never-studied, Quiz-only and "I know it" words are
// left out (old prep "I know this" rows too).
export function mockWords(e: Exam): Word[] {
  const saved = loadSavedCards();
  const known = new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM prep_known WHERE exam_id = ?', [e.id]).map((r) => r.word_id));
  return weakestFirst(examWords(e).filter((w) => isKept(w) && saved.has(w.id) && !known.has(w.id)));
}

// ---------- Questions ----------

export type Question = { word: Word; kind: 'listen' | 'write'; choices: string[] }; // choices = meanings (listening only)

const shuffle = <T,>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Phrases (경력을 쌓다) and grammar patterns (-는 반면에) are hard to type from an English meaning: listening only
const typeable = (w: Word) => !/\s/.test(w.word.trim()) && !w.word.trim().startsWith('-');
const isVerbLike = (w: Word) => w.word.trim().endsWith('다');
const meaningKey = (m: string) => m.toLowerCase().replace(/^to\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const syllables = (s: string) => new Set([...s].filter((ch) => ch >= '가' && ch <= '힣'));

// 3 wrong meanings from your own words, similar ones first: same kind of word (…다 or not), shares a syllable,
// in the same exam. Never one with the same meaning as the answer (or as each other).
function wrongChoices(w: Word, pool: Word[], inExam: Set<string>): string[] {
  const key = meaningKey(w.meaning);
  const mine = syllables(w.word);
  const scored = pool
    .filter((x) => x.id !== w.id && x.word !== w.word && x.meaning.trim() && meaningKey(x.meaning) !== key)
    .map((x) => {
      let score = Math.random() * 1.5; // a little variety, so the same three don't always come
      if (isVerbLike(x) === isVerbLike(w)) score += 2;
      if ([...syllables(x.word)].some((s) => mine.has(s))) score += 2;
      if (inExam.has(x.id)) score += 1;
      return { x, score };
    })
    .sort((a, b) => b.score - a.score);
  const out: string[] = [];
  const used = new Set([key]);
  for (const { x } of scored) {
    if (out.length >= 3) break;
    const k = meaningKey(x.meaning);
    if (used.has(k)) continue;
    used.add(k);
    out.push(x.meaning);
  }
  return out;
}

// The test's questions: the weakest `count` words, shuffled; every ~3rd one (30%) is writing
export function buildQuestions(e: Exam, minutes: number): Question[] {
  const words = mockWords(e).slice(0, questionsFor(minutes));
  const inExam = new Set(examWords(e).map((w) => w.id));
  const pool = allWords();
  return shuffle(words).map((word, i) => {
    const write = Math.floor((i + 1) * MOCK.writeShare) > Math.floor(i * MOCK.writeShare) && typeable(word);
    if (write) return { word, kind: 'write', choices: [] };
    const wrong = wrongChoices(word, pool, inExam);
    // Too few words to make choices (a tiny list): ask it as writing instead, when it can be typed
    if (wrong.length < 1 && typeable(word)) return { word, kind: 'write', choices: [] };
    return { word, kind: 'listen', choices: shuffle([word.meaning, ...wrong]) };
  });
}

// ---------- Grading ----------

const norm = (s: string | undefined) => (s ?? '').normalize('NFC').replace(/[\s.,!?~'"…·()]/g, '');

// Writing: the word itself (spaces and punctuation ignored), its 해요체 form, a form usesWord accepts that's
// about as long as the word (먹어요 for 먹다; not a whole sentence, not just the stem), or another of your words
// with exactly the same meaning
export function writeIsRight(typed: string, w: Word): boolean {
  const a = norm(typed);
  if (!a) return false;
  const base = norm(w.word);
  if (a === base || (w.haeyo && a === norm(w.haeyo))) return true;
  if (a.length >= base.length && a.length <= base.length + 3 && usesWord(typed.trim(), w.word)) return true;
  const key = meaningKey(w.meaning);
  return allWords().some((x) => x.id !== w.id && meaningKey(x.meaning) === key && (norm(x.word) === a || (!!x.haeyo && norm(x.haeyo) === a)));
}

// Right in time = Okay, right but slower than the soft limit = Hard, wrong = Repeat
export function choiceFor(right: boolean, ms: number): Choice {
  if (!right) return 'repeat';
  return ms <= MOCK.secPerQuestion * 1000 ? 'okay' : 'hard';
}

// ---------- Saving ----------

export function startMockTest(examId: string, minutes: number, before: number | null, kind: 'first' | 'retest' = 'first'): string {
  const id = newId('mt');
  db.runSync('INSERT INTO mock_tests (id, exam_id, kind, minutes, started_at, score_before) VALUES (?, ?, ?, ?, ?, ?)',
    [id, examId, kind, minutes, Date.now(), before]);
  return id;
}

// One answer: FSRS + the answer log (prep, this exam), tricky history, then the mock test's own row
export function recordMockAnswer(testId: string, examId: string, q: Question, right: boolean, ms: number, answer: string, voiceId: string | null) {
  const choice = choiceFor(right, ms);
  const { card, isNew } = cardFor(q.word.id);
  noteAnswer(q.word.id, choice, 'prep', 0, isNew || stillLearning(card));
  applyRating(q.word.id, card, isNew, choice, voiceId, null, 'prep', examId);
  db.runSync('INSERT INTO mock_answers (test_id, word_id, kind, correct, ms, answer, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [testId, q.word.id, q.kind, right ? 1 : 0, Math.round(ms), answer, Date.now()]);
  db.runSync('UPDATE mock_tests SET asked = asked + 1, correct = correct + ? WHERE id = ?', [right ? 1 : 0, testId]);
}

export function finishMockTest(testId: string, after: number | null) {
  db.runSync('UPDATE mock_tests SET finished_at = ?, score_after = ? WHERE id = ?', [Date.now(), after, testId]);
}
