import { AppState } from 'react-native';

import { dataChanged } from './data-version';
import { db } from './db';
import { clipsWaiting, pullClips } from './clip-audio';
import { audioToDownload, ensureAudio, pullAudio, trimAudio, wordsWaitingForVoices } from './server-audio';
import { supabase } from './supabase';

// Backs up the words you add or edit to Supabase.
// The phone's database stays the main copy: every change is saved there first and also
// noted in sync_queue (an "outbox"). pushQueue() sends the outbox to Supabase and removes
// what was accepted. Offline or on errors the lines just wait for the next try
// (next change, app back in the foreground, or next launch).

export type SyncKind = 'group' | 'unit' | 'set' | 'word' | 'edit' | 'course' | 'exam' | 'tricky' | 'clip' | 'mastery' | 'writing' | 'event';
type Op = 'upsert' | 'delete';
type Line = { kind: SyncKind; row_id: string; op: Op; queued_at: number };

db.execSync(`
  CREATE TABLE IF NOT EXISTS sync_queue (
    kind TEXT NOT NULL,
    row_id TEXT NOT NULL,
    op TEXT NOT NULL,
    queued_at INTEGER NOT NULL,
    PRIMARY KEY (kind, row_id)
  );
`);

// Always increasing, so a change made while a push is running gets a new stamp
let lastStamp = 0;
function stamp() {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

// Notes a change. The latest change to a row replaces any earlier one still waiting.
export function queueChange(kind: SyncKind, id: string, op: Op) {
  dataChanged(); // words or groups changed: getGroups() reads them again
  db.runSync(
    `INSERT INTO sync_queue (kind, row_id, op, queued_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind, row_id) DO UPDATE SET op = excluded.op, queued_at = excluded.queued_at`,
    [kind, id, op, stamp()],
  );
  pushSoon();
}

// Waits a moment so a pasted list goes up in one request
let timer: ReturnType<typeof setTimeout> | undefined;
function pushSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => void pushQueue(), 500);
}

// Call once when the app starts
let started = false;
let fullCheckDone = false; // see pushOnce
export function startSync() {
  if (!supabase || started) return;
  started = true;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void pushQueue();
  });
  void pushQueue();
  // Words still waiting for voices from last time? Keep an eye out for them
  if (wordsWaitingForVoices() || clipsWaiting()) checkBackLater();
}

let pushing = false;
let again = false;
export async function pushQueue() {
  if (!supabase) return;
  if (pushing) {
    again = true; // a change came in during the push: go round once more
    return;
  }
  pushing = true;
  try {
    do {
      again = false;
      await pushOnce();
    } while (again);
  } catch (e) {
    log('Sync failed, will retry later', e);
  } finally {
    pushing = false;
  }
}

// ---------- Login ----------

// Signs in anonymously the first time; after that the saved login is reused.
// Shared promise so two pushes at once can't create two accounts.
let signingIn: Promise<string | null> | null = null;
async function ensureUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    log('Could not read the login', error.message);
    return null; // don't make a new account just because a refresh failed
  }
  if (data.session) return data.session.user.id;
  signingIn ??= supabase.auth.signInAnonymously().then(({ data: d, error: e }) => {
    signingIn = null;
    if (e) log('Anonymous sign-in failed', e.message);
    else log('Signed in anonymously');
    return d.user?.id ?? null;
  });
  return signingIn;
}

// ---------- Pushing ----------

