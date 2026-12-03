import type { Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db } from './db';
import { getGroups } from './groups';
import { queueChange } from './sync';
import { latestUnitId, listBooks, listUnits, parseList, type Unit } from './user-words';

// Exams (Phase 3): a quiz, midterm or final covering some units of a group (course).
// An exam picks units one by one and/or whole books ("4A"); picking nothing = every unit,
// including words with no unit. Books are kept by name, so units added to a book later count too.
// The SQLite table is made in user-words.ts; Supabase copy: user_exams (outbox kind 'exam').

export type ExamKind = 'quiz' | 'midterm' | 'final' | 'other';
export const EXAM_KINDS: { value: ExamKind; label: string }[] = [
  { value: 'quiz', label: 'Quiz' },
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
  { value: 'other', label: 'Other' },
];

export type Exam = {
  id: string;
  groupId: string;
  name: string;
  kind: ExamKind;
  date: number | null; // local midnight of the exam day
  unitIds: string[];
  books: string[];
};

type Row = { id: string; group_id: string; name: string; kind: string; exam_date: number | null; unit_ids: string; books: string };
const toExam = (r: Row): Exam => ({
  id: r.id, groupId: r.group_id, name: r.name,
  kind: (['quiz', 'midterm', 'final'].includes(r.kind) ? r.kind : 'other') as ExamKind,
  date: r.exam_date, unitIds: parseList(r.unit_ids), books: parseList(r.books),
});

function newId() {
  return `ex${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Midnight at the start of a day
export function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Whole days from today to that day (0 = today, 1 = tomorrow, negative = past)
export function daysUntil(ms: number): number {
  return Math.round((dayStart(ms) - dayStart(Date.now())) / 86_400_000);
}

// A group's exams: dated ones by date, then ones without a date
export function listExams(groupId: string): Exam[] {
  return db
    .getAllSync<Row>(
      'SELECT * FROM exams WHERE group_id = ? ORDER BY exam_date IS NULL, exam_date, created_at', [groupId],
    )
    .map(toExam);
}

export function getExam(id: string): Exam | null {
  const r = db.getFirstSync<Row>('SELECT * FROM exams WHERE id = ?', [id]);
  return r ? toExam(r) : null;
}

export type ExamInput = { name: string; kind: ExamKind; date: number | null; unitIds: string[]; books: string[] };

export function addExam(groupId: string, e: ExamInput): string {
  const id = newId();
  const now = Date.now();
  db.runSync(
    `INSERT INTO exams (id, group_id, name, kind, exam_date, unit_ids, books, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, groupId, e.name.trim(), e.kind, e.date === null ? null : dayStart(e.date),
      JSON.stringify(e.unitIds), JSON.stringify(e.books), now, now],
  );
  queueChange('exam', id, 'upsert');
  return id;
}

export function updateExam(id: string, e: ExamInput) {
  db.runSync(
    'UPDATE exams SET name = ?, kind = ?, exam_date = ?, unit_ids = ?, books = ?, updated_at = ? WHERE id = ?',
    [e.name.trim(), e.kind, e.date === null ? null : dayStart(e.date),
      JSON.stringify(e.unitIds), JSON.stringify(e.books), Date.now(), id],
  );
  queueChange('exam', id, 'upsert');
}

// Deletes the exam and its review sessions
export function deleteExam(id: string) {
  db.runSync('DELETE FROM exams WHERE id = ?', [id]);
  db.runSync('DELETE FROM homework_sessions WHERE unit_id = ?', [id]);
  queueChange('exam', id, 'delete');
}

// ---------- What an exam covers ----------

export const coversAll = (e: Pick<Exam, 'unitIds' | 'books'>) => e.unitIds.length === 0 && e.books.length === 0;

export function coversUnit(e: Pick<Exam, 'unitIds' | 'books'>, unit: Unit | null): boolean {
  if (coversAll(e)) return true;
  if (!unit) return false; // "No unit" words are only in all-units exams
  return e.unitIds.includes(unit.id) || (!!unit.book && e.books.includes(unit.book));
}

// The exam's units, in group order (units = listUnits(groupId))
export function examUnits(e: Pick<Exam, 'unitIds' | 'books'>, units: Unit[]): Unit[] {
  return units.filter((u) => coversUnit(e, u));
}

