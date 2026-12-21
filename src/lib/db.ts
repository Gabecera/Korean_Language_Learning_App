import * as SQLite from 'expo-sqlite';
import type { Gender } from './voice-picker';
import { newId } from './new-id';
import { viewerInfo } from './viewer/state';

// One small database on the phone that keeps your progress between app launches.
// Developer tools → Open bot's phone (lib/viewer): a throwaway copy of a simulator bot's database instead;
// yours isn't opened at all then.
const botPhone = viewerInfo();
export const db = botPhone ? SQLite.openDatabaseSync(botPhone.file, undefined, botPhone.dir) : SQLite.openDatabaseSync('flashcards.db');

db.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS cards (
    word_id TEXT PRIMARY KEY NOT NULL,
    fsrs TEXT NOT NULL,          -- the scheduler's memory of this card (JSON)
    due INTEGER NOT NULL         -- when it should come back (ms since 1970)
  );
  CREATE TABLE IF NOT EXISTS review_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id TEXT NOT NULL,
    rating INTEGER NOT NULL,     -- 1 Repeat, 2 Hard, 3 Okay, 4 Easy
    was_new INTEGER NOT NULL,
    voice_id TEXT,
    reviewed_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS heard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    gender TEXT NOT NULL,
    heard_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(due);
  CREATE INDEX IF NOT EXISTS idx_log_time ON review_log(reviewed_at);
  CREATE INDEX IF NOT EXISTS idx_heard_word ON heard(word_id);
`);

// Added later: how many letters your guess was off (null = no guess typed)
const logColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(review_log)').map((c) => c.name);
if (!logColumns.includes('guess_off')) db.execSync('ALTER TABLE review_log ADD COLUMN guess_off INTEGER');
// Added in Phase 2: where the answer was given. Only 'review' answers count toward the daily
// limits; 'homework' answers are logged for stats. Older rows are all reviews.
if (!logColumns.includes('mode')) db.execSync(`ALTER TABLE review_log ADD COLUMN mode TEXT NOT NULL DEFAULT 'review'`);
// Added in Phase 3: which exam an 'exam' answer was for
if (!logColumns.includes('exam_id')) db.execSync('ALTER TABLE review_log ADD COLUMN exam_id TEXT');
// Added in review waves Part 2: which wave a Today's review answer was in (1–4; null otherwise)
if (!logColumns.includes('wave')) db.execSync('ALTER TABLE review_log ADD COLUMN wave INTEGER');

export type LogMode = 'review' | 'homework' | 'exam' | 'prep' | 'mastery' | 'quiz' | 'writing' | 'cram' | 'makeup' | 'early' | 'free'; // free = Free play (docs/plans/free-play.md): extra study in free time, outside every daily limit // early = Early words before a trip (study schedule Batch 5, lib/early.ts) // cram / makeup (Batch 6): real study outside the review limit (lib/cram.ts, lib/makeup.ts) // quiz = marked missed on a paper quiz (lib/quiz-misses.ts); writing = used wrongly in an AI-checked piece (tricky only, never logged)

// Homework sessions (Phase 2). The whole state of a session (the pile, right-in-a-row counts,
// finished words…) is one JSON column, saved after every card so closing the app never loses it.
// homework_done: words that finished homework at least once (Home's Tonight card uses it).
db.execSync(`
  CREATE TABLE IF NOT EXISTS homework_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,          -- a unit id, or 'none' for words with no unit
    kind TEXT NOT NULL,             -- 'unit' (every word) or 'tricky' (only the tricky words)
    state TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS homework_done (
    word_id TEXT PRIMARY KEY NOT NULL,
    finished_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tonight_words (  -- what tonight did (lib/tonight-summary.ts; phone only)
    day INTEGER NOT NULL,      -- study day (lib/day.ts)
    word_id TEXT NOT NULL,
    before REAL NOT NULL,      -- stability before its first answer that night (0 = new)
    after REAL NOT NULL,       -- after its latest answer
    PRIMARY KEY (day, word_id)
  );
`);

// Tricky word history (Phase 3 part 2): one row per word you've struggled with. Never deleted,
// only updated (except when the word or its progress is deleted). Logic in tricky.ts.
// trickyTableIsNew: the table was just made, so tricky.ts fills it from your past answers once.
const hadTricky = !!db.getFirstSync(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tricky_words'`);
db.execSync(`
  CREATE TABLE IF NOT EXISTS tricky_words (
    word_id TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL,            -- tricky | improving | solid
    source TEXT NOT NULL,            -- where the last miss happened: homework | review | exam | prep
    miss_count INTEGER NOT NULL,
    first_marked_at INTEGER NOT NULL,
    last_missed_at INTEGER NOT NULL,
    correct_days INTEGER NOT NULL,   -- right on this many different days in a row since the last miss
    last_correct_at INTEGER,
    last_seen_at INTEGER
  );
`);
export const trickyTableIsNew = !hadTricky;

