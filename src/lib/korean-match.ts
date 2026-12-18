// Does a piece of writing use a word, in any form? (Writing practice: word chips turn green.)
// Works offline, letter by letter: a Hangul syllable = initial + vowel + final.
//
// Nouns: the word itself (particles may follow: 회의가, 회의에서).
// Verbs and adjectives (…다): the stem in any ending, including
// - a final added by the ending: 가다 → 간 / 갈 / 갑니다 / 갔다
// - 아/어 contractions: 하 → 해, 오 → 와, 우 → 워, 이 → 여, 되 → 돼, 쓰 → 써, 바쁘 → 바빠
// - irregulars: ㅂ (덥 → 더워), ㄷ (듣 → 들어), 르 (모르 → 몰라), ㅅ (낫 → 나아),
//   ㅎ (빨갛 → 빨간 / 빨개), ㄹ dropping (살 → 사는 / 삽니다)
// - -시- honorifics (가시다 → 가세요) come with the stem
// - the noun part of a 하다 verb counts too (퇴근 in 퇴근 시간 for 퇴근하다)
// One-syllable stems must start a word (after a space), so 가다 doesn't match the particle 가.
// It's generous on purpose: the AI check (Part 2) judges whether the word was used well.

const BASE = 0xac00;
const LAST = 0xd7a3;
const isSyllable = (ch: string) => {
  const n = ch.charCodeAt(0);
  return n >= BASE && n <= LAST;
};
type Jamo = { i: number; m: number; f: number };
const split = (ch: string): Jamo => {
  const n = ch.charCodeAt(0) - BASE;
  return { i: Math.floor(n / 588), m: Math.floor((n % 588) / 28), f: n % 28 };
};
const join = (i: number, m: number, f: number) => String.fromCharCode(BASE + i * 588 + m * 28 + f);

// Letter numbers (Unicode order)
const I = { ㅇ: 11, ㄹ: 5, ㅎ: 18 };
const M = { ㅏ: 0, ㅐ: 1, ㅒ: 3, ㅓ: 4, ㅔ: 5, ㅕ: 6, ㅗ: 8, ㅘ: 9, ㅙ: 10, ㅚ: 11, ㅜ: 13, ㅝ: 14, ㅡ: 18, ㅣ: 20 };
const F = { none: 0, ㄴ: 4, ㄷ: 7, ㄹ: 8, ㅂ: 17, ㅅ: 19, ㅎ: 27 };

// A form = exact text, then one syllable with this initial, one of these vowels, and this final ('any' = any or none)
type Form = { before: string; i: number; m: number[]; f: number | 'any'; startOfWord: boolean };

