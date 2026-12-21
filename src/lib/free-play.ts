import type { Card } from 'ts-fsrs';
import { isKept, type Word } from '../data/words';
import { aheadFrom, isAheadDay } from './ahead-sets';
import { pausedByHand, getCourseSettings } from './course-settings';
import { isPaused } from './course-pause';
import { isActive, tonightWords } from './course-state';
import { studyDay, studyDayEnd, studyDayStart } from './day';
import { db, loadSavedCards, saveCard } from './db';
import { allWords, getGroups } from './groups';
import { answer, finishedHomework, getSession, markHomeworkDone, openSession, saveSession, startSession, unitWords } from './homework';
import { usesWord } from './korean-match';
import { wrongChoices } from './mock-test';
import { applyRating, cardFor, logAnswer, recallChance, savedStillLearning, stillLearning, type Choice } from './scheduler';
import { addSetAhead } from './textbook';
import { t, weekday } from './i18n';
import { noteAnswer } from './tricky';
import { getSet, listSets, listUnits, listUserGroups } from './user-words';

// Free play (docs/plans/free-play.md, Part 1): studying in your free time with one tap and no choices. Rounds of 10;
// each turn serves the first of these that has something:
//   ahead   Study ahead: unstudied words of your next homework sets (a textbook course's next set is added early,
//           dated on its own class day: textbook.ts addSetAhead), through that set's own homework session, so the
//           progress is the set's and a set finished early is done when its night comes
//   speech  Real speech: a studied Keep word heard inside its example sentence (a new voice each time), pick the meaning
//   mixup   Mixed-up pairs: tricky_words.confused_with, side by side + 5 rounds (the third-miss MixupStep)
//   easy    Easy wins: words you're very likely to remember, pick the meaning; only when the three above are empty
// Part 2 (Dec 21): the card type changes every 3–4 cards (blocks: listen → type → pair, `nextBlock`); after the 2nd
// miss in the last 5 cards the next card is an easy win (aims at about 80–85% right); each round ends with a short
// finish moment (`finishRound`: "Round 3 done · 10 words · 3 min" + one payoff line, a drop for the plant / a hit
// for the warrior). Never a streak, a notification or a count of what's left.
// Answers are real study, logged mode 'free': they change FSRS like Cram, never count against the daily limits
// (countToday counts 'review' only) and never put a card into tonight's blocks: words due tonight are left to
// tonight's plan, and an answer that would bring a card back tonight is moved to the start of tomorrow.

export const ROUND = 10;
const EASY_RECALL = 0.9;

export type FreeItem =
  | { kind: 'ahead'; word: Word; groupId: string; setId: string; sessionId: string }
  | { kind: 'speech'; word: Word; choices: string[] }
  | { kind: 'type'; word: Word }
  | { kind: 'mixup'; word: Word; other: Word }
  | { kind: 'easy'; word: Word; choices: string[] };

// The card types, in turn: listen (Study ahead, Real speech, else Easy wins), type (hear a word, write it),
// pair (Mixed-up pairs). A type with nothing to serve is skipped.
export type FreeBlock = 'listen' | 'type' | 'pair';
const BLOCKS: FreeBlock[] = ['listen', 'type', 'pair'];
const blockLength = () => (Math.random() < 0.5 ? 3 : 4);

// ---------- The round (closing mid-round keeps it; a new study day starts a new one) ----------

const ROUND_KEY = 'freePlay.round';
export type Round = {
  day: number; done: number; right: number;
  recent: boolean[];                       // the last 5 cards, right or not (the easy-win rule)
  block: { kind: FreeBlock; left: number } | null; // the card type now and how many more of it
  words: string[];                         // words this round (the finish line's "10 words")
  activeMs: number;                        // time spent (gaps between cards, max 2 min each)
  sets: Record<string, { groupId: string; before: number }>; // Study ahead: words in each set's pile at the start
  stronger: string[];                      // words whose memory grew this round
};
const freshRound = (): Round => ({ day: studyDay(), done: 0, right: 0, recent: [], block: null, words: [], activeMs: 0, sets: {}, stronger: [] });

