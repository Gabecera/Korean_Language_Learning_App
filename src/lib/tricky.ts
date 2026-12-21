import { db, trickyTableIsNew, type LogMode } from './db';
import { studyDay } from './day';
import type { Choice } from './scheduler';
import { queueChange } from './sync';

// Tricky word history (Phase 3 part 2): a permanent record of words you've struggled with.
//
// Becomes tricky (a "miss"):
// - Repeat or Hard twice in one homework session (counted once, at the second one)
// - Repeat in Today's review or in exam prep on a word you'd already learned (a lapse; Repeat
//   while a new word is still in its first learning steps is normal and doesn't count). Hard doesn't count.
// - Repeat or Hard in an exam review
// - Missed in a real-speech check (lib/mastery.ts; Partly counts like Hard)
// - Marked as missed on a paper quiz (lib/quiz-misses.ts)
// Improving: right (Okay/Easy) on 3 different days in a row since the last miss. Answers on the
//   day of a miss don't count, so a tricky-words round right after homework can't do it.
// Solid: an improving word you get right 21+ days after you last saw it.
// A new miss sends it back to tricky. Hard (or a single homework miss) resets the count of
// right days but doesn't mark the word on its own.
// SQLite tricky_words (made in db.ts), backed up to Supabase user_tricky_words (outbox kind 'tricky').

export type TrickyStatus = 'tricky' | 'improving' | 'solid';
// The third miss (study schedule Batch 7, third-miss.ts): the answer to "What's going on with this word?",
// and about how long each activity takes (it counts as Tricky time)
export type Reason = 'hear' | 'meaning' | 'mixup' | 'slow' | 'unsure';
export const ACTIVITY_SEC: Record<Reason, number> = { hear: 60, meaning: 120, mixup: 60, slow: 60, unsure: 0 };
type Source = 'homework' | 'review' | 'exam' | 'prep' | 'mastery' | 'quiz' | 'writing';

export type TrickyRow = {
  word_id: string;
  status: TrickyStatus;
  source: Source;
  miss_count: number;
  first_marked_at: number;
  last_missed_at: number;
  correct_days: number;
  last_correct_at: number | null;
  last_seen_at: number | null;
  // The third miss (study schedule Batch 7, third-miss.ts)
  misses_since_ask: number;     // misses on different study days since the last question
  reason: Reason | null;        // the last answer
  asked_at: number | null;
  activity_day: number | null;  // studyDay() its activity is planned for (null = none waiting)
  confused_with: string | null; // the word it gets mixed up with (word id)
};

const DAY = 86_400_000;
const IMPROVING_AFTER_DAYS = 3; // right on this many different days in a row
const SOLID_GAP_DAYS = 21;      // right after a gap this long

const dayOf = (ms: number) => studyDay(ms); // "different days" = study days (4 AM rule)

// One answer applied to a word's row (null = not tracked). Returns the new row, or null if
// nothing changes. sessionMisses = Repeat/Hard count for this word in the homework or exam
// session so far, including this answer. learning = the word was new or in its first learning
// steps before this answer (for review and prep).
function applyAnswer(
  row: TrickyRow | null, wordId: string, choice: Choice, mode: LogMode, sessionMisses: number, learning: boolean, at: number,
): TrickyRow | null {
  const weak = choice === 'repeat' || choice === 'hard';
  const miss =
    mode === 'homework' ? weak && sessionMisses === 2
    : mode === 'exam' ? weak
    : mode === 'quiz' || mode === 'writing' ? true
    : choice === 'repeat' && !learning; // review, prep, mastery: a lapse
  if (miss) {
    const source: Source = mode === 'cram' || mode === 'makeup' || mode === 'early' || mode === 'free' ? 'review' : mode; // (never passed: review.tsx notes these as 'review')
    // The third miss counts study days: a second miss on the same night doesn't add one
    const newMissDay = !row || dayOf(row.last_missed_at) !== dayOf(at);
    return row
      ? {
          ...row, status: 'tricky', source, miss_count: row.miss_count + 1, last_missed_at: at, correct_days: 0, last_seen_at: at,
          misses_since_ask: (row.misses_since_ask ?? 0) + (newMissDay ? 1 : 0),
        }
      : {
          word_id: wordId, status: 'tricky', source, miss_count: 1, first_marked_at: at, last_missed_at: at,
          correct_days: 0, last_correct_at: null, last_seen_at: at,
          misses_since_ask: 1, reason: null, asked_at: null, activity_day: null, confused_with: null,
        };
  }
  if (!row) return null;
  if (weak) return { ...row, correct_days: 0, last_seen_at: at };
  // A right answer: counts once per day, and not on the day of a miss
  const newDay = dayOf(at) !== dayOf(row.last_missed_at) && (row.last_correct_at === null || dayOf(row.last_correct_at) !== dayOf(at));
  const correctDays = newDay ? row.correct_days + 1 : row.correct_days;
  let status = row.status;
  if (status === 'improving' && newDay && row.last_seen_at !== null && at - row.last_seen_at >= SOLID_GAP_DAYS * DAY) status = 'solid';
  else if (status === 'tricky' && correctDays >= IMPROVING_AFTER_DAYS) status = 'improving';
  return { ...row, status, correct_days: correctDays, last_correct_at: newDay ? at : row.last_correct_at, last_seen_at: at };
}