// The third miss (study schedule Batch 7, logic in third-miss.ts): misses on different study days since the
// last "What's going on with this word?", the answer, and the night its activity is planned for
const trickyColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(tricky_words)').map((c) => c.name);
if (!trickyColumns.includes('misses_since_ask')) db.execSync('ALTER TABLE tricky_words ADD COLUMN misses_since_ask INTEGER NOT NULL DEFAULT 0');
if (!trickyColumns.includes('reason')) db.execSync('ALTER TABLE tricky_words ADD COLUMN reason TEXT');               // hear | meaning | mixup | slow | unsure
if (!trickyColumns.includes('asked_at')) db.execSync('ALTER TABLE tricky_words ADD COLUMN asked_at INTEGER');
if (!trickyColumns.includes('activity_day')) db.execSync('ALTER TABLE tricky_words ADD COLUMN activity_day INTEGER'); // studyDay(); null = none waiting
if (!trickyColumns.includes('confused_with')) db.execSync('ALTER TABLE tricky_words ADD COLUMN confused_with TEXT');   // word id it gets mixed up with
// Activities done (phone only): their time counts in the Tricky block (night.ts blockSpentSec)
db.execSync(`
  CREATE TABLE IF NOT EXISTS tricky_activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    day INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER NOT NULL,
    seconds INTEGER NOT NULL,
    result TEXT
  );
`);