export function loadRound(): Round {
  try {
    const r = JSON.parse(localStorage.getItem(ROUND_KEY) ?? 'null') as Partial<Round> | null;
    if (r && r.day === studyDay() && (r.done ?? 0) < ROUND) return { ...freshRound(), ...r };
  } catch {}
  return freshRound();
}

// One card finished: right or not, its words, the time since the last card (max 2 min, as homework counts it)
export function afterCard(r: Round, right: boolean, wordIds: string[], gapMs: number): Round {
  return {
    ...r,
    done: r.done + 1,
    right: r.right + (right ? 1 : 0),
    recent: [...r.recent, right].slice(-5),
    words: [...new Set([...r.words, ...wordIds])],
    activeMs: r.activeMs + Math.min(Math.max(0, gapMs), 120_000),
  };
}

// ---------- The finish moment ----------

const ROUNDS_KEY = 'freePlay.rounds'; // today's finished rounds: their minutes (one drop / hit each)
export function roundsToday(): number[] {
  try {
    const s = JSON.parse(localStorage.getItem(ROUNDS_KEY) ?? 'null') as { day: number; minutes: number[] } | null;
    if (s && s.day === studyDay()) return s.minutes;
  } catch {}
  return [];
}

export type RoundEnd = {
  number: number;     // Round 3 (of today)
  words: number;
  minutes: number;
  payoff: string;     // one line: what the round did
  good: boolean;      // the payoff is a set done early (shown green)
  rounds: number[];   // today's rounds' minutes, this one last (the plant's soil bands / the dummy's health)
};

// Words still in a set's homework pile (its saved session, else the whole set)
function setLeft(groupId: string, setId: string): number {
  const open = openSession(groupId, setId);
  if (open) return open.state.queue.length;
  const done = finishedHomework();
  return unitWords(groupId, setId).filter((w) => !done.has(w.id)).length;
}

function setLabel(setId: string): { name: string; when: string } | null {
  const set = getSet(setId);
  if (!set) return null;
  const unit = listUnits(set.groupId).find((u) => u.id === set.unitId);
  const name = unit ? `${unit.name} · ${set.name}` : set.name;
  const tomorrow = set.day <= aheadFrom();
  return { name, when: tomorrow ? t('Tomorrow’s homework', '내일 숙제') : t(`${new Date(set.day).toLocaleDateString(undefined, { weekday: 'long' })}’s homework`, `${weekday(set.day)}요일 숙제`) };
}

// The round is over: saved with today's rounds, and what to say about it
export function finishRound(r: Round): RoundEnd {
  const minutes = Math.max(1, Math.round(r.activeMs / 60_000));
  const rounds = [...roundsToday(), minutes];
  localStorage.setItem(ROUNDS_KEY, JSON.stringify({ day: studyDay(), minutes: rounds }));
  const sets = Object.entries(r.sets).map(([setId, s]) => ({ setId, before: s.before, after: setLeft(s.groupId, setId) }));
  const finished = sets.find((s) => s.before > 0 && s.after === 0);
  const moved = sets.filter((s) => s.after < s.before).sort((a, b) => (b.before - b.after) - (a.before - a.after))[0];
  let payoff = '';
  let good = false;
  const doneLabel = finished && setLabel(finished.setId);
  const movedLabel = moved && setLabel(moved.setId);
  if (doneLabel) {
    payoff = t(`${doneLabel.name} done early ✓`, `${doneLabel.name} 미리 끝 ✓`);
    good = true;
  } else if (moved && movedLabel) {
    payoff = t(`${movedLabel.when}: ${moved.before} → ${moved.after} words`, `${movedLabel.when}: ${moved.before} → ${moved.after}개`);
  } else if (r.stronger.length) {
    const n = r.stronger.length;
    payoff = t(`${n} ${n === 1 ? 'word' : 'words'} made stronger`, `단어 ${n}개가 더 오래 기억돼요`);
  } else {
    payoff = t(`${r.words.length} ${r.words.length === 1 ? 'word' : 'words'} practised`, `단어 ${r.words.length}개 연습했어요`);
  }
  return { number: rounds.length, words: r.words.length, minutes, payoff, good, rounds };
}

