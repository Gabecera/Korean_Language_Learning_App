import type { Word } from '../data/words';
import { blankOut } from './korean-match';

// The 5 rounds of "I mix it up with another word" (docs/plans/tricky-word-hooks.md Part 2): 2 by ear, then 3 by
// meaning. A meaning round is a word's own example sentence with the word blanked out; when that can't be done, or
// that sentence was already used, it's the English meaning.
export type Round = { answer: 0 | 1; kind: 'ear' | 'sentence' | 'meaning'; text: string }; // answer = which of the pair

const shuffle = <T>(xs: T[], random: () => number): T[] => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

export function mixupRounds(pair: [Word, Word], random: () => number = Math.random): Round[] {
  const coin = (): 0 | 1 => (random() < 0.5 ? 0 : 1);
  // Both words come up by meaning; the one that does only once is sure to come up by ear too, so each is the
  // answer at least twice
  const twice = coin();
  const once = twice === 0 ? 1 : 0;
  const ear = shuffle<0 | 1>([once, coin()], random);
  const meaning = shuffle<0 | 1>([twice, twice, once], random);
  const same = pair[0].meaning.trim().toLowerCase() === pair[1].meaning.trim().toLowerCase();
  const used = new Set<number>();
  return [
    ...ear.map((answer): Round => ({ answer, kind: 'ear', text: '' })),
    ...meaning.map((answer): Round => {
      const w = pair[answer];
      const blanked = used.has(answer) ? null : blankOut(w.sentenceKo, w.word, pair[answer === 0 ? 1 : 0].word);
      if (blanked) {
        used.add(answer);
        return { answer, kind: 'sentence', text: blanked };
      }
      // Two words with the same English can't be told apart by it: by ear instead
      return same || !w.meaning.trim() ? { answer, kind: 'ear', text: '' } : { answer, kind: 'meaning', text: w.meaning };
    }),
  ];
}
