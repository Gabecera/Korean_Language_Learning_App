import { Directory, File, Paths } from 'expo-file-system';
import type { SupabaseClient } from '@supabase/supabase-js';

import { audio } from '../data/audio-manifest';
import { aheadFrom } from './ahead-sets';
import { dataChanged } from './data-version';
import { db, wordsInOpenHomework } from './db';
import { getNewPerDay } from './settings';
import { trimLead } from './trim-mp3';
import type { AudioVariant, Gender } from './voice-picker';
import { VOICES } from './voices';
import { viewing } from './viewer/state';

// Recordings Supabase made for words added in the app (step 2).
//
// ready_audio:  which version of a word's 12 recordings Supabase has finished
// server_audio: which version is downloaded on this phone (only once all 12 files arrived)
// Files live in <app documents>/word-audio/<word id>/<version>/<voice>-word.mp3 and -sentence.mp3.
// The version is when Supabase finished them, so new recordings never mix with old ones.
//
// To save space, the phone only keeps what you'll need soon (see the rule below):
// recordings are downloaded for words due within AHEAD_DAYS (plus the next new words) and
// deleted once a word isn't due for KEEP_DAYS. They're downloaded again when it comes up.

db.execSync(`
  CREATE TABLE IF NOT EXISTS server_audio (
    word_id TEXT PRIMARY KEY NOT NULL,
    version TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ready_audio (
    word_id TEXT PRIMARY KEY NOT NULL,
    version TEXT NOT NULL
  );
`);
// Dictionary voice (SQL 21): ready_audio.dict = Supabase has the dictionary's recording of the word;
// server_audio.dict = it's on this phone (dictionary-word.mp3 in the same folder)
for (const t of ['ready_audio', 'server_audio']) {
  if (!db.getAllSync<{ name: string }>(`PRAGMA table_info(${t})`).some((c) => c.name === 'dict')) {
    db.execSync(`ALTER TABLE ${t} ADD COLUMN dict INTEGER NOT NULL DEFAULT 0`);
  }
}
// 해요체 form (SQL 31): ready_haeyo = the form Supabase has 2 recordings of (achernar-haeyo.mp3, charon-haeyo.mp3);
// server_audio.haeyo = the form whose recordings are on this phone, in the word's folder. Both only count while they
// match the word's saved form, so nothing needs clearing when you fix one. (Its own table: forgetAudio empties
// ready_audio when the sentence changes, and the form's recordings are still good then.)
db.execSync('CREATE TABLE IF NOT EXISTS ready_haeyo (word_id TEXT PRIMARY KEY NOT NULL, form TEXT NOT NULL)');
if (!db.getAllSync<{ name: string }>('PRAGMA table_info(server_audio)').some((c) => c.name === 'haeyo')) {
  db.execSync('ALTER TABLE server_audio ADD COLUMN haeyo TEXT');
}
// Before this rule, everything was downloaded: those words are all ready on Supabase too
db.execSync('INSERT OR IGNORE INTO ready_audio (word_id, version) SELECT word_id, version FROM server_audio');

const AHEAD_DAYS = 3;
const KEEP_DAYS = 14;
// Words of an exam in the next EXAM_AHEAD_DAYS days are downloaded (and kept) too, so exam review
// works offline with the real voices even for words that aren't due.
const EXAM_AHEAD_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const BUCKET = 'word-audio';
const KINDS = ['word', 'sentence'] as const;
const fileName = (voice: string, kind: string) => `${voice.toLowerCase()}-${kind}.mp3`;
const DICT_FILE = 'dictionary-word.mp3';
// The same two voices as HAEYO_VOICES in supabase/functions/make-audio: one female, one male
const HAEYO_VOICES = VOICES.filter((v) => v.name === 'Achernar' || v.name === 'Charon');
const audioRoot = () => new Directory(Paths.document, 'word-audio');
const wordFolder = (wordId: string) => new Directory(Paths.document, 'word-audio', wordId);
const versionFolder = (wordId: string, version: string) => new Directory(Paths.document, 'word-audio', wordId, version);

