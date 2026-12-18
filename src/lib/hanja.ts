import { AppState } from 'react-native';

import type { Word } from '../data/words';
import { db, wordsInOpenHomework } from './db';
import { allWords } from './groups';
import { tonight, unitWords } from './homework';
import { searchWord, type Sense } from './krdict';

// Hanja hints for tricky words: the word's hanja from the dictionary (krdict "origin", e.g.
// 학교 → 學校), each character's reading and English meaning (src/data/hanja.json, built from
// Unicode's Unihan list by scripts/build-hanja.mjs), and other words of yours that share a character.
//
// The dictionary needs internet, so each word's hanja is looked up once and kept in SQLite
// word_hanja (phone only). It's looked up in the background at launch and when the app comes
// back, so hints work offline later. origin '' = checked, no hanja (native word).

db.execSync(`
  CREATE TABLE IF NOT EXISTS word_hanja (
    word_id TEXT PRIMARY KEY NOT NULL,
    word TEXT NOT NULL,        -- the word it was looked up for (an edited word is looked up again)
    origin TEXT NOT NULL,
    checked_at INTEGER NOT NULL
  );
`);
// How the dictionary says the word is pronounced (협력 → 혐녁), saved by the same lookup. null = looked up before
// this was saved (asked again when it's needed), '' = the dictionary doesn't say.
if (!db.getAllSync<{ name: string }>('PRAGMA table_info(word_hanja)').some((c) => c.name === 'pron')) {
  db.execSync('ALTER TABLE word_hanja ADD COLUMN pron TEXT');
}

// Character readings and meanings (350 KB): loaded the first time a hint is shown, not at launch
let table: Record<string, [string, string]> | null = null;
function hanjaTable() {
  table ??= require('../data/hanja.json') as Record<string, [string, string]>;
  return table;
}
// CJK ideographs (plain ranges: works in every JavaScript engine)
const isHanja = (ch: string) => /[\u3400-\u9FFF\uF900-\uFAFF]/.test(ch) || (ch.codePointAt(0) ?? 0) >= 0x20000;

export type HanjaChar = { ch: string; reading: string; meaning: string };

export type Hint = {
  status: 'hanja' | 'loanword' | 'native' | 'unknown'; // unknown = not looked up yet
  origin: string;                                        // e.g. 學校, 工夫하다, computer
  chars: HanjaChar[];
  related: { ch: string; words: Word[] }[];              // your other words with the same character
};

// Saved origin for a word, or null if it hasn't been looked up (or the word was edited since)
function savedOrigin(w: Word): string | null {
  const row = db.getFirstSync<{ word: string; origin: string }>('SELECT word, origin FROM word_hanja WHERE word_id = ?', [w.id]);
  return row && row.word === w.word ? row.origin : null;
}

function save(w: Word, origin: string, pron: string) {
  db.runSync(
    `INSERT INTO word_hanja (word_id, word, origin, checked_at, pron) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(word_id) DO UPDATE SET word = excluded.word, origin = excluded.origin, checked_at = excluded.checked_at, pron = excluded.pron`,
    [w.id, w.word, origin, Date.now(), pron],
  );
}

// A word can have several dictionary entries (사과 = 沙果 apple, 謝過 apology):
// pick the one whose English matches the word's meaning best
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]+/g) ?? []);
function pickOrigin(senses: Sense[], w: Word): string {
  const mine = words(w.meaning);
  let best = { score: -1, origin: '' };
  for (const s of senses) {
    if (s.word.replace(/\s/g, '') !== w.word.replace(/\s/g, '') || !s.origin) continue;
    const theirs = words(`${s.en} ${s.enDef}`);
    const score = [...mine].filter((x) => theirs.has(x)).length;
    if (score > best.score) best = { score, origin: s.origin };
  }
  // "沙果/砂果": two ways to write it; show the first
  return best.origin.split('/')[0].trim();
}