export function getRow(wordId: string): TrickyRow | null {
  return db.getFirstSync<TrickyRow>('SELECT * FROM tricky_words WHERE word_id = ?', [wordId]);
}

export function saveRow(r: TrickyRow) {
  db.runSync(
    `INSERT INTO tricky_words (word_id, status, source, miss_count, first_marked_at, last_missed_at, correct_days, last_correct_at, last_seen_at,
       misses_since_ask, reason, asked_at, activity_day, confused_with)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(word_id) DO UPDATE SET status = excluded.status, source = excluded.source, miss_count = excluded.miss_count,
       last_missed_at = excluded.last_missed_at, correct_days = excluded.correct_days,
       last_correct_at = excluded.last_correct_at, last_seen_at = excluded.last_seen_at,
       misses_since_ask = excluded.misses_since_ask, reason = excluded.reason, asked_at = excluded.asked_at,
       activity_day = excluded.activity_day, confused_with = excluded.confused_with`,
    [r.word_id, r.status, r.source, r.miss_count, r.first_marked_at, r.last_missed_at, r.correct_days, r.last_correct_at, r.last_seen_at,
      r.misses_since_ask ?? 0, r.reason ?? null, r.asked_at ?? null, r.activity_day ?? null, r.confused_with ?? null],
  );
}

// Call after every rated answer (not practice mode). sessionMisses and learning: see applyAnswer.
export function noteAnswer(wordId: string, choice: Choice, mode: LogMode, sessionMisses = 0, learning = false) {
  const next = applyAnswer(getRow(wordId), wordId, choice, mode, sessionMisses, learning, Date.now());
  if (!next) return;
  saveRow(next);
  queueChange('tricky', wordId, 'upsert');
}

// For Undo: a word's tricky row as it is now, and putting it back (null = it wasn't tricky)
export function trickySnapshot(wordId: string): TrickyRow | null {
  return getRow(wordId);
}

export function restoreTricky(wordId: string, row: TrickyRow | null) {
  if (row) {
    saveRow(row);
    queueChange('tricky', wordId, 'upsert');
  } else {
    db.runSync('DELETE FROM tricky_words WHERE word_id = ?', [wordId]);
    queueChange('tricky', wordId, 'delete');
  }
}

// After "Reset progress" (resetWords already removed the rows): remove the Supabase copies too
export function forgetTricky(wordIds: string[]) {
  for (const id of wordIds) queueChange('tricky', id, 'delete');
}

// ---------- Reading ----------

export function allTricky(): Map<string, TrickyRow> {
  return new Map(db.getAllSync<TrickyRow>('SELECT * FROM tricky_words').map((r) => [r.word_id, r] as const));
}

// Words that are tricky right now (not improving or solid yet)
export function nowTricky(): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>(`SELECT word_id FROM tricky_words WHERE status = 'tricky'`).map((r) => r.word_id));
}

// Words still being worked on: tricky or improving (not solid yet). Exam prep always includes these.
export function activeTricky(): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>(`SELECT word_id FROM tricky_words WHERE status IN ('tricky', 'improving')`).map((r) => r.word_id));
}