export function saveRound(r: Round) {
  localStorage.setItem(ROUND_KEY, JSON.stringify(r));
}

// Words served today (mixed-up pairs can be unstudied words, which leave no answer in the log)
const SERVED_KEY = 'freePlay.served';
function servedToday(): Set<string> {
  try {
    const s = JSON.parse(localStorage.getItem(SERVED_KEY) ?? 'null') as { day: number; ids: string[] } | null;
    if (s && s.day === studyDay()) return new Set(s.ids);
  } catch {}
  return new Set();
}
export function markServed(ids: string[]) {
  const ids0 = servedToday();
  for (const id of ids) ids0.add(id);
  localStorage.setItem(SERVED_KEY, JSON.stringify({ day: studyDay(), ids: [...ids0] }));
}

// When each word last came up in Real speech or Easy wins (the one heard longest ago comes first)
const HEARD_KEY = 'freePlay.heard';
function lastHeard(): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(HEARD_KEY) ?? '{}') as Record<string, number>) ?? {};
  } catch {
    return {};
  }
}
function noteHeard(id: string) {
  const all = lastHeard();
  all[id] = Date.now();
  const keep = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 2000); // stays small
  localStorage.setItem(HEARD_KEY, JSON.stringify(Object.fromEntries(keep)));
}

// ---------- What comes next ----------

// The next card and the round with its card type moved on. After the 2nd miss in the last 5 cards: an easy win
// (outside the card types). Else the current type until its 3–4 cards are used, then the next type that has something.
export function nextItem(r: Round): { item: FreeItem | null; round: Round } {
  const served = servedToday();
  let cached: Candidate[] | null = null;
  const words = () => (cached ??= candidates(served));
  const recent = r.recent.slice(-5);
  if (recent.length && !recent[recent.length - 1] && recent.filter((x) => !x).length >= 2) {
    const easy = easyItem(words()) ?? surestItem(words());
    if (easy) return { item: easy, round: r };
  }
  let block = r.block && r.block.left > 0 ? r.block : { kind: nextBlock(r.block?.kind), left: blockLength() };
  for (let i = 0; i < BLOCKS.length; i++) {
    const item = itemOf(block.kind, served, words);
    if (item) {
      const sets = item.kind === 'ahead' && !r.sets[item.setId]
        ? { ...r.sets, [item.setId]: { groupId: item.groupId, before: setLeft(item.groupId, item.setId) } } : r.sets;
      return { item, round: { ...r, sets, block: { ...block, left: block.left - 1 } } };
    }
    block = { kind: nextBlock(block.kind), left: blockLength() };
  }
  return { item: null, round: r };
}

export const nextBlock = (prev: FreeBlock | undefined): FreeBlock =>
  prev ? BLOCKS[(BLOCKS.indexOf(prev) + 1) % BLOCKS.length] : 'listen';

function itemOf(kind: FreeBlock, served: Set<string>, words: () => Candidate[]): FreeItem | null {
  if (kind === 'listen') return aheadItem() ?? speechItem(words()) ?? easyItem(words());
  if (kind === 'type') return typeItem(words());
  return mixupItem(served);
}

// a) Study ahead: in every active course (not stopped, on a break, or waiting for a textbook course), the sets for
// later days in plan order; when they're all done, the next one is added (textbook courses, up to 3 ahead)
function aheadItem(): FreeItem | null {
  for (const g of listUserGroups()) {
    if (!isActive(g.id) || isPaused(g.id) || pausedByHand(g.id)) continue;
    for (let i = 0; i < 4; i++) {
      const found = fromAheadSets(g.id);
      if (found) return found;
      if (!addSetAhead(g.id)) break;
    }
  }
  return null;
}