// The recorded voices for a word: built-in recordings if it has them, else downloaded ones
export function variantsFor(wordId: string): AudioVariant[] {
  const builtIn = audio[wordId];
  if (builtIn?.length) return builtIn;
  const row = db.getFirstSync<{ version: string }>('SELECT version FROM server_audio WHERE word_id = ?', [wordId]);
  if (!row) return [];
  const dir = versionFolder(wordId, row.version);
  return VOICES.map((v) => ({
    id: `${wordId}-${v.name.toLowerCase()}`,
    label: v.label,
    gender: v.gender,
    word: new File(dir, fileName(v.name, 'word')).uri,
    sentence: new File(dir, fileName(v.name, 'sentence')).uri,
  }));
}

// Screens showing "Ready offline" listen for changes to which recordings are ready / on the phone
const listeners = new Set<() => void>();
export function onAudioChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function audioChanged() {
  for (const fn of listeners) fn();
}

// The dictionary's recording of the word (a real person, 한국어기초사전), if it's on this phone.
// Only the word: the review screen pairs it with a Chirp voice's sentence.
export function dictionaryWordFor(wordId: string): string | null {
  const row = db.getFirstSync<{ version: string; dict: number }>('SELECT version, dict FROM server_audio WHERE word_id = ?', [wordId]);
  if (!row?.dict) return null;
  const file = new File(versionFolder(wordId, row.version), DICT_FILE);
  return file.exists ? file.uri : null;
}

// The recordings of a word's 해요체 form on this phone: female and male, or [] (then the iPhone voice says it)
export function haeyoAudioFor(wordId: string, form: string): { gender: Gender; uri: string }[] {
  const row = db.getFirstSync<{ version: string; haeyo: string | null }>('SELECT version, haeyo FROM server_audio WHERE word_id = ?', [wordId]);
  if (!row?.haeyo || row.haeyo !== form) return [];
  return HAEYO_VOICES
    .map((v) => ({ gender: v.gender, file: new File(versionFolder(wordId, row.version), fileName(v.name, 'haeyo')) }))
    .filter((x) => x.file.exists)
    .map((x) => ({ gender: x.gender, uri: x.file.uri }));
}

// Deletes the phone's copy (Supabase still has them, so they can be downloaded again)
function removeLocal(wordId: string) {
  if (viewing()) return; // a simulator bot's phone is open: never touch your recordings (lib/viewer)
  db.runSync('DELETE FROM server_audio WHERE word_id = ?', [wordId]);
  try {
    const dir = wordFolder(wordId);
    if (dir.exists) dir.delete();
  } catch {}
  audioChanged();
}

// The word or sentence changed, or the word was deleted: these recordings are no use any more
export function forgetAudio(wordId: string) {
  db.runSync('DELETE FROM ready_audio WHERE word_id = ?', [wordId]);
  removeLocal(wordId);
}

// ---------- Which recordings the phone should have ----------

// Words being studied right now (the review screen), never deleted mid-session
const inUse = new Set<string>();
export function holdAudio(wordIds: string[]): () => void {
  for (const id of wordIds) inUse.add(id);
  return () => { for (const id of wordIds) inUse.delete(id); };
}

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

// Learned words due within the next `days` days (only those with recordings on Supabase,
// unless `all`: "Ready offline" also counts words still waiting for their voices)
function dueWithin(days: number, all = false): string[] {
  return ids(db.getAllSync<{ id: string }>(
    `SELECT c.word_id AS id FROM cards c ${all ? '' : 'JOIN ready_audio r ON r.word_id = c.word_id'} WHERE c.due <= ?`,
    [Date.now() + days * DAY_MS],
  ));
}

// The new words the next few days will introduce (words you added, not studied yet, oldest first)
function nextNewWords(): string[] {
  return ids(db.getAllSync<{ id: string }>(
    `SELECT w.id FROM user_words w JOIN ready_audio r ON r.word_id = w.id
     WHERE w.track = 'keep' AND w.id NOT IN (SELECT word_id FROM cards) ORDER BY w.created_at LIMIT ?`,
    [getNewPerDay() * AHEAD_DAYS],
  ));
}

