// src/lib/krdict.ts with its network functions replaced (they call the krdict Edge Function).
// Everything else (containsWord, the Sense type) is the real file. The bot's built words are the
// dictionary: a word in its course file is "found" with its built meaning, level and sentence.
import { lookUpBuilt } from '../dictionary.mjs';
// eslint-disable-next-line import/no-unresolved -- 'sim-real:' is resolved by harness/build.mjs
export * from 'sim-real:krdict';

const LEVEL = { 초급: '초급', 중급: '중급', 고급: '고급' };

export async function searchWord(word) {
  const w = lookUpBuilt(word);
  if (!w) return [];
  return [{ code: `sim-${w.id}`, word: w.word, order: '1', en: w.meaning, enDef: w.meaning, ko: '', pron: '', level: LEVEL[w.level] ?? '', origin: '', fake: true }];
}
export async function examplesFor(sense) {
  const w = lookUpBuilt(sense.word);
  return w ? [w.example_ko] : [];
}
export async function sentencesWith() {
  return [];
}
export async function entryExamples() {
  return [];
}
export async function examplesWith() {
  return [];
}
