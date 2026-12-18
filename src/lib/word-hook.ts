import { Directory, File, Paths } from 'expo-file-system';

import type { Word } from '../data/words';
import { db } from './db';
import { allWords } from './groups';
import { hintsFor, loadHints, type Hint } from './hanja';
import { supabase } from './supabase';

// The right hint for "The meaning won't stick" (docs/plans/tricky-word-hooks.md Part 1). The first that fits wins:
//   scene   the word is a feeling          a short everyday scene to imagine
//   photo   a photo can show it            a photo + one line on what to picture (See photos when there's no photo)
//   hanja   it shares a hanja with another word of yours   the word parts
// None of them = 'plain', the usual screen. Feeling / thing and the line to picture come from the word-hook Edge
// Function (Claude Haiku 5.5), asked once per word and kept on the phone. Hanja only ever comes from hanja.ts.
// The photo is one from Pixabay, found by the same function and downloaded, so it works offline; its photographer is
// credited under it (Pixabay asks for that, and for photos to be downloaded instead of linked to).
// Only screens import this file: the simulator's bots must never make a paid call.

db.execSync(`
  CREATE TABLE IF NOT EXISTS word_hooks (
    word_id TEXT PRIMARY KEY NOT NULL,
    word TEXT NOT NULL,        -- the word and meaning it was made for (an edited word is asked again)
    meaning TEXT NOT NULL,
    kind TEXT NOT NULL,        -- feeling | thing | idea
    picture TEXT NOT NULL,
    made_at INTEGER NOT NULL
  );
`);
// The photo of a thing: search = what to look for, photo = its file name (null = not asked yet or it didn't work,
// '' = there's none, or you said it's wrong), photo_by / photo_page = the credit
const columns = new Set(db.getAllSync<{ name: string }>('PRAGMA table_info(word_hooks)').map((c) => c.name));
for (const name of ['search', 'photo', 'photo_by', 'photo_page']) {
  if (!columns.has(name)) db.execSync(`ALTER TABLE word_hooks ADD COLUMN ${name} TEXT`);
}

type Saved = {
  kind: 'feeling' | 'thing' | 'idea'; picture: string;
  search: string | null; photo: string | null; photo_by: string | null; photo_page: string | null;
};
type Photo = { url: string; by: string; page: string };
export type SavedPhoto = { uri: string; by: string; page: string };
export type HookName = 'scene' | 'photo' | 'hanja' | 'plain';
// hooks = the hints that fit, in the order to show them (empty = plain)
export type Picked = { hooks: HookName[]; picture: string; photo: SavedPhoto | null; hint: Hint };

function savedHook(w: Word): Saved | null {
  return db.getFirstSync<Saved>('SELECT * FROM word_hooks WHERE word_id = ? AND word = ? AND meaning = ?', [w.id, w.word, w.meaning]);
}

const folder = () => new Directory(Paths.document, 'word-hooks');
const photoFile = (name: string) => new File(folder(), name);
// Nothing left to ask for? (a thing also needs its photo looked for)
const complete = (s: Saved | null): s is Saved => !!s && (s.kind !== 'thing' || s.photo !== null);

// Asks the server about a word, once. Never throws: offline or over the daily limit = asked again another time.
const asking = new Map<string, Promise<void>>();
export function prepareHook(w: Word): Promise<void> {
  if (!supabase || complete(savedHook(w))) return Promise.resolve();
  const key = JSON.stringify([w.id, w.word, w.meaning]);
  const running = asking.get(key);
  if (running) return running;
  const job = ask(w).catch(() => {}).finally(() => { asking.delete(key); });
  asking.set(key, job);
  return job;
}

async function ask(w: Word) {
  // The line is here but its photo didn't work last time: only the photo is asked for (no AI)
  const search = savedHook(w)?.search || undefined;
  const { data, error } = await supabase!.functions.invoke('word-hook', {
    body: { word: w.word, meaning: w.meaning, example: w.sentenceKo, search },
  });
  if (error || !data) return;
  if (!search) {
    if (!['feeling', 'thing', 'idea'].includes(data.kind) || typeof data.picture !== 'string') return;
    db.runSync(
      `INSERT INTO word_hooks (word_id, word, meaning, kind, picture, made_at, search) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(word_id) DO UPDATE SET word = excluded.word, meaning = excluded.meaning, kind = excluded.kind,
         picture = excluded.picture, made_at = excluded.made_at, search = excluded.search,
         photo = NULL, photo_by = NULL, photo_page = NULL`,
      [w.id, w.word, w.meaning, data.kind, data.picture, Date.now(), data.search ?? ''],
    );
    tidy();
  }
  if (data.photo === 'none') savePhoto(w, '');
  else if (data.photo?.url) await download(w, data.photo as Photo);
}

