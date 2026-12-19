// Offline checks for writing practice: sentence endings that fit the chosen style, and length.
// Plain rules, no AI: the notes are hints, not grades.

import { t } from './i18n';
import { exactSpans, usesWord } from './korean-match';

export type WritingStyle = 'haeyo' | 'handa';
export type WritingFormat = 'sentences' | 'paragraph';
export type StyleNote = { sentence: number; text: string; level: 'error' | 'note'; why: string };
export type OfflineChecks = {
  sentences: number;
  chars: number;
  notes: StyleNote[];
  length: string | null; // a hint about length, or null when it's fine
};

// Sentences end at . ? ! or a line break (with any closing quotes/brackets after)
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.?!。…]+["'”’)\]]*)\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[가-힣]/.test(s));
}

// 글자 수: spaces count, line breaks don't (TOPIK counts it this way)
export const countChars = (text: string) => text.replace(/\n/g, '').length;

// The sentence's last Korean letters, without punctuation, quotes or emoji
const ending = (s: string) => s.replace(/[^가-힣]+$/u, '');

type Rule = { test: RegExp; why: string };

const HANDA_WRONG: Rule[] = [
  { test: /(요|죠)$/, why: t('해요체 ending (…요); 한다체 ends in …다', '해요체 어미 (…요)예요. 한다체는 …다로 끝나요') },
  { test: /(니다|니까)$/, why: t('합니다 style; 한다체 uses …다 / …니?', '합니다체예요. 한다체는 …다 / …니?를 써요') },
  { test: /(거든|잖아|더라고|는데|은데|ㄴ데|네)$/, why: t('spoken ending; in writing end with …다', '말할 때 쓰는 어미예요. 글에서는 …다로 끝내요') },
  { test: /(어|아|해|야|지)$/, why: t('반말 ending; 한다체 uses …다 (e.g. 간다, 좋다)', '반말 어미예요. 한다체는 …다를 써요 (예: 간다, 좋다)') },
];
const HANDA_OK = /(다|까|가|자|라|냐|니)$/;

export function checkStyle(text: string, style: WritingStyle): StyleNote[] {
  const notes: StyleNote[] = [];
  splitSentences(text).forEach((s, n) => {
    const e = ending(s);
    if (!e) return;
    const add = (level: StyleNote['level'], why: string) => notes.push({ sentence: n, text: s, level, why });
    if (style === 'haeyo') {
      if (/(요|죠)$/.test(e)) return;
      if (/(니다|니까)$/.test(e)) add('note', t('합니다 style: polite, but this practice is 해요체', '합니다체: 공손하지만 이 연습은 해요체예요'));
      else if (/다$/.test(e)) add('error', t('한다체 / dictionary form; 해요체 ends in …요', '한다체 / 기본형이에요. 해요체는 …요로 끝나요'));
      else add('error', t('no 해요체 ending (…요)', '해요체 어미 (…요)가 없어요'));
      return;
    }
    if (/(니다|니까)$/.test(e) || /(요|죠)$/.test(e)) {
      add('error', HANDA_WRONG.find((r) => r.test.test(e))!.why);
      return;
    }
    if (HANDA_OK.test(e)) return;
    const rule = HANDA_WRONG.find((r) => r.test.test(e));
    add('error', rule ? rule.why : t('no 한다체 ending (…다)', '한다체 어미 (…다)가 없어요'));
  });
  return notes;
}

// sentences = one sentence per word chip; paragraph = 3 to 5 sentences
export function lengthHint(sentences: number, format: WritingFormat, chips: number): string | null {
  if (format === 'sentences') {
    return sentences < chips ? t(`${chips - sentences} more sentence${chips - sentences === 1 ? '' : 's'}: one for each word`, `${chips - sentences}문장 더: 단어마다 한 문장씩`) : null;
  }
  if (sentences < 3) return t('Aim for 3–5 sentences', '3–5문장을 목표로 해요');
  if (sentences > 5) return t('A bit long: 3–5 sentences is the goal', '조금 길어요: 3–5문장이 목표예요');
  return null;
}

export function runChecks(text: string, style: WritingStyle, format: WritingFormat, chips: number): OfflineChecks {
  const sentences = splitSentences(text).length;
  return { sentences, chars: countChars(text), notes: checkStyle(text, style), length: lengthHint(sentences, format, chips) };
}

// ---------- Before and after the AI check ----------

// A full sentence = 2 or more words, some of them Korean. Ends at . ? ! (also without a space after it,
// but not inside a number like 3.5) or a line break.
export function fullSentences(text: string): number {
  return text
    .split(/[.?!。…]+["'”’)\]]*(?!\d)|\n+/)
    .filter((s) => /[가-힣]/.test(s) && s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= 2)
    .length;
}

// How many full sentences the AI check needs: 2, or 1 when there's only one target word
export const sentencesNeeded = (chips: number) => (chips === 1 ? 1 : 2);
export const longEnough = (text: string, chips: number) => fullSentences(text) >= sentencesNeeded(chips);

const NOUNS_IN_DA = new Set(['바다', '판다', '수다', '소다', '사이다', '베란다']); // end in 다, but aren't dictionary forms

// Only ever typed as its dictionary form (쑥스럽다), never in another form
function onlyDictionaryForm(text: string, word: string): boolean {
  if (!word.endsWith('다') || NOUNS_IN_DA.has(word)) return false;
  const spans = exactSpans(text, word);
  if (!spans.length) return false;
  let rest = '';
  let from = 0;
  for (const [a, b] of spans) {
    rest += `${text.slice(from, a)}\n`;
    from = b;
  }
  return !usesWord(rest + text.slice(from), word);
}

// A word the AI check called wrong: is it a real mistake with the word (so it becomes tricky)?
// Not when it was only typed in its dictionary form (unless it was the wrong word), and not when every
// fix that touches it is style or spacing. Wrong with no fix of its own still counts.
export function isWordMistake(text: string, word: string, corrections: { original: string; fixed: string; type: string }[]): boolean {
  const types = corrections.filter((x) => usesWord(x.original, word) || usesWord(x.fixed, word)).map((x) => x.type);
  if (types.includes('word choice')) return true;
  if (onlyDictionaryForm(text, word)) return false;
  return !types.length || types.some((type) => type !== 'style' && type !== 'spacing');
}