// The pronunciation of the entry that matches the word's meaning best. Length marks are left out (사ː과 = 사과) and two
// ways to say it are both kept (효ː과/효ː꽈 → 효과/효꽈). Entries that match equally well but sound different = ''.
// Only ever the dictionary's own answer: never worked out from the spelling.
export function pickPron(senses: Sense[], w: Pick<Word, 'word' | 'meaning'>): string {
  const mine = words(w.meaning);
  let best = -1;
  let prons = new Set<string>();
  for (const s of senses) {
    if (s.word.replace(/\s/g, '') !== w.word.replace(/\s/g, '')) continue;
    const theirs = words(`${s.en} ${s.enDef}`);
    const score = [...mine].filter((x) => theirs.has(x)).length;
    if (score < best) continue;
    if (score > best) { best = score; prons = new Set(); }
    prons.add([...new Set((s.pron ?? '').replace(/[ː:]/g, '').split('/').map((p) => p.trim()).filter(Boolean))].join('/'));
  }
  return prons.size === 1 ? [...prons][0] : '';
}

// Looks up one word in the dictionary and saves its hanja and pronunciation. Throws if offline.
async function lookUp(w: Word): Promise<string> {
  const senses = await searchWord(w.word);
  const origin = pickOrigin(senses, w);
  save(w, origin, pickPron(senses, w));
  return origin;
}

function savedPron(w: Word): string | null {
  const row = db.getFirstSync<{ word: string; pron: string | null }>('SELECT word, pron FROM word_hanja WHERE word_id = ?', [w.id]);
  return row && row.word === w.word ? row.pron : null;
}

// Gets a word's pronunciation if it isn't on the phone yet. Never throws (offline = another time).
export async function loadPron(w: Word): Promise<void> {
  if (savedPron(w) !== null) return;
  await lookUp(w).catch(() => {});
}

// How it really sounds (혐녁), from what's on the phone; null = as it's spelled, or not known
export function soundsLike(w: Word): string | null {
  const pron = savedPron(w);
  return pron && pron.split('/').some((p) => p.replace(/\s/g, '') !== w.word.replace(/\s/g, '')) ? pron : null;
}

// Hints for words, from what's saved on the phone (no internet needed)
export function hintsFor(ws: Word[]): Hint[] {
  // Read once for all the words: every saved origin, and your words by id
  const saved = db.getAllSync<{ word_id: string; word: string; origin: string }>('SELECT word_id, word, origin FROM word_hanja');
  const byId = new Map(allWords().map((x) => [x.id, x] as const));
  const originOf = new Map(saved.map((r) => [r.word_id, r] as const));
  const withHanja = saved.filter((r) => r.origin);

  return ws.map((w) => {
    const row = originOf.get(w.id);
    if (!row || row.word !== w.word) return { status: 'unknown', origin: '', chars: [], related: [] };
    const origin = row.origin;
    const hanja = [...origin].filter(isHanja);
    if (!hanja.length) return { status: origin ? 'loanword' : 'native', origin, chars: [], related: [] };
    const HANJA = hanjaTable();
    const chars = [...new Set(hanja)].map((ch) => ({ ch, reading: HANJA[ch]?.[0] ?? '', meaning: HANJA[ch]?.[1] ?? '' }));
    // Your other words that use the same characters
    const related = chars.map(({ ch }) => ({
      ch,
      words: withHanja
        .filter((o) => o.word_id !== w.id && o.origin.includes(ch))
        .map((o) => byId.get(o.word_id))
        .filter((x): x is Word => !!x && x.word !== w.word)
        .slice(0, 6),
    }));
    return { status: 'hanja', origin, chars, related };
  });
}