const savePhoto = (w: Word, name: string, by = '', page = '') =>
  db.runSync('UPDATE word_hooks SET photo = ?, photo_by = ?, photo_page = ? WHERE word_id = ? AND word = ? AND meaning = ?',
    [name, by, page, w.id, w.word, w.meaning]);

async function download(w: Word, photo: Photo) {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const name = `${w.id}-${Date.now()}.jpg`;
  await File.downloadFileAsync(photo.url, photoFile(name), { idempotent: true });
  savePhoto(w, name, photo.by, photo.page);
}

// Deleted words' hints, and photos nothing uses any more
function tidy() {
  const mine = new Set(allWords().map((w) => w.id));
  for (const r of db.getAllSync<{ word_id: string }>('SELECT word_id FROM word_hooks')) {
    if (!mine.has(r.word_id)) db.runSync('DELETE FROM word_hooks WHERE word_id = ?', [r.word_id]);
  }
  const used = new Set(db.getAllSync<{ photo: string }>('SELECT photo FROM word_hooks WHERE photo IS NOT NULL').map((r) => r.photo));
  const dir = folder();
  if (!dir.exists || asking.size > 1) return; // another word's photo may be arriving
  for (const f of dir.list()) if (f instanceof File && !used.has(f.name)) f.delete();
}

// "Wrong photo": it's deleted and never looked for again (the line and See photos stay)
export function removePhoto(w: Word) {
  const name = savedHook(w)?.photo;
  savePhoto(w, '');
  try {
    if (name && photoFile(name).exists) photoFile(name).delete();
  } catch {} // tidy() gets it later
}

function savedPhoto(s: Saved): SavedPhoto | null {
  if (!s.photo) return null;
  const file = photoFile(s.photo);
  return file.exists ? { uri: file.uri, by: s.photo_by ?? '', page: s.photo_page ?? '' } : null;
}

// Is everything for this word's hint on the phone?
export function hookReady(w: Word): boolean {
  return complete(savedHook(w)) && hintsFor([w])[0].status !== 'unknown';
}

// Gets what's missing (the picture and the hanja). Resolves when both are done or failed.
export async function loadHook(w: Word): Promise<void> {
  await Promise.all([prepareHook(w), loadHints([w]).catch(() => false)]);
}

// The hint used the last time this word got the activity
function lastHook(wordId: string): string | null {
  const row = db.getFirstSync<{ result: string | null }>(
    `SELECT result FROM tricky_activities WHERE word_id = ? AND reason = 'meaning' ORDER BY finished_at DESC LIMIT 1`, [wordId],
  );
  try {
    return (JSON.parse(row?.result ?? 'null') as { hook?: string } | null)?.hook ?? null;
  } catch {
    return null;
  }
}

// The hints that fit, from what's on the phone now, starting after the one used last time.
// plain = you moved on before a hint was found
export function pickHook(w: Word, plain = false): Picked {
  const saved = savedHook(w);
  const hint = hintsFor([w])[0];
  const hooks: HookName[] = [];
  if (!plain) {
    if (saved?.kind === 'feeling' && saved.picture) hooks.push('scene');
    if (saved?.kind === 'thing' && saved.picture) hooks.push('photo');
    if (hint.related.some((r) => r.words.length > 0)) hooks.push('hanja');
  }
  const start = hooks.findIndex((h) => h === lastHook(w.id)) + 1; // not used before = 0
  return { hooks: [...hooks.slice(start), ...hooks.slice(0, start)], picture: saved?.picture ?? '', photo: saved ? savedPhoto(saved) : null, hint };
}

// Naver image search (opened in the browser; no picture is saved)
export const photoSearchUrl = (w: Word) => `https://search.naver.com/search.naver?where=image&query=${encodeURIComponent(w.word)}`;
