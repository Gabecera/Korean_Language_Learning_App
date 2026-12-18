import { isKept, type Word } from '../data/words';
import { tonightWords } from './course-state';
import { studyDay } from './day';
import { loadSavedCards } from './db';
import { allWords } from './groups';
import { getUseTrickyCount } from './settings';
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

// ---------- Developer tools ----------
// Tonight's words with the numbers they're ranked by now
export function trickyToUseForTest(): UsePick[] {
  const rows = allTricky();
  const cards = loadSavedCards();
  return trickyToUse().map((word) => ({ word, misses: rows.get(word.id)?.miss_count ?? 0, stability: stabilityOf(cards.get(word.id)?.fsrs) }));
}
export function forgetTrickyPick() {
  localStorage.removeItem(PICK_KEY);
}