// Words you added in the last AHEAD_DAYS days and haven't studied yet: they come up in homework or
// as new words soon, wherever they are in the new-word line
function addedRecently(): string[] {
  return ids(db.getAllSync<{ id: string }>(
    `SELECT id FROM user_words WHERE created_at >= ? AND track != 'known' AND id NOT IN (SELECT word_id FROM cards)
       AND (set_id IS NULL OR set_id NOT IN (SELECT id FROM homework_sets WHERE created_at >= ?))`, // not a set for a later day
    [Date.now() - AHEAD_DAYS * DAY_MS, aheadFrom()],
  ));
}

// Homework you're likely to do soon: unfinished homework sessions, plus in each course the set
// Tonight would suggest (the newest set of the last unit that still has words never studied and
// never through homework). Plain SQL like examWordsSoon (homework.ts would make an import loop).
function homeworkWordsSoon(): string[] {
  const out = new Set(wordsInOpenHomework());
  const rows = db.getAllSync<{ id: string; set_id: string; group_id: string; pos: number; day: number; todo: number }>(
    `SELECT w.id, w.set_id, s.group_id, u.position * 10000 + s.position AS pos, s.created_at AS day,
            (w.id NOT IN (SELECT word_id FROM cards) AND w.id NOT IN (SELECT word_id FROM homework_done)) AS todo
     FROM (SELECT id, set_id, track FROM user_words
           UNION ALL SELECT l.word_id, l.set_id, x.track FROM word_links l JOIN user_words x ON x.id = l.word_id) w
     JOIN homework_sets s ON s.id = w.set_id JOIN units u ON u.id = s.unit_id
     WHERE w.track != 'known'`, // a word linked into a set (one word in two units) is in it too
  );
  const best = new Map<string, { set: string; pos: number }>(); // group → its Tonight set
  const ahead = new Map<string, { set: string; pos: number }>(); // group → its first set for a later day (Study ahead)
  const from = aheadFrom();
  for (const r of rows) {
    if (!r.todo) continue;
    if (r.day >= from) {
      const a = ahead.get(r.group_id);
      if (!a || r.pos < a.pos) ahead.set(r.group_id, { set: r.set_id, pos: r.pos });
      continue;
    }
    const b = best.get(r.group_id);
    if (!b || r.pos > b.pos) best.set(r.group_id, { set: r.set_id, pos: r.pos });
  }
  const sets = new Set([...best.values(), ...ahead.values()].map((b) => b.set));
  for (const r of rows) if (sets.has(r.set_id)) out.add(r.id);
  return [...out];
}

// Any word you added that Supabase hasn't finished voices for yet?
export function wordsWaitingForVoices(): boolean {
  return !!db.getFirstSync(
    'SELECT 1 FROM user_words w WHERE NOT EXISTS (SELECT 1 FROM ready_audio r WHERE r.word_id = w.id) LIMIT 1',
  );
}

// Any saved 해요체 form Supabase hasn't recorded yet (its word's voices are done)?
export function formsWaitingForVoices(): boolean {
  return !!db.getFirstSync(
    `SELECT 1 FROM user_words w JOIN ready_audio r ON r.word_id = w.id LEFT JOIN ready_haeyo h ON h.word_id = w.id
     WHERE w.haeyo != '' AND h.form IS NOT w.haeyo LIMIT 1`,
  );
}

// What to download now: due in the next few days, the next new words, exams soon and homework soon.
// (Words without recordings on Supabase are skipped by ensureAudio.)
export function audioToDownload(): string[] {
  return [...new Set([...dueWithin(AHEAD_DAYS), ...nextNewWords(), ...examWordsSoon(), ...homeworkWordsSoon(), ...addedRecently()])];
}

// ---------- Ready offline ----------
// A group or unit is ready offline when every word you'll probably study from it soon (the
// download list above) has recorded voices on the phone. Built-in words always do.

export type OfflineSnapshot = { soon: Set<string>; onPhone: Set<string>; ready: Set<string> };
export type OfflineStatus = {
  soon: number;      // words coming up in the next few days
  missing: string[]; // recordings on Supabase, not on the phone yet
  waiting: number;   // Supabase hasn't made the recordings yet (the iPhone voice for now)
};