const TABLES = {
  group: {
    table: 'user_groups',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; name: string; created_at: number }>(
          `SELECT id, name, created_at FROM user_groups WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { id: r.id, name: r.name, created_at: iso(r.created_at) } })),
  },
  unit: {
    table: 'user_units',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; group_id: string; name: string; position: number; quiz_date: number | null; book: string | null; created_at: number }>(
          `SELECT id, group_id, name, position, quiz_date, book, created_at FROM units WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: r.id,
          row: { ...r, quiz_date: r.quiz_date === null ? null : iso(r.quiz_date), created_at: iso(r.created_at) },
        })),
  },
  set: {
    table: 'user_homework_sets',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; group_id: string; unit_id: string; name: string; position: number; created_at: number }>(
          `SELECT id, group_id, unit_id, name, position, created_at FROM homework_sets WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r, created_at: iso(r.created_at) } })),
  },
  word: {
    table: 'user_words',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          id: string; group_id: string; unit_id: string | null; set_id: string | null; track: string; word: string; meaning: string;
          sentence_ko: string; sentence_en: string; level: string | null; created_at: number;
        }>(
          `SELECT id, group_id, unit_id, set_id, track, word, meaning, sentence_ko, sentence_en, level, created_at
           FROM user_words WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r, created_at: iso(r.created_at) } })),
  },
  edit: {
    table: 'word_edits',
    key: 'word_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          word_id: string; word: string | null; meaning: string | null;
          sentence_ko: string | null; sentence_en: string | null; deleted: number;
        }>(
          `SELECT word_id, word, meaning, sentence_ko, sentence_en, deleted
           FROM word_overrides WHERE word_id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.word_id, row: { ...r, deleted: !!r.deleted } })),
  },
  course: {
    table: 'user_course_settings',
    key: 'group_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ group_id: string; settings: string }>(
          `SELECT group_id, settings FROM course_settings WHERE group_id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.group_id, row: { group_id: r.group_id, settings: parseJson(r.settings) } })),
  },
  exam: {
    table: 'user_exams',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          id: string; group_id: string; name: string; kind: string; exam_date: number | null;
          unit_ids: string; books: string; created_at: number;
        }>(
          `SELECT id, group_id, name, kind, exam_date, unit_ids, books, created_at FROM exams WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: r.id,
          row: {
            ...r,
            exam_date: r.exam_date === null ? null : iso(r.exam_date),
            unit_ids: parseJson(r.unit_ids),
            books: parseJson(r.books),
            created_at: iso(r.created_at),
          },
        })),
  },
  event: {
    table: 'user_course_events',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; group_id: string; kind: string; name: string; event_date: number; created_at: number }>(
          `SELECT id, group_id, kind, name, event_date, created_at FROM course_events WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r } })),
  },
  tricky: {
    table: 'user_tricky_words',
    key: 'word_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          word_id: string; status: string; source: string; miss_count: number; first_marked_at: number;
          last_missed_at: number; correct_days: number; last_correct_at: number | null; last_seen_at: number | null;
        }>(`SELECT * FROM tricky_words WHERE word_id IN (${marks(ids)})`, ids)
        .map((r) => ({
          key: r.word_id,
          row: {
            ...r,
            first_marked_at: iso(r.first_marked_at),
            last_missed_at: iso(r.last_missed_at),
            last_correct_at: r.last_correct_at === null ? null : iso(r.last_correct_at),
            last_seen_at: r.last_seen_at === null ? null : iso(r.last_seen_at),
          },
        })),
  },
  // Mastery test clips you asked for (only the request; Supabase fills in the rest)
  clip: {
    table: 'user_mastery_clips',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; word_id: string; lines: string; voices: string; clip_ref: string; created_at: number }>(
          `SELECT id, word_id, lines, voices, clip_ref, created_at FROM mastery_clips WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: r.id,
          row: { id: r.id, word_id: r.word_id, lines: parseJson(r.lines), voices: parseJson(r.voices), clip_ref: r.clip_ref, created_at: iso(r.created_at) },
        })),
  },
  mastery: {
    table: 'user_mastery_checks',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; word_id: string; at: number; layout: string; clip_ref: string; gist: string; result: string }>(
          `SELECT id, word_id, at, layout, clip_ref, gist, result FROM mastery_checks WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r, at: iso(r.at) } })),
  },
  // Writing practice (lib/writing.ts); ai_feedback is never sent from the phone
  writing: {
    table: 'user_writing',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          id: string; group_id: string; unit_id: string | null; set_id: string | null; scope: string; format: string; style: string;
          prompt: string; words: string; text: string; offline_checks: string | null; status: string; seconds_spent: number;
          created_at: number; updated_at: number;
        }>(
          `SELECT id, group_id, unit_id, set_id, scope, format, style, prompt, words, text, offline_checks, status, seconds_spent,
                  created_at, updated_at FROM writing_entries WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: r.id,
          row: {
            ...r,
            words: parseJson(r.words),
            offline_checks: r.offline_checks === null ? null : parseJson(r.offline_checks),
            created_at: iso(r.created_at),
            updated_at: iso(r.updated_at),
          },
        })),
  },
} as const;

async function pushOnce() {
  const client = supabase;
  if (!client) return;
  const userId = await ensureUserId();
  if (!userId) return;

  // One-time upload: the first time we're signed in as this account,
  // queue everything already on the phone (upserts, so repeats are harmless).
  if (localStorage.getItem('sync.uploadedFor') !== userId) {
    queueEverything();
    localStorage.setItem('sync.uploadedFor', userId);
  }

  await pushLines(client, userId);

  // Download recordings and translations Supabase has finished (step 3).
  // The first check after the app starts reads every finished word; later ones only new ones.
  try {
    await pullAudio(client, userId, !fullCheckDone);
    fullCheckDone = true;
  } catch (e) {
    log('Checking for recordings failed, will retry', e instanceof Error ? e.message : e);
  }

  // Keep only what's needed soon: download words due in the next few days, delete far-off ones
  try {
    await ensureAudio(client, userId, audioToDownload());
  } catch (e) {
    log('Downloading recordings failed, will retry', e instanceof Error ? e.message : e);
  }
  trimAudio();

  // Mastery test clips: ask about ones being made, download finished ones
  try {
    await pullClips(client, userId);
  } catch (e) {
    log('Downloading mastery clips failed, will retry', e instanceof Error ? e.message : e);
  }

  // Writing pieces waiting for their AI check (writing practice Part 2)
  try {
    // Loaded here, not at the top: writing-ai.ts uses files that use this one (a require cycle)
    const { checkWaiting } = await import('./writing-ai');
    await checkWaiting(client);
  } catch (e) {
    log('Writing check failed, will retry', e instanceof Error ? e.message : e);
  }
}

// The review screen asks for its words' recordings as a session starts (works in Practice too)
export async function fetchAudioFor(wordIds: string[]) {
  if (!supabase) return;
  try {
    const userId = await ensureUserId();
    if (userId) await ensureAudio(supabase, userId, wordIds);
  } catch (e) {
    log('Downloading recordings for this session failed', e instanceof Error ? e.message : e);
  }
}

// "Ready offline" → Download now: true when every word's recordings arrived
export async function downloadVoices(wordIds: string[]): Promise<boolean> {
  if (!supabase) return false;
  try {
    const userId = await ensureUserId();
    if (!userId) return false;
    await ensureAudio(supabase, userId, wordIds);
    return true;
  } catch (e) {
    log('Downloading voices failed', e instanceof Error ? e.message : e);
    return false;
  }
}

// Supabase needs a minute or so to make recordings. While any of your words are still waiting
// for voices, check every 20 seconds, for up to 5 minutes (so a word that failed on Supabase
// can't keep it checking forever). Timers pause while the app is in the background.
const CHECK_EVERY_MS = 20_000;
const CHECK_FOR_MS = 5 * 60_000;
let checkTimer: ReturnType<typeof setTimeout> | undefined;
let checkUntil = 0;
function checkBackLater() {
  checkUntil = Date.now() + CHECK_FOR_MS;
  if (checkTimer) return; // already checking; the 5 minutes now count from here
  const tick = () => {
    checkTimer = undefined;
    if (Date.now() > checkUntil || !(wordsWaitingForVoices() || clipsWaiting())) return;
    void pushQueue().finally(() => {
      checkTimer = setTimeout(tick, CHECK_EVERY_MS);
    });
  };
  checkTimer = setTimeout(tick, CHECK_EVERY_MS);
}

async function pushLines(client: NonNullable<typeof supabase>, userId: string) {
  const lines = db.getAllSync<Line>('SELECT kind, row_id, op, queued_at FROM sync_queue');
  if (!lines.length) return;
  const pick = (kind: SyncKind, op: Op) => lines.filter((l) => l.kind === kind && l.op === op);

  // Groups (and their course settings), then units, exams, words; deletions the other way round
  const steps: [SyncKind, Op][] = [
    ['group', 'upsert'],
    ['course', 'upsert'],
    ['unit', 'upsert'],
    ['set', 'upsert'],
    ['exam', 'upsert'],
    ['event', 'upsert'],
    ['word', 'upsert'],
    ['edit', 'upsert'],
    ['tricky', 'upsert'],
    ['clip', 'upsert'],
    ['mastery', 'upsert'],
    ['writing', 'upsert'],
    ['writing', 'delete'],
    ['tricky', 'delete'],
    ['word', 'delete'],
    ['exam', 'delete'],
    ['event', 'delete'],
    ['set', 'delete'],
    ['unit', 'delete'],
    ['course', 'delete'],
    ['group', 'delete'],
  ];
  for (const [kind, op] of steps) {
    const { table, key, read } = TABLES[kind];
    for (const batch of chunks(pick(kind, op), 200)) {
      const ids = batch.map((l) => l.row_id);
      let error;
      if (op === 'upsert') {
        const rows = read(ids).map((r) => ({ ...r.row, user_id: userId }));
        // Rows deleted on the phone since they were queued are simply skipped
        if (rows.length) {
          ({ error } = await client.from(table).upsert(rows, { onConflict: `user_id,${key}` }));
        }
      } else {
        ({ error } = await client.from(table).delete().eq('user_id', userId).in(key, ids));
      }
      if (error) {
        log(`Sync ${op} ${table} failed, will retry`, error.message);
        continue; // the lines stay queued
      }
      log(`${op === 'upsert' ? 'Saved' : 'Deleted'} ${batch.length} in ${table}`);
      done(batch);
      if ((kind === 'word' || kind === 'clip') && op === 'upsert') checkBackLater();
    }
  }
}

// Removes sent lines, unless the row changed again while we were sending
function done(batch: Line[]) {
  db.withTransactionSync(() => {
    for (const l of batch) {
      db.runSync('DELETE FROM sync_queue WHERE kind = ? AND row_id = ? AND queued_at = ?', [l.kind, l.row_id, l.queued_at]);
    }
  });
}

function queueEverything() {
  const t = stamp();
  db.withTransactionSync(() => {
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'group', id, 'upsert', ? FROM user_groups`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'course', group_id, 'upsert', ? FROM course_settings`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'unit', id, 'upsert', ? FROM units`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'set', id, 'upsert', ? FROM homework_sets`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'exam', id, 'upsert', ? FROM exams`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'event', id, 'upsert', ? FROM course_events`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'word', id, 'upsert', ? FROM user_words`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'edit', word_id, 'upsert', ? FROM word_overrides`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'tricky', word_id, 'upsert', ? FROM tricky_words`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'clip', id, 'upsert', ? FROM mastery_clips WHERE status = 'waiting'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'mastery', id, 'upsert', ? FROM mastery_checks`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'writing', id, 'upsert', ? FROM writing_entries`, [t]);
  });
}

// ---------- Helpers ----------

const marks = (ids: string[]) => ids.map(() => '?').join(', ');
const iso = (ms: number) => new Date(ms).toISOString();
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Network errors are normal offline, so these are plain logs, not warnings
function log(message: string, detail?: unknown) {
  if (__DEV__) console.log(`[sync] ${message}`, detail ?? '');
}
