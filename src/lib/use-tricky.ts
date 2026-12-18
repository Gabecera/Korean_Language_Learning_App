import { isKept, type Word } from '../data/words';
import { tonightWords } from './course-state';
import { studyDay } from './day';
import { db, loadSavedCards } from './db';
import { allWords } from './groups';
import { getUseTrickyCount } from './settings';
import { trickyRoomSec } from './third-miss';
import { today } from './today';
import { allTricky } from './tricky';

// Use your tricky words: the night's trickiest words, to write sentences with in Claude.
// Picked: tricky right now (not improving or solid) with 3+ misses in total, Keep words only, no words from a
// stopped course. Most misses first, then the lowest FSRS stability (never studied = 0).
// The pick is made the first time it's asked for and stays the same for the whole study day (4 AM rule),
// so a miss later tonight or a new number in Settings changes tomorrow's words, not tonight's.

export const USE_TRICKY_MIN_MISSES = 3;
const PICK_KEY = 'useTricky.pick'; // localStorage: { day, ids }

function stabilityOf(fsrs: string | undefined): number {
  if (!fsrs) return 0;
  try {
    const s = Number((JSON.parse(fsrs) as { stability?: number }).stability);
    return Number.isFinite(s) ? s : 0;
  } catch {
    return 0;
  }
}

export type UsePick = { word: Word; misses: number; stability: number };

// Every word that qualifies, trickiest first
function ranked(words: Word[]): UsePick[] {
  const rows = allTricky();
  const cards = loadSavedCards();
  return words
    .filter((w) => {
      const r = rows.get(w.id);
      return r?.status === 'tricky' && r.miss_count >= USE_TRICKY_MIN_MISSES;
    })
    .map((word) => ({ word, misses: rows.get(word.id)!.miss_count, stability: stabilityOf(cards.get(word.id)?.fsrs) }))
    .sort((a, b) => b.misses - a.misses || a.stability - b.stability || (a.word.id < b.word.id ? -1 : 1));
}

function savedPick(): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as { day: number; ids: string[] } | null;
    return v && v.day === studyDay() ? v.ids : null;
  } catch {
    return null;
  }
}

// Tonight's words, in order. A picked word that was deleted or marked "I know it" since then just drops out.
export function trickyToUse(): Word[] {
  const words = tonightWords(allWords()).filter(isKept);
  const saved = savedPick();
  if (saved) {
    const byId = new Map(words.map((w) => [w.id, w] as const));
    return saved.map((id) => byId.get(id)).filter((w): w is Word => !!w);
  }
  const pick = ranked(words).slice(0, getUseTrickyCount()).map((p) => p.word);
  // Nothing qualifies yet: not saved, so a word that gets there later tonight still counts
  if (pick.length) localStorage.setItem(PICK_KEY, JSON.stringify({ day: studyDay(), ids: pick.map((w) => w.id) }));
  return pick;
}

// ---------- The button on the Tonight screen ----------
export const USE_TRICKY_MIN = 5; // minutes of the Tricky block it takes

// Where tonight's step is (localStorage useTricky.step, this phone only): new → copied → done. "Copied" is kept,
// so Done is still there after closing the app in between.
export type UseStep = 'new' | 'copied' | 'done';
const STEP_KEY = 'useTricky.step';
const DOUBLE_TAP_MS = 1500; // Done takes the copy button's place: a double tap on copy mustn't count the time
type SavedStep = { day: number; step: 'copied' | 'done'; at: number };

function savedStep(): SavedStep | null {
  try {
    const v = JSON.parse(localStorage.getItem(STEP_KEY) ?? 'null') as SavedStep | null;
    return v && v.day === studyDay() ? v : null;
  } catch {
    return null;
  }
}
function saveStep(step: SavedStep['step'], at: number) {
  localStorage.setItem(STEP_KEY, JSON.stringify({ day: studyDay(at), step, at }));
}

// Tonight's words and the step, or null = nothing to show. A new step needs 5 minutes of room in the Tricky block
// (its limit is 10 minutes or less); one already copied or done stays on screen.
export function trickyToUseTonight(): { words: Word[]; step: UseStep } | null {
  const step = savedStep()?.step ?? 'new';
  if (step === 'new' && trickyRoomSec() < USE_TRICKY_MIN * 60) return null;
  const words = trickyToUse();
  return words.length || step !== 'new' ? { words, step } : null;
}

export function markCopied(at = Date.now()) {
  if (savedStep()?.step !== 'done') saveStep('copied', at);
}

// Done: 5 minutes of tonight's Tricky time (night.ts blockSpentSec adds up tricky_activities), once a night.
// No answer is logged and no card or tricky row changes: the words come back when they're due anyway.
// Returns false when nothing was counted.
export function finishUse(at = Date.now()): boolean {
  const s = savedStep();
  if (s?.step !== 'copied' || at - s.at < DOUBLE_TAP_MS) return false;
  const seconds = USE_TRICKY_MIN * 60;
  db.runSync(
    'INSERT INTO tricky_activities (word_id, reason, day, started_at, finished_at, seconds, result) VALUES (?, ?, ?, ?, ?, ?, NULL)',
    ['', 'use', studyDay(at), at - seconds * 1000, at, seconds], // word_id '' = the whole list
  );
  saveStep('done', at);
  return true;
}

// What the button copies. The prompt stays in English in both app languages (Gabe's words).
const PROMPT = "I'm an intermediate Korean learner. Pick one everyday situation that fits most of these words. "
  + 'Ask me, in 해요체, to write one sentence per word, one word at a time. After each, grade the target word first: '
  + 'right meaning, right form, sounds natural. Then list any other corrections separately. '
  + "If you aren't sure about a correction, say so.";
export function practiceText(words: Word[]): string {
  return `${words.map((w, i) => `${i + 1}. ${w.word}: ${w.meaning}`).join('\n')}\n\n${PROMPT}`;
}

// ---------- Developer tools ----------
// Tonight's words with the numbers they're ranked by now
export function trickyToUseForTest(): UsePick[] {
  const rows = allTricky();
  const cards = loadSavedCards();
  return trickyToUse().map((word) => ({ word, misses: rows.get(word.id)?.miss_count ?? 0, stability: stabilityOf(cards.get(word.id)?.fsrs) }));
}
// Why the Tonight screen does or doesn't show the button
export function trickyButtonWhy(): string {
  const tricky = today().night.blocks.find((b) => b.kind === 'tricky');
  const room = trickyRoomSec() / 60;
  const words = trickyToUse().length;
  const step = savedStep()?.step ?? 'new';
  if (step !== 'new') return `Tonight’s step: ${step}. Tricky has ${room.toFixed(1)} min left.`;
  const no = [
    ...(room < USE_TRICKY_MIN ? [`Tricky has ${room.toFixed(1)} min left, needs ${USE_TRICKY_MIN}`] : []),
    ...(!words ? ['no words picked'] : []),
  ];
  const row = tricky ? `Tricky row: ${tricky.left} of ${tricky.cards} cards left, limit ${tricky.limitMin ?? '?'} min, ${tricky.spentMin} spent${tricky.closed ? ', closed' : ''}.` : 'No Tricky row tonight: it has its own section.';
  return `${no.length ? `Button hidden: ${no.join('; ')}.` : 'Button shown on the Tonight screen.'} ${row}`.trim();
}
export function forgetTrickyPick() {
  localStorage.removeItem(PICK_KEY);
  localStorage.removeItem(STEP_KEY);
  db.runSync(`DELETE FROM tricky_activities WHERE reason = 'use' AND day = ?`, [studyDay()]);
}
