// Offline checks for writing practice: sentence endings that fit the chosen style, and length.
// Plain rules, no AI: the notes are hints, not grades.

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
  { test: /(요|죠)$/, why: '해요체 ending (…요); 한다체 ends in …다' },
  { test: /(니다|니까)$/, why: '합니다 style; 한다체 uses …다 / …니?' },
  { test: /(거든|잖아|더라고|는데|은데|ㄴ데|네)$/, why: 'spoken ending; in writing end with …다' },
  { test: /(어|아|해|야|지)$/, why: '반말 ending; 한다체 uses …다 (e.g. 간다, 좋다)' },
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
      if (/(니다|니까)$/.test(e)) add('note', '합니다 style: polite, but this practice is 해요체');
      else if (/다$/.test(e)) add('error', '한다체 / dictionary form; 해요체 ends in …요');
      else add('error', 'no 해요체 ending (…요)');
      return;
    }
    if (/(니다|니까)$/.test(e) || /(요|죠)$/.test(e)) {
      add('error', HANDA_WRONG.find((r) => r.test.test(e))!.why);
      return;
    }
    if (HANDA_OK.test(e)) return;
    const rule = HANDA_WRONG.find((r) => r.test.test(e));
    add('error', rule ? rule.why : 'no 한다체 ending (…다)');
  });
  return notes;
}

// sentences = one sentence per word chip; paragraph = 3 to 5 sentences
export function lengthHint(sentences: number, format: WritingFormat, chips: number): string | null {
  if (format === 'sentences') {
    return sentences < chips ? `${chips - sentences} more sentence${chips - sentences === 1 ? '' : 's'}: one for each word` : null;
  }
  if (sentences < 3) return 'Aim for 3–5 sentences';
  if (sentences > 5) return 'A bit long: 3–5 sentences is the goal';
  return null;
}

export function runChecks(text: string, style: WritingStyle, format: WritingFormat, chips: number): OfflineChecks {
  const sentences = splitSentences(text).length;
  return { sentences, chars: countChars(text), notes: checkStyle(text, style), length: lengthHint(sentences, format, chips) };
}
