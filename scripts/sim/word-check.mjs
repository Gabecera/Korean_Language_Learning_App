// Does an example sentence contain its word? Shared by build-courses.mjs and report-courses.mjs.
//
// 1. The app's own matcher (src/lib/korean-match.ts) looks for the word in the sentence.
// 2. If it says no, the form the model said it used (form_in_sentence) may still pass, strictly:
//    - the form must appear in the sentence (spaces don't matter);
//    - nouns and other non-verbs: the form starts with the whole word (회의 → 회의에서);
//    - verbs and adjectives: the form starts with the whole stem except its last syllable, and that
//      last syllable may only change the way irregular verbs do:
//        same first consonant, the final consonant may change or drop (듣 → 들, 돕 → 도, 낫 → 나, 가 → 갔),
//        and the vowel may contract (하 → 해, 오 → 와, 우 → 워, 이 → 여, 되 → 돼, 쓰 → 써, 그렇 → 그래,
//        honorific 시 → 세: 계시다 → 계세요);
//      르 stems: the syllable before 르 may gain ㄹ and 르 becomes 라/러 (모르 → 몰라).
//    So 변화하다 ← 변해요 or 촉발되다 ← 촉발했어요 fail: a different word was used.

process.removeAllListeners('warning'); // Node notes that the .ts file has no "type"; harmless
const { usesWord } = await import('../../src/lib/korean-match.ts');

const BASE = 0xac00;
const isSyllable = (ch) => !!ch && ch.charCodeAt(0) >= BASE && ch.charCodeAt(0) <= 0xd7a3;
const jamo = (ch) => {
  const n = ch.charCodeAt(0) - BASE;
  return { i: Math.floor(n / 588), m: Math.floor((n % 588) / 28), f: n % 28 };
};
const RIEUL_INITIAL = 5;
const RIEUL_FINAL = 8;
// Vowel contractions (Unicode vowel numbers): ㅏ→ㅐ, ㅓ→ㅐ, ㅑ→ㅒ, ㅕ→ㅖ, ㅗ→ㅘ, ㅜ→ㅝ, ㅣ→ㅕ, ㅡ→ㅓ/ㅏ, ㅚ→ㅙ
const CONTRACT = { 0: [1], 4: [1], 2: [3], 6: [7], 8: [9], 13: [14], 20: [6], 18: [4, 0], 11: [10] };

const NOUNISH = new Set(['noun', 'pronoun', 'numeral', 'counter', 'determiner']);
const squash = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, '');

// May `got` stand for the stem's last syllable `want`?
function lastSyllableOk(want, got) {
  if (want === got) return true;
  if (!isSyllable(want) || !isSyllable(got)) return false;
  const a = jamo(want);
  const b = jamo(got);
  if (a.i !== b.i) return false;
  if (want === '시' && b.m === 5) return true; // honorific -시- + 어요 → 세요 (계시다 → 계세요)
  return a.m === b.m || (CONTRACT[a.m] ?? []).includes(b.m);
}

// Strict check of a stated form against the word (exported for the tests)
export function formMatchesWord(form, word, pos) {
  const f = squash(form);
  const w = squash(word);
  if (!f || !w) return false;
  const verb = !NOUNISH.has(pos) && w.length > 1 && w.endsWith('다');
  if (!verb) return f.startsWith(w);
  const stem = w.slice(0, -1);
  const last = stem.at(-1);
  if (last === '르' && stem.length >= 2) {
    const before = stem.at(-2);
    const head = stem.slice(0, -2);
    if (!f.startsWith(head)) return false;
    const p = f[head.length];
    const n = f[head.length + 1];
    if (!isSyllable(p) || !isSyllable(before)) return false;
    const pj = jamo(p);
    const bj = jamo(before);
    const beforeOk = pj.i === bj.i && pj.m === bj.m && (pj.f === bj.f || pj.f === RIEUL_FINAL);
    if (beforeOk && (n === '르' || (isSyllable(n) && jamo(n).i === RIEUL_INITIAL))) return true;
  }
  const head = stem.slice(0, -1);
  return f.startsWith(head) && lastSyllableOk(last, f[head.length]);
}

// w: { word, pos, example_ko, form_in_sentence }
export function sentenceHasWord(w) {
  if (usesWord(w.example_ko, w.word)) return true;
  return squash(w.example_ko).includes(squash(w.form_in_sentence)) && formMatchesWord(w.form_in_sentence, w.word, w.pos);
}
