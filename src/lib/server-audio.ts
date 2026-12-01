import { Directory, File, Paths } from 'expo-file-system';
import type { SupabaseClient } from '@supabase/supabase-js';

import { audio } from '../data/audio-manifest';
import { db } from './db';
import type { AudioVariant } from './voice-picker';
import { VOICES } from './voices';

// Recordings Supabase made for words added in the app (step 2), downloaded to the phone so
// they play instantly and offline. Files live in
//   <app documents>/word-audio/<word id>/<version>/<voice>-word.mp3 and -sentence.mp3
// A word only counts as recorded (a row in server_audio) once all 12 files are downloaded.
// The version is when Supabase finished them, so new recordings never mix with old ones.

db.execSync(`
  CREATE TABLE IF NOT EXISTS server_audio (
    word_id TEXT PRIMARY KEY NOT NULL,
    version TEXT NOT NULL
  );
`);

const BUCKET = 'word-audio';
const KINDS = ['word', 'sentence'] as const;
const fileName = (voice: string, kind: string) => `${voice.toLowerCase()}-${kind}.mp3`;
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

// The word or sentence changed, or the word was deleted: stop using its recordings
export function forgetAudio(wordId: string) {
  db.runSync('DELETE FROM server_audio WHERE word_id = ?', [wordId]);
  try {
    const dir = wordFolder(wordId);
    if (dir.exists) dir.delete();
  } catch {}
}

type ReadyRow = { id: string; word: string; sentence_ko: string; audio_ready_at: string; sentence_en_auto: string | null };

// Downloads recordings (and automatic translations) for words Supabase has finished.
// Called by sync.ts after each upload, at launch and when the app comes back.
//
// Supabase returns at most 1000 rows per request (Project Settings → Data API → Max rows),
// so words are read in pages of PAGE_SIZE, oldest finished first. Normally only words finished
// since the last check are read (a bookmark in localStorage). With full = true (first check
// after the app starts) every finished word is read again, to catch anything that was skipped.
const PAGE_SIZE = 200;
const bookmarkKey = (userId: string) => `audio.checkedUntil.${userId}`;

export async function pullAudio(client: SupabaseClient, userId: string, full = false) {
  let from = full ? '1970-01-01T00:00:00Z' : (localStorage.getItem(bookmarkKey(userId)) ?? '1970-01-01T00:00:00Z');
  for (;;) {
    // gte, not gt: two words can finish at the same moment; ones already on the phone are skipped below
    const { data, error } = await client
      .from('user_words')
      .select('id, word, sentence_ko, audio_ready_at, sentence_en_auto')
      .eq('user_id', userId)
      .eq('audio_status', 'ready')
      .gte('audio_ready_at', from)
      .order('audio_ready_at', { ascending: true })
      .order('id', { ascending: true })
      .range(0, PAGE_SIZE - 1);
    if (error) throw new Error(`Checking for recordings: ${error.message}`);
    const rows = (data ?? []) as ReadyRow[];

    for (const r of rows) {
      await takeReadyWord(client, userId, r);
      // Done up to here: a failed download above throws, so the bookmark stays before it
      localStorage.setItem(bookmarkKey(userId), r.audio_ready_at);
    }

    const last = rows[rows.length - 1]?.audio_ready_at;
    // Stop at the last page, or if a whole page shared one timestamp (can't move past it)
    if (rows.length < PAGE_SIZE || !last || last === from) return;
    from = last;
  }
}

// One finished word: save its translation and download its recordings if they're new
async function takeReadyWord(client: SupabaseClient, userId: string, r: ReadyRow) {
  const local = db.getFirstSync<{ word: string; sentence_ko: string; sentence_en_auto: string | null }>(
    'SELECT word, sentence_ko, sentence_en_auto FROM user_words WHERE id = ?',
    [r.id],
  );
  // Deleted on the phone, or edited since: wait for recordings of the new text
  if (!local || local.word !== r.word || local.sentence_ko !== r.sentence_ko) return;

  if (r.sentence_en_auto && r.sentence_en_auto !== local.sentence_en_auto) {
    db.runSync('UPDATE user_words SET sentence_en_auto = ? WHERE id = ?', [r.sentence_en_auto, r.id]);
  }

  const version = String(Date.parse(r.audio_ready_at));
  const have = db.getFirstSync<{ version: string }>('SELECT version FROM server_audio WHERE word_id = ?', [r.id]);
  if (have?.version === version) return;
  await download(client, userId, r, version);
}

async function download(client: SupabaseClient, userId: string, r: ReadyRow, version: string) {
  const wordId = r.id;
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
        await File.downloadFileAsync(j.url!, new File(dir, j.name), { idempotent: true });
      }
    }),
  );

  // Edited or deleted while downloading? Then these files are for the old text: drop them
  const now = db.getFirstSync<{ word: string; sentence_ko: string }>('SELECT word, sentence_ko FROM user_words WHERE id = ?', [wordId]);
  if (!now || now.word !== r.word || now.sentence_ko !== r.sentence_ko) {
    try { dir.delete(); } catch {}
    return;
  }

  // All 12 are on the phone: switch to this version and remove older ones
  db.runSync(
    `INSERT INTO server_audio (word_id, version) VALUES (?, ?)
     ON CONFLICT(word_id) DO UPDATE SET version = excluded.version`,
    [wordId, version],
  );
  for (const entry of wordFolder(wordId).list()) {
    if (entry instanceof Directory && entry.name !== version) {
      try { entry.delete(); } catch {}
    }
  }
}