export function offlineSnapshot(): OfflineSnapshot {
  const col = (sql: string) => new Set(db.getAllSync<{ id: string }>(sql).map((r) => r.id));
  return {
    // Same lists as audioToDownload, except due words still waiting for voices count too.
    // (Words that will never get voices, like Settings' test words, don't push new words out.)
    soon: new Set([...dueWithin(AHEAD_DAYS, true), ...nextNewWords(), ...examWordsSoon(), ...homeworkWordsSoon(), ...addedRecently()]),
    // A word whose 해요체 form is recorded but not downloaded yet isn't complete
    onPhone: col(`SELECT s.word_id AS id FROM server_audio s LEFT JOIN user_words w ON w.id = s.word_id LEFT JOIN ready_haeyo h ON h.word_id = s.word_id
                  WHERE NOT (w.haeyo IS NOT NULL AND w.haeyo != '' AND h.form IS w.haeyo AND s.haeyo IS NOT w.haeyo)`),
    ready: col('SELECT word_id AS id FROM ready_audio'),
  };
}

export function offlineStatus(wordIds: string[], snap: OfflineSnapshot): OfflineStatus {
  const out: OfflineStatus = { soon: 0, missing: [], waiting: 0 };
  for (const id of wordIds) {
    if (!snap.soon.has(id)) continue;
    out.soon++;
    if (audio[id]?.length || snap.onPhone.has(id)) continue;
    if (snap.ready.has(id)) out.missing.push(id);
    else out.waiting++;
  }
  return out;
}

