import { AppState } from 'react-native';

import { isKept, type Word } from '../data/words';
import { clipFiles, clipsForWord, retireClip, saveNewClip, type Clip } from './clip-audio';
import { getCourseSettings } from './course-settings';
import { withoutStopped } from './course-state';
import { db, loadSavedCards } from './db';
import { trickyInExam } from './exams';
import { allWords, getGroups } from './groups';
import { containsWord, entryExamples, examplesWith, searchWord, type EntryExample, type Sense } from './krdict';
import { prepExams } from './prep';
import { applyRating, cardFor, logAnswer, startOfToday, stillLearning, type Choice } from './scheduler';
import { getMasteryPerDay } from './settings';
import { queueChange } from './sync';
import { allTricky, noteAnswer } from './tricky';
import { VOICES } from './voices';
import { isDev } from './dev';
import { newId } from './new-id';
import { studyDay } from './day';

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
  -- (queued column added below)
  -- Words left out of the queue until a time: Not now (tomorrow), or no new clip left (30 days). Phone only.
  CREATE TABLE IF NOT EXISTS mastery_later (
    word_id TEXT PRIMARY KEY NOT NULL,
    until INTEGER NOT NULL
  );
`);
// queued = 1: a check from the daily queue (only those count toward Checks a day; 🎧 ones are extra).
// Phone only: not sent to Supabase.
if (!db.getAllSync<{ name: string }>('PRAGMA table_info(mastery_checks)').some((c) => c.name === 'queued')) {
  db.execSync('ALTER TABLE mastery_checks ADD COLUMN queued INTEGER NOT NULL DEFAULT 0');
}

export type MasteryResult = 'got' | 'partly' | 'missed';
export type MasteryCheck = { id: string; wordId: string; at: number; layout: 'audio' | 'video'; ref: string; gist: string; result: MasteryResult };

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
    if (e instanceof Error && (e.message.startsWith('Dictionary error') || e.message.startsWith('사전 오류'))) return []; // not a headword (a phrase)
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

// queued: the check came from the daily queue (counts toward Checks a day)
export function recordCheck(wordId: string, clip: Clip, gist: string, result: MasteryResult, fromCard = false, queued = false) {
  if (!fromCard) applyResult(wordId, CHOICE[result]);
  const id = newId('mk');
  db.runSync(
    'INSERT INTO mastery_checks (id, word_id, at, layout, clip_ref, gist, result, queued) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, wordId, Date.now(), 'audio', clip.ref, gist.trim(), result, queued ? 1 : 0],
  );
  retireClip(clip.id, 'used');
  queueChange('mastery', id, 'upsert');
}

function applyResult(wordId: string, choice: Choice) {
  const word = allWords().find((w) => w.id === wordId);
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

// ---------- The queue (Part 3) ----------
// Which words are due for a real-speech check, worked out fresh each time (nothing to keep in
// sync), most important first:
// 1. solid    once-tricky words that reached solid and haven't passed a check since their last miss
// 2. partly   the latest check was Partly, 14+ days ago
// 3. prep     ever-tricky words of an exam in its prep window, without a pass since their last miss
//             (course setting masteryPrep, off by default)
// 4. learned  Keep words with a 21+ day gap whose last 3 answers were right, never checked
//             (course setting masteryLearned, on by default)
// Already-know words never come up; words in mastery_later wait until their time.
// At most getMasteryPerDay() a day from the queue (checks you start with 🎧 are extra and don't count).

export type DueReason = 'solid' | 'partly' | 'prep' | 'learned' | 'test';
export type DueCheck = { word: Word; reason: DueReason };

const DAY = 86_400_000;
const PARTLY_AGAIN_DAYS = 14;
const LEARNED_GAP_DAYS = 21;
const NO_CLIP_WAIT_DAYS = 30;

export function masteryDue(now = Date.now()): DueCheck[] {
  const groupOf = new Map<string, string>();
  const byId = new Map<string, Word>();
  const awake = new Set(withoutStopped(allWords()).map((w) => w.id)); // none from a paused course
  for (const g of getGroups()) for (const w of g.words) {
    if (!awake.has(w.id) || w.track === 'known' || w.homeGroupId) continue; // a linked copy: the word counts at home
    byId.set(w.id, w);
    groupOf.set(w.id, g.id);
  }
  const later = new Map(db.getAllSync<{ word_id: string; until: number }>('SELECT word_id, until FROM mastery_later').map((r) => [r.word_id, r.until] as const));
  const latest = new Map<string, { result: MasteryResult; at: number }>();
  const lastPass = new Map<string, number>();
  for (const r of db.getAllSync<{ word_id: string; result: MasteryResult; at: number }>('SELECT word_id, result, at FROM mastery_checks ORDER BY at')) {
    latest.set(r.word_id, r);
    if (r.result === 'got') lastPass.set(r.word_id, r.at);
  }
  const tricky = allTricky();
  const passedSinceMiss = (id: string) => (lastPass.get(id) ?? 0) > (tricky.get(id)?.last_missed_at ?? Infinity);

  const out: DueCheck[] = [];
  const seen = new Set<string>();
  const add = (id: string, reason: DueReason) => {
    const w = byId.get(id);
    if (!w || seen.has(id) || (later.get(id) ?? 0) > now) return;
    seen.add(id);
    out.push({ word: w, reason });
  };

  // 0. Development only: words queued by hand to try the queue (Settings → Developer tools), until checked
  if (isDev()) {
    for (const t of testQueue()) if ((latest.get(t.id)?.at ?? 0) < t.at) add(t.id, 'test');
  }

  // 1. Solid once-tricky words (longest solid first)
  [...tricky.values()]
    .filter((r) => r.status === 'solid' && !passedSinceMiss(r.word_id))
    .sort((a, b) => (a.last_seen_at ?? 0) - (b.last_seen_at ?? 0))
    .forEach((r) => add(r.word_id, 'solid'));

  // 2. Partly, two weeks on
  [...latest.entries()]
    .filter(([, c]) => c.result === 'partly' && c.at <= now - PARTLY_AGAIN_DAYS * DAY)
    .sort((a, b) => a[1].at - b[1].at)
    .forEach(([id]) => add(id, 'partly'));

  // 3. Exam prep (courses that turned it on)
  for (const e of prepExams()) {
    if (!getCourseSettings(e.groupId).masteryPrep) continue;
    for (const id of trickyInExam(e).ever) if (!passedSinceMiss(id)) add(id, 'prep');
  }

  // 4. Words that look learned (never checked)
  const lastThree = new Map(
    db.getAllSync<{ word_id: string; worst: number; n: number }>(
      `SELECT word_id, MIN(rating) AS worst, COUNT(*) AS n FROM (
         SELECT word_id, rating, ROW_NUMBER() OVER (PARTITION BY word_id ORDER BY reviewed_at DESC) AS rn
         FROM review_log WHERE mode IN ('review', 'prep', 'mastery')
       ) WHERE rn <= 3 GROUP BY word_id`,
    ).map((r) => [r.word_id, r] as const),
  );
  const learned: { id: string; gap: number }[] = [];
  for (const [id, saved] of loadSavedCards()) {
    const w = byId.get(id);
    if (!w || !isKept(w) || latest.has(id) || !getCourseSettings(groupOf.get(id)!).masteryLearned) continue;
    const t = lastThree.get(id);
    if (!t || t.n < 3 || t.worst < 3) continue; // 3 = Okay
    let gap = 0;
    try {
      const c = JSON.parse(saved.fsrs);
      gap = c.last_review ? Date.parse(c.due) - Date.parse(c.last_review) : 0;
    } catch {}
    if (gap >= LEARNED_GAP_DAYS * DAY) learned.push({ id, gap });
  }
  learned.sort((a, b) => b.gap - a.gap).forEach((x) => add(x.id, 'learned'));

  return out;
}

// ---------- Development only: try the queue without waiting weeks ----------
const TEST_KEY = 'mastery.testQueue';
function testQueue(): { id: string; at: number }[] {
  try { return JSON.parse(localStorage.getItem(TEST_KEY) ?? '[]'); } catch { return []; }
}
// Puts n words you've studied (Keep, not checked yet) at the front of the queue
export function queueTestWords(n = 3): number {
  const checked = new Set(db.getAllSync<{ word_id: string }>('SELECT DISTINCT word_id FROM mastery_checks').map((r) => r.word_id));
  const studied = new Set(loadSavedCards().keys());
  const picks = allWords()
    .filter((w) => studied.has(w.id) && isKept(w) && !checked.has(w.id))
    .sort(() => Math.random() - 0.5)
    .slice(0, n);
  const now = Date.now();
  localStorage.setItem(TEST_KEY, JSON.stringify([...testQueue(), ...picks.map((w) => ({ id: w.id, at: now }))]));
  for (const w of picks) db.runSync('DELETE FROM mastery_later WHERE word_id = ?', [w.id]);
  return picks.length;
}
export function clearTestWords() {
  localStorage.removeItem(TEST_KEY);
}

// Checks from the queue done today (🎧 ones don't count)
export function checksToday(): number {
  return db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM mastery_checks WHERE at >= ? AND queued = 1', [startOfToday()])?.n ?? 0;
}

// Today's checks: the first due words, up to what's left of the daily cap
export function masteryToday(): DueCheck[] {
  const room = getMasteryPerDay() - checksToday();
  return room > 0 ? masteryDue().slice(0, room) : [];
}

// Of today's checks, those whose clip is on the phone (ready to take, offline too)
export function masteryReady(): DueCheck[] {
  return masteryToday().filter((d) => {
    const c = currentClip(d.word.id);
    return !!c && !!clipFiles(c);
  });
}

// Where a word's clip is (for the testing line in Settings)
export function clipState(wordId: string): 'none' | 'making' | 'downloading' | 'ready' {
  const c = currentClip(wordId);
  if (!c) return 'none';
  if (c.status === 'waiting') return 'making';
  return clipFiles(c) ? 'ready' : 'downloading';
}

// The step offered after Today's review and on Home: today's checks whose clips are on the phone.
// null when there are none, or you tapped "Not today" today.
const NOT_TODAY_KEY = 'mastery.notToday';
const MINUTES_PER_CHECK = 1.5;
export function masteryOffer(): { ids: string[]; minutes: number } | null {
  if (Number(localStorage.getItem(NOT_TODAY_KEY) ?? 0) === studyDay()) return null;
  const ids = masteryReady().map((d) => d.word.id);
  return ids.length ? { ids, minutes: Math.max(1, Math.round(ids.length * MINUTES_PER_CHECK)) } : null;
}
export function skipMasteryToday() {
  localStorage.setItem(NOT_TODAY_KEY, String(studyDay()));
}

// "Not now": the word waits until tomorrow; nothing else changes
export function checkLater(wordId: string, until = startOfToday() + DAY) {
  db.runSync(
    'INSERT INTO mastery_later (word_id, until) VALUES (?, ?) ON CONFLICT(word_id) DO UPDATE SET until = excluded.until',
    [wordId, until],
  );
}

// Asks Supabase for clips for today's checks ahead of time, so they're on the phone (and work
// offline) when the step comes up. Needs internet; stops at the first network failure.
// A word with no new clip left waits 30 days, and the next due word takes its place.
let preparing = false;
export async function prepareMasteryClips() {
  if (preparing) return;
  preparing = true;
  try {
    const room = getMasteryPerDay() - checksToday();
    let have = 0;
    for (const d of masteryDue()) {
      if (have >= room) break;
      if (currentClip(d.word.id)) { have++; continue; }
      let made: Clip | null;
      try {
        made = await requestClip(d.word);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // The dictionary answered with an error for this word: try it again tomorrow, go on
        if (msg.startsWith('Dictionary error')) {
          if (__DEV__) console.log(`[mastery] no clip for ${d.word.word}: ${msg}`);
          checkLater(d.word.id);
          continue;
        }
        throw e; // offline or the dictionary isn't answering: stop for now
      }
      if (made) have++;
      else {
        if (__DEV__) console.log(`[mastery] no new dialogue or sentence for ${d.word.word}; trying again in 30 days`);
        checkLater(d.word.id, Date.now() + NO_CLIP_WAIT_DAYS * DAY);
      }
    }
  } catch (e) {
    if (__DEV__) console.log('[mastery] making clips ahead stopped (offline?)', e instanceof Error ? e.message : e);
  } finally {
    preparing = false;
  }
}

// At launch (after things settle) and whenever the app comes back
let started = false;
export function startMasteryPrep() {
  if (started) return;
  started = true;
  setTimeout(() => void prepareMasteryClips(), 8000);
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void prepareMasteryClips();
  });
}