// The third miss (Batch 7): words whose activity is planned for tonight or earlier (one not done yesterday is
// still waiting). Read here, not in third-miss.ts, so waves.ts can use it without an import loop.
export function pendingActivities(): Map<string, Reason> {
  const rows = db.getAllSync<{ word_id: string; reason: Reason }>(
    `SELECT word_id, reason FROM tricky_words WHERE activity_day IS NOT NULL AND activity_day <= ? AND reason IS NOT NULL AND reason != 'unsure'`,
    [studyDay()],
  );
  return new Map(rows.map((r) => [r.word_id, r.reason] as const));
}

// Every word that was ever tricky (any status)
export function everTricky(): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM tricky_words').map((r) => r.word_id));
}

// ---------- One-time backfill from past answers ----------
// When the table is new, replay review_log in time order through the same rules. Homework
// answers are matched to their session (by time window) to count misses per session. A word
// counts as "still learning" on the day of its first answer (close enough to its learning steps).
function backfill() {
  type LogRow = { word_id: string; rating: number; mode: LogMode; reviewed_at: number };
  const log = db.getAllSync<LogRow>(
    `SELECT word_id, rating, mode, reviewed_at FROM review_log WHERE mode IN ('review', 'homework', 'exam', 'prep') ORDER BY reviewed_at, id`,
  );
  const firstDay = new Map<string, number>();
  for (const l of log) if (!firstDay.has(l.word_id)) firstDay.set(l.word_id, dayOf(l.reviewed_at));
  if (!log.length) return;
  const sessions = db.getAllSync<{ id: string; kind: string; started_at: number; updated_at: number }>(
    'SELECT id, kind, started_at, updated_at FROM homework_sessions ORDER BY started_at',
  );
  const sessionAt = (mode: LogMode, at: number) => {
    const kinds = mode === 'exam' ? ['exam', 'exam-shaky'] : ['unit', 'tricky'];
    for (let i = sessions.length - 1; i >= 0; i--) {
      const s = sessions[i];
      if (kinds.includes(s.kind) && s.started_at <= at && at <= s.updated_at + 1000) return s.id;
    }
    return 'unknown';
  };
  const CHOICE: Record<number, Choice> = { 1: 'repeat', 2: 'hard', 3: 'okay', 4: 'easy' };
  const rows = new Map<string, TrickyRow>();
  const missesIn = new Map<string, number>(); // "session|word" → Repeat/Hard so far
  for (const l of log) {
    const choice = CHOICE[l.rating];
    if (!choice) continue;
    let sessionMisses = 0;
    if (l.mode === 'homework' || l.mode === 'exam') {
      const key = `${sessionAt(l.mode, l.reviewed_at)}|${l.word_id}`;
      sessionMisses = (missesIn.get(key) ?? 0) + (choice === 'repeat' || choice === 'hard' ? 1 : 0);
      missesIn.set(key, sessionMisses);
    }
    const learning = firstDay.get(l.word_id) === dayOf(l.reviewed_at);
    const next = applyAnswer(rows.get(l.word_id) ?? null, l.word_id, choice, l.mode, sessionMisses, learning, l.reviewed_at);
    if (next) rows.set(l.word_id, next);
  }
  // Past misses don't count toward the third-miss question (it would ask about many words on day one)
  for (const r of rows.values()) r.misses_since_ask = 0;
  // Only words that still exist
  const exists = new Set([
    ...db.getAllSync<{ id: string }>('SELECT word_id AS id FROM cards').map((r) => r.id),
    ...db.getAllSync<{ id: string }>('SELECT id FROM user_words').map((r) => r.id),
  ]);
  db.withTransactionSync(() => {
    for (const r of rows.values()) if (exists.has(r.word_id) || r.word_id.startsWith('w')) saveRow(r);
  });
  for (const r of rows.values()) if (exists.has(r.word_id) || r.word_id.startsWith('w')) queueChange('tricky', r.word_id, 'upsert');
}

if (trickyTableIsNew) {
  try {
    backfill();
  } catch (e) {
    if (__DEV__) console.log('[tricky] backfill failed', e);
  }
}