// Writing practice pieces (logic in writing.ts)
db.execSync(`
  CREATE TABLE IF NOT EXISTS writing_entries (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    unit_id TEXT,
    set_id TEXT,
    scope TEXT NOT NULL,
    format TEXT NOT NULL,
    style TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    words TEXT NOT NULL DEFAULT '[]',     -- JSON [{ id, word }]
    text TEXT NOT NULL DEFAULT '',
    offline_checks TEXT,                  -- JSON OfflineChecks, saved with the text
    ai_feedback TEXT,
    status TEXT NOT NULL DEFAULT 'draft', -- draft | finished (Part 2: waiting | checked)
    seconds_spent INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS writing_entries_group ON writing_entries (group_id, created_at);
  -- Projects and presentations (review waves Part 5, lib/events.ts); made here because sync.ts reads it
  CREATE TABLE IF NOT EXISTS course_events (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- project | presentation | away
    name TEXT NOT NULL,
    event_date INTEGER NOT NULL,        -- local midnight of the day
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

// A textbook course's plan (lib/textbook.ts); made here because sync.ts reads them. One row per course, and one
// per class day with that day's words, which wait here until the day comes
db.execSync(`
  CREATE TABLE IF NOT EXISTS textbook_plans (
    group_id TEXT PRIMARY KEY NOT NULL,
    plan_id TEXT NOT NULL UNIQUE,       -- the course file's id: one course per file
    start_date TEXT NOT NULL,           -- "2026-12-21"
    weekdays TEXT NOT NULL,             -- JSON [1,2,3,4,5] (0 = Sunday)
    days_off TEXT NOT NULL,             -- JSON dates
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS textbook_days (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    day INTEGER NOT NULL,
    kind TEXT NOT NULL,                 -- homework | review | midterm | final
    unit_id TEXT,
    name TEXT NOT NULL DEFAULT '',      -- the set's name
    words TEXT NOT NULL DEFAULT '[]',   -- JSON [{ word, meaning, example, exampleEn, haeyo }]
    set_id TEXT,
    on_date TEXT,
    finished_on TEXT,
    exam_id TEXT,
    planned TEXT,
    moved TEXT                          -- JSON { new word id: starter word id }
  );
  CREATE INDEX IF NOT EXISTS textbook_days_group ON textbook_days (group_id, day);
`);

// Bot findings Batch 2: away days run from event_date to end_date (local midnights; null = one day)
if (!db.getAllSync<{ name: string }>('PRAGMA table_info(course_events)').some((c) => c.name === 'end_date')) {
  db.execSync('ALTER TABLE course_events ADD COLUMN end_date INTEGER');
}

// Added in writing practice Part 2: why the last AI check didn't work (null = fine)
const writingColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(writing_entries)').map((c) => c.name);
if (!writingColumns.includes('check_error')) db.execSync('ALTER TABLE writing_entries ADD COLUMN check_error TEXT');
// Writing Part 3: Write again remembers the piece it's another try of (phone only, for the comparison)
if (!writingColumns.includes('again_of')) db.execSync('ALTER TABLE writing_entries ADD COLUMN again_of TEXT');
// Words already sent to tricky history for this piece's check (JSON ids), so it happens once
if (!writingColumns.includes('tricky_done')) db.execSync('ALTER TABLE writing_entries ADD COLUMN tricky_done TEXT');


// Words still waiting in a homework session you haven't finished (they're studied there, not in Today's review).
// Exam review sessions (Phase 3) are saved in the same table, but don't hold words back.
// Homework of a list that waits for a textbook course (course-pause.ts) doesn't either: its half-learned words
// would be stuck until the course ends.
let pausedHomework: (groupId: string, kind: string) => boolean = () => false;
export function setPausedHomework(fn: (groupId: string, kind: string) => boolean) {
  pausedHomework = fn;
}
export function wordsInOpenHomework(): Set<string> {
  const out = new Set<string>();
  for (const r of db.getAllSync<{ state: string; kind: string; group_id: string }>(`SELECT state, kind, group_id FROM homework_sessions WHERE finished_at IS NULL AND kind IN ('unit', 'tricky')`)) {
    if (pausedHomework(r.group_id, r.kind)) continue;
    try {
      for (const id of (JSON.parse(r.state) as { queue: string[] }).queue) out.add(id);
    } catch {}
  }
  return out;
}

type SavedCard = { fsrs: string; due: number };

export function loadSavedCards(): Map<string, SavedCard> {
  const rows = db.getAllSync<{ word_id: string; fsrs: string; due: number }>('SELECT word_id, fsrs, due FROM cards');
  return new Map(rows.map((r) => [r.word_id, { fsrs: r.fsrs, due: r.due }]));
}

export function loadSavedCard(wordId: string): SavedCard | null {
  return db.getFirstSync<SavedCard>('SELECT fsrs, due FROM cards WHERE word_id = ?', [wordId]);
}

export function saveCard(wordId: string, fsrs: string, due: number) {
  db.runSync(
    'INSERT INTO cards (word_id, fsrs, due) VALUES (?, ?, ?) ON CONFLICT(word_id) DO UPDATE SET fsrs = excluded.fsrs, due = excluded.due',
    [wordId, fsrs, due],
  );
}

export function logReview(
  wordId: string, rating: number, wasNew: boolean, voiceId: string | null, guessOff: number | null, mode: LogMode = 'review',
  examId: string | null = null, wave: number | null = null,
) {
  db.runSync(
    'INSERT INTO review_log (word_id, rating, was_new, voice_id, guess_off, reviewed_at, mode, exam_id, wave) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [wordId, rating, wasNew ? 1 : 0, voiceId, guessOff, Date.now(), mode, examId, wave],
  );
}

// How each speaker is going for you: reviews, how often you typed it exactly right,
// and how often you pressed Repeat (only reviews with a recorded voice count)
export function voiceStats() {
  return db.getAllSync<{ voice: string; reviews: number; guessed: number; exact: number; repeats: number }>(
    `SELECT substr(voice_id, instr(voice_id, '-') + 1) AS voice,
            COUNT(*) AS reviews,
            SUM(CASE WHEN guess_off IS NOT NULL THEN 1 ELSE 0 END) AS guessed,
            SUM(CASE WHEN guess_off = 0 THEN 1 ELSE 0 END) AS exact,
            SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) AS repeats
     FROM review_log WHERE voice_id IS NOT NULL
     GROUP BY voice ORDER BY voice`,
  );
}

// How many new words and reviews you've already done since the start of today.
// A new word shown again later the same day (learning steps, Repeat) is logged with
// was_new = 0, but it's still today's new word, not a review: it doesn't count as one.
// Homework and exam answers don't count at all: they don't use up the daily limits.
export function countToday(startOfDay: number) {
  const row = db.getFirstSync<{ newCount: number; reviewCount: number }>(
    `SELECT
       COUNT(DISTINCT CASE WHEN was_new = 1 THEN word_id END) AS newCount,
       COUNT(DISTINCT CASE WHEN was_new = 0 AND word_id NOT IN (
         SELECT word_id FROM review_log WHERE was_new = 1 AND reviewed_at >= ?
       ) THEN word_id END) AS reviewCount
     FROM review_log WHERE reviewed_at >= ? AND mode = 'review'`,
    [startOfDay, startOfDay],
  );
  return { newCount: row?.newCount ?? 0, reviewCount: row?.reviewCount ?? 0 };
}

// Words you saw for the first time today (their later showings today aren't reviews)
export function newToday(startOfDay: number): Set<string> {
  return new Set(
    db.getAllSync<{ word_id: string }>('SELECT DISTINCT word_id FROM review_log WHERE was_new = 1 AND reviewed_at >= ?', [startOfDay])
      .map((r) => r.word_id),
  );
}

// Voices heard for a word, oldest first
export function heardVoices(wordId: string): string[] {
  return db
    .getAllSync<{ voice_id: string }>('SELECT voice_id FROM heard WHERE word_id = ? ORDER BY id', [wordId])
    .map((r) => r.voice_id);
}

export function lastHeardGender(): Gender | undefined {
  const row = db.getFirstSync<{ gender: Gender }>('SELECT gender FROM heard ORDER BY id DESC LIMIT 1');
  return row?.gender;
}

export function recordHeard(wordId: string, voiceId: string, gender: Gender) {
  db.runSync('INSERT INTO heard (word_id, voice_id, gender, heard_at) VALUES (?, ?, ?, ?)', [wordId, voiceId, gender, Date.now()]);
}

// Forget all progress for these words (used by "Reset progress")
export function resetWords(wordIds: string[]) {
  if (wordIds.length === 0) return;
  const marks = wordIds.map(() => '?').join(', ');
  db.withTransactionSync(() => {
    db.runSync(`DELETE FROM cards WHERE word_id IN (${marks})`, wordIds);
    db.runSync(`DELETE FROM review_log WHERE word_id IN (${marks})`, wordIds);
    db.runSync(`DELETE FROM heard WHERE word_id IN (${marks})`, wordIds);
    db.runSync(`DELETE FROM homework_done WHERE word_id IN (${marks})`, wordIds);
    db.runSync(`DELETE FROM tonight_words WHERE word_id IN (${marks})`, wordIds);
    db.runSync(`DELETE FROM tricky_words WHERE word_id IN (${marks})`, wordIds); // callers queue the Supabase delete
  });
}

// ---------- Problem reports and hidden voices ----------
db.execSync(`
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_id TEXT,
    word TEXT,
    kind TEXT NOT NULL,        -- audio | sentence | meaning | suggestion
    detail TEXT,
    voice_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS hidden_voices (
    word_id TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    PRIMARY KEY (word_id, voice_id)
  );
`);

// Reports go to Supabase (user_reports, SQL 23; lib/reports.ts sends them and reads their status).
// rid = the id there; sent = 1 once it's there; status/reply/status_at = what the developer set;
// hidden = cleared from Settings (still sent); seen_status = the status the user has already seen.
const reportColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(reports)').map((c) => c.name);
if (!reportColumns.includes('rid')) {
  db.execSync(`
    ALTER TABLE reports ADD COLUMN rid TEXT;
    ALTER TABLE reports ADD COLUMN sent INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open';
    ALTER TABLE reports ADD COLUMN reply TEXT;
    ALTER TABLE reports ADD COLUMN status_at INTEGER;
    ALTER TABLE reports ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE reports ADD COLUMN seen_status TEXT NOT NULL DEFAULT 'open';
  `);
}
for (const r of db.getAllSync<{ id: number }>('SELECT id FROM reports WHERE rid IS NULL')) {
  db.runSync('UPDATE reports SET rid = ? WHERE id = ?', [newId('rp'), r.id]);
}

export type ReportStatus = 'open' | 'looking' | 'fixed' | 'wont_fix';
export type Report = {
  id: number; rid: string; word_id: string | null; word: string | null; kind: string; detail: string | null;
  voice_id: string | null; created_at: number; sent: number; status: ReportStatus; reply: string | null;
  status_at: number | null; seen_status: ReportStatus;
};

export function addReport(r: { wordId?: string; word?: string; kind: string; detail?: string; voiceId?: string | null }) {
  db.runSync('INSERT INTO reports (rid, word_id, word, kind, detail, voice_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    newId('rp'), r.wordId ?? null, r.word ?? null, r.kind, r.detail ?? null, r.voiceId ?? null, Date.now(),
  ]);
  // Sent with the next backup push (loaded late: sync.ts imports this file)
  void import('./reports').then((m) => m.sendReportsSoon());
}
export function listReports(): Report[] {
  return db.getAllSync<Report>('SELECT * FROM reports WHERE hidden = 0 ORDER BY id DESC');
}
// Clear = gone from Settings; ones not sent yet are still sent, so the developer sees them
export function clearReports() {
  db.runSync('UPDATE reports SET hidden = 1');
}

// "Audio sounds wrong" takes that voice out of the rotation for that word
export function hideVoice(wordId: string, voiceId: string) {
  db.runSync('INSERT OR IGNORE INTO hidden_voices (word_id, voice_id) VALUES (?, ?)', [wordId, voiceId]);
}
export function hiddenVoices(wordId: string): Set<string> {
  return new Set(db.getAllSync<{ voice_id: string }>('SELECT voice_id FROM hidden_voices WHERE word_id = ?', [wordId]).map((r) => r.voice_id));
}
export function hiddenVoiceCount(): number {
  return db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM hidden_voices')?.n ?? 0;
}
export function restoreHiddenVoices() {
  db.runSync('DELETE FROM hidden_voices');
}