function fromAheadSets(groupId: string): FreeItem | null {
  const group = getGroups().find((g) => g.id === groupId);
  if (!group) return null;
  const byId = new Map(group.words.map((w) => [w.id, w] as const));
  const studied = loadSavedCards();
  const finished = finishedHomework();
  for (const unit of listUnits(groupId)) {
    for (const set of listSets(unit.id)) {
      if (!isAheadDay(set.day)) continue;
      const open = openSession(groupId, set.id);
      if (open) {
        const id = open.state.queue.find((x) => byId.has(x));
        if (id) return { kind: 'ahead', word: byId.get(id)!, groupId, setId: set.id, sessionId: open.id };
        continue;
      }
      const words = unitWords(groupId, set.id);
      if (!words.some((w) => !studied.has(w.id) && !finished.has(w.id))) continue; // done (or nothing to learn)
      const sessionId = startSession(groupId, set.id, words.map((w) => w.id));
      return { kind: 'ahead', word: words[0], groupId, setId: set.id, sessionId };
    }
  }
  return null;
}

// Words free play may ask about: Keep words you've studied (and finished learning), from courses you study, not due
// tonight (tonight's plan has those), not answered yet today, not served today
type Candidate = { word: Word; recall: number };
function candidates(served: Set<string>): Candidate[] {
  const saved = loadSavedCards();
  const end = studyDayEnd();
  const now = Date.now();
  const answered = new Set(db.getAllSync<{ word_id: string }>(
    "SELECT DISTINCT word_id FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ?", [studyDayStart()]).map((r) => r.word_id));
  const out: Candidate[] = [];
  for (const w of tonightWords(allWords())) {
    const s = saved.get(w.id);
    if (!s || !isKept(w) || s.due < end || answered.has(w.id) || served.has(w.id) || savedStillLearning(s.fsrs)) continue;
    out.push({ word: w, recall: recallChance(s.fsrs, now) });
  }
  const heard = lastHeard();
  // Heard longest ago first, then the shakiest
  return out.sort((a, b) => (heard[a.word.id] ?? 0) - (heard[b.word.id] ?? 0) || a.recall - b.recall);
}

function choicesFor(w: Word): string[] | null {
  const wrong = wrongChoices(w, allWords(), new Set());
  if (!wrong.length) return null;
  return shuffle([w, ...wrong]).map((x) => x.meaning);
}

// b) Real speech: the word inside its own example sentence
function speechItem(words: Candidate[]): FreeItem | null {
  for (const { word } of words) {
    if (!word.sentenceKo.trim() || !usesWord(word.sentenceKo, word.word)) continue;
    const choices = choicesFor(word);
    if (choices) return { kind: 'speech', word, choices };
  }
  return null;
}

// c) Mixed-up pairs: a word and the one it gets mixed up with (not when tonight's side-by-side activity has it)
function mixupItem(served: Set<string>): FreeItem | null {
  const today = studyDay();
  const end = studyDayEnd();
  const saved = loadSavedCards();
  const byId = new Map(tonightWords(allWords()).map((w) => [w.id, w] as const));
  const answered = new Set(db.getAllSync<{ word_id: string }>(
    "SELECT DISTINCT word_id FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ?", [studyDayStart()]).map((r) => r.word_id));
  const rows = db.getAllSync<{ word_id: string; confused_with: string; activity_day: number | null }>(
    'SELECT word_id, confused_with, activity_day FROM tricky_words WHERE confused_with IS NOT NULL ORDER BY last_missed_at DESC');
  for (const r of rows) {
    if (r.activity_day !== null && r.activity_day <= today) continue;
    const word = byId.get(r.word_id);
    const other = byId.get(r.confused_with);
    if (!word || !other || word.word === other.word) continue;
    const ids = [word.id, other.id];
    if (ids.some((id) => served.has(id) || answered.has(id) || (saved.get(id)?.due ?? Infinity) < end)) continue;
    return { kind: 'mixup', word, other };
  }
  return null;
}

// d) Easy wins: the words you're most sure of
function easyItem(words: Candidate[]): FreeItem | null {
  for (const { word, recall } of words) {
    if (recall < EASY_RECALL) continue;
    const choices = choicesFor(word);
    if (choices) return { kind: 'easy', word, choices };
  }
  return null;
}

