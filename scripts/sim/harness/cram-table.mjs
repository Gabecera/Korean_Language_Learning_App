// Batch 6: Marcus's exam scores with and without the Cram button, side by side.
//   node scripts/sim/harness/cram-table.mjs <run with cramming> <run with --marcus-no-cram>
// Both are folder names in scripts/sim/runs/ (or paths). Prints the table and appends it to the first run's compare.md.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUNS = join(import.meta.dirname, '..', 'runs');
const dirOf = (name) => (existsSync(name) ? name : join(RUNS, name));
const [withRun, withoutRun] = process.argv.slice(2);
if (!withRun || !withoutRun) {
  console.error('Usage: node scripts/sim/harness/cram-table.mjs <run with cramming> <run with --marcus-no-cram>');
  process.exit(1);
}
const read = (dir) => JSON.parse(readFileSync(join(dirOf(dir), 'marcus-report.json'), 'utf8'));
const a = read(withRun);
const b = read(withoutRun);
const p = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const d = (x, y) => (x == null || y == null ? '–' : `${x - y >= 0 ? '+' : ''}${Math.round((x - y) * 100)}`);
const pad = (s, n) => String(s).padEnd(n);
// Expected / earned as the app shows them: never above 99%
const cap = (x) => (x == null ? x : Math.min(0.99, Math.round(x * 100) / 100));
const crams = new Map((a.batch6?.crams ?? []).map((c) => [c.examId, c]));

const L = ['Marcus: exam scores with and without cramming (bot score = his hidden memory on the test; expected = the app\'s forecast on exam day)', ''];
L.push(`${pad('Exam', 22)}${pad('date', 12)}${pad('crammed (earned)', 22)}${pad('bot score: cram / no cram', 28)}${pad('Δ', 6)}${pad('expected: cram / no cram', 27)}Δ`);
const rows = [];
for (const e of a.exams) {
  const x = b.exams.find((z) => z.exam === e.exam && z.date === e.date);
  const c = [...crams.values()].find((z) => z.exam === e.exam && z.date < e.date && z.date >= new Date(Date.parse(e.date) - 2 * 86_400_000).toISOString().slice(0, 10));
  rows.push({ e, x });
  L.push(`${pad(e.exam.slice(0, 21), 22)}${pad(e.date, 12)}${pad(c ? `${c.minutes} min, ${p(cap(c.before))}→${p(cap(c.after))}` : '–', 22)}${pad(`${p(e.score)} / ${p(x?.score)}`, 28)}${pad(d(e.score, x?.score), 6)}${pad(`${p(cap(e.forecast))} / ${p(cap(x?.forecast))}`, 27)}${d(cap(e.forecast), cap(x?.forecast))}`);
}
const both = rows.filter((r) => r.x);
const avg = (f) => (both.length ? both.reduce((s, r) => s + f(r), 0) / both.length : null);
L.push('', `Average bot score ${p(avg((r) => r.e.score))} with cramming, ${p(avg((r) => r.x.score))} without (${d(avg((r) => r.e.score), avg((r) => r.x.score))} points) over ${both.length} exams.`);
const text = L.join('\n');
console.log(text);
appendFileSync(join(dirOf(withRun), 'compare.md'), `\n\`\`\`\n${text}\n\`\`\`\n`);
