import type { Word } from '../data/words';
import { homeworkSecondsPerWord } from './timing';
import { getCourseSettings, type CourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { coversUnit, dayStart, examWhen, listExams, nextExamFor, type Exam } from './exams';
import { getGroups, inNoUnit, inPile, inSet, placesOf } from './groups';
import type { Choice } from './scheduler';
import { getSet, isUserGroup, listSets, listUnits, listUserGroups, type Unit } from './user-words';
import { newId } from './new-id';
import { isPaused } from './course-pause';
import { isActive } from './course-state';
import { t as tr } from './i18n';
import { studyDayStart } from './day';
import { aheadFrom, isAheadDay, NOT_AHEAD_SQL } from './ahead-sets';

// Homework mode (Phase 2): learn a homework set (Phase 4a: a unit's daily vocab set) in one sitting, like a stack of paper
// flashcards where the ones you miss go back into the pile.
//
// - Repeat / Hard: the word comes back after a few other cards (course settings) and its
//   right-in-a-row count starts again.
// - Okay / Easy: one right answer; the word goes to the back of the pile.
// - A word is done after N right answers in a row (default 2), or straight away if you press
//   Easy the first time you see it (on by default).
// The session is saved after every card (SQLite homework_sessions), so it can be resumed.

export type HomeworkState = {
  words: string[];                 // every word in the session
  queue: string[];                 // the pile, next card first
  streak: Record<string, number>;  // right answers in a row
  seen: string[];                  // shown at least once
  done: string[];                  // finished
  misses: Record<string, number>;  // how often you pressed Repeat or Hard
  activeMs: number;                // time spent answering (pauses over 2 min aren't counted)
};

// 'unit' = homework (unit_id = the set's id; 'none' = words with no unit; older sessions: a unit id),
// 'tricky' = its tricky words again.
// Exam review (Phase 3) uses the same pile and table: 'exam' and 'exam-shaky' (shaky words again),
// with the exam's id in unit_id.
// catchup (study schedule Batch 4): tonight's few words from late sets (lib/catchup.ts), key 'catchup'
export type SessionKind = 'unit' | 'tricky' | 'exam' | 'exam-shaky' | 'catchup';
const KINDS: SessionKind[] = ['unit', 'tricky', 'exam', 'exam-shaky', 'catchup'];

export type HomeworkSession = {
  id: string;
  groupId: string;
  unitId: string; // unit id, or 'none'; for exam sessions the exam id
  kind: SessionKind;
  state: HomeworkState;
  finishedAt: number | null;
};

type Row = { id: string; group_id: string; unit_id: string; kind: string; state: string; finished_at: number | null };

function toSession(r: Row): HomeworkSession | null {
  try {
    return {
      id: r.id, groupId: r.group_id, unitId: r.unit_id, kind: KINDS.includes(r.kind as SessionKind) ? (r.kind as SessionKind) : 'unit',
      state: JSON.parse(r.state) as HomeworkState, finishedAt: r.finished_at,
    };
  } catch {
    return null;
  }
}

// The words of a homework pile, in the order they were added: a set, a unit, or 'none'
// (the group's words with no unit). Already-know words are left out of homework.
export function unitWords(groupId: string, key: string): Word[] {
  const group = getGroups().find((g) => g.id === groupId);
  if (!group) return [];
  const words = group.words.filter((w) => w.track !== 'known');
  if (key === 'none') {
    const unitIds = new Set(listUnits(groupId).map((u) => u.id));
    return words.filter((w) => inNoUnit(w, unitIds));
  }
  return words.filter((w) => inPile(w, key)); // its home or a link (one word in two units)
}

// What a homework pile is called: "Set 2 · Unit 3", "Unit 3", "No unit", "Tricky words"
// (null if its set or unit was deleted)
export function pileName(groupId: string, key: string): string | null {
  if (key === 'none') return tr('No unit', '단원 없음');
  if (key.startsWith('tricky:')) return tr('Tricky words', '어려운 단어');
  if (key === 'catchup') return tr('Catch-up', '밀린 단어');
  const units = listUnits(groupId);
  const set = getSet(key);
  if (set) return `${set.name} · ${units.find((u) => u.id === set.unitId)?.name ?? tr('Unit', '단원')}`;
  return units.find((u) => u.id === key)?.name ?? null;
}

// The unit a pile belongs to (for its exam date), or null
function pileUnit(groupId: string, key: string) {
  const unitId = getSet(key)?.unitId ?? key;
  return listUnits(groupId).find((u) => u.id === unitId) ?? null;
}

// Words that have been through homework
export function finishedHomework(): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM homework_done').map((r) => r.word_id));
}

