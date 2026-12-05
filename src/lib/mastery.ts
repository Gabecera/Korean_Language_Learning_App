import { isKept, type Word } from '../data/words';
import { clipsForWord, retireClip, saveNewClip, type Clip } from './clip-audio';
import { db } from './db';
import { getGroups } from './groups';
import { containsWord, entryExamples, examplesWith, searchWord, type EntryExample, type Sense } from './krdict';
import { applyRating, cardFor, logAnswer, stillLearning, type Choice } from './scheduler';
import { queueChange } from './sync';
import { noteAnswer } from './tricky';
import { VOICES } from './voices';

// Mastery test (docs/plans/mastery-test.md), Part 1: the audio-only layout.
// A clip is a short dictionary dialogue (or one example sentence) that uses the word and isn't the
// card's sentence, spoken by two Chirp voices (one female, one male). You write the gist, see the
// text + translation, and grade yourself. Clips: lib/clip-audio.ts. Checks: SQLite mastery_checks,
// backed up to Supabase user_mastery_checks (outbox kind 'mastery'), never deleted.

db.execSync(`
  CREATE TABLE IF NOT EXISTS mastery_checks (
    id TEXT PRIMARY KEY NOT NULL,
    word_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    layout TEXT NOT NULL,          -- audio | video
    clip_ref TEXT NOT NULL,
    gist TEXT NOT NULL DEFAULT '', -- what you wrote ('' = Didn't catch it)
    result TEXT NOT NULL           -- got | partly | missed
  );
  CREATE INDEX IF NOT EXISTS mastery_checks_word ON mastery_checks (word_id, at);
`);

export type MasteryResult = 'got' | 'partly' | 'missed';
export type MasteryCheck = { id: string; wordId: string; at: number; layout: 'audio' | 'video'; ref: string; gist: string; result: MasteryResult };

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- Picking the clip's text ----------

type Candidate = { lines: string[]; ref: string; dialogue: boolean };

// Compare sentences without spaces and punctuation
const norm = (s: string) => s.replace(/[\s.,?!~…"'“”‘’·]/g, '');
const isHaeyo = (s: string) => /요[.?!~…]*$/.test(s.trim());
const isSentence = (s: string) => /[.?!]$/.test(s.trim()) && s.trim().split(/\s+/).length >= 3;
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

// The dictionary meaning that best matches the word's English meaning (like the hanja hints)
function bestSense(senses: Sense[], w: Word): Sense | null {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]+/g) ?? []);
  const mine = words(w.meaning);
  let best: { score: number; s: Sense | null } = { score: -1, s: null };
  for (const s of senses) {
    if (s.word.replace(/\s/g, '') !== w.word.replace(/\s/g, '')) continue;
    const theirs = words(`${s.en} ${s.enDef}`);
    const score = [...mine].filter((x) => theirs.has(x)).length;
    if (score > best.score) best = { score, s };
  }
  return best.s;
}

// A dialogue's lines come one after another as 대화 examples. A long run is several dialogues
// of 2 lines each. Only dialogues where a line uses the word.
function dialoguesIn(examples: EntryExample[], target: string): string[][] {
  const runs: string[][] = [];
  let run: string[] = [];
  for (const e of [...examples, { type: '', text: '' }]) {
    if (e.type === '대화') run.push(e.text);
    else if (run.length) { runs.push(run); run = []; }
  }
  const out: string[][] = [];
  for (const r of runs) {
    if (r.length <= 4) out.push(r);
    else for (let i = 0; i + 1 < r.length; i += 2) out.push(r.slice(i, i + 2));
  }
  return out.filter((d) => d.length >= 2 && d.some((l) => containsWord(l, target)));
}

// Finds a dialogue (or sentence) for the word that isn't on its card and hasn't been used.
// 해요체 dialogues first, then other dialogues, then 해요체 sentences, then other sentences.
// Returns null if the dictionary has nothing new; throws if the dictionary can't be reached.
export async function findClipText(w: Word): Promise<Candidate | null> {
  const target = w.word.replace(/^-|-$/g, '').trim();
  const used = new Set([norm(w.sentenceKo), ...clipsForWord(w.id).flatMap((c) => c.lines.map(norm))]);
  const fresh = (lines: string[]) => lines.every((l) => !used.has(norm(l)));
  const found: Candidate[] = [];
  const add = (c: Candidate) => {
    if (fresh(c.lines) && !found.some((f) => f.lines.join('\n') === c.lines.join('\n'))) found.push(c);
  };
  const haveHaeyoDialogue = () => found.some((c) => c.dialogue && c.lines.every(isHaeyo));

  // 1. The word's own meaning in the dictionary
  const sense = bestSense(await searchWord(target).catch((e) => {
    if (e instanceof Error && e.message.startsWith('Dictionary error')) return []; // not a headword (a phrase)
    throw e;
  }), w);
  if (sense) {
    const entry = await entryExamples(sense.code);
    const meaning = entry.find((s) => sense.order && s.order === sense.order) ?? entry.find((s) => s.en === sense.en) ?? entry[0];
    for (const d of dialoguesIn(meaning?.examples ?? [], target)) add({ lines: d, ref: `krdict:${sense.code}`, dialogue: true });
    for (const e of meaning?.examples ?? []) {
      if (e.type === '문장' && isSentence(e.text) && containsWord(e.text, target)) add({ lines: [e.text], ref: `krdict:${sense.code}`, dialogue: false });
    }
  }

  // 2. Dialogues in other entries that use the word (looked up where they come from)
  if (!haveHaeyoDialogue()) {
    const q = target.endsWith('다') && target.length >= 3 ? target.slice(0, -1) : target;
    const hits = (await examplesWith(q)).filter((h) => containsWord(h.text, target) && fresh([h.text]));
    for (const h of hits) if (isSentence(h.text)) add({ lines: [h.text], ref: `krdict:${h.code}`, dialogue: false });
    const codes = [...new Set(hits.map((h) => h.code))].filter((code) => code !== sense?.code).slice(0, 4);
    const entries = await Promise.allSettled(codes.map((code) => entryExamples(code)));
    entries.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      for (const m of r.value) for (const d of dialoguesIn(m.examples, target)) add({ lines: d, ref: `krdict:${codes[i]}`, dialogue: true });
    });
  }

  if (!found.length) return null;
  const rank = (c: Candidate) => (c.dialogue ? 0 : 2) + (c.lines.every(isHaeyo) ? 0 : 1);
  return [...found].sort((a, b) => rank(a) - rank(b))[0]; // stable: the dictionary's order within a rank
}