// Words (added in the app) of exams from today to EXAM_AHEAD_DAYS days ahead.
// Reads the exams table directly: importing exams.ts here would make an import loop
// (exams.ts → user-words.ts → this file).
// An exam picks units and/or books; both empty = every word in the group.
function examWordsSoon(): string[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exams = db.getAllSync<{ group_id: string; unit_ids: string; books: string }>(
    'SELECT group_id, unit_ids, books FROM exams WHERE exam_date >= ? AND exam_date <= ?',
    [today.getTime(), today.getTime() + EXAM_AHEAD_DAYS * 86_400_000],
  );
  const list = (text: string): string[] => {
    try {
      const v = JSON.parse(text);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  const out = new Set<string>();
  for (const e of exams) {
    const unitIds = list(e.unit_ids);
    const books = list(e.books);
    const all = unitIds.length === 0 && books.length === 0;
    const units = new Set(unitIds);
    for (const u of db.getAllSync<{ id: string; book: string | null }>('SELECT id, book FROM units WHERE group_id = ?', [e.group_id])) {
      if (u.book && books.includes(u.book)) units.add(u.id);
    }
    for (const w of db.getAllSync<{ id: string; unit_id: string | null }>(
      'SELECT id, unit_id FROM user_words WHERE group_id = ? UNION ALL SELECT word_id, unit_id FROM word_links WHERE group_id = ?', [e.group_id, e.group_id],
    )) {
      if (all || (w.unit_id && units.has(w.unit_id))) out.add(w.id);
    }
  }
  return [...out];
}

// Deletes the phone's copy of words that aren't due for KEEP_DAYS (and aren't up next, in an exam
// or homework soon, or in use)
export function trimAudio() {
  if (viewing()) return; // a simulator bot's phone is open: never touch your recordings (lib/viewer)
  const keep = new Set([...dueWithin(KEEP_DAYS), ...nextNewWords(), ...examWordsSoon(), ...homeworkWordsSoon(), ...addedRecently(), ...inUse]);
  for (const { word_id } of db.getAllSync<{ word_id: string }>('SELECT word_id FROM server_audio')) {
    if (!keep.has(word_id)) removeLocal(word_id);
  }
}

// For Settings: how many words have recordings on this phone, and how much space they take.
// The phone adds up the folder's size natively (one call), which is much faster than asking
// about each of the ~12 files per word from here.
export function audioStorage(): { words: number; bytes: number } {
  const words = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM server_audio')?.n ?? 0;
  let bytes = 0;
  try {
    const root = audioRoot();
    if (root.exists) bytes = root.info().size ?? 0;
  } catch {}
  return { words, bytes };
}

// ---------- Checking Supabase ----------

type ReadyRow = { id: string; word: string; sentence_ko: string; audio_ready_at: string; sentence_en_auto: string | null; dict_audio: string | null };

// Notes which words Supabase has finished (and saves their automatic translations).
// It doesn't download anything: ensureAudio() does that, for the words needed soon.
// Called by sync.ts after each upload, at launch and when the app comes back.
//
// Supabase returns at most 1000 rows per request (Project Settings → Data API → Max rows),
// so words are read in pages of PAGE_SIZE, oldest finished first. Normally only words finished
// since the last check are read (a bookmark in localStorage). With full = true (first check
// after the app starts) every finished word is read again, to catch anything that was skipped.
const PAGE_SIZE = 200;
const bookmarkKey = (userId: string) => `audio.checkedUntil.${userId}`;

export async function pullAudio(client: SupabaseClient, userId: string, full = false) {
  if (viewing()) return; // a simulator bot's phone is open: never touch your recordings (lib/viewer)
  let from = full ? '1970-01-01T00:00:00Z' : (localStorage.getItem(bookmarkKey(userId)) ?? '1970-01-01T00:00:00Z');
  for (;;) {
    // gte, not gt: two words can finish at the same moment; already-noted ones are skipped below
    const { data, error } = await client
      .from('user_words')
      .select('id, word, sentence_ko, audio_ready_at, sentence_en_auto, dict_audio')
      .eq('user_id', userId)
      .eq('audio_status', 'ready')
      .gte('audio_ready_at', from)
      .order('audio_ready_at', { ascending: true })
      .order('id', { ascending: true })
      .range(0, PAGE_SIZE - 1);
    if (error) throw new Error(`Checking for recordings: ${error.message}`);
    const rows = (data ?? []) as ReadyRow[];

    for (const r of rows) {
      noteReadyWord(r);
      localStorage.setItem(bookmarkKey(userId), r.audio_ready_at);
    }

    const last = rows[rows.length - 1]?.audio_ready_at;
    // Stop at the last page, or if a whole page shared one timestamp (can't move past it)
    if (rows.length < PAGE_SIZE || !last || last === from) return;
    from = last;
  }
}

// The same for recordings of 해요체 forms, with its own bookmark: they finish after the word's voices, and again when
// you fix a form. Asked separately, so a problem here never holds back the voices.
const haeyoBookmark = (userId: string) => `audio.haeyoUntil.${userId}`;
export async function pullHaeyoAudio(client: SupabaseClient, userId: string, full = false) {
  if (viewing()) return; // a simulator bot's phone is open (lib/viewer)
  const START = '1970-01-01T00:00:00Z';
  let from = full ? START : (localStorage.getItem(haeyoBookmark(userId)) ?? START);
  for (;;) {
    const { data, error } = await client
      .from('user_words')
      .select('id, haeyo_audio, haeyo_audio_at')
      .eq('user_id', userId)
      .gte('haeyo_audio_at', from)
      .order('haeyo_audio_at', { ascending: true })
      .order('id', { ascending: true })
      .range(0, PAGE_SIZE - 1);
    if (error) throw new Error(`Checking for 해요체 recordings: ${error.message}`);
    const rows = (data ?? []) as { id: string; haeyo_audio: string; haeyo_audio_at: string }[];
    let changed = false;
    for (const r of rows) {
      const { changes } = db.runSync(
        `INSERT INTO ready_haeyo (word_id, form) VALUES (?, ?)
         ON CONFLICT(word_id) DO UPDATE SET form = excluded.form WHERE form != excluded.form`, [r.id, r.haeyo_audio]);
      if (changes) changed = true;
      localStorage.setItem(haeyoBookmark(userId), r.haeyo_audio_at);
    }
    if (changed) audioChanged();
    const last = rows[rows.length - 1]?.haeyo_audio_at;
    if (rows.length < PAGE_SIZE || !last || last === from) return;
    from = last;
  }
}

// One finished word: save its translation and note which recordings are ready
function noteReadyWord(r: ReadyRow) {
  const local = db.getFirstSync<{ word: string; sentence_ko: string; sentence_en_auto: string | null }>(
    'SELECT word, sentence_ko, sentence_en_auto FROM user_words WHERE id = ?',
    [r.id],
  );
  // Deleted on the phone, or edited since: wait for recordings of the new text
  if (!local || local.word !== r.word || local.sentence_ko !== r.sentence_ko) return;

  if (r.sentence_en_auto && r.sentence_en_auto !== local.sentence_en_auto) {
    db.runSync('UPDATE user_words SET sentence_en_auto = ? WHERE id = ?', [r.sentence_en_auto, r.id]);
    dataChanged();
  }
  const version = String(Date.parse(r.audio_ready_at));
  db.runSync(
    `INSERT INTO ready_audio (word_id, version, dict) VALUES (?, ?, ?)
     ON CONFLICT(word_id) DO UPDATE SET version = excluded.version, dict = excluded.dict`,
    [r.id, version, r.dict_audio === 'yes' ? 1 : 0],
  );
  // An older version on the phone is out of date
  const have = db.getFirstSync<{ version: string }>('SELECT version FROM server_audio WHERE word_id = ?', [r.id]);
  if (have && have.version !== version) removeLocal(r.id);
  audioChanged();
}

// ---------- Trimming ----------

// Cuts the silence before the voice (lib/trim-mp3.ts). Written next to the file first and then swapped in, so a
// recording is never half-written. Any problem = the recording stays as it was.
export async function trimFile(file: File) {
  try {
    const trimmed = trimLead(await file.bytes());
    if (!trimmed) return;
    const tmp = new File(file.parentDirectory, `${file.name}.tmp`);
    await tmp.write(trimmed);
    tmp.moveSync(new File(file.uri), { overwrite: true });
  } catch {}
}

// Recordings downloaded before they were trimmed (Dec 18): done once, a word at a time, in the background.
// Words being studied right now are left for the next launch.
const TRIMMED = 'audio.trimmed';
export async function trimSavedAudio() {
  if (viewing() || localStorage.getItem(TRIMMED)) return; // a bot's phone is open: never touch your recordings
  let left = false;
  for (const { word_id, version } of db.getAllSync<{ word_id: string; version: string }>('SELECT word_id, version FROM server_audio')) {
    const dir = versionFolder(word_id, version);
    for (const v of VOICES) {
      for (const k of KINDS) {
        if (inUse.has(word_id)) { left = true; continue; }
        const file = new File(dir, fileName(v.name, k));
        if (file.exists) await trimFile(file);
      }
    }
  }
  if (!left) localStorage.setItem(TRIMMED, '1');
}

// ---------- Downloading ----------

// Downloads the recordings these words need (if Supabase has them and the phone doesn't).
// One word failing doesn't stop the others; the first error is thrown at the end.
export async function ensureAudio(client: SupabaseClient, userId: string, wordIds: string[]) {
  if (viewing()) return; // a simulator bot's phone is open: never touch your recordings (lib/viewer)
  let firstError: unknown = null;
  for (const wordId of wordIds) {
    const ready = db.getFirstSync<{ version: string; dict: number }>('SELECT version, dict FROM ready_audio WHERE word_id = ?', [wordId]);
    if (!ready) continue;
    const have = db.getFirstSync<{ version: string; dict: number }>('SELECT version, dict FROM server_audio WHERE word_id = ?', [wordId]);
    const text = db.getFirstSync<{ word: string; sentence_ko: string }>('SELECT word, sentence_ko FROM user_words WHERE id = ?', [wordId]);
    if (!text) continue;
    try {
      if (have?.version !== ready.version) await download(client, userId, wordId, ready.version, text, !!ready.dict);
      // Same voices, but the dictionary recording was added later: just that file
      else if (ready.dict && !have.dict) await downloadDictionary(client, userId, wordId, ready.version);
    } catch (e) {
      firstError ??= e;
    }
    // The 2 recordings of its 해요체 form (extra: without them the iPhone voice says it)
    try {
      await ensureHaeyo(client, userId, wordId);
    } catch (e) {
      firstError ??= e;
    }
  }
  if (firstError) throw firstError;
}

async function download(
  client: SupabaseClient, userId: string, wordId: string, version: string,
  text: { word: string; sentence_ko: string }, withDictionary: boolean,
) {
  const names = VOICES.flatMap((v) => KINDS.map((k) => fileName(v.name, k)));
  // Short-lived private links; only works for files in your own folder
  const { data, error } = await client.storage
    .from(BUCKET)
    .createSignedUrls(names.map((n) => `${userId}/${wordId}/${n}`), 300);
  if (error) throw new Error(`Download links for ${wordId}: ${error.message}`);

  const dir = versionFolder(wordId, version);
  dir.create({ intermediates: true, idempotent: true });
  const jobs = names.map((name, i) => ({ name, url: data[i]?.signedUrl }));
  if (jobs.some((j) => !j.url)) throw new Error(`Some recordings for ${wordId} are missing`);

  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const j = queue.shift()!;
        const file = new File(dir, j.name);
        await File.downloadFileAsync(j.url!, file, { idempotent: true });
        await trimFile(file);
      }
    }),
  );

  // Edited or deleted while downloading? Then these files are for the old text: drop them
  const now = db.getFirstSync<{ word: string; sentence_ko: string }>('SELECT word, sentence_ko FROM user_words WHERE id = ?', [wordId]);
  if (!now || now.word !== text.word || now.sentence_ko !== text.sentence_ko) {
    try { dir.delete(); } catch {}
    return;
  }

  // The dictionary recording is extra: if it fails, the word still gets its 12 voices
  let dict = 0;
  if (withDictionary) {
    try {
      dict = (await fetchDictionaryFile(client, userId, wordId, dir)) ? 1 : 0;
    } catch {}
  }

  // All 12 are on the phone: switch to this version and remove older ones
  db.runSync(
    `INSERT INTO server_audio (word_id, version, dict) VALUES (?, ?, ?)
     ON CONFLICT(word_id) DO UPDATE SET version = excluded.version, dict = excluded.dict, haeyo = NULL`, // a new folder: the form's files come next
    [wordId, version, dict],
  );
  audioChanged();
  for (const entry of wordFolder(wordId).list()) {
    if (entry instanceof Directory && entry.name !== version) {
      try { entry.delete(); } catch {}
    }
  }
}