export function getSession(id: string): HomeworkSession | null {
  const r = db.getFirstSync<Row>('SELECT * FROM homework_sessions WHERE id = ?', [id]);
  return r ? toSession(r) : null;
}

// A unit's homework that was started but not finished (the most recent one)
export function openSession(groupId: string, unitId: string): HomeworkSession | null {
  const r = db.getFirstSync<Row>(
    'SELECT * FROM homework_sessions WHERE group_id = ? AND unit_id = ? AND finished_at IS NULL ORDER BY updated_at DESC LIMIT 1',
    [groupId, unitId],
  );
  return r ? toSession(r) : null;
}

// Starts a new session (replacing any unfinished one for the same unit, or exam)
export function startSession(groupId: string, unitId: string, wordIds: string[], kind: SessionKind = 'unit'): string {
  const id = newId('hw');
  const state: HomeworkState = { words: wordIds, queue: wordIds, streak: {}, seen: [], done: [], misses: {}, activeMs: 0 };
  const now = Date.now();
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM homework_sessions WHERE group_id = ? AND unit_id = ? AND finished_at IS NULL', [groupId, unitId]);
    db.runSync(
      'INSERT INTO homework_sessions (id, group_id, unit_id, kind, state, started_at, updated_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
      [id, groupId, unitId, kind, JSON.stringify(state), now, now],
    );
  });
  return id;
}

// Saves the session after a card; when the pile is empty it's marked finished
export function saveSession(id: string, state: HomeworkState) {
  const now = Date.now();
  db.runSync('UPDATE homework_sessions SET state = ?, updated_at = ?, finished_at = ? WHERE id = ?', [
    JSON.stringify(state), now, state.queue.length === 0 ? now : null, id,
  ]);
}

// "I know it ✓" on a card (study schedule Batch 1): the word leaves the pile and counts as done, with no
// answer. unmarkKnown puts it back as the next card (Undo).
export function markKnown(state: HomeworkState, wordId: string): HomeworkState {
  return { ...state, queue: state.queue.filter((id) => id !== wordId), done: state.done.includes(wordId) ? state.done : [...state.done, wordId] };
}
export function unmarkKnown(state: HomeworkState, wordId: string): HomeworkState {
  return { ...state, queue: [wordId, ...state.queue.filter((id) => id !== wordId)], done: state.done.filter((id) => id !== wordId) };
}

// One answer: returns the new state, and whether that word is now done
export function answer(
  state: HomeworkState, wordId: string, choice: Choice, s: CourseSettings, now: number, lastAt: number,
): { state: HomeworkState; wordDone: boolean } {
  const firstSight = !state.seen.includes(wordId);
  const i = state.queue.indexOf(wordId);
  const rest = i < 0 ? [...state.queue] : [...state.queue.slice(0, i), ...state.queue.slice(i + 1)];
  const streak = { ...state.streak };
  const misses = { ...state.misses };
  let done = state.done;
  let queue: string[];
  let wordDone = false;

  if (choice === 'repeat' || choice === 'hard') {
    streak[wordId] = 0;
    misses[wordId] = (misses[wordId] ?? 0) + 1;
    const after = choice === 'repeat' ? s.repeatAfter : s.hardAfter;
    queue = [...rest.slice(0, after), wordId, ...rest.slice(after)];
  } else {
    streak[wordId] = (streak[wordId] ?? 0) + 1;
    wordDone = streak[wordId] >= s.correctInARow || (choice === 'easy' && firstSight && s.easyFirstFinishes);
    if (wordDone) {
      queue = rest;
      done = [...done, wordId];
    } else {
      queue = [...rest, wordId]; // to the back of the pile
    }
  }

  return {
    wordDone,
    state: {
      ...state,
      queue,
      streak,
      misses,
      done,
      seen: firstSight ? [...state.seen, wordId] : state.seen,
      activeMs: state.activeMs + Math.min(Math.max(0, now - lastAt), 2 * 60_000),
    },
  };
}

