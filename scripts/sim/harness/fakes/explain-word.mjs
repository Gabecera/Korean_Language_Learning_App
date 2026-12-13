// Stands in for src/lib/explain-word.ts (the explain-word Edge Function). No network: a fake
// answer shaped like the real one, marked fake.
import { lookUpBuilt } from '../dictionary.mjs';

export async function explainWord(word) {
  const w = lookUpBuilt(word);
  if (!w) return { error: 'Not found (simulator).', fake: true };
  return { meaning: w.meaning, example: w.example_ko, note: '', fake: true };
}