// Easy win when no word is that sure yet: the surest one there is
function surestItem(words: Candidate[]): FreeItem | null {
  for (const { word } of [...words].sort((a, b) => b.recall - a.recall)) {
    const choices = choicesFor(word);
    if (choices) return { kind: 'easy', word, choices };
  }
  return null;
}

// Type: hear a word, write it (words heard longest ago first)
function typeItem(words: Candidate[]): FreeItem | null {
  const w = words[0]?.word;
  return w ? { kind: 'type', word: w } : null;
}

// What was typed is the word (or its 해요체 form), spaces and punctuation aside
const bare = (s: string) => s.normalize('NFC').replace(/[\s.,!?~'"“”‘’·]/g, '');
export function typedRight(typed: string, w: Word): boolean {
  const a = bare(typed);
  return !!a && (a === bare(w.word) || (!!w.haeyo && a === bare(w.haeyo)));
}

// ---------- Answers ----------

// Never into tonight: an answer that would bring the card back before the study day ends waits for tomorrow
function keepOutOfTonight(wordId: string, next: Card) {
  const end = studyDayEnd();
  if (next.due.getTime() >= end) return;
  saveCard(wordId, JSON.stringify({ ...next, due: new Date(end) }), end);
}

// Returns true when the word's memory grew (stability up, as tonight-summary.ts counts "made stronger")
function rate(word: Word, choice: Choice, voiceId: string | null): boolean {
  if (!isKept(word)) return false;
  const { card, isNew } = cardFor(word.id);
  noteAnswer(word.id, choice, 'free', 0, isNew || stillLearning(card));
  const next = applyRating(word.id, card, isNew, choice, voiceId, null, 'free');
  keepOutOfTonight(word.id, next);
  return next.stability > card.stability && Math.round(next.stability) >= 1;
}

// Real speech / Type / Easy wins: right = Okay, wrong = Repeat. True = the word got stronger.
export function answerPick(word: Word, right: boolean, voiceId: string | null): boolean {
  noteHeard(word.id);
  markServed([word.id]);
  return rate(word, right ? 'okay' : 'repeat', voiceId);
}

// Mixed-up pair: all rounds right = Okay for both, else Hard (studied Keep words only, nothing else is scored).
// Returns the words that got stronger.
export function answerMixup(wordIds: string[], allRight: boolean): string[] {
  markServed(wordIds);
  const saved = loadSavedCards();
  const byId = new Map(allWords().map((w) => [w.id, w] as const));
  const stronger: string[] = [];
  for (const id of wordIds) {
    const w = byId.get(id);
    if (w && saved.has(id) && rate(w, allRight ? 'okay' : 'hard', null)) stronger.push(id);
  }
  return stronger;
}

// Study ahead: the homework loop of that set's session (homework.ts answer(): a miss comes back after a few cards,
// done after N right in a row). Words still being learned feed FSRS (as in homework), logged 'free'.
export function answerAhead(item: { word: Word; groupId: string; sessionId: string }, choice: Choice, voiceId: string | null, lastAt: number): { wordDone: boolean; setDone: boolean } {
  const session = getSession(item.sessionId);
  if (!session) return { wordDone: false, setDone: false };
  const w = item.word;
  const { card, isNew } = cardFor(w.id);
  if (isKept(w) && (isNew || stillLearning(card))) keepOutOfTonight(w.id, applyRating(w.id, card, isNew, choice, voiceId, null, 'free'));
  else logAnswer(w.id, choice, voiceId, null, 'free');
  const now = Date.now();
  const { state, wordDone } = answer(session.state, w.id, choice, getCourseSettings(item.groupId), now, lastAt);
  noteAnswer(w.id, choice, 'homework', state.misses[w.id] ?? 0);
  if (wordDone) markHomeworkDone(w.id);
  saveSession(session.id, state);
  return { wordDone, setDone: state.queue.length === 0 };
}

const shuffle = <T>(xs: T[]): T[] => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