// The exam's words, in unit order (words with no unit last, only for all-units exams)
export function examWords(e: Exam): Word[] {
  const group = getGroups().find((g) => g.id === e.groupId);
  if (!group) return [];
  const units = listUnits(e.groupId);
  const order = new Map(examUnits(e, units).map((u, i) => [u.id, i] as const));
  const known = new Set(units.map((u) => u.id));
  const rank = (w: Word) => {
    if (w.unitId && known.has(w.unitId)) return order.get(w.unitId) ?? -1;
    return coversAll(e) ? units.length : -1; // no unit
  };
  return group.words
    .map((w, i) => ({ w, r: rank(w), i }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.w);
}

// "4A", "Units 1–4", "Unit 3, 4B", "All units"
export function scopeLabel(e: Pick<Exam, 'unitIds' | 'books'>, units: Unit[]): string {
  if (coversAll(e)) return 'All units';
  const inBooks = new Set(units.filter((u) => u.book && e.books.includes(u.book)).map((u) => u.id));
  const extra = units.filter((u) => e.unitIds.includes(u.id) && !inBooks.has(u.id)).map((u) => u.name);
  return [...e.books, ...extra].join(', ') || 'No units';
}

// ---------- Dates ----------

const KIND_LABEL: Record<ExamKind, string> = { quiz: 'Quiz', midterm: 'Midterm', final: 'Final', other: '' };

// "Quiz tomorrow", "Midterm Thu 12/4"; exams of kind "other" use their name
export function examWhen(e: Pick<Exam, 'kind' | 'name' | 'date'>): string {
  const label = KIND_LABEL[e.kind] || e.name;
  if (e.date === null) return label;
  const days = daysUntil(e.date);
  if (days === 0) return `${label} today`;
  if (days === 1) return `${label} tomorrow`;
  return `${label} ${new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}`;
}

// "today", "tomorrow", "in 6 days", "3 days ago"
export function relativeDay(ms: number): string {
  const days = daysUntil(ms);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

// The nearest exam from today on that covers this unit (null = "No unit")
export function nextExamFor(groupId: string, unit: Unit | null): Exam | null {
  const today = dayStart(Date.now());
  return listExams(groupId).find((e) => e.date !== null && e.date >= today && coversUnit(e, unit)) ?? null;
}

// What + Add exam fills in to start with (everything can be changed before saving):
// Quiz = the newest unit; Midterm = the first book (or all units); Final = every book or the last
// one (course setting "A new Final covers"); Other = all units.
export function suggestExam(groupId: string, kind: ExamKind): ExamInput {
  const units = listUnits(groupId);
  const books = listBooks(groupId);
  const count = (k: ExamKind) => listExams(groupId).filter((e) => e.kind === k).length;
  if (kind === 'quiz') {
    const newest = latestUnitId(groupId);
    const unit = units.find((u) => u.id === newest);
    return { name: unit ? `${unit.name} quiz` : `Quiz ${count('quiz') + 1}`, kind, date: null, unitIds: unit ? [unit.id] : [], books: [] };
  }
  if (kind === 'midterm') {
    return { name: count('midterm') ? `Midterm ${count('midterm') + 1}` : 'Midterm', kind, date: null, unitIds: [], books: books.slice(0, 1) };
  }
  if (kind === 'final') {
    const last = getCourseSettings(groupId).finalCovers === 'last' && books.length > 1;
    return { name: 'Final', kind, date: null, unitIds: [], books: last ? books.slice(-1) : [] };
  }
  return { name: '', kind, date: null, unitIds: [], books: [] };
}

// ---------- A unit's quiz (the "Set quiz date" shortcut in the unit menu) ----------

// The quiz that covers only this unit
export function unitQuiz(groupId: string, unitId: string): Exam | null {
  return listExams(groupId).find((e) => e.kind === 'quiz' && e.books.length === 0 && e.unitIds.length === 1 && e.unitIds[0] === unitId) ?? null;
}

// Sets the date of the unit's quiz (making the quiz if needed); null deletes the quiz
export function setUnitQuiz(unit: Unit, date: number | null) {
  const quiz = unitQuiz(unit.groupId, unit.id);
  if (date === null) {
    if (quiz) deleteExam(quiz.id);
  } else if (quiz) {
    updateExam(quiz.id, { ...quiz, date });
  } else {
    addExam(unit.groupId, { name: `${unit.name} quiz`, kind: 'quiz', date, unitIds: [unit.id], books: [] });
  }
}
