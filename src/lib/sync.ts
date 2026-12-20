import { AppState } from 'react-native';

import { dataChanged } from './data-version';
import { db } from './db';
import { clipsWaiting, pullClips } from './clip-audio';
import { audioToDownload, ensureAudio, formsWaitingForVoices, pullAudio, pullHaeyoAudio, trimAudio, wordsWaitingForVoices } from './server-audio';
import { supabase } from './supabase';
import { getCaptchaToken } from './captcha';
import { newId } from './new-id';

// Backs up the words you add or edit to Supabase.
// The phone's database stays the main copy: every change is saved there first and also
// noted in sync_queue (an "outbox"). pushQueue() sends the outbox to Supabase and removes
// what was accepted. Offline or on errors the lines just wait for the next try
// (next change, app back in the foreground, or next launch).

export type SyncKind = 'group' | 'unit' | 'set' | 'word' | 'link' | 'edit' | 'course' | 'exam' | 'tricky' | 'clip' | 'mastery' | 'writing' | 'event' | 'textbook' | 'textday'
  | 'card' | 'log' | 'hwsession' | 'hwdone' | 'setting'; // study progress: queued by the triggers below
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

// ---------- Study progress (SQL 19) ----------
// Progress is written from many places (reviews, homework, exams, quiz misses, deletes…), so
// instead of a queueChange() call in each, the database itself notes every change in the outbox
// (SQLite triggers). Each stamp is above every stamp in the queue, so a change made while a push
// is running is never mistaken for the one that was sent. Settings' test words are left out.
db.execSync('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)'); // also made in settings.ts
const STAMP_SQL = `MAX(CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER), COALESCE((SELECT MAX(queued_at) FROM sync_queue), 0) + 1)`;
const PROGRESS_TRIGGERS: { table: string; kind: SyncKind; key: string; skip: string }[] = [
  { table: 'cards', kind: 'card', key: 'word_id', skip: "word_id LIKE 'utest%'" },
  { table: 'review_log', kind: 'log', key: 'id', skip: "word_id LIKE 'utest%'" },
  { table: 'homework_sessions', kind: 'hwsession', key: 'id', skip: "group_id LIKE 'ugtest%'" },
  { table: 'homework_done', kind: 'hwdone', key: 'word_id', skip: "word_id LIKE 'utest%'" },
  { table: 'app_settings', kind: 'setting', key: 'key', skip: '0' },
];
// Update the waiting line, or add one. (Not INSERT OR REPLACE: when the change itself is an upsert,
// SQLite applies that statement's conflict rule inside the trigger too, and it fails.)
const noteSql = (kind: SyncKind, id: string, op: Op) => `
  UPDATE sync_queue SET op = '${op}', queued_at = ${STAMP_SQL} WHERE kind = '${kind}' AND row_id = ${id};
  INSERT INTO sync_queue (kind, row_id, op, queued_at) SELECT '${kind}', ${id}, '${op}', ${STAMP_SQL}
    WHERE NOT EXISTS (SELECT 1 FROM sync_queue WHERE kind = '${kind}' AND row_id = ${id});`;
for (const t of PROGRESS_TRIGGERS) {
  const skipNew = t.skip.replace(/(word_id|group_id)/g, 'NEW.$1');
  const skipOld = t.skip.replace(/(word_id|group_id)/g, 'OLD.$1');
  // v2: the first version used INSERT OR REPLACE
  for (const old of ['ins', 'upd', 'del']) db.execSync(`DROP TRIGGER IF EXISTS sync_${t.table}_${old}`);
  db.execSync(`
    CREATE TRIGGER IF NOT EXISTS sync2_${t.table}_ins AFTER INSERT ON ${t.table} WHEN NOT (${skipNew}) BEGIN
      ${noteSql(t.kind, `NEW.${t.key}`, 'upsert')}
    END;
    CREATE TRIGGER IF NOT EXISTS sync2_${t.table}_upd AFTER UPDATE ON ${t.table} WHEN NOT (${skipNew}) BEGIN
      ${noteSql(t.kind, `NEW.${t.key}`, 'upsert')}
    END;
    CREATE TRIGGER IF NOT EXISTS sync2_${t.table}_del AFTER DELETE ON ${t.table} WHEN NOT (${skipOld}) BEGIN
      ${noteSql(t.kind, `OLD.${t.key}`, 'delete')}
    END;
  `);
}

