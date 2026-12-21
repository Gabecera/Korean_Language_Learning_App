// Free play Part 2 (docs/plans/free-play.md): the bots that played Free play on weekends, against the same seed
// without it.
//   node scripts/sim/harness/free-play-table.mjs <run with --free-play> <same seed without>
// Both are folder names in scripts/sim/runs/ (or paths). Prints one table and appends it to the first run's compare.md.
// Night = days.csv's minutes (the evening session; Free play is in the afternoon and not in it), from the first
// Free play day on. Homework night = a night with time in the homework screen (`hwMin`).
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUNS = join(import.meta.dirname, '..', 'runs');
const dirOf = (name) => (existsSync(name) ? name : join(RUNS, name));
const [onRun, offRun] = process.argv.slice(2);
if (!onRun || !offRun) {
  console.error('Usage: node scripts/sim/harness/free-play-table.mjs <run with --free-play> <same seed without>');
  process.exit(1);
}
const LIMIT = 45;
const read = (dir, bot) => JSON.parse(readFileSync(join(dirOf(dir), `${bot}-report.json`), 'utf8'));
const bots = readdirSync(dirOf(onRun)).filter((f) => f.endsWith('-report.json')).map((f) => f.replace('-report.json', ''))
  .filter((b) => read(onRun, b).freePlay?.length).sort();
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const one = (x) => (x == null ? '–' : (Math.round(x * 10) / 10).toString());
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');

const L = ['Free play on weekends (20 min, Sat + Sun afternoons) vs the same seed without', ''];
L.push('| Bot | Free play | Right | Longest night (with / without) | Nights over 45 min (with / without) | Homework night, avg min (with / without) | Homework nights | Homework min, all nights | Avg night |');
L.push('|---|---|---|---|---|---|---|---|---|');
for (const bot of bots) {
  const a = read(onRun, bot);
  const b = read(offRun, bot);
  const fp = a.freePlay;
  const from = fp[0].date;
  const nights = (r) => r.days.filter((d) => d.date >= from && d.studied);
  const na = nights(a);
  const nb = nights(b);
  const longest = (ns) => Math.max(0, ...ns.map((d) => d.minutes));
  const over = (ns) => ns.filter((d) => d.minutes > LIMIT).length;
  const hw = (ns) => ns.filter((d) => d.hwMin > 0);
  const cards = fp.reduce((n, x) => n + x.cards, 0);
  const right = fp.reduce((n, x) => n + x.right, 0);
  const ahead = fp.reduce((n, x) => n + x.ahead, 0);
  const minutes = fp.reduce((n, x) => n + x.minutes, 0);
  L.push(`| ${bot} | ${fp.length} afternoons · ${Math.round(minutes)} min · ${cards} cards (${ahead} ahead) | ${pct(right, cards)} | ${longest(na)} / ${longest(nb)} min | ${over(na)} / ${over(nb)} | ${one(avg(hw(na).map((d) => d.hwMin)))} / ${one(avg(hw(nb).map((d) => d.hwMin)))} | ${hw(na).length} / ${hw(nb).length} | ${Math.round(hw(na).reduce((n, d) => n + d.hwMin, 0))} / ${Math.round(hw(nb).reduce((n, d) => n + d.hwMin, 0))} | ${one(avg(na.map((d) => d.minutes)))} / ${one(avg(nb.map((d) => d.minutes)))} min |`);
}
const text = L.join('\n');
console.log(text);
appendFileSync(join(dirOf(onRun), 'compare.md'), `\n${text}\n`);