// One female and one male voice (in random order) for a dialogue; one voice for a sentence
function pickVoices(dialogue: boolean): string[] {
  const f = pick(VOICES.filter((v) => v.gender === 'F')).name;
  const m = pick(VOICES.filter((v) => v.gender === 'M')).name;
  if (!dialogue) return [pick([f, m])];
  return Math.random() < 0.5 ? [f, m] : [m, f];
}

// The clip to use for a word now: one being made or ready, not used or skipped
export function currentClip(wordId: string): Clip | null {
  return clipsForWord(wordId).find((c) => c.status === 'waiting' || c.status === 'ready') ?? null;
}

// Asks Supabase for a new clip for the word. null = the dictionary has nothing new for it.
// Needs internet (throws if the dictionary can't be reached). Supabase makes it in a minute or two.
export async function requestClip(w: Word): Promise<Clip | null> {
  const text = await findClipText(w);
  if (!text) return null;
  const id = newId('mc');
  saveNewClip({ id, wordId: w.id, lines: text.lines, voices: pickVoices(text.dialogue), ref: text.ref });
  queueChange('clip', id, 'upsert');
  return currentClip(w.id);
}

// "Skip this clip": no penalty; the next clip will be a different one
export function skipClip(clip: Clip) {
  retireClip(clip.id, 'skipped');
}

// ---------- Checks ----------

// Got it = Okay, Partly = Hard, Missed = Repeat, for FSRS and the tricky history (a miss makes it
// tricky again, source 'mastery'). FSRS only changes for Keep words you've already learned
// (graduated); for others the answer is only logged. review_log mode 'mastery' (not counted in
// Today's review numbers). fromCard: started from a flashcard in a session, whose own rating
// will update the schedule, so only the check itself is saved (no FSRS, no tricky change).
const CHOICE: Record<MasteryResult, Choice> = { got: 'okay', partly: 'hard', missed: 'repeat' };

export function recordCheck(wordId: string, clip: Clip, gist: string, result: MasteryResult, fromCard = false) {
  if (!fromCard) applyResult(wordId, CHOICE[result]);
  const id = newId('mk');
  db.runSync(
    'INSERT INTO mastery_checks (id, word_id, at, layout, clip_ref, gist, result) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, wordId, Date.now(), 'audio', clip.ref, gist.trim(), result],
  );
  retireClip(clip.id, 'used');
  queueChange('mastery', id, 'upsert');
}

function applyResult(wordId: string, choice: Choice) {
  const word = getGroups().flatMap((g) => g.words).find((w) => w.id === wordId);
  const { card, isNew } = cardFor(wordId);
  if (word && isKept(word) && !isNew && !stillLearning(card)) {
    applyRating(wordId, card, false, choice, null, null, 'mastery');
  } else {
    logAnswer(wordId, choice, null, null, 'mastery');
  }
  noteAnswer(wordId, choice, 'mastery');
}

// Past checks of a word, newest first
export function pastChecks(wordId: string): MasteryCheck[] {
  return db
    .getAllSync<{ id: string; word_id: string; at: number; layout: 'audio' | 'video'; clip_ref: string; gist: string; result: MasteryResult }>(
      'SELECT * FROM mastery_checks WHERE word_id = ? ORDER BY at DESC',
      [wordId],
    )
    .map((r) => ({ id: r.id, wordId: r.word_id, at: r.at, layout: r.layout, ref: r.clip_ref, gist: r.gist, result: r.result }));
}

// Words whose latest real-speech check was Got it ("Mastered ✓")
export function masteredWords(): Set<string> {
  return new Set(
    db.getAllSync<{ word_id: string }>(
      `SELECT word_id FROM mastery_checks m WHERE result = 'got'
         AND at = (SELECT MAX(at) FROM mastery_checks WHERE word_id = m.word_id)`,
    ).map((r) => r.word_id),
  );
}

// Highlight: the part of a line that is the word (or its stem, for verbs: 촉구하다 → 촉구하)
export function splitOnWord(line: string, word: string): { text: string; hit: boolean }[] {
  const w = word.replace(/^-|-$/g, '').trim();
  const tries = [w];
  if (w.endsWith('다') && w.length >= 2) tries.push(w.slice(0, -1));
  if (w.endsWith('다') && w.length >= 3) tries.push(w.slice(0, -2));
  const t = tries.find((x) => x && line.includes(x));
  if (!t) return [{ text: line, hit: false }];
  const i = line.indexOf(t);
  return [
    { text: line.slice(0, i), hit: false },
    { text: line.slice(i, i + t.length), hit: true },
    { text: line.slice(i + t.length), hit: false },
  ].filter((p) => p.text);
}