function stemForms(word: string): Form[] {
  const stem = word.slice(0, -1);
  const last = stem.slice(-1);
  if (!last || !isSyllable(last)) return [];
  const head = stem.slice(0, -1);
  const { i, m, f } = split(last);
  const startOfWord = head === '';
  const forms: Form[] = [];
  const add = (before: string, ii: number, ms: number[], ff: number | 'any') => forms.push({ before, i: ii, m: ms, f: ff, startOfWord });

  // The stem as it is (먹 → 먹어/먹는; 가 → 가/간/갈/갑/갔)
  add(head, i, [m], f === F.none ? 'any' : f);

  if (f === F.none) {
    // 아/어 contractions
    const merged: Record<number, number[]> = {
      [M.ㅗ]: [M.ㅘ], [M.ㅜ]: [M.ㅝ], [M.ㅣ]: [M.ㅕ], [M.ㅚ]: [M.ㅙ], [M.ㅡ]: [M.ㅓ, M.ㅏ],
    };
    if (merged[m]) add(head, i, merged[m], 'any');
    if (i === I.ㅎ && m === M.ㅏ) add(head, i, [M.ㅐ], 'any'); // 하 → 해
    // 르 irregular: 모르 → 몰라 / 몰랐다, 부르 → 불러
    if (i === I.ㄹ && m === M.ㅡ && head) {
      const prev = split(head.slice(-1));
      forms.push({ before: head.slice(0, -1) + join(prev.i, prev.m, F.ㄹ), i: I.ㄹ, m: [M.ㅏ, M.ㅓ], f: 'any', startOfWord: false });
    }
  } else {
    const bare = head + join(i, m, F.none);
    // ㄹ drops: 살 → 사는 / 삽니다 / 사세요 (not 샀, which is 사다)
    if (f === F.ㄹ) {
      add(head, i, [m], F.none);
      add(head, i, [m], F.ㄴ);
      add(head, i, [m], F.ㅂ);
    }
    if (f === F.ㅂ) forms.push({ before: bare, i: I.ㅇ, m: [M.ㅜ, M.ㅝ, M.ㅘ], f: 'any', startOfWord }); // 덥 → 더워, 돕 → 도와
    if (f === F.ㄷ) add(head, i, [m], F.ㄹ); // 듣 → 들어
    if (f === F.ㅅ) forms.push({ before: bare, i: I.ㅇ, m: [M.ㅏ, M.ㅓ, M.ㅡ], f: 'any', startOfWord }); // 낫 → 나아 / 나은
    if (f === F.ㅎ) {
      add(head, i, [m], 'any'); // 빨갛 → 빨간 / 빨갈 / 빨가면
      add(head, i, [M.ㅐ, M.ㅒ, M.ㅔ], 'any'); // 빨개, 하얘, 그래
    }
  }
  return forms;
}

function matchesForm(text: string, form: Form): boolean {
  const n = form.before.length;
  // (indexOf('') never returns -1, so stop at the end of the text)
  for (let at = text.indexOf(form.before); at !== -1 && at + n < text.length; at = text.indexOf(form.before, at + 1)) {
    const ch = text[at + n];
    if (!isSyllable(ch)) continue;
    if (form.startOfWord && at > 0 && isSyllable(text[at - 1])) continue;
    const s = split(ch);
    if (s.i !== form.i || !form.m.includes(s.m) || (form.f !== 'any' && s.f !== form.f)) continue;
    // A bare one-syllable stem must be followed by an ending (가요, 오면), not more word (오늘, 가방)
    if (form.startOfWord && s.f === F.none && !endingNext(text[at + n + 1])) continue;
    return true;
  }
  return false;
}

const ENDINGS = new Set('요고서세셔시면니는나지게기도러려자다라야죠네던든'.split(''));
const endingNext = (ch: string | undefined) => !ch || !isSyllable(ch) || ENDINGS.has(ch);

// Particles a phrase's noun may carry (경력을 쌓다 → 경력이/경력도 …)
const PARTICLE = /(에서|으로|을|를|이|가|은|는|에|로|과|와|도|의)$/;

// A phrase (경력을 쌓다, 스트레스를 받다) or grammar pattern (-는 반면에): its parts in order
// within one sentence, other words allowed in between (경력을 많이 쌓고). The noun's particle may
// change; the last part matches like a single word (쌓았어요, 받아요). A pattern's attaching first
// part (-는, -(으)ㄹ) is skipped, since it merges into the verb (큰 반면에).
function phraseUsed(text: string, rawWord: string): boolean {
  let parts = rawWord.trim().split(/\s+/);
  if (rawWord.trim().startsWith('-') && parts.length > 1) parts = parts.slice(1);
  if (parts.length < 2) return parts.length === 1 && usesWord(text, parts[0]);
  return text.split(/[.!?\n]+/).some((sentence) => {
    let rest = sentence;
    for (let i = 0; i < parts.length - 1; i++) {
      const core = parts[i].replace(PARTICLE, '') || parts[i];
      const at = rest.indexOf(core);
      if (at < 0) return false;
      rest = rest.slice(at + core.length);
    }
    return usesWord(rest, parts[parts.length - 1]);
  });
}

