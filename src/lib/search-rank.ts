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
  return startsAWord(plain(w.meaning), key) ? 4 : null;
}

// How well a unit, homework set or exam fits. Its name counts from the start of any word in it. The word for what it is
// works too ("homework", "quiz", "단원"): alone it finds all of them, and with more typed the rest may also be in where
// it belongs ("unit 2 homework" = the sets of Unit 2).
export function itemRank(key: string, name: string, where: string, kinds: string[]): number | null {
  if (!key) return null;
  const n = plain(name);
  if (n === key) return 0;
  if (n.startsWith(key)) return 1;
  if (startsAWord(n, key)) return 2;
  const typed = key.split(/\s+/);
  // A whole kind word, or the last one half typed (3+ letters)
  const isKind = (w: string, last: boolean) => kinds.some((k) => plain(k) === w || (last && w.length >= 3 && plain(k).startsWith(w)));
  const rest = typed.filter((w, i) => !isKind(w, i === typed.length - 1));
  if (rest.length === typed.length) return null;
  const left = rest.join(' ');
  if (!left) return 4;
  return startsAWord(n, left) || startsAWord(plain(where), left) ? 3 : null;
}

function startsAWord(text: string, key: string): boolean {
  for (let at = text.indexOf(key); at !== -1; at = text.indexOf(key, at + 1)) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]) || (/\p{N}/u.test(text[at - 1]) !== /\p{N}/u.test(key[0]))) return true;
  }
  return false;
}
