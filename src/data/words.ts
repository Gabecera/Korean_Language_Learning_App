import data from './words.json';

// Keep = long-term spaced repetition (default); quiz = homework and exam review only;
// known = already know it: exam review only
export type Track = 'keep' | 'quiz' | 'known';
export const isKept = (w: { track?: Track }) => !w.track || w.track === 'keep';
// Words that count in an exam's grade: Keep words, plus words you marked "I know it" (they count as known,
// so marking one never lowers an exam's Expected Grade; study schedule Batch 1)
export const countsForExam = (w: { track?: Track }) => isKept(w) || w.track === 'known';
// What a known word counts as in the exam math (no card to predict from)
export const KNOWN_RECALL = 0.95;

export type Word = {
  id: string;
  word: string;
  meaning: string;
  sentenceKo: string; // 해요체
  sentenceEn: string;
  haeyo?: string; // a verb's or adjective's 해요체 form (듣다 → 들어요); only words added in the app, missing = none saved
  unitId?: string | null; // words added in the app: which unit of the group (null = "No unit")
  setId?: string | null; // and which homework set of that unit (null only for "No unit" words)
  track?: Track; // words added in the app; missing = 'keep'
  // One word in two units (docs/plans/word-in-two-units.md): only set when the word has a link.
  // Every place of the word inside THIS group, the first one = unitId / setId above. Read it with the
  // helpers in lib/groups.ts (placesOf, inUnit, inSet, inNoUnit), never directly.
  places?: Place[];
  // Set only on the copy of a word shown in a group it's linked into (not its home group)
  homeGroupId?: string;
};

// Where a word sits: a unit (null = the group's "No unit") and a set; linkId = this place is a link
export type Place = { unitId: string | null; setId: string | null; linkId?: string };

export type Group = {
  id: string;
  name: string;
  words: Word[];
};

// Edit the words in words.json. The audio script reads the same file.
export const groups: Group[] = data.groups;

// The group the review screen uses. Change [0] to [1] to study the TOPIK words.
export const group = groups[0];