// Words you pressed Repeat or Hard on at least twice
export function trickyWords(state: HomeworkState): string[] {
  return state.words.filter((id) => (state.misses[id] ?? 0) >= 2);
}

// Exam review: words you pressed Repeat or Hard on at least once
export function shakyWords(state: HomeworkState): string[] {
  return state.words.filter((id) => (state.misses[id] ?? 0) >= 1);
}

// Notes that a word finished homework (Home's Tonight card stops counting it)
export function markHomeworkDone(wordId: string) {
  db.runSync(
    'INSERT INTO homework_done (word_id, finished_at) VALUES (?, ?) ON CONFLICT(word_id) DO UPDATE SET finished_at = excluded.finished_at',
    [wordId, Date.now()],
  );
}

// ---------- Home's Tonight card ----------

export type Tonight = {
  groupId: string;
  unitId: string;
  title: string;         // "Unit 5 · Korean 201"
  words: number;         // words in the session (or left, when resuming)
  doneCount: number;     // when resuming: words already done
  minutes: number;
  examDate: number | null;  // the set's next exam (quiz, midterm…); null when late or none
  examLabel: string | null; // "Quiz tomorrow", "Midterm Thu 12/4"
  sessionId: string | null; // set when there's homework to resume
  late: boolean;            // its quiz has passed and it isn't finished (bot findings, Batch 1)
};

type Candidate = Tonight & { position: number; started: boolean };

// The exam a set is for: the first dated exam covering its unit after the set's day (words taught on
// quiz day weren't on that quiz). late = that exam has passed; otherwise exam = the first one from today on.
function setExam(exams: Exam[], unit: Unit, setDay: number): { exam: Exam | null; late: boolean } {
  const today = dayStart(Date.now());
  const after = exams.filter((e) => e.date !== null && e.date > setDay && coversUnit(e, unit));
  if (after.length && after[0].date! < today) return { exam: null, late: true };
  return { exam: after.find((e) => e.date! >= today) ?? null, late: false };
}

