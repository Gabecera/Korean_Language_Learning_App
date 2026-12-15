import { groups as builtIn, type Group, type Word } from '../data/words';
import { dataVersion } from './data-version';
import { getStarterWords } from './settings';
import { listOverrides, listUserGroups, listUserWords, pendingDeletes } from './user-words';

const originals = new Map(builtIn.flatMap((g) => g.words.map((w) => [w.id, w])));

// The word as it is in words.json (null for words added in the app)
export function originalWord(id: string): Word | null {
  return originals.get(id) ?? null;
}

// All groups: the built-in ones from words.json (with your edits and deletions applied)
// plus the groups and words you added in the app. With Starter words off (the default, Settings → STUDYING)
// the built-in words are left out, and a built-in group only stays if you added words to it.
// Toggling the setting calls dataChanged(), so the cache below rebuilds.
// The result is kept until a word or group changes (data-version.ts), so screens can call this
// often. Don't change the returned arrays: make a copy first (filter/map/slice do).
let cached: { version: number; groups: Group[] } | null = null;
export function getGroups(): Group[] {
  if (cached?.version === dataVersion()) return cached.groups;
  const groups = buildGroups();
  cached = { version: dataVersion(), groups };
  return groups;
}

function buildGroups(): Group[] {
  const waiting = pendingDeletes(); // deleted, but Undo is still possible: hidden
  const extra = listUserWords().filter((w) => !waiting.has(w.id));
  const overrides = listOverrides();
  const strip = ({ groupId, ...w }: (typeof extra)[number]) => w;
  // Each group's added words, sorted out in one pass (not one search per group)
  const byGroup = new Map<string, Word[]>();
  for (const w of extra) {
    const list = byGroup.get(w.groupId);
    if (list) list.push(strip(w));
    else byGroup.set(w.groupId, [strip(w)]);
  }
  const applyEdits = (w: Word): Word | null => {
    const o = overrides.get(w.id);
    if (waiting.has(w.id)) return null;
    if (!o) return w;
    if (o.deleted) return null;
    return {
      ...w,
      word: o.word ?? w.word,
      meaning: o.meaning ?? w.meaning,
      sentenceKo: o.sentence_ko ?? w.sentenceKo,
      sentenceEn: o.sentence_en ?? w.sentenceEn,
    };
  };
  const starter = getStarterWords();
  const merged: Group[] = builtIn
    .map((g) => ({
      ...g,
      words: [
        ...(starter ? g.words.map(applyEdits).filter((w): w is Word => w !== null) : []),
        ...(byGroup.get(g.id) ?? []),
      ],
    }))
    .filter((g) => starter || g.words.length > 0);
  for (const ug of listUserGroups()) {
    merged.push({ id: ug.id, name: ug.name, words: byGroup.get(ug.id) ?? [] });
  }
  return merged;
}

// Which group already has this word (null if none)
// The word as it already is in the app (Add words asks: move it here, or delete the original)
export type ExistingWord = { word: Word; groupId: string; groupName: string };
export function existingWord(word: string): ExistingWord | null {
  const target = word.trim();
  for (const g of getGroups()) {
    const w = g.words.find((x) => x.word === target);
    if (w) return { word: w, groupId: g.id, groupName: g.name };
  }
  return null;
}

export function findWord(word: string): string | null {
  const target = word.trim();
  for (const g of getGroups()) if (g.words.some((w) => w.word === target)) return g.name;
  return null;
}
