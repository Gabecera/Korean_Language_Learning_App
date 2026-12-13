// The bot's built course words (built/<bot>.json), used by the fake dictionary and AI fakes
import { readFileSync } from 'node:fs';

let byWord;
export function lookUpBuilt(word) {
  if (!byWord) {
    const course = JSON.parse(readFileSync(process.env.SIM_COURSE, 'utf8'));
    const all = [...course.words, ...(course.import_on_day_1?.words ?? [])];
    byWord = new Map(all.map((w) => [w.word, w]));
  }
  return byWord.get(String(word).trim()) ?? null;
}