// Every piece of homework waiting, most urgent first (bot findings, Batch 1):
// - candidates: homework you started and didn't finish, and sets with words you've never studied that
//   haven't been through homework (a started set counts once, as the started one);
// - order: not late first; then the soonest exam; on a tie a started one, then the newest set.
// Late sets (their quiz passed) only come first when nothing else is waiting.
// Each course's "Show Tonight card" setting can limit this to units with an exam coming up, or turn it off
// (`only` = one course's page, which ignores that setting). Exam review sessions (kind 'exam…') are skipped.
function candidates(only?: string): Candidate[] {
  const groups = new Map(getGroups().map((g) => [g.id, g]));
  // Your real time per homework word (lib/timing.ts), or the course's Time per word until there's enough history
  const minutes = (n: number, s: CourseSettings) => Math.max(1, Math.round((n * homeworkSecondsPerWord(s.secondsPerWord)) / 60));
  const studied = loadSavedCards();
  const finished = finishedHomework();
  const examsOf = new Map<string, Exam[]>();
  const exams = (groupId: string) => {
    if (!examsOf.has(groupId)) examsOf.set(groupId, listExams(groupId));
    return examsOf.get(groupId)!;
  };
  const out: Candidate[] = [];
  const startedKeys = new Set<string>();

  // 1. Homework you started
  const kinds = only ? `('unit')` : `('unit', 'tricky')`;
  const open = db.getAllSync<Row>(
    // (not a set for a later day: Free play's Study ahead, lib/ahead-sets.ts)
    `SELECT * FROM homework_sessions WHERE finished_at IS NULL AND kind IN ${kinds} AND ${NOT_AHEAD_SQL}${only ? ' AND group_id = ?' : ''} ORDER BY updated_at DESC`,
    only ? [aheadFrom(), only] : [aheadFrom()],
  );
  for (const row of open) {
    const session = toSession(row);
    const group = groups.get(row.group_id);
    if (!session || !group || startedKeys.has(session.unitId)) continue;
    const s = getCourseSettings(group.id);
    if (!only && s.tonightCard === 'off') continue;
    if (!only && !isActive(group.id)) continue; // Batch 8: no homework on a break or after the course ends
    if (!only && session.kind === 'unit' && isPaused(group.id)) continue; // waits for the textbook course (course-pause.ts)
    const exists = new Set(group.words.map((w) => w.id));
    const left = new Set(session.state.queue.filter((id) => exists.has(id))).size;
    if (left === 0) continue;
    const name = pileName(group.id, session.unitId);
    if (!name) continue;
    const unit = pileUnit(group.id, session.unitId);
    const set = getSet(session.unitId);
    // A set's session follows its set's exam; old whole-unit sessions and tricky piles the unit's next exam
    const ex = set && unit ? setExam(exams(group.id), unit, set.day) : { exam: nextExamFor(group.id, unit), late: false };
    startedKeys.add(session.unitId);
    out.push({
      groupId: group.id, unitId: session.unitId, sessionId: session.id,
      title: `${name} · ${group.name}`,
      words: left, doneCount: session.state.done.length, minutes: minutes(left, s),
      examDate: ex.exam?.date ?? null, examLabel: ex.exam ? examWhen(ex.exam) : null, late: ex.late,
      position: set && unit ? unit.position * 10_000 + set.position : unit ? unit.position * 10_000 : -1, started: true,
    });
  }

  // 2. Sets with homework to do
  for (const { id: groupId } of listUserGroups()) {
    if (only && groupId !== only) continue;
    const group = groups.get(groupId);
    if (!group) continue;
    const s = getCourseSettings(groupId);
    if (!only && s.tonightCard === 'off') continue; // one course's page ignores the Tonight card setting
    if (!only && (!isActive(groupId) || isPaused(groupId))) continue; // no homework on a break, after the course ends, or while a textbook course is on
    for (const unit of listUnits(groupId)) {
      if (!only && s.tonightCard === 'quiz' && !nextExamFor(groupId, unit)) continue;
      for (const set of listSets(unit.id)) {
        if (startedKeys.has(set.id) || isAheadDay(set.day)) continue; // a set for a later day isn't homework yet
        const words = group.words.filter((w) => inSet(w, set.id) && w.track !== 'known');
        const todo = words.some((w) => !studied.has(w.id) && !finished.has(w.id));
        if (!todo) continue;
        const ex = setExam(exams(groupId), unit, set.day);
        out.push({
          groupId, unitId: set.id, sessionId: null, title: `${set.name} · ${unit.name} · ${group.name}`,
          words: words.length, doneCount: 0, minutes: minutes(words.length, s),
          examDate: ex.exam?.date ?? null, examLabel: ex.exam ? examWhen(ex.exam) : null, late: ex.late,
          position: unit.position * 10_000 + set.position, // the newest set of the last unit wins a tie
          started: false,
        });
      }
    }
  }

  // Study schedule Batch 4: tonight's homework is each course's newest set. An unfinished set is late as soon
  // as the course has a newer set (or its quiz passed): its words come back as Catch-up (lib/catchup.ts).
  // Tricky-word piles aren't sets and are never late this way.
  const newest = new Map<string, number>();
  for (const [gid, group] of groups) {
    if (!isUserGroup(gid)) continue;
    const withWords = new Set(group.words.flatMap((w) => placesOf(w).map((x) => x.setId)).filter(Boolean));
    let m = -1;
    for (const unit of listUnits(gid)) for (const set of listSets(unit.id)) if (withWords.has(set.id) && !isAheadDay(set.day)) m = Math.max(m, unit.position * 10_000 + set.position);
    newest.set(gid, m);
  }
  for (const c of out) {
    if (!c.late && getSet(c.unitId) && c.position < (newest.get(c.groupId) ?? -1)) {
      c.late = true;
      c.examDate = null;
      c.examLabel = null;
    }
  }

  const NONE = Number.MAX_SAFE_INTEGER;
  return out.sort((a, b) =>
    Number(a.late) - Number(b.late)
    || (a.examDate ?? NONE) - (b.examDate ?? NONE)
    || Number(b.started) - Number(a.started)
    || b.position - a.position,
  );
}

