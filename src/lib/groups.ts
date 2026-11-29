import { groups as builtIn, type Group, type Word } from '../data/words';
import { listOverrides, listUserGroups, listUserWords } from './user-words';

const originals = new Map(builtIn.flatMap((g) => g.words.map((w) => [w.id, w])));

// The word as it is in words.json (null for words added in the app)
export function originalWord(id: string): Word | null {
  return originals.get(id) ?? null;
}

// All groups: the built-in ones from words.json (with your edits and deletions applied)
// plus the groups and words you added in the app
export function getGroups(): Group[] {
  const extra = listUserWords();
  const overrides = listOverrides();
  const strip = ({ groupId, ...w }: (typeof extra)[number]) => w;
  const applyEdits = (w: Word): Word | null => {
    const o = overrides.get(w.id);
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
  const merged: Group[] = builtIn.map((g) => ({
    ...g,
    words: [
      ...g.words.map(applyEdits).filter((w): w is Word => w !== null),
      ...extra.filter((w) => w.groupId === g.id).map(strip),
    ],
  }));
  for (const ug of listUserGroups()) {
    merged.push({ id: ug.id, name: ug.name, words: extra.filter((w) => w.groupId === ug.id).map(strip) });
  }
  return merged;
}

// Which group already has this word (null if none)
export function findWord(word: string): string | null {
  const target = word.trim();
  for (const g of getGroups()) if (g.words.some((w) => w.word === target)) return g.name;
  return null;
}
