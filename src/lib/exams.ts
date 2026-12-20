import type { Place, Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { dayStart } from './day';
import { db, loadSavedCards } from './db';
import { getGroups } from './groups';
import { recallChance } from './scheduler';
import { queueChange } from './sync';
import { everTricky, nowTricky } from './tricky';
import { latestUnitId, listBooks, listUnits, noteCourseStart, parseList, type Unit } from './user-words';
import { newId } from './new-id';
import { locale, t } from './i18n';

// Exams (Phase 3): a quiz, midterm or final covering some units of a group (course).
// An exam picks units one by one and/or whole books ("4A"); picking nothing = every unit,
// including words with no unit. Books are kept by name, so units added to a book later count too.
// The SQLite table is made in user-words.ts; Supabase copy: user_exams (outbox kind 'exam').

export type ExamKind = 'quiz' | 'midterm' | 'final' | 'other';
export const EXAM_KINDS: { value: ExamKind; label: string }[] = [
  { value: 'quiz', label: t('Quiz', '퀴즈') },
  { value: 'midterm', label: t('Midterm', '중간고사') },
  { value: 'final', label: t('Final', '기말고사') },
  { value: 'other', label: t('Other', '기타') },
];

export type Exam = {
  id: string;
  groupId: string;
  name: string;
  kind: ExamKind;
  date: number | null; // local midnight of the exam day
  time: number | null; // optional time of day, minutes after midnight (e.g. 19:00 = 1140)
  unitIds: string[];
  books: string[];
  score: number | null;         // your real score (0–100), entered after the exam (bot findings Batch 4)
  scoreExpected: number | null; // the expected score (0–1) on exam day, saved next to it
};

type Row = {
  id: string; group_id: string; name: string; kind: string; exam_date: number | null; exam_time: number | null; unit_ids: string; books: string;
  score: number | null; score_expected: number | null;
};
const toExam = (r: Row): Exam => ({
  id: r.id, groupId: r.group_id, name: r.name,
  kind: (['quiz', 'midterm', 'final'].includes(r.kind) ? r.kind : 'other') as ExamKind,
  date: r.exam_date, time: r.exam_date === null ? null : r.exam_time ?? null, unitIds: parseList(r.unit_ids), books: parseList(r.books),
  score: r.score ?? null, scoreExpected: r.score_expected ?? null,
});

// Midnight at the start of a day (lives in day.ts; kept here for the many imports)
export { dayStart, studyDay } from './day';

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

export type ExamInput = { name: string; kind: ExamKind; date: number | null; time?: number | null; unitIds: string[]; books: string[] };

// The time to save: only with a date, a whole minute of the day
const timeOf = (e: ExamInput) => (e.date === null || e.time == null ? null : Math.max(0, Math.min(1439, Math.round(e.time))));

export function addExam(groupId: string, e: ExamInput): string {
  noteCourseStart(groupId);
  const id = newId('ex');
  const now = Date.now();
  db.runSync(
    `INSERT INTO exams (id, group_id, name, kind, exam_date, exam_time, unit_ids, books, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, groupId, e.name.trim(), e.kind, e.date === null ? null : dayStart(e.date), timeOf(e),
      JSON.stringify(e.unitIds), JSON.stringify(e.books), now, now],
  );
  queueChange('exam', id, 'upsert');
  return id;
}

export function updateExam(id: string, e: ExamInput) {
  db.runSync(
    'UPDATE exams SET name = ?, kind = ?, exam_date = ?, exam_time = ?, unit_ids = ?, books = ?, updated_at = ? WHERE id = ?',
    [e.name.trim(), e.kind, e.date === null ? null : dayStart(e.date), timeOf(e),
      JSON.stringify(e.unitIds), JSON.stringify(e.books), Date.now(), id],
  );
  queueChange('exam', id, 'upsert');
}

// Your real score after the exam (0–100; null clears it), saved next to the expected score the app showed
// on exam day (0–1), for tuning the forecast later. Synced with the exam (user_exams).
export function setExamScore(id: string, score: number | null, expected: number | null) {
  const s = score === null ? null : Math.max(0, Math.min(100, Math.round(score)));
  db.runSync('UPDATE exams SET score = ?, score_expected = ?, score_at = ?, updated_at = ? WHERE id = ?',
    [s, s === null ? null : expected, s === null ? null : Date.now(), Date.now(), id]);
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
  const rankOf = (p: Place) => {
    if (p.unitId && known.has(p.unitId)) return order.get(p.unitId) ?? -1;
    return coversAll(e) ? units.length : -1; // no unit
  };
  // A word in two units (a link) counts once, under the earliest of its units this exam covers; the word
  // comes back with that unit as its unitId / setId, so per-unit sums (milestones) use it
  const pick = (w: Word): { w: Word; r: number } => {
    if (!w.places) return { w, r: rankOf({ unitId: w.unitId ?? null, setId: w.setId ?? null }) };
    let best: Place | null = null;
    let r = -1;
    for (const p of w.places) {
      const x = rankOf(p);
      if (x >= 0 && (r < 0 || x < r)) { r = x; best = p; }
    }
    return { w: best && best !== w.places[0] ? { ...w, unitId: best.unitId, setId: best.setId } : w, r };
  };
  return group.words
    .map((w, i) => ({ ...pick(w), i }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.w);
}

// "4A", "Units 1–4", "Unit 3, 4B", "All units"
export function scopeLabel(e: Pick<Exam, 'unitIds' | 'books'>, units: Unit[]): string {
  if (coversAll(e)) return t('All units', '전체 단원');
  const inBooks = new Set(units.filter((u) => u.book && e.books.includes(u.book)).map((u) => u.id));
  const extra = units.filter((u) => e.unitIds.includes(u.id) && !inBooks.has(u.id)).map((u) => u.name);
  return [...e.books, ...extra].join(', ') || t('No units', '단원 없음');
}

// ---------- Dates ----------

const KIND_LABEL: Record<ExamKind, string> = { quiz: t('Quiz', '퀴즈'), midterm: t('Midterm', '중간고사'), final: t('Final', '기말고사'), other: '' };

// "Quiz tomorrow", "Midterm Thu 12/4"; exams of kind "other" use their name
export function examWhen(e: Pick<Exam, 'kind' | 'name' | 'date'>): string {
  const label = KIND_LABEL[e.kind] || e.name;
  if (e.date === null) return label;
  const days = daysUntil(e.date);
  if (days === 0) return t(`${label} today`, `오늘 ${label}`);
  if (days === 1) return t(`${label} tomorrow`, `내일 ${label}`);
  return `${label} ${new Date(e.date).toLocaleDateString(locale(), { weekday: 'short', month: 'numeric', day: 'numeric' })}`;
}

// When the exam is over (bot findings, Batch 1): its day at its time, or without a time 4 AM the next
// day (the study day starts at 4 AM). null without a date. setHours keeps daylight-saving days right.
export function examHappenedAt(e: Pick<Exam, 'date' | 'time'>): number | null {
  if (e.date === null) return null;
  const d = new Date(e.date);
  if (e.time != null) d.setHours(Math.floor(e.time / 60), e.time % 60, 0, 0);
  else {
    d.setDate(d.getDate() + 1);
    d.setHours(4, 0, 0, 0);
  }
  return d.getTime();
}

// The moment the expected score is predicted for: exam day at its time, else at noon
export function examMoment(e: Pick<Exam, 'date' | 'time'>): number | null {
  if (e.date === null) return null;
  const d = new Date(e.date);
  const t = e.time ?? 12 * 60;
  d.setHours(Math.floor(t / 60), t % 60, 0, 0);
  return d.getTime();
}

// "7:00 PM" for an exam time (minutes after midnight)
export function timeLabel(minutes: number): string {
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// "today", "tomorrow", "in 6 days", "3 days ago"
export function relativeDay(ms: number): string {
  const days = daysUntil(ms);
  if (days === 0) return t('today', '오늘');
  if (days === 1) return t('tomorrow', '내일');
  if (days === -1) return t('yesterday', '어제');
  return days > 0 ? t(`in ${days} days`, `${days}일 후`) : t(`${-days} days ago`, `${-days}일 전`);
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
    return { name: unit ? t(`${unit.name} quiz`, `${unit.name} 퀴즈`) : t(`Quiz ${count('quiz') + 1}`, `퀴즈 ${count('quiz') + 1}`), kind, date: null, unitIds: unit ? [unit.id] : [], books: [] };
  }
  if (kind === 'midterm') {
    return { name: count('midterm') ? t(`Midterm ${count('midterm') + 1}`, `중간고사 ${count('midterm') + 1}`) : t('Midterm', '중간고사'), kind, date: null, unitIds: [], books: books.slice(0, 1) };
  }
  if (kind === 'final') {
    const last = getCourseSettings(groupId).finalCovers === 'last' && books.length > 1;
    return { name: t('Final', '기말고사'), kind, date: null, unitIds: [], books: last ? books.slice(-1) : [] };
  }
  return { name: '', kind, date: null, unitIds: [], books: [] };
}

// The + menu's Add quiz sheet: next Friday (a week on if today is Friday), the units with words added
// since the last quiz (else the newest unit), named "Quiz N"
export function suggestQuiz(groupId: string): ExamInput {
  const quizzes = listExams(groupId).filter((e) => e.kind === 'quiz');
  const today = dayStart(Date.now());
  const last = Math.max(0, ...quizzes.map((e) => e.date ?? 0).filter((d) => d <= today));
  const since = db.getAllSync<{ unit_id: string }>(
    `SELECT DISTINCT unit_id FROM user_words WHERE group_id = ? AND unit_id IS NOT NULL AND created_at > ?
     UNION SELECT DISTINCT unit_id FROM word_links WHERE group_id = ? AND unit_id IS NOT NULL AND created_at > ?`, [groupId, last, groupId, last],
  ).map((r) => r.unit_id);
  const known = new Set(listUnits(groupId).map((u) => u.id));
  const newest = latestUnitId(groupId);
  const unitIds = since.filter((id) => known.has(id));
  const d = new Date(today);
  d.setDate(d.getDate() + (((5 - d.getDay() + 7) % 7) || 7));
  return { name: t(`Quiz ${quizzes.length + 1}`, `퀴즈 ${quizzes.length + 1}`), kind: 'quiz', date: dayStart(d.getTime()), unitIds: unitIds.length ? unitIds : newest ? [newest] : [], books: [] };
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

// ---------- Exam review: weakest first ----------

// How much each sign of weakness counts (tune here). Each part is 0–1 before weighting.
export const WEAKNESS = {
  recall: 0.5,       // 1 − FSRS chance you still remember it now (overdue words score higher)
  lapses: 0.3,       // Repeat answers ever (any mode), counted up to maxLapses
  recent: 0.2,       // Repeat or Hard in the last recentDays days (any mode, homework included), up to maxRecent
  nowTricky: 0.5,    // tricky right now (tricky word history, tricky.ts)
  everTricky: 0.3,   // was ever tricky (improving or solid now): exam review always brings these back
  maxLapses: 5,
  maxRecent: 3,
  recentDays: 14,
};

// Words you've studied, weakest first; then words you've never studied, in their original order
export function weakestFirst(words: Word[]): Word[] {
  const now = Date.now();
  const saved = loadSavedCards();
  const log = new Map(
    db.getAllSync<{ word_id: string; lapses: number; recent: number }>(
      `SELECT word_id, SUM(rating = 1) AS lapses, SUM(rating <= 2 AND reviewed_at >= ?) AS recent
       FROM review_log GROUP BY word_id`,
      [now - WEAKNESS.recentDays * 86_400_000],
    ).map((r) => [r.word_id, r] as const),
  );
  const now_ = nowTricky();
  const ever = everTricky();
  const studied: { w: Word; score: number; i: number }[] = [];
  const fresh: Word[] = [];
  words.forEach((w, i) => {
    const card = saved.get(w.id);
    const l = log.get(w.id);
    if (!card && !l) {
      fresh.push(w);
      return;
    }
    const recall = card ? recallChance(card.fsrs, now) : 0; // answered only outside the schedule: treat as unknown
    const score =
      WEAKNESS.recall * (1 - recall) +
      WEAKNESS.lapses * Math.min(l?.lapses ?? 0, WEAKNESS.maxLapses) / WEAKNESS.maxLapses +
      WEAKNESS.recent * Math.min(l?.recent ?? 0, WEAKNESS.maxRecent) / WEAKNESS.maxRecent +
      (now_.has(w.id) ? WEAKNESS.nowTricky : ever.has(w.id) ? WEAKNESS.everTricky : 0);
    studied.push({ w, score, i });
  });
  studied.sort((a, b) => b.score - a.score || a.i - b.i);
  return [...studied.map((x) => x.w), ...fresh];
}

// Words finished in any review session for this exam (shaky-words sessions too)
export function reviewedForExam(examId: string): Set<string> {
  const out = new Set<string>();
  for (const r of db.getAllSync<{ state: string }>(
    `SELECT state FROM homework_sessions WHERE unit_id = ? AND kind IN ('exam', 'exam-shaky')`, [examId],
  )) {
    try {
      for (const id of (JSON.parse(r.state) as { done: string[] }).done) out.add(id);
    } catch {}
  }
  return out;
}

// How far along the exam's review is: words not yet reviewed ÷ days left (today included)
export type ExamProgress = { total: number; left: number; daysLeft: number | null; perDay: number | null };
export function examProgress(e: Exam, words: Word[] = examWords(e)): ExamProgress {
  const reviewed = reviewedForExam(e.id);
  const left = words.filter((w) => !reviewed.has(w.id)).length;
  if (e.date === null || daysUntil(e.date) < 0) return { total: words.length, left, daysLeft: null, perDay: null };
  const daysLeft = Math.max(1, daysUntil(e.date)); // exam tomorrow = today is the last day to review
  return { total: words.length, left, daysLeft, perDay: Math.ceil(left / daysLeft) };
}

// Shaky words: Repeat or Hard at least once in an exam review (finished or not), until a later
// review of that word goes smoothly (done with no Repeat/Hard). This is tracked per word across
// every exam review in the group, so getting a word right in the midterm's review also clears it
// from its unit quiz's list. Oldest session first.
function shakyInGroup(groupId: string): { shaky: Set<string>; missedIn: Map<string, Set<string>> } {
  const shaky = new Set<string>();
  const missedIn = new Map<string, Set<string>>(); // exam id → words missed in its reviews
  for (const r of db.getAllSync<{ unit_id: string; state: string }>(
    `SELECT unit_id, state FROM homework_sessions WHERE group_id = ? AND kind IN ('exam', 'exam-shaky') ORDER BY started_at`, [groupId],
  )) {
    try {
      const st = JSON.parse(r.state) as { words: string[]; done: string[]; misses: Record<string, number> };
      const done = new Set(st.done);
      for (const id of st.words) {
        if ((st.misses[id] ?? 0) >= 1) {
          shaky.add(id);
          if (!missedIn.has(r.unit_id)) missedIn.set(r.unit_id, new Set());
          missedIn.get(r.unit_id)!.add(id);
        } else if (done.has(id)) {
          shaky.delete(id);
        }
      }
    } catch {}
  }
  return { shaky, missedIn };
}

// This exam's shaky words: missed in its own reviews and not right since (in any review)
export function shakyForExam(examId: string): string[] {
  const e = getExam(examId);
  if (!e) return [];
  const { shaky, missedIn } = shakyInGroup(e.groupId);
  const exists = new Set(examWords(e).map((w) => w.id));
  return [...(missedIn.get(examId) ?? [])].filter((id) => shaky.has(id) && exists.has(id));
}

// The exam's words in the tricky word history (tricky.ts): tricky now, and ever tricky (any status).
// Homework, Today's review and exam misses all count. Offered for every exam; midterms and finals
// show "Tricky n" as their one-tap button.
export function trickyInExam(e: Exam): { now: string[]; ever: string[] } {
  const ids = examWords(e).map((w) => w.id);
  const now = nowTricky();
  const ever = everTricky();
  return { now: ids.filter((id) => now.has(id)), ever: ids.filter((id) => ever.has(id)) };
}

// The one-tap extra on an exam (group page row and Home): midterms and finals → words tricky now in
// their units; other exams → their own shaky words
export function examExtra(e: Exam): { label: 'Tricky' | 'Shaky'; ids: string[] } {
  return e.kind === 'midterm' || e.kind === 'final'
    ? { label: 'Tricky', ids: trickyInExam(e).now }
    : { label: 'Shaky', ids: shakyForExam(e.id) };
}

// How far ahead the readiness bar looks for an exam when the course's prep window is shorter (lib/prep.ts)
export const COUNTDOWN_DAYS = 21;

export type BatchSize = 'shaky' | 'tricky-now' | 'tricky-ever' | 'today' | 'small' | 'large' | 'all';

// The words for one exam review session, in the order they'll come up
export function pickBatch(e: Exam, words: Word[], size: BatchSize): Word[] {
  const s = getCourseSettings(e.groupId);
  const order = (ws: Word[]) => (s.examWeakestFirst ? weakestFirst(ws) : ws);
  if (size === 'shaky') {
    const shaky = new Set(shakyForExam(e.id));
    return order(words.filter((w) => shaky.has(w.id)));
  }
  if (size === 'tricky-now' || size === 'tricky-ever') {
    const tricky = size === 'tricky-now' ? nowTricky() : everTricky();
    return order(words.filter((w) => tricky.has(w.id)));
  }
  if (size === 'today') {
    const reviewed = reviewedForExam(e.id);
    const left = words.filter((w) => !reviewed.has(w.id));
    return order(left).slice(0, examProgress(e, words).perDay ?? left.length);
  }
  if (size === 'small') return order(words).slice(0, s.examBatchSmall);
  if (size === 'large') return order(words).slice(0, s.examBatchLarge);
  return order(words);
}
