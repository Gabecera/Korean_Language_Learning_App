import { Directory, File, Paths } from 'expo-file-system';
import type { SupabaseClient } from '@supabase/supabase-js';

import { db } from './db';
import { trimFile } from './server-audio';
import { viewing } from './viewer/state';

// Mastery test clips (audio-only layout): what's on the phone, and downloading them.
// lib/mastery.ts picks the text and asks for a clip; Supabase's make-clip function makes one MP3
// per line (supabase/functions/make-clip); sync.ts calls pullClips() to download finished ones.
// Files: <app documents>/word-audio/clips/<clip id>/1.mp3, 2.mp3…
// (Supabase: word-audio/<user>/clips/<clip id>/…). A clip is used once: after its text has been
// shown, its files are deleted and it's never played again.
//
// status: waiting (Supabase is making it) → ready (made; on_phone = 1 once every file is here)
//         failed (Supabase gave up) · used (you did the test) · skipped (Skip this clip)

db.execSync(`
  CREATE TABLE IF NOT EXISTS mastery_clips (
    id TEXT PRIMARY KEY NOT NULL,
    word_id TEXT NOT NULL,
    lines TEXT NOT NULL,              -- JSON array of Korean lines
    voices TEXT NOT NULL,             -- JSON array: voice of speaker 1 (and 2)
    clip_ref TEXT NOT NULL,           -- where the text came from in the dictionary
    status TEXT NOT NULL DEFAULT 'waiting',
    text_en TEXT,
    on_phone INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS mastery_clips_word ON mastery_clips (word_id);
`);

export type ClipStatus = 'waiting' | 'ready' | 'failed' | 'used' | 'skipped';
export type Clip = {
  id: string;
  wordId: string;
  lines: string[];
  voices: string[];
  ref: string;
  status: ClipStatus;
  textEn: string | null;
  onPhone: boolean;
  createdAt: number;
};
type ClipRow = {
  id: string; word_id: string; lines: string; voices: string; clip_ref: string;
  status: ClipStatus; text_en: string | null; on_phone: number; created_at: number;
};
const toClip = (r: ClipRow): Clip => ({
  id: r.id, wordId: r.word_id, lines: JSON.parse(r.lines), voices: JSON.parse(r.voices), ref: r.clip_ref,
  status: r.status, textEn: r.text_en, onPhone: r.on_phone === 1, createdAt: r.created_at,
});

export function getClip(id: string): Clip | null {
  const r = db.getFirstSync<ClipRow>('SELECT * FROM mastery_clips WHERE id = ?', [id]);
  return r ? toClip(r) : null;
}

// Every clip ever made for a word, newest first
export function clipsForWord(wordId: string): Clip[] {
  return db.getAllSync<ClipRow>('SELECT * FROM mastery_clips WHERE word_id = ? ORDER BY created_at DESC', [wordId]).map(toClip);
}

export function saveNewClip(c: { id: string; wordId: string; lines: string[]; voices: string[]; ref: string }) {
  db.runSync(
    'INSERT INTO mastery_clips (id, word_id, lines, voices, clip_ref, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [c.id, c.wordId, JSON.stringify(c.lines), JSON.stringify(c.voices), c.ref, 'waiting', Date.now()],
  );
}

// Used or skipped: never played again, so its files can go
export function retireClip(id: string, status: 'used' | 'skipped') {
  db.runSync('UPDATE mastery_clips SET status = ?, on_phone = 0 WHERE id = ?', [status, id]);
  if (viewing()) return; // a bot's phone is open: never touch your clip files (lib/viewer)
  try { clipFolder(id).delete(); } catch {}
}

const clipFolder = (id: string) => new Directory(Paths.document, 'word-audio', 'clips', id);
const lineFile = (id: string, i: number) => new File(clipFolder(id), `${i + 1}.mp3`);

// file:// addresses of a downloaded clip's lines, or null if any file is missing
export function clipFiles(c: Clip): string[] | null {
  if (!c.onPhone) return null;
  const files = c.lines.map((_, i) => lineFile(c.id, i));
  return files.every((f) => f.exists) ? files.map((f) => f.uri) : null;
}

// Is a clip still on its way? (sync keeps checking back while one is)
export function clipsWaiting(): boolean {
  return !!db.getFirstSync(`SELECT 1 FROM mastery_clips WHERE status = 'waiting' OR (status = 'ready' AND on_phone = 0) LIMIT 1`);
}

// Asks Supabase about clips still being made, then downloads the finished ones.
export async function pullClips(client: SupabaseClient, userId: string) {
  if (viewing()) return; // a simulator bot's phone is open: never touch your clips (lib/viewer)
  const waiting = db.getAllSync<{ id: string }>(`SELECT id FROM mastery_clips WHERE status = 'waiting'`).map((r) => r.id);
  if (waiting.length) {
    const { data, error } = await client
      .from('user_mastery_clips')
      .select('id, status, text_en')
      .in('id', waiting);
    if (error) throw new Error(`Checking clips: ${error.message}`);
    for (const r of data ?? []) {
      if (r.status === 'waiting') continue;
      db.runSync(`UPDATE mastery_clips SET status = ?, text_en = ? WHERE id = ? AND status = 'waiting'`, [r.status, r.text_en, r.id]);
    }
  }

  const toGet = db.getAllSync<ClipRow>(`SELECT * FROM mastery_clips WHERE status = 'ready' AND on_phone = 0`).map(toClip);
  let firstError: unknown = null;
  for (const c of toGet) {
    try {
      await download(client, userId, c);
    } catch (e) {
      firstError ??= e;
    }
  }
  if (firstError) throw firstError;
}

async function download(client: SupabaseClient, userId: string, c: Clip) {
  const paths = c.lines.map((_, i) => `${userId}/clips/${c.id}/${i + 1}.mp3`);
  const { data, error } = await client.storage.from('word-audio').createSignedUrls(paths, 300);
  if (error) throw new Error(`Download links for clip ${c.id}: ${error.message}`);
  if (data.some((d) => !d.signedUrl)) throw new Error(`Some files of clip ${c.id} are missing`);
  const dir = clipFolder(c.id);
  dir.create({ intermediates: true, idempotent: true });
  for (let i = 0; i < data.length; i++) {
    await File.downloadFileAsync(data[i].signedUrl!, lineFile(c.id, i), { idempotent: true });
    await trimFile(lineFile(c.id, i)); // no silence before the voice
  }
  // Skipped while downloading? Then don't keep it
  const now = getClip(c.id);
  if (!now || now.status !== 'ready') {
    try { dir.delete(); } catch {}
    return;
  }
  db.runSync('UPDATE mastery_clips SET on_phone = 1 WHERE id = ?', [c.id]);
}
