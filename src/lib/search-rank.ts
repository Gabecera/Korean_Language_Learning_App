// How well a word fits what's typed in the Library's search (0 = best, null = no match). Hangul is compared letter by
// letter, so a syllable still being typed already matches (퇴그 → 퇴근하다). English meanings match from the start of a
// word: "eat" finds "to eat", not "weather".
const plain = (s: string) => s.normalize('NFD').toLowerCase();

export function searchKey(typed: string): string {
  return plain(typed.trim().replace(/[ㄱ-ㅎㅏ-ㅣ]$/, '').trim()); // a lone letter at the end is a syllable just begun
}

export function searchRank(key: string, w: { word: string; meaning: string; haeyo?: string }): number | null {
  if (!key) return null;
  const word = plain(w.word);
  const form = plain(w.haeyo ?? '');
  if (word === key || form === key) return 0;
  if (word.startsWith(key)) return 1;
  if (form.startsWith(key)) return 2;
  if (word.includes(key)) return 3;
  const meaning = plain(w.meaning);
  for (let at = meaning.indexOf(key); at !== -1; at = meaning.indexOf(key, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(meaning[at - 1])) return 4;
  }
  return null;
}
