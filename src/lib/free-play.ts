import type { Card } from 'ts-fsrs';
import { isKept, type Word } from '../data/words';
import { isAheadDay } from './ahead-sets';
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
import { noteAnswer } from './tricky';
import { listSets, listUnits, listUserGroups } from './user-words';

// Free play (docs/plans/free-play.md, Part 1): studying in your free time with one tap and no choices. Rounds of 10;
// each turn serves the first of these that has something:
//   ahead   Study ahead: unstudied words of your next homework sets (a textbook course's next set is added early,
//           dated on its own class day: textbook.ts addSetAhead), through that set's own homework session, so the
//           progress is the set's and a set finished early is done when its night comes
//   speech  Real speech: a studied Keep word heard inside its example sentence (a new voice each time), pick the meaning
//   mixup   Mixed-up pairs: tricky_words.confused_with, side by side + 5 rounds (the third-miss MixupStep)
//   easy    Easy wins: words you're very likely to remember, pick the meaning; only when the three above are empty
// Answers are real study, logged mode 'free': they change FSRS like Cram, never count against the daily limits
// (countToday counts 'review' only) and never put a card into tonight's blocks: words due tonight are left to
// tonight's plan, and an answer that would bring a card back tonight is moved to the start of tomorrow.

export const ROUND = 10;
const EASY_RECALL = 0.9;

export type FreeItem =
  | { kind: 'ahead'; word: Word; groupId: string; setId: string; sessionId: string }
  | { kind: 'speech'; word: Word; choices: string[] }
  | { kind: 'mixup'; word: Word; other: Word }
  | { kind: 'easy'; word: Word; choices: string[] };

// ---------- The round (closing mid-round keeps it; a new study day starts a new one) ----------

const ROUND_KEY = 'freePlay.round';
type Round = { day: number; done: number; right: number };

export function loadRound(): Round {
  try {
    const r = JSON.parse(localStorage.getItem(ROUND_KEY) ?? 'null') as Round | null;
    if (r && r.day === studyDay() && r.done < ROUND) return r;
  } catch {}
  return { day: studyDay(), done: 0, right: 0 };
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

export function nextItem(): FreeItem | null {
  const served = servedToday();
  const ahead = aheadItem();
  if (ahead) return ahead;
  const words = candidates(served);
  return speechItem(words) ?? mixupItem(served) ?? easyItem(words);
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

// ---------- Answers ----------

// Never into tonight: an answer that would bring the card back before the study day ends waits for tomorrow
function keepOutOfTonight(wordId: string, next: Card) {
  const end = studyDayEnd();
  if (next.due.getTime() >= end) return;
  saveCard(wordId, JSON.stringify({ ...next, due: new Date(end) }), end);
}

function rate(word: Word, choice: Choice, voiceId: string | null) {
  if (!isKept(word)) return;
  const { card, isNew } = cardFor(word.id);
  noteAnswer(word.id, choice, 'free', 0, isNew || stillLearning(card));
  keepOutOfTonight(word.id, applyRating(word.id, card, isNew, choice, voiceId, null, 'free'));
}

// Real speech / Easy wins: right = Okay, wrong = Repeat
export function answerPick(word: Word, right: boolean, voiceId: string | null) {
  noteHeard(word.id);
  markServed([word.id]);
  rate(word, right ? 'okay' : 'repeat', voiceId);
}

// Mixed-up pair: all rounds right = Okay for both, else Hard (studied Keep words only, nothing else is scored)
export function answerMixup(wordIds: string[], allRight: boolean) {
  markServed(wordIds);
  const saved = loadSavedCards();
  const byId = new Map(allWords().map((w) => [w.id, w] as const));
  for (const id of wordIds) {
    const w = byId.get(id);
    if (w && saved.has(id)) rate(w, allRight ? 'okay' : 'hard', null);
  }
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
