import { groups as builtIn, type Group, type Place, type Word } from '../data/words';
import { dataVersion } from './data-version';
import { getStarterWords } from './settings';
import { listOverrides, listUnits, listUserGroups, listUserWords, listWordLinks, pendingDeletes } from './user-words';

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
let cached: { version: number; groups: Group[]; all: Word[] } | null = null;
export function getGroups(): Group[] {
  return built().groups;
}

// Every word once, in group order (a word linked into a second unit or group is still one word: its home
// entry). Use this, not getGroups().flatMap((g) => g.words), whenever words from all groups are needed.
export function allWords(): Word[] {
  return built().all;
}

function built() {
  if (cached?.version === dataVersion()) return cached;
  const groups = buildGroups();
  const seen = new Set<string>();
  const all: Word[] = [];
  for (const g of groups) for (const w of g.words) if (!w.homeGroupId && !seen.has(w.id)) { seen.add(w.id); all.push(w); }
  cached = { version: dataVersion(), groups, all };
  return cached;
}

// ---------- Where a word sits (one word in two units, docs/plans/word-in-two-units.md) ----------

// Every place of the word in the group it was read from, its first one first
export const placesOf = (w: Word): Place[] => w.places ?? [{ unitId: w.unitId ?? null, setId: w.setId ?? null }];
// Is the word in this unit / set (its home or a link)?
export const inUnit = (w: Word, unitId: string) => placesOf(w).some((p) => p.unitId === unitId);
export const inSet = (w: Word, setId: string) => placesOf(w).some((p) => p.setId === setId);
// Is the word in this group's "No unit" (no unit, or a unit that isn't one of the group's)?
export const inNoUnit = (w: Word, unitIds: Set<string>) => placesOf(w).some((p) => !p.unitId || !unitIds.has(p.unitId));
// Is it in this set, or (key = a unit id, older homework) this unit?
export const inPile = (w: Word, key: string) => inSet(w, key) || inUnit(w, key);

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
  // Links: each linked word also goes into the group it's linked into (once per group, with every place there)
  const linksOf = new Map<string, Map<string, Place[]>>(); // word id → group id → places
  for (const l of listWordLinks()) {
    const byG = linksOf.get(l.wordId) ?? new Map<string, Place[]>();
    linksOf.set(l.wordId, byG);
    byG.set(l.groupId, [...(byG.get(l.groupId) ?? []), { unitId: l.unitId, setId: l.setId, linkId: l.id }]);
  }
  if (linksOf.size) {
    const linkedIn = new Map<string, Word[]>();
    for (const [gid, list] of [...byGroup]) {
      byGroup.set(gid, list.map((w) => {
        const byG = linksOf.get(w.id);
        if (!byG) return w;
        for (const [other, places] of byG) {
          if (other === gid) continue;
          linkedIn.set(other, [...(linkedIn.get(other) ?? []), { ...w, unitId: places[0].unitId, setId: places[0].setId, places, homeGroupId: gid }]);
        }
        const here = byG.get(gid);
        return here ? { ...w, places: [{ unitId: w.unitId ?? null, setId: w.setId ?? null }, ...here] } : w;
      }));
    }
    for (const [gid, list] of linkedIn) byGroup.set(gid, [...(byGroup.get(gid) ?? []), ...list]);
  }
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
// where = "발음 연습 · Unit 2" (its home), for "식당 is already in …"
export type ExistingWord = { word: Word; groupId: string; groupName: string; where: string };
export function existingWord(word: string): ExistingWord | null {
  const target = word.trim();
  for (const g of getGroups()) {
    const w = g.words.find((x) => x.word === target && !x.homeGroupId); // where it lives
    if (w) return { word: w, groupId: g.id, groupName: g.name, where: placeName(g.id, w.unitId ?? null) };
  }
  return null;
}

// "발음 연습 · Unit 2", or just the group's name (no unit); short = only the unit's name when it has one
export function placeName(groupId: string, unitId: string | null, short = false): string {
  const g = getGroups().find((x) => x.id === groupId)?.name ?? '';
  const u = unitId ? listUnits(groupId).find((x) => x.id === unitId)?.name : undefined;
  if (!u) return g;
  return short ? u : `${g} · ${u}`;
}

export function findWord(word: string): string | null {
  const target = word.trim();
  for (const g of getGroups()) if (g.words.some((w) => w.word === target && !w.homeGroupId)) return g.name;
  return null;
}
