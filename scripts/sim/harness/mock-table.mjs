// Mock test (docs/plans/mock-test.md): each bot's midterm and final scores with and without mock tests, and what the
// mock nights cost in minutes.
//   node scripts/sim/harness/mock-table.mjs <run> <same seed with --no-mock>
// Both are folder names in scripts/sim/runs/ (or paths). Prints one table and appends it to the first run's compare.md.
// Minutes = days.csv's minutes a night over each midterm's / final's mock window (the 7 nights before it), with mocks
// minus without, averaged over the window's nights.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUNS = join(import.meta.dirname, '..', 'runs');
const dirOf = (name) => (existsSync(name) ? name : join(RUNS, name));
const [onRun, offRun] = process.argv.slice(2);
if (!onRun || !offRun) {
  console.error('Usage: node scripts/sim/harness/mock-table.mjs <run> <run with --no-mock>');
  process.exit(1);
}
const WINDOW = 7;
const bots = readdirSync(dirOf(onRun)).filter((f) => f.endsWith('-report.json')).map((f) => f.replace('-report.json', '')).sort();
const read = (dir, bot) => JSON.parse(readFileSync(join(dirOf(dir), `${bot}-report.json`), 'utf8'));
function minutesOf(dir) {
  const [head, ...rows] = readFileSync(join(dirOf(dir), 'days.csv'), 'utf8').trim().split('\n');
  const cols = head.split(',');
  const m = new Map();
  for (const r of rows) {
    const v = r.split(',');
    m.set(`${v[cols.indexOf('bot')]}|${v[cols.indexOf('date')]}`, Number(v[cols.indexOf('minutes')]) || 0);
  }
  return m;
}
const minOn = minutesOf(onRun);
const minOff = minutesOf(offRun);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const p = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const sign = (x, unit = '') => (x == null ? '–' : `${x >= 0 ? '+' : ''}${x}${unit}`);

const L = ['Mock tests on vs off, same seed (bot score = the bot\'s hidden memory on the test day)', ''];
L.push('| Bot | Exam | Score with mock | Score without | Δ points | Taken | Extra min a night (7 nights before) |');
L.push('|---|---|---|---|---|---|---|');
for (const bot of bots) {
  const a = read(onRun, bot);
  const b = read(offRun, bot);
  const mocks = a.batch6?.mocks ?? [];
  const diaryPath = join(dirOf(onRun), `${bot}-diary.json`);
  const diary = existsSync(diaryPath) ? JSON.parse(readFileSync(diaryPath, 'utf8')) : [];
  const skips = (Array.isArray(diary) ? diary : diary.entries ?? []).filter((x) => x.kind === 'mock' && x.note.startsWith('Not tonight'));
  for (const e of a.exams.filter((x) => ['midterm', 'final'].includes(x.type))) {
    const x = b.exams.find((z) => z.exam === e.exam && z.date === e.date);
    const nights = Array.from({ length: WINDOW }, (_, i) => addDays(e.date, -(i + 1)));
    const extra = nights.reduce((s, d) => s + (minOn.get(`${bot}|${d}`) ?? 0) - (minOff.get(`${bot}|${d}`) ?? 0), 0) / WINDOW;
    const taken = mocks.filter((m) => m.exam === e.exam && m.date < e.date && m.date >= nights.at(-1));
    const skipped = skips.filter((s) => s.note.includes(`for ${e.exam}.`)).length;
    const kinds = `${taken.length ? taken.map((m) => `${m.retest ? 'retest' : 'mock'} ${m.correct}/${m.asked}`).join(', ') : 'none'}${skipped ? ` (${skipped} Not tonight)` : ''}`;
    L.push(`| ${bot} | ${e.exam} | ${p(e.score)} | ${p(x?.score)} | ${x ? sign(Math.round((e.score - x.score) * 100)) : '–'} | ${kinds} | ${sign(Math.round(extra * 10) / 10)} |`);
  }
}
const text = L.join('\n');
console.log(text);
appendFileSync(join(dirOf(onRun), 'compare.md'), `\n${text}\n`);