// A character's first one or two meanings, for a quick look: "power, capability, influence; Kangxi radical 19"
// → "power, capability". Commas inside brackets don't split; radical and trigram notes are left out.
export function shortMeaning(meaning: string): string {
  return meaning
    .split(/[;,](?![^(]*\))/)
    .map((m) => m.trim())
    .filter((m) => m && !/\bradical\b|\btrigram\b|\bhexagram\b/i.test(m))
    .slice(0, 2)
    .join(', ');
}

// The hints screen is waiting: background lookups pause so its words go first
let urgent = 0;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Looks up these words now, all at once (for the hints screen). Returns false if any failed
// (offline, or the dictionary didn't answer within 8 s).
export async function loadHints(ws: Word[]): Promise<boolean> {
  const todo = ws.filter((w) => savedOrigin(w) === null);
  if (!todo.length) return true;
  urgent++;
  try {
    const results = await Promise.allSettled(todo.map(lookUp));
    return results.every((r) => r.status === 'fulfilled');
  } finally {
    urgent--;
  }
}

// ---------- Background lookups ----------

// Words likely to need a hint soon: tonight's homework (and any unfinished homework), words due
// in the next 3 days, words you pressed Repeat/Hard on this week, and words added this week.
// Only these are looked up in the background, so a big collection doesn't flood the dictionary;
// any other word is looked up when you open its hint.
const DAY_MS = 24 * 60 * 60 * 1000;
function wantedSoon(): Set<string> {
  const now = Date.now();
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
  const out = new Set<string>([
    ...wordsInOpenHomework(),
    ...ids(db.getAllSync<{ id: string }>('SELECT word_id AS id FROM cards WHERE due <= ?', [now + 3 * DAY_MS])),
    ...ids(db.getAllSync<{ id: string }>('SELECT DISTINCT word_id AS id FROM review_log WHERE rating <= 2 AND reviewed_at >= ?', [now - 7 * DAY_MS])),
    ...ids(db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE created_at >= ?', [now - 7 * DAY_MS])),
  ]);
  const next = tonight();
  if (next) for (const w of unitWords(next.groupId, next.unitId)) out.add(w.id);
  return out;
}

// Looks up those words if they haven't been yet (newest first), one about every second, so hints
// work offline later. Runs at launch, when the app comes back, and when Home appears.
// A word that fails is skipped; after 3 failures in a row it stops (most likely offline).
// If the dictionary stops answering (down, or limiting us), wait this long before trying again
const COOL_DOWN_MS = 10 * 60_000;
let resumeAt = 0;
let running = false;
export async function prefetchHanja() {
  if (running || Date.now() < resumeAt) return;
  running = true;
  try {
    const added = new Map(
      db.getAllSync<{ id: string; created_at: number }>('SELECT id, created_at FROM user_words').map((r) => [r.id, r.created_at] as const),
    );
    const wanted = wantedSoon();
    const todo = allWords()
      .filter((w) => wanted.has(w.id) && savedOrigin(w) === null)
      .sort((a, b) => (added.get(b.id) ?? 0) - (added.get(a.id) ?? 0));
    let done = 0;
    let failsInARow = 0;
    for (const w of todo) {
      while (urgent > 0) await pause(300); // the hints screen goes first
      if (savedOrigin(w) !== null) continue; // the hints screen just did it
      if (done + failsInARow > 0) await pause(1000); // gentle on the dictionary
      try {
        await lookUp(w);
        done++;
        failsInARow = 0;
      } catch {
        if (++failsInARow >= 3) {
          resumeAt = Date.now() + COOL_DOWN_MS;
          break;
        }
      }
    }
    if (__DEV__ && todo.length) console.log(`[hanja] looked up ${done} of ${todo.length}${done < todo.length ? ' (the dictionary isn’t answering; trying again in 10 min)' : ''}`);
  } finally {
    running = false;
  }
}

let started = false;
export function startHanjaPrefetch() {
  if (started) return;
  started = true;
  setTimeout(() => void prefetchHanja(), 3000); // after launch settles
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void prefetchHanja();
  });
}
