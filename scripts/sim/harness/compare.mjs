// --compare: two runs side by side. Each check's PASS/FAIL comes from the two summary.md files; the key
// numbers come from each run's <bot>-report.json / <bot>-restore.json (exact, not parsed from text).
// Lower is better for every number here except where `better: 'higher'`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { backlog, examRows, expectedStreak } from './report.mjs';

const NAMES = ['1. No crashes or errors', '2. Sync', '3. Restore', '4. Daily limits + backlog', '5. Streak',
  '6. Exams: forecast vs score', '7. Danny: limits + speed', '8. Rosa: hospital homework', '9. Same seed, same summary'];

function results(dir) {
  const f = join(dir, 'summary.md');
  if (!existsSync(f)) throw new Error(`No summary.md in ${dir}`);
  const out = {};
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = /^\| (\d)\. .*? \| \*\*(PASS|FAIL|SKIP)\*\* \| (.*) \|$/.exec(line);
    if (m) out[m[1]] = { result: m[2], why: m[3] };
  }
  return out;
}
function load(dir) {
  const files = readdirSync(dir);
  const reports = files.filter((f) => /^[a-z]+-report\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const restores = files.filter((f) => /^[a-z]+-restore\.json$/.test(f)).map((f) => ({ bot: f.split('-')[0], ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
  return { reports, restores, checks: results(dir) };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
function numbers({ reports, restores }) {
  const by = (bot) => reports.find((r) => r.bot === bot);
  const exams = examRows(reports).filter((e) => e.gap != null);
  const streakOff = (r) => {
    const done = new Set(r.days.filter((d) => d.done).map((d) => d.date));
    return r.days.filter((d) => expectedStreak(done, d.date, new Set(r.awayDays ?? [])) !== d.streak).length;
  };
  // Over the review limit by choice (the exam words offered past it, or "+5 min a night" on) doesn't count
  const overLimit = (r) => r.limits.byDate.filter((d) => d.new > r.limits.newPerDay || (r.limits.reviewsPerDay != null && d.reviews > r.limits.reviewsPerDay && !d.examYes)).length;
  const firstLooks = (r) => r.timings.filter((t) => t.first).map((t) => t.ms);
  const rosa = by('rosa');
  const late = rosa ? (() => {
    const block = rosa.away.find((a) => a.reason === 'hospital');
    if (!block) return null;
    const newer = rosa.sets.filter((s) => s.date > block.to);
    return newer.filter((s) => {
      const end = new Date(Date.parse(s.date) + 7 * 86_400_000).toISOString().slice(0, 10);
      return !rosa.homeOffers.some((o) => o.date >= s.date && o.date < end && o.next === 'homework' && s.app.includes(o.tonight));
    }).length;
  })() : null;
  const rows = [
    ['1', 'errors logged', sum(reports.map((r) => r.errors.console.length + r.errors.rejections.length))],
    ['2', 'rows not matching the test project', sum(reports.flatMap((r) => r.sync.map((t) => t.missingCount + t.extraCount))) + sum(reports.map((r) => r.syncQueueLeft))],
    ['3', 'cards different after restore', restores.length ? sum(restores.map((x) => x.cards.original - x.cards.matched)) : null],
    ['4', 'days over a daily limit', sum(reports.map(overLimit))],
    ...[['tom', 'away'], ['rosa', 'hospital']].map(([bot, reason]) => {
      const b = by(bot) && backlog(by(bot), reason);
      return ['4', `${bot}: days to clear the backlog`, b ? (b.days ?? b.daysLeft + 1) : null];
    }),
    ['4', 'most reviews in a day (any bot)', Math.max(0, ...reports.flatMap((r) => r.limits.byDate.map((d) => d.reviews)))],
    ['5', 'days the streak differs from the rule', sum(reports.map(streakOff))],
    ['6', 'exams more than 15 points off', exams.filter((e) => Math.abs(e.gap) > 0.15).length],
    ['6', 'average gap, forecast vs score (points)', exams.length ? Math.round(sum(exams.map((e) => Math.abs(e.gap))) / exams.length * 100) : null],
    ['7', 'Danny: today() slowest first look (ms)', by('danny') ? Math.round(Math.max(...firstLooks(by('danny')))) : null],
    ['8', 'Rosa: newer sets late to Home', late],
  ];
  return rows.map(([check, what, value]) => ({ check, what, value }));
}

// Streaks, old run vs new (bot findings Batch 2): longest, at the end, and around Rosa's hospital stay
function streakTable(oldReports, newReports) {
  const pad = (s, n) => String(s).padEnd(n);
  const L = [`${pad('Streaks (old → new)', 22)}${pad('longest', 14)}${pad('at the end', 14)}around the hospital stay`];
  for (const bot of ['rosa', 'danny', 'marcus']) {
    const o = oldReports.find((r) => r.bot === bot);
    const n = newReports.find((r) => r.bot === bot);
    if (!o || !n) continue;
    const longest = (r) => Math.max(0, ...r.days.map((d) => d.streak));
    const end = (r) => r.days.at(-1)?.streak ?? 0;
    let around = '';
    const block = n.away.find((a) => a.reason === 'hospital');
    if (block) {
      const on = (r, date) => r.days.find((d) => d.date === date)?.streak ?? '–';
      const before = new Date(Date.parse(block.from) - 86_400_000).toISOString().slice(0, 10);
      const after = new Date(Date.parse(block.to) + 86_400_000).toISOString().slice(0, 10);
      around = [['day before', before], ['last day', block.to], ['day after', after]]
        .map(([what, date]) => `${what} ${on(o, date)} → ${on(n, date)}`).join(', ');
    }
    L.push(`${pad(bot, 22)}${pad(`${longest(o)} → ${longest(n)}`, 14)}${pad(`${end(o)} → ${end(n)}`, 14)}${around}`);
  }
  return L.join('\n');
}

// Biggest day after a break, old run vs new (bot findings Batch 3, comeback spreading). A break = 2+ days
// in a row the bot didn't study (the app's rule: 2+ study days with no studying). For each bot: the most
// Today's review answers in one day within 7 days of coming back, and the most cards still due at the end
// of those days.
const addDays = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
export function afterBreaks(r) {
  const backs = [];
  let off = 0;
  for (const d of r.days) {
    if (!d.studied) off++;
    else {
      if (off >= 2) backs.push(d.date);
      off = 0;
    }
  }
  const reviewsOn = new Map(r.limits.byDate.map((x) => [x.date, x.reviews]));
  let biggest = null;
  let due = 0;
  for (const back of backs) {
    for (let i = 0; i < 7; i++) {
      const date = addDays(back, i);
      const n = reviewsOn.get(date) ?? 0;
      if (!biggest || n > biggest.reviews) biggest = { date, reviews: n, back };
      due = Math.max(due, r.days.find((d) => d.date === date)?.dueLeft ?? 0);
    }
  }
  return { breaks: backs.length, biggest, due };
}
function breakTable(oldReports, newReports) {
  const pad = (s, n) => String(s).padEnd(n);
  const L = [`${pad('Biggest day after a break (old → new)', 40)}${pad('breaks', 9)}${pad('reviews in a day', 30)}most due at day end`];
  for (const n of newReports) {
    const o = oldReports.find((r) => r.bot === n.bot);
    if (!o) continue;
    const x = afterBreaks(o);
    const y = afterBreaks(n);
    const when = (z) => (z.biggest ? `${z.biggest.reviews} (${z.biggest.date.slice(5)})` : '–');
    const limit = n.limits.reviewsPerDay != null ? ` · limit ${n.limits.reviewsPerDay}` : '';
    L.push(`${pad(`${n.bot}${limit}`, 40)}${pad(`${x.breaks} → ${y.breaks}`, 9)}${pad(`${when(x)} → ${when(y)}`, 30)}${x.due} → ${y.due}`);
  }
  return L.join('\n');
}

export function compareRuns(oldDir, newDir) {
  const a = load(oldDir);
  const b = load(newDir);
  const L = [];
  // Only bots in both runs count for the numbers
  const oldBots = a.reports.map((r) => r.bot);
  const newBots = b.reports.map((r) => r.bot);
  const both = oldBots.filter((x) => newBots.includes(x));
  for (const run of [a, b]) {
    run.reports = run.reports.filter((r) => both.includes(r.bot));
    run.restores = run.restores.filter((x) => both.includes(x.bot ?? ''));
  }
  const pad = (s, n) => String(s).padEnd(n);
  let better = 0;
  let worse = 0;
  L.push(`Compare: ${oldDir.split('/').pop()} (old) → ${newDir.split('/').pop()} (new)`);
  const variants = [...new Set(b.reports.map((r) => r.variant).filter(Boolean))];
  if (oldBots.join() !== newBots.join()) L.push(`Different bots: old ${oldBots.join(', ')}; new ${newBots.join(', ')}. Numbers use only ${both.join(', ') || 'no bot'}; PASS/FAIL is for each whole run.`);
  if (variants.length) L.push(`New run is a variant: ${variants.join(', ')}.`);
  L.push('');
  L.push(`${pad('Check', 32)}${pad('Old', 6)}${pad('New', 6)}`);
  for (let i = 1; i <= 9; i++) {
    const o = a.checks[i]?.result ?? '–';
    const n = b.checks[i]?.result ?? '–';
    const mark = o === n ? '' : o === 'FAIL' && n === 'PASS' ? '  ✓ better' : o === 'PASS' && n === 'FAIL' ? '  ✗ worse' : '  (changed)';
    if (mark.includes('better')) better++;
    if (mark.includes('worse')) worse++;
    L.push(`${pad(NAMES[i - 1], 32)}${pad(o, 6)}${pad(n, 6)}${mark}`);
  }
  L.push('', `${pad('Key numbers (lower is better)', 50)}${pad('Old', 8)}${pad('New', 8)}`);
  const na = numbers(a);
  const nb = numbers(b);
  for (const x of na) {
    const y = nb.find((z) => z.what === x.what);
    const o = x.value;
    const n = y?.value ?? null;
    // Timings in ms vary from run to run on the Mac: only a big change counts
    const same = o === n || (/\(ms\)/.test(x.what) && Math.abs(n - o) <= Math.max(20, o * 0.5));
    const mark = o == null || n == null || same ? '' : n < o ? '  ✓ better' : '  ✗ worse';
    if (mark.includes('better')) better++;
    if (mark.includes('worse')) worse++;
    L.push(`${pad(`${x.check}. ${x.what}`, 50)}${pad(o ?? '–', 8)}${pad(n ?? '–', 8)}${mark}`);
  }
  L.push('', streakTable(a.reports, b.reports));
  L.push('', breakTable(a.reports, b.reports));
  L.push('', `${better} better, ${worse} worse.`);
  return `${L.join('\n')}\n`;
}