export function usesWord(text: string, rawWord: string): boolean {
  const word = rawWord.replace(/^-|-$/g, '').trim();
  if (!word) return false;
  // Expressions with spaces (전자레인지에 돌리다): compare without spaces
  const spaced = word.includes(' ');
  const t = spaced ? text.replace(/\s/g, '') : text;
  const w = spaced ? word.replace(/\s/g, '') : word;
  if (!spaced && w.length >= 2 && t.includes(w)) return true;
  if (!w.endsWith('다') || w.length < 2) return t.includes(w) || (spaced && phraseUsed(text, rawWord));
  // A 하다 verb: its noun part alone counts (퇴근하다 → 퇴근)
  if (w.endsWith('하다') && w.length >= 4 && t.includes(w.slice(0, -2))) return true;
  if (stemForms(w).some((form) => matchesForm(t, { ...form, startOfWord: form.startOfWord && !spaced }))) return true;
  return spaced && phraseUsed(text, rawWord);
}

// ---------- Where a word sits in a sentence ----------

const NOUN_ENDING = /^(들)?(에서|에게|한테|까지|부터|보다|처럼|마다|하고|으로|이나|이랑|이에요|예요|을|를|이|가|은|는|에|로|과|와|도|의|만|나|랑|께)*(요)?$/;

// The spaced words of a sentence that are this word, ending or particle included and punctuation left out:
// 가리키다 in "손가락으로 문을 가리켜요." → 가리켜요. Empty = not found (always for phrases and patterns).
export function wordSpans(sentence: string, rawWord: string): [number, number][] {
  const word = rawWord.trim();
  if (!word || /[\s\-~]/.test(word)) return [];
  const tokens = [...sentence.matchAll(/[\p{L}\p{N}]+(?:[^\s\p{L}\p{N}]+[\p{L}\p{N}]+)*/gu)].map((m) => ({ text: m[0], at: m.index }));
  // The surest matches win: the word + a particle (배가), then a word starting with it, then any form of it
  const tries = [
    (s: string) => s.startsWith(word) && NOUN_ENDING.test(s.slice(word.length)),
    (s: string) => s.startsWith(word),
    (s: string) => usesWord(s, word),
  ];
  for (const fits of tries) {
    const found = tokens.filter((x) => fits(x.text));
    if (found.length) return found.map((x) => [x.at, x.at + x.text.length]);
  }
  return [];
}

// The form a word has in a sentence (읽다 in "책을 읽어요." → 읽어요), or null. A verb that matches twice is the later
// one (그림을 그려요 → 그려요).
export function formIn(sentence: string, word: string): string | null {
  const spans = wordSpans(sentence, word);
  const span = word.endsWith('다') ? spans[spans.length - 1] : spans[0];
  return span ? sentence.slice(...span) : null;
}

// Where exactly this form stands as a word of its own (들어요 in "음악을 들어요.", not in "만들어요"): start and end
export function exactSpans(sentence: string, form: string): [number, number][] {
  const out: [number, number][] = [];
  if (!form) return out;
  const letter = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
  for (let at = sentence.indexOf(form); at !== -1; at = sentence.indexOf(form, at + form.length)) {
    if (!letter(sentence[at - 1]) && !letter(sentence[at + form.length])) out.push([at, at + form.length]);
  }
  return out;
}

export const BLANK = '____'; // always the same length, so it gives nothing away

// The sentence with the word blanked out, or null when that wouldn't make a fair question: the word isn't found,
// it's found twice (verbs), part of it would still be showing, or the other word is in the sentence too.
export function blankOut(sentence: string, word: string, other: string): string | null {
  const spans = wordSpans(sentence, word);
  if (!spans.length || wordSpans(sentence, other).length) return null;
  if (word.endsWith('다') && spans.length > 1) return null; // 그림을 그려요: both look like 그리다
  let out = '';
  let from = 0;
  for (const [a, b] of spans) {
    out += sentence.slice(from, a) + BLANK;
    from = b;
  }
  out += sentence.slice(from);
  const core = word.endsWith('다') && word.length > 2 ? word.slice(0, -1) : word;
  return out.includes(core) || !/[가-힣]/.test(out) ? null : out;
}
