import type { Word } from '../data/words';
import { getGroups, placesOf } from './groups';
import { searchKey, searchRank } from './search-rank';
import { listUnits } from './user-words';

export type FoundWord = { word: Word; place: string }; // place = "서강대 4A · Unit 2" (every place of a linked word)

// Words in every folder that fit the search, best first, each word once
export function searchWords(typed: string): FoundWord[] {
  const key = searchKey(typed);
  if (!key) return [];
  const found = new Map<string, { word: Word; rank: number; places: string[] }>();
  for (const g of getGroups()) {
    let units: Map<string, string> | null = null; // read only for folders with a match
    for (const w of g.words) {
      const rank = searchRank(key, w);
      if (rank === null) continue;
      units ??= new Map(listUnits(g.id).map((u) => [u.id, u.name]));
      const names = placesOf(w).map((p) => {
        const unit = p.unitId ? units!.get(p.unitId) : undefined;
        return unit ? `${g.name} · ${unit}` : g.name;
      });
      const before = found.get(w.id);
      if (before) before.places.push(...names);
      else found.set(w.id, { word: w, rank, places: names });
    }
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank || a.word.word.length - b.word.word.length)
    .map((f) => ({ word: f.word, place: [...new Set(f.places)].join(', ') }));
}
