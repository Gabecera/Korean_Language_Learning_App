import type { Word } from '../data/words';
import { db } from './db';
import { hintsFor, loadHints, type Hint } from './hanja';
import { supabase } from './supabase';

// The right hint for "The meaning won't stick" (docs/plans/tricky-word-hooks.md Part 1). The first that fits wins:
//   scene   the word is a feeling          a short everyday scene to imagine
//   photo   a photo can show it            one line on what to picture + See photos
//   hanja   it shares a hanja with another word of yours   the word parts
// None of them = 'plain', the usual screen. Feeling / thing and the line to picture come from the word-hook Edge
// Function (Claude Haiku 5.5), asked once per word and kept on the phone. Hanja only ever comes from hanja.ts.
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

type Saved = { kind: 'feeling' | 'thing' | 'idea'; picture: string };
export type HookName = 'scene' | 'photo' | 'hanja' | 'plain';
// hooks = the hints that fit, in the order to show them (empty = plain)
export type Picked = { hooks: HookName[]; picture: string; hint: Hint };

function savedHook(w: Word): Saved | null {
  return db.getFirstSync<Saved>('SELECT kind, picture FROM word_hooks WHERE word_id = ? AND word = ? AND meaning = ?', [w.id, w.word, w.meaning]);
}

// Asks the server about a word, once. Never throws: offline or over the daily limit = asked again another time.
const asking = new Map<string, Promise<void>>();
export function prepareHook(w: Word): Promise<void> {
  if (!supabase || savedHook(w)) return Promise.resolve();
  const key = JSON.stringify([w.id, w.word, w.meaning]);
  const running = asking.get(key);
  if (running) return running;
  const job = ask(w).catch(() => {}).finally(() => { asking.delete(key); });
  asking.set(key, job);
  return job;
}

async function ask(w: Word) {
  const { data, error } = await supabase!.functions.invoke('word-hook', { body: { word: w.word, meaning: w.meaning, example: w.sentenceKo } });
  if (error || !['feeling', 'thing', 'idea'].includes(data?.kind) || typeof data.picture !== 'string') return;
  db.runSync(
    `INSERT INTO word_hooks (word_id, word, meaning, kind, picture, made_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(word_id) DO UPDATE SET word = excluded.word, meaning = excluded.meaning, kind = excluded.kind,
       picture = excluded.picture, made_at = excluded.made_at`,
    [w.id, w.word, w.meaning, data.kind, data.picture, Date.now()],
  );
}

// Is everything for this word's hint on the phone?
export function hookReady(w: Word): boolean {
  return !!savedHook(w) && hintsFor([w])[0].status !== 'unknown';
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
  return { hooks: [...hooks.slice(start), ...hooks.slice(0, start)], picture: saved?.picture ?? '', hint };
}

// Naver image search (opened in the browser; no picture is saved)
export const photoSearchUrl = (w: Word) => `https://search.naver.com/search.naver?where=image&query=${encodeURIComponent(w.word)}`;
