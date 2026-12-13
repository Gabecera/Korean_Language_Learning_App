// Free report on the built bot courses (no API calls): reads scripts/sim/courses/built/*.json.
// Run from the project folder:  node scripts/sim/report-courses.mjs [bot ...]
// Per course: words per unit vs vocab_target, duplicate words, example sentences without their word,
// the weeks of homework / quizzes / midterm / final, modeled units, and the day-1 import size.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sentenceHasWord } from './word-check.mjs';

const COURSES = join(dirname(fileURLToPath(import.meta.url)), 'courses');
const BUILT = join(COURSES, 'built');

const wanted = process.argv.slice(2);
const bots = readdirSync(BUILT)
  .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
  .map((f) => f.slice(0, -5))
  .filter((b) => !wanted.length || wanted.includes(b));
if (!bots.length) {
  console.log('No built courses found.');
  process.exit(1);
}

const weeks = (list) => [...new Set(list.map((x) => x.week))].sort((a, b) => a - b).join(', ') || '–';
const totals = { words: 0, target: 0, dupes: 0, noWord: 0 };
let allClean = true;

for (const bot of bots) {
  const d = JSON.parse(readFileSync(join(BUILT, `${bot}.json`), 'utf8'));
  const srcPath = join(COURSES, d.source_file);
  const target = existsSync(srcPath) ? JSON.parse(readFileSync(srcPath, 'utf8')).vocab_target : {};
  const unitTarget = d.units.reduce((s, u) => s + u.target, 0);

  const all = [...d.words, ...(d.import_on_day_1?.words ?? [])];
  const counts = new Map();
  for (const w of all) counts.set(w.word, (counts.get(w.word) ?? 0) + 1);
  const dupes = [...counts].filter(([, n]) => n > 1);
  const noWord = all.filter((w) => !sentenceHasWord(w));

  console.log(`\n===== ${bot} (${d.level_band}) =====`);
  console.log(`Words: ${d.words.length} of ${unitTarget} planned (vocab_target total ${target.total ?? '?'}, ${target.per_unit ?? target.per_week ?? '?'} a unit)`);
  for (const u of d.units) {
    const n = u.word_ids.length;
    console.log(`  ${u.key.padEnd(14)} wk ${String(u.week).padStart(2)}  ${String(n).padStart(3)}/${u.target}${n < u.target ? ' short' : '      '}${u.modeled ? '  modeled' : ''}`);
  }
  console.log(`Duplicate words: ${dupes.length ? dupes.map(([w, n]) => `${w} ×${n}`).join(', ') : 'none'}`);
  console.log(`Sentences without their word: ${noWord.length ? '' : 'none'}`);
  for (const w of noWord) console.log(`  ${w.id} ${w.word}: ${w.example_ko}`);
  console.log(`Homework: ${d.homework_sets.length} sets, weeks ${weeks(d.homework_sets)}`);
  for (const type of ['quiz', 'midterm', 'final', 'other']) {
    const list = d.assessments.filter((a) => a.type === type);
    if (!list.length && type !== 'other') console.log(`${type[0].toUpperCase() + type.slice(1)}: none`);
    if (!list.length) continue;
    if (type === 'quiz') console.log(`Quizzes: ${list.length}, weeks ${weeks(list)}`);
    else for (const a of list) console.log(`${type[0].toUpperCase() + type.slice(1)}: week ${a.week}${a.day ? ` ${a.day}` : ''}, ${a.name}, ${a.covers.length} units, ${a.word_ids.length} words${a.modeled ? ' (modeled)' : ''}`);
  }
  const modeled = d.units.filter((u) => u.modeled).map((u) => u.key);
  console.log(`Modeled units: ${modeled.length ? modeled.join(', ') : 'none'}`);
  if (d.import_on_day_1) console.log(`Day-1 import: ${d.import_on_day_1.words.length} words ${JSON.stringify(d.import_on_day_1.how_made?.level_mix ?? {})}`);

  totals.words += all.length;
  totals.target += unitTarget;
  totals.dupes += dupes.length;
  totals.noWord += noWord.length;
  if (dupes.length || noWord.length) allClean = false;
}

console.log(`\nAll ${bots.length} courses: ${totals.words} words (incl. imports), ${totals.dupes} duplicates, ${totals.noWord} sentences without their word ${allClean ? '✓' : '✗'}`);
process.exit(allClean ? 0 : 1);