// The dictionary recording on its own (added on Supabase after the word's voices were downloaded)
async function downloadDictionary(client: SupabaseClient, userId: string, wordId: string, version: string) {
  if (!(await fetchDictionaryFile(client, userId, wordId, versionFolder(wordId, version)))) return;
  db.runSync('UPDATE server_audio SET dict = 1 WHERE word_id = ? AND version = ?', [wordId, version]);
  audioChanged();
}

async function fetchDictionaryFile(client: SupabaseClient, userId: string, wordId: string, dir: Directory): Promise<boolean> {
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(`${userId}/${wordId}/${DICT_FILE}`, 300);
  if (error || !data?.signedUrl) return false;
  if (!dir.exists) return false;
  await File.downloadFileAsync(data.signedUrl, new File(dir, DICT_FILE), { idempotent: true });
  return true;
}

// The 2 recordings of the word's 해요체 form, when Supabase has them for the form you saved and the phone doesn't
async function ensureHaeyo(client: SupabaseClient, userId: string, wordId: string) {
  const need = db.getFirstSync<{ version: string; form: string }>(
    `SELECT s.version, w.haeyo AS form FROM server_audio s JOIN user_words w ON w.id = s.word_id JOIN ready_haeyo h ON h.word_id = s.word_id
     WHERE s.word_id = ? AND w.haeyo != '' AND h.form = w.haeyo AND s.haeyo IS NOT w.haeyo`, [wordId]);
  if (!need) return;
  const dir = versionFolder(wordId, need.version);
  if (!dir.exists) return;
  const names = HAEYO_VOICES.map((v) => fileName(v.name, 'haeyo'));
  const { data, error } = await client.storage.from(BUCKET).createSignedUrls(names.map((n) => `${userId}/${wordId}/${n}`), 300);
  if (error) throw new Error(`Download links for ${wordId}: ${error.message}`);
  if (names.some((_, i) => !data[i]?.signedUrl)) throw new Error(`The 해요체 recordings for ${wordId} are missing`);
  // An older form's files are replaced: not played until both new ones are here
  db.runSync('UPDATE server_audio SET haeyo = NULL WHERE word_id = ?', [wordId]);
  for (const [i, name] of names.entries()) {
    const file = new File(dir, name);
    await File.downloadFileAsync(data[i].signedUrl!, file, { idempotent: true });
    await trimFile(file);
  }
  db.runSync('UPDATE server_audio SET haeyo = ? WHERE word_id = ? AND version = ?', [need.form, wordId, need.version]);
  audioChanged();
}