const plain = ({ position: _p, started: _s, ...rest }: Candidate): Tonight => rest;

// Home's homework, the Tonight screen's Coming up and Late: computed together
function homeworkLists(only?: string): { tonight: Tonight | null; upcoming: Tonight[]; late: Tonight[] } {
  const list = candidates(only);
  // Home: a late set is never tonight's homework (Batch 4: it comes back as Catch-up). One course's page
  // still offers it when nothing else waits
  const pick = list.find((x) => !x.late) ?? (only ? list[0] ?? null : null);
  const rest = list.filter((x) => x !== pick);
  return {
    tonight: pick ? plain(pick) : null,
    upcoming: rest.filter((x) => !x.late).map(plain),
    late: rest.filter((x) => x.late).map(plain),
  };
}

// Any homework left in this course, late sets too (Batch 8: a course isn't over while some is left)
export function courseHasHomework(groupId: string): boolean {
  return candidates(groupId).length > 0;
}

// Which homework to suggest tonight: the most urgent (see candidates())
export function tonight(): Tonight | null {
  return homeworkLists().tonight;
}

// The Tonight screen's "Coming up": the next homework in the same order, without tonight's and late sets
export function upcomingHomework(limit = 5): Tonight[] {
  return homeworkLists().upcoming.slice(0, limit);
}

// Late sets (their quiz passed, not finished), newest first, without tonight's: the Tonight screen's
// "Late" list
export function lateHomework(): Tonight[] {
  return homeworkLists().late;
}

// The course page's one main button (docs/plans/course-path.md): this course's most urgent homework
// (same order as tonight's pick), else null
export function courseHomework(groupId: string): { key: string; sessionId: string | null; done: number; total: number } | null {
  const next = homeworkLists(groupId).tonight;
  return next ? { key: next.unitId, sessionId: next.sessionId, done: next.doneCount, total: next.doneCount + next.words } : null;
}

// ---------- Home's "Homework done" card ----------

export type DoneToday = {
  title: string;      // "Unit 5 · Korean 201" (the most recent one)
  units: number;      // units finished today
  words: number;      // words finished today (all units)
  minutes: number;
  tricky: string[];   // tricky word ids (all of today's sessions, tricky-word sessions included)
  groupId: string;    // the most recent one's course and pile (for Write)
  pileKey: string;
};

// Homework finished this study day (since 4 AM; shown on Home until the study day ends)
export function homeworkDoneToday(): DoneToday | null {
  const rows = db.getAllSync<Row>(
    `SELECT * FROM homework_sessions WHERE finished_at >= ? AND kind IN ('unit', 'tricky') AND ${NOT_AHEAD_SQL} ORDER BY finished_at DESC`,
    [studyDayStart(), aheadFrom()], // a set studied ahead (Free play) is done on its own night, not tonight
  );
  const sessions = rows.map(toSession).filter((s): s is HomeworkSession => !!s);
  const units = sessions.filter((s) => s.kind === 'unit');
  if (!units.length) return null;
  const groups = new Map(getGroups().map((g) => [g.id, g]));
  const latest = units[0];
  const group = groups.get(latest.groupId);
  const unitName = pileName(latest.groupId, latest.unitId);
  const exists = new Set([...groups.values()].flatMap((g) => g.words.map((w) => w.id)));
  // A word is still tricky unless a later tricky-words session went smoothly for it
  const tricky = new Set<string>();
  for (const s of [...sessions].reverse()) {
    for (const id of s.state.words) if (s.kind === 'tricky' && !trickyWords(s.state).includes(id)) tricky.delete(id);
    for (const id of trickyWords(s.state)) tricky.add(id);
  }
  return {
    title: [unitName, group?.name].filter(Boolean).join(' · ') || tr('Homework', '숙제'),
    units: units.length,
    words: units.reduce((n, s) => n + s.state.done.length, 0),
    minutes: Math.max(1, Math.round(sessions.reduce((n, s) => n + s.state.activeMs, 0) / 60000)),
    tricky: [...tricky].filter((id) => exists.has(id)),
    groupId: latest.groupId,
    pileKey: latest.unitId,
  };
}
