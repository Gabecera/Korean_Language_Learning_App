import type { Word } from '../data/words';
import { getCourseSettings, type CourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { getGroups } from './groups';
import type { Choice } from './scheduler';
import { listUnits, listUserGroups } from './user-words';

// Homework mode (Phase 2): learn a whole unit in one sitting, like a stack of paper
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

export type HomeworkSession = {
  id: string;
  groupId: string;
  unitId: string; // unit id, or 'none'
  kind: 'unit' | 'tricky';
  state: HomeworkState;
  finishedAt: number | null;
};

type Row = { id: string; group_id: string; unit_id: string; kind: string; state: string; finished_at: number | null };

function toSession(r: Row): HomeworkSession | null {
  try {
    return {
      id: r.id, groupId: r.group_id, unitId: r.unit_id, kind: r.kind === 'tricky' ? 'tricky' : 'unit',
      state: JSON.parse(r.state) as HomeworkState, finishedAt: r.finished_at,
    };
  } catch {
    return null;
  }
}

// The words of one unit ('none' = the group's words with no unit), in the order they were added
export function unitWords(groupId: string, unitId: string): Word[] {
  const group = getGroups().find((g) => g.id === groupId);
  if (!group) return [];
  const unitIds = new Set(listUnits(groupId).map((u) => u.id));
  return group.words.filter((w) => (unitId === 'none' ? !w.unitId || !unitIds.has(w.unitId) : w.unitId === unitId));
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

// Starts a new session (replacing any unfinished one for the same unit)
export function startSession(groupId: string, unitId: string, wordIds: string[], kind: 'unit' | 'tricky' = 'unit'): string {
  const id = `hw${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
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

// Notes that a word finished homework (Home's Tonight card stops counting it)
export function markHomeworkDone(wordId: string) {
  db.runSync(
    'INSERT INTO homework_done (word_id, finished_at) VALUES (?, ?) ON CONFLICT(word_id) DO UPDATE SET finished_at = excluded.finished_at',
    [wordId, Date.now()],
  );
}

// "Quiz today", "Quiz tomorrow", "Quiz Thu 12/4"
export function quizWhen(ms: number): string {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return 'Quiz today';
  if (days === 1) return 'Quiz tomorrow';
  return `Quiz ${day.toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}`;
}

// ---------- Home's Tonight card ----------

export type Tonight = {
  groupId: string;
  unitId: string;
  title: string;         // "Unit 5 · Korean 201"
  words: number;         // words in the session (or left, when resuming)
  doneCount: number;     // when resuming: words already done
  minutes: number;
  quizDate: number | null;
  sessionId: string | null; // set when there's homework to resume
};

// Which homework to suggest tonight:
// 1. homework you started and didn't finish;
// 2. else a unit with words you've never studied that haven't been through homework:
//    the one with the nearest upcoming quiz first, otherwise the last unit in the group.
// Each course's "Show Tonight card" setting can limit this to units with a quiz date, or turn it off.
export function tonight(): Tonight | null {
  const groups = new Map(getGroups().map((g) => [g.id, g]));
  const minutes = (n: number, s: CourseSettings) => Math.max(1, Math.round((n * s.secondsPerWord) / 60));

  // 1. Unfinished homework
  const open = db.getAllSync<Row>('SELECT * FROM homework_sessions WHERE finished_at IS NULL ORDER BY updated_at DESC');
  for (const row of open) {
    const session = toSession(row);
    const group = groups.get(row.group_id);
    if (!session || !group) continue;
    const s = getCourseSettings(group.id);
    if (s.tonightCard === 'off') continue;
    const exists = new Set(group.words.map((w) => w.id));
    const left = new Set(session.state.queue.filter((id) => exists.has(id))).size;
    if (left === 0) continue;
    const unit = listUnits(group.id).find((u) => u.id === session.unitId);
    if (session.unitId !== 'none' && !unit) continue;
    return {
      groupId: group.id, unitId: session.unitId, sessionId: session.id,
      title: `${unit?.name ?? 'No unit'} · ${group.name}`,
      words: left, doneCount: session.state.done.length, minutes: minutes(left, s), quizDate: unit?.quizDate ?? null,
    };
  }

  // 2. A unit with homework to do
  const studied = loadSavedCards();
  const finished = new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM homework_done').map((r) => r.word_id));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  type Candidate = Tonight & { position: number };
  const candidates: Candidate[] = [];
  for (const { id: groupId } of listUserGroups()) {
    const group = groups.get(groupId);
    if (!group) continue;
    const s = getCourseSettings(groupId);
    if (s.tonightCard === 'off') continue;
    for (const unit of listUnits(groupId)) {
      const quizAhead = unit.quizDate !== null && unit.quizDate >= today.getTime();
      if (s.tonightCard === 'quiz' && !quizAhead) continue;
      const words = group.words.filter((w) => w.unitId === unit.id);
      const todo = words.some((w) => !studied.has(w.id) && !finished.has(w.id));
      if (!todo) continue;
      candidates.push({
        groupId, unitId: unit.id, sessionId: null, title: `${unit.name} · ${group.name}`,
        words: words.length, doneCount: 0, minutes: minutes(words.length, s),
        quizDate: quizAhead ? unit.quizDate : null, position: unit.position,
      });
    }
  }
  candidates.sort((a, b) =>
    a.quizDate !== null && b.quizDate !== null ? a.quizDate - b.quizDate
      : a.quizDate !== null ? -1
      : b.quizDate !== null ? 1
      : b.position - a.position,
  );
  const best = candidates[0];
  if (!best) return null;
  const { position: _position, ...rest } = best;
  return rest;
}

// ---------- Home's "Homework done" card ----------

export type DoneToday = {
  title: string;      // "Unit 5 · Korean 201" (the most recent one)
  units: number;      // units finished today
  words: number;      // words finished today (all units)
  minutes: number;
  tricky: string[];   // tricky word ids (all of today's sessions, tricky-word sessions included)
};

// Homework finished since midnight (shown on Home until the day ends)
export function homeworkDoneToday(): DoneToday | null {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const rows = db.getAllSync<Row>(
    'SELECT * FROM homework_sessions WHERE finished_at >= ? ORDER BY finished_at DESC', [midnight.getTime()],
  );
  const sessions = rows.map(toSession).filter((s): s is HomeworkSession => !!s);
  const units = sessions.filter((s) => s.kind === 'unit');
  if (!units.length) return null;
  const groups = new Map(getGroups().map((g) => [g.id, g]));
  const latest = units[0];
  const group = groups.get(latest.groupId);
  const unitName = latest.unitId === 'none' ? 'No unit' : listUnits(latest.groupId).find((u) => u.id === latest.unitId)?.name;
  const exists = new Set([...groups.values()].flatMap((g) => g.words.map((w) => w.id)));
  // A word is still tricky unless a later tricky-words session went smoothly for it
  const tricky = new Set<string>();
  for (const s of [...sessions].reverse()) {
    for (const id of s.state.words) if (s.kind === 'tricky' && !trickyWords(s.state).includes(id)) tricky.delete(id);
    for (const id of trickyWords(s.state)) tricky.add(id);
  }
  return {
    title: [unitName, group?.name].filter(Boolean).join(' · ') || 'Homework',
    units: units.length,
    words: units.reduce((n, s) => n + s.state.done.length, 0),
    minutes: Math.max(1, Math.round(sessions.reduce((n, s) => n + s.state.activeMs, 0) / 60000)),
    tricky: [...tricky].filter((id) => exists.has(id)),
  };
}