// This phone's id: review_log ids start at 1 on every phone, so Supabase keys answers by (phone, id)
function deviceId(): string {
  let id = localStorage.getItem('sync.device');
  if (!id) {
    id = newId('d');
    localStorage.setItem('sync.device', id);
  }
  return id;
}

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
let fullHaeyoCheckDone = false;
export function startSync() {
  if (!supabase || started) return;
  started = true;
  AppState.addEventListener('change', (state) => {
    // Going to the background too: sends the answers of a session that just ended
    if (state === 'active' || state === 'background') void pushQueue();
  });
  void pushQueue();
  // Study progress is queued by the database (no pushSoon), so send it every 2 minutes if there's any
  setInterval(() => {
    if (AppState.currentState === 'active' && db.getFirstSync('SELECT 1 FROM sync_queue LIMIT 1')) void pushQueue();
  }, 2 * 60_000);
  // Words still waiting for voices from last time? Keep an eye out for them
  if (stillMaking()) checkBackLater();
}

let pushing = false;
let again = false;
// Restore (lib/restore.ts) pauses backups while it switches accounts and replaces the phone's data
let paused = false;
export async function pauseSync() {
  paused = true;
  while (pushing) await new Promise((r) => setTimeout(r, 100)); // let a running push finish
}
export function resumeSync() {
  paused = false;
  void pushQueue();
}
export async function pushQueue() {
  if (!supabase || paused) return;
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
  // CAPTCHA (lib/captcha.ts): a fresh token first (undefined when it's not set up)
  signingIn ??= getCaptchaToken().then((captchaToken) => supabase!.auth.signInAnonymously({ options: { captchaToken } })).then(({ data: d, error: e }) => {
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
  // One word in two units: each extra place of a word you added (SQL 29)
  link: {
    table: 'user_word_links',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; word_id: string; group_id: string; unit_id: string | null; set_id: string | null; created_at: number }>(
          `SELECT id, word_id, group_id, unit_id, set_id, created_at FROM word_links WHERE id IN (${marks(ids)})`,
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
          sentence_ko: string; sentence_en: string; level: string | null; haeyo: string | null; created_at: number;
        }>(
          `SELECT id, group_id, unit_id, set_id, track, word, meaning, sentence_ko, sentence_en, level, haeyo, created_at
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
          id: string; group_id: string; name: string; kind: string; exam_date: number | null; exam_time: number | null;
          unit_ids: string; books: string; created_at: number; score: number | null; score_expected: number | null; score_at: number | null;
        }>(
          `SELECT id, group_id, name, kind, exam_date, exam_time, unit_ids, books, created_at, score, score_expected, score_at FROM exams WHERE id IN (${marks(ids)})`,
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
            score_at: r.score_at === null ? null : iso(r.score_at),
          },
        })),
  },
  event: {
    table: 'user_course_events',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; group_id: string; kind: string; name: string; event_date: number; end_date: number | null; created_at: number }>(
          `SELECT id, group_id, kind, name, event_date, end_date, created_at FROM course_events WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r } })),
  },
  // A textbook course's plan and its class days (lib/textbook.ts, SQL 32)
  textbook: {
    table: 'user_textbook_plans',
    key: 'group_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ group_id: string; plan_id: string; start_date: string; weekdays: string; days_off: string; created_at: number }>(
          `SELECT group_id, plan_id, start_date, weekdays, days_off, created_at FROM textbook_plans WHERE group_id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.group_id, row: { ...r, weekdays: parseJson(r.weekdays), days_off: parseJson(r.days_off), created_at: iso(r.created_at) } })),
  },
  textday: {
    table: 'user_textbook_days',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          id: string; group_id: string; day: number; kind: string; unit_id: string | null; name: string; words: string; set_id: string | null;
          on_date: string | null; finished_on: string | null; exam_id: string | null; planned: string | null; moved: string | null;
        }>(
          `SELECT id, group_id, day, kind, unit_id, name, words, set_id, on_date, finished_on, exam_id, planned, moved FROM textbook_days WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({ key: r.id, row: { ...r, words: parseJson(r.words), moved: r.moved === null ? null : parseJson(r.moved) } })),
  },
  tricky: {
    table: 'user_tricky_words',
    key: 'word_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{
          word_id: string; status: string; source: string; miss_count: number; first_marked_at: number;
          last_missed_at: number; correct_days: number; last_correct_at: number | null; last_seen_at: number | null;
          misses_since_ask: number; reason: string | null; asked_at: number | null; activity_day: number | null; confused_with: string | null;
        }>(`SELECT * FROM tricky_words WHERE word_id IN (${marks(ids)})`, ids)
        .map((r) => ({
          key: r.word_id,
          row: {
            ...r,
            first_marked_at: iso(r.first_marked_at),
            last_missed_at: iso(r.last_missed_at),
            last_correct_at: r.last_correct_at === null ? null : iso(r.last_correct_at),
            last_seen_at: r.last_seen_at === null ? null : iso(r.last_seen_at),
            // The third miss (Batch 7, SQL 27)
            asked_at: r.asked_at === null ? null : iso(r.asked_at),
            activity_day: r.activity_day === null ? null : iso(r.activity_day),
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
  // ---------- Study progress (SQL 19) ----------
  card: {
    table: 'user_cards',
    key: 'word_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ word_id: string; fsrs: string; due: number }>(`SELECT word_id, fsrs, due FROM cards WHERE word_id IN (${marks(ids)})`, ids)
        .map((r) => ({ key: r.word_id, row: { word_id: r.word_id, fsrs: parseJson(r.fsrs), due: iso(r.due), updated_at: iso(Date.now()) } })),
  },
  log: {
    table: 'user_review_log',
    key: 'local_id', // with device (see pushLines)
    read: (ids: string[]) =>
      db
        .getAllSync<{
          id: number; word_id: string; rating: number; was_new: number; voice_id: string | null; guess_off: number | null;
          reviewed_at: number; mode: string; exam_id: string | null; wave: number | null;
        }>(
          `SELECT id, word_id, rating, was_new, voice_id, guess_off, reviewed_at, mode, exam_id, wave FROM review_log WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: String(r.id),
          row: {
            device: deviceId(), local_id: r.id, word_id: r.word_id, rating: r.rating, was_new: !!r.was_new, voice_id: r.voice_id,
            guess_off: r.guess_off, mode: r.mode, exam_id: r.exam_id, wave: r.wave, reviewed_at: iso(r.reviewed_at),
          },
        })),
  },
  hwsession: {
    table: 'user_homework_sessions',
    key: 'id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ id: string; group_id: string; unit_id: string; kind: string; state: string; started_at: number; updated_at: number; finished_at: number | null }>(
          `SELECT id, group_id, unit_id, kind, state, started_at, updated_at, finished_at FROM homework_sessions WHERE id IN (${marks(ids)})`,
          ids,
        )
        .map((r) => ({
          key: r.id,
          row: {
            ...r, state: parseJson(r.state), started_at: iso(r.started_at), updated_at: iso(r.updated_at),
            finished_at: r.finished_at === null ? null : iso(r.finished_at),
          },
        })),
  },
  hwdone: {
    table: 'user_homework_done',
    key: 'word_id',
    read: (ids: string[]) =>
      db
        .getAllSync<{ word_id: string; finished_at: number }>(`SELECT word_id, finished_at FROM homework_done WHERE word_id IN (${marks(ids)})`, ids)
        .map((r) => ({ key: r.word_id, row: { word_id: r.word_id, finished_at: iso(r.finished_at) } })),
  },
  setting: {
    table: 'user_app_settings',
    key: 'key',
    read: (ids: string[]) =>
      db
        .getAllSync<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key IN (${marks(ids)})`, ids)
        .map((r) => ({ key: r.key, row: { key: r.key, value: r.value } })),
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
    localStorage.setItem('sync.progressFor', userId);
  }
  // Study progress (added later): queued once for accounts that uploaded their words before
  if (localStorage.getItem('sync.progressFor') !== userId) {
    queueProgress();
    localStorage.setItem('sync.progressFor', userId);
  }

  // Word links (added later, Dec 17): queued once for accounts that uploaded before they existed
  if (localStorage.getItem('sync.linksFor') !== userId) {
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'link', id, 'upsert', ? FROM word_links WHERE word_id NOT LIKE 'utest%'`, [stamp()]);
    localStorage.setItem('sync.linksFor', userId);
  }

  await pushLines(client, userId);
  // Everything sent: Settings shows this as "last backup"
  if (!db.getFirstSync('SELECT 1 FROM sync_queue LIMIT 1')) localStorage.setItem('sync.lastBackupAt', String(Date.now()));

  // Download recordings and translations Supabase has finished (step 3).
  // The first check after the app starts reads every finished word; later ones only new ones.
  try {
    await pullAudio(client, userId, !fullCheckDone);
    fullCheckDone = true;
  } catch (e) {
    log('Checking for recordings failed, will retry', e instanceof Error ? e.message : e);
  }
  // Recordings of 해요체 forms (들어요), on their own
  try {
    await pullHaeyoAudio(client, userId, !fullHaeyoCheckDone);
    fullHaeyoCheckDone = true;
  } catch (e) {
    log('Checking for 해요체 recordings failed, will retry', e instanceof Error ? e.message : e);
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

  // Problem reports: send new ones, read the developer's status on sent ones (lib/reports.ts)
  try {
    const { syncReports } = await import('./reports');
    await syncReports(client, userId);
  } catch (e) {
    log('Problem reports failed, will retry', e instanceof Error ? e.message : e);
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

// When everything on the phone was last backed up (null = never), and how many changes are waiting
export function backupState(): { at: number | null; waiting: number } {
  const at = Number(localStorage.getItem('sync.lastBackupAt'));
  const waiting = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue')?.n ?? 0;
  return { at: at > 0 ? at : null, waiting };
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
const stillMaking = () => wordsWaitingForVoices() || formsWaitingForVoices() || clipsWaiting();
function checkBackLater() {
  checkUntil = Date.now() + CHECK_FOR_MS;
  if (checkTimer) return; // already checking; the 5 minutes now count from here
  const tick = () => {
    checkTimer = undefined;
    if (Date.now() > checkUntil || !stillMaking()) return;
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
    ['textbook', 'upsert'],
    ['textday', 'upsert'],
    ['word', 'upsert'],
    ['link', 'upsert'],
    ['edit', 'upsert'],
    ['tricky', 'upsert'],
    ['clip', 'upsert'],
    ['mastery', 'upsert'],
    ['writing', 'upsert'],
    ['card', 'upsert'],
    ['log', 'upsert'],
    ['hwsession', 'upsert'],
    ['hwdone', 'upsert'],
    ['setting', 'upsert'],
    ['setting', 'delete'],
    ['hwdone', 'delete'],
    ['hwsession', 'delete'],
    ['log', 'delete'],
    ['card', 'delete'],
    ['writing', 'delete'],
    ['tricky', 'delete'],
    ['link', 'delete'],
    ['word', 'delete'],
    ['exam', 'delete'],
    ['event', 'delete'],
    ['textday', 'delete'],
    ['textbook', 'delete'],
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
          ({ error } = await client.from(table).upsert(rows, { onConflict: kind === 'log' ? 'user_id,device,local_id' : `user_id,${key}` }));
        }
      } else if (kind === 'log') {
        ({ error } = await client.from(table).delete().eq('user_id', userId).eq('device', deviceId()).in(key, ids));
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

// Settings' test groups (ugtest…/utest…) stay on the phone: never uploaded
function queueEverything() {
  const t = stamp();
  db.withTransactionSync(() => {
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'group', id, 'upsert', ? FROM user_groups WHERE id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'course', group_id, 'upsert', ? FROM course_settings WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'unit', id, 'upsert', ? FROM units WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'set', id, 'upsert', ? FROM homework_sets WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'exam', id, 'upsert', ? FROM exams WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'event', id, 'upsert', ? FROM course_events WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'textbook', group_id, 'upsert', ? FROM textbook_plans`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'textday', id, 'upsert', ? FROM textbook_days`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'word', id, 'upsert', ? FROM user_words WHERE id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'link', id, 'upsert', ? FROM word_links WHERE word_id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'edit', word_id, 'upsert', ? FROM word_overrides`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'tricky', word_id, 'upsert', ? FROM tricky_words WHERE word_id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'clip', id, 'upsert', ? FROM mastery_clips WHERE status = 'waiting'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'mastery', id, 'upsert', ? FROM mastery_checks`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'writing', id, 'upsert', ? FROM writing_entries WHERE group_id NOT LIKE 'ugtest%'`, [t]);
  });
  queueProgress();
}

// Study progress already on the phone (the triggers only see changes from now on)
function queueProgress() {
  const t = stamp();
  db.withTransactionSync(() => {
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'card', word_id, 'upsert', ? FROM cards WHERE word_id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'log', id, 'upsert', ? FROM review_log WHERE word_id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'hwsession', id, 'upsert', ? FROM homework_sessions WHERE group_id NOT LIKE 'ugtest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'hwdone', word_id, 'upsert', ? FROM homework_done WHERE word_id NOT LIKE 'utest%'`, [t]);
    db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'setting', key, 'upsert', ? FROM app_settings`, [t]);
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
