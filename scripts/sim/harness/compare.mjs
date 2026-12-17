// --compare: two runs side by side. Each check's PASS/FAIL comes from the two summary.md files; the key
// numbers come from each run's <bot>-report.json / <bot>-restore.json (exact, not parsed from text).
// Lower is better for every number here except where `better: 'higher'`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHECKS, RECALL_GAP, appPct, backlog, examRows, streakWrong, trophyLabel } from './report.mjs';

function results(dir) {
  const f = join(dir, 'summary.md');
  if (!existsSync(f)) throw new Error(`No summary.md in ${dir}`);
  const out = {};
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = /^\| (\d+[ab]?)\. .*? \| \*\*(PASS|FAIL|SKIP|INFO)\*\* \| (.*) \|$/.exec(line);
    if (m) out[m[1]] = { result: m[2], why: m[3] };
  }
  return out;
}
function load(dir) {
  const files = readdirSync(dir);
  // Trophies from the diary ("A ribbon trophy for Midterm."): older runs didn't put them on the exam rows
  const trophyNotes = new Map();
  for (const f of files.filter((x) => /^[a-z]+-diary\.json$/.test(x))) {
    const bot = f.split('-')[0];
    for (const e of JSON.parse(readFileSync(join(dir, f), 'utf8')).entries ?? []) {
      const m = e.kind === 'trophy' && /^A (\w+) trophy for (.+?)(?: \(|\.$)/.exec(e.note);
      if (m) trophyNotes.set(`${bot}|${m[2]}`, m[1]);
    }
  }
  const reports = files.filter((f) => /^[a-z]+-report\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const restores = files.filter((f) => /^[a-z]+-restore\.json$/.test(f)).map((f) => ({ bot: f.split('-')[0], ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
  for (const r of reports) for (const e of r.exams) if (!e.trophy && trophyNotes.has(`${r.bot}|${e.exam}`)) e.oldTrophy = trophyNotes.get(`${r.bot}|${e.exam}`);
  return { reports, restores, checks: results(dir) };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
function numbers({ reports, restores }) {
  const by = (bot) => reports.find((r) => r.bot === bot);
  const exams = examRows(reports).filter((e) => e.gap != null && !e.pretend); // pretend-short exams: forecast capped on purpose (checks 6a/6b leave them out too)
  const streakOff = (r) => streakWrong(r).length;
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
    ['6a', 'exams more than 3 points from the app\'s FSRS recall', exams.some((e) => e.appRecall !== undefined)
      ? exams.filter((e) => e.appRecall != null && Math.abs(e.forecast - e.appRecall) > RECALL_GAP).length : null],
    ['6b', 'exams more than 15 points off the bot score', exams.filter((e) => Math.abs(e.gap) > 0.15).length],
    ['6b', 'average gap, forecast vs score (points)', exams.length ? Math.round(sum(exams.map((e) => Math.abs(e.gap))) / exams.length * 100) : null],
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

// Every exam, old run → new (bot findings Batch 4): the forecast, the app's FSRS recall (old runs: over
// all the class's words), the bot's score and the trophy
function examTable(oldReports, newReports) {
  const pad = (s, n) => String(s).padEnd(n);
  const p = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
  const L = [`${pad('Exams (old → new)', 34)}${pad('forecast', 14)}${pad('FSRS recall', 14)}${pad('bot score', 14)}trophy`];
  for (const n of newReports) {
    const o = oldReports.find((r) => r.bot === n.bot);
    for (const e of n.exams) {
      const x = o?.exams.find((z) => z.exam === e.exam && z.date === e.date);
      const recall = (z) => (z ? p(z.appRecall !== undefined ? z.appRecall : z.avgRecall) : '–');
      const tr = (z) => (z ? (z.trophy ? trophyLabel(z.trophy) : z.oldTrophy ?? '–') : '–');
      const name = `${n.bot} ${e.exam}`.slice(0, 33);
      L.push(`${pad(name, 34)}${pad(`${appPct(x?.forecast)} → ${appPct(e.forecast)}`, 14)}${pad(`${recall(x)} → ${recall(e)}`, 14)}${pad(`${p(x?.score)} → ${p(e.score)}`, 14)}${tr(x)} → ${tr(e)}`);
    }
  }
  L.push('Old forecast = ready ÷ studied words; new = expected score. Old FSRS recall = over all the class\'s words; new = over the app exam\'s Keep words.');
  return L.join('\n');
}

// Words taught vs words in the app (new run): a course word not in the app has to be an Add screen refusal;
// "moved here" = it was already in another group (the starter words) and the bot tapped Move it here
function wordsTable(reports) {
  const pad = (s, n) => String(s).padEnd(n);
  const L = [`${pad('Words (new run)', 16)}${pad('taught', 8)}${pad('in the app', 12)}${pad('moved here', 12)}${pad('linked', 8)}${pad('refused', 9)}${pad('not explained', 15)}moved / linked / refused words`];
  for (const r of reports) {
    const w = r.words;
    if (w?.taught == null) continue;
    const moved = w.moved ?? [];
    const gap = w.taught - w.courseInApp - w.refused.length;
    const linked = w.linked ?? [];
    const names = [...moved.map((x) => `${x.word} (${x.unit}, from ${x.where})`), ...linked.map((x) => `${x.word} (also ${x.unit})`), ...w.refused.map((x) => `${x.word} (${x.unit}) refused`)];
    L.push(`${pad(r.bot, 16)}${pad(w.taught, 8)}${pad(w.courseInApp, 12)}${pad(moved.length, 12)}${pad(linked.length, 8)}${pad(w.refused.length, 9)}${pad(gap, 15)}${names.join(', ') || '–'}`);
  }
  L.push('Taught = words of every class held by the end of the run. In the app includes words moved here.');
  return L.join('\n');
}

// Question 3 (new run): on exam day, the class's words for the quiz vs the app's exam scope
function scopeTable(reports) {
  const pad = (s, n) => String(s).padEnd(n);
  const pick = (r, e) => (r.bot === 'priya' && e.type === 'quiz') || (r.bot === 'rosa' && /1A-[1-4]$/.test(e.exam));
  const L = [`${pad('Exam scope (new run)', 44)}${pad('date', 12)}${pad('not yet', 9)}${pad('taught', 8)}${pad('in app', 8)}${pad('in scope', 10)}${pad('outside', 9)}why outside / not in app`];
  for (const r of reports) {
    for (const e of r.exams.filter((x) => x.scope && pick(r, x))) {
      const sc = e.scope;
      const why = [];
      const byUnit = new Map();
      for (const o of sc.outside) {
        const k = `in ${o.appUnit} (class unit ${o.classUnit}, taught ${o.taught}, added ${o.added}${o.track && o.track !== 'keep' ? `, ${o.track}` : ''}); exam covers ${o.examUnits.join(', ') || 'all'}`;
        byUnit.set(k, (byUnit.get(k) ?? 0) + 1);
      }
      for (const [k, n] of byUnit) why.push(`${n} ${k}`);
      if (sc.missing.length) {
        const late = sc.missing.filter((m) => m.taught && m.taught >= e.date).length;
        why.push(`${sc.missing.length} not in the app${late ? ` (${late} taught on or after the exam day)` : ''}`);
      }
      L.push(`${pad(`${r.bot} ${e.exam}`.slice(0, 43), 44)}${pad(e.date, 12)}${pad(sc.untaught ?? '–', 9)}${pad(sc.taught, 8)}${pad(sc.inApp, 8)}${pad(sc.inScope, 10)}${pad(sc.outside.length, 9)}${why.join('; ') || '–'}`);
    }
  }
  L.push('Not yet = words the course file lists for the quiz but teaches on or after its day: left out of the score (Dec 13). Taught = the rest.');
  return L.join('\n');
}

// Daily goals (new run): the app's daily goal (there is no typed goal since Batch 6c: the app works it out),
// what was earned, and solid words gained per study day (graduated, not tricky, ≥ 85% recall a week out)
function goalsTable(reports) {
  const pad = (s, n) => String(s).padEnd(n);
  const f1 = (x) => (x == null || Number.isNaN(x) ? '–' : (Math.round(x * 10) / 10).toFixed(1));
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const L = [`${pad('Daily goals (new run)', 22)}${pad('typed goal', 12)}${pad('app goal a day', 16)}${pad('earned / study day', 20)}${pad('solid words / study day', 25)}solid at the end`];
  for (const r of reports) {
    const lines = (r.batch6?.weekLines ?? []).filter((w) => w.goal != null);
    const studied = (r.batch6?.weekLines ?? []).filter((w) => w.studied && w.actions);
    const goals = lines.map((w) => w.goal);
    const days = r.days ?? [];
    const gains = [];
    for (let i = 1; i < days.length; i++) if (days[i].studied && days[i].solid != null && days[i - 1].solid != null) gains.push(days[i].solid - days[i - 1].solid);
    const range = goals.length ? `${f1(mean(goals))} (${f1(Math.min(...goals))}–${f1(Math.max(...goals))})` : '–';
    L.push(`${pad(r.bot, 22)}${pad('Auto', 12)}${pad(range, 16)}${pad(f1(mean(studied.map((w) => w.net))), 20)}${pad(f1(mean(gains)), 25)}${days.at(-1)?.solid ?? '–'}`);
  }
  L.push('Goal and earned are words you\'d remember on the nearest exam\'s day (its Earned so far in words; older runs: points). Auto goal: this week\'s share of what\'s left to 90%, split over the week\'s study days left, at most 1.5× the usual day, at least 1 word on a study day. No bot types its own.');
  return L.join('\n');
}

// Batch 6 (new run only): daily goals, make-ups, extra minutes, crams
function batch6Table(reports) {
  const rs = reports.filter((r) => r.batch6);
  if (!rs.length) return null;
  const pad = (s, n) => String(s).padEnd(n);
  const f1 = (x) => (x == null || Number.isNaN(x) ? '–' : (Math.round(x * 10) / 10).toFixed(1));
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const L = [`${pad('Batch 6 (new run)', 12)}${pad('words/study day', 15)}${pad('homework / reviews / cram / extra', 36)}${pad('goal met', 12)}${pad('make-ups (counted)', 20)}${pad('extra-min nights', 18)}crams`];
  for (const r of rs) {
    const x = r.batch6;
    const mins = [...new Set(x.boostNights.map((b) => b.minutes))].join('/') || '–';
    const studied = x.weekLines.filter((w) => w.studied && w.actions);
    const by = (k) => f1(mean(studied.map((w) => w.actions[k])));
    const withGoal = studied.filter((w) => w.goal != null && w.goal > 0);
    const met = `${withGoal.filter((w) => w.net >= w.goal).length}/${withGoal.length}`;
    L.push(`${pad(r.bot, 12)}${pad(f1(mean(studied.map((w) => w.total))), 15)}${pad(`${by('homework')} / ${by('reviews')} / ${by('cram')} / ${by('extra')}`, 36)}${pad(met, 12)}${pad(`${x.makeups.length} (${x.makeups.filter((m) => m.filled).length})`, 20)}${pad(`${x.boostNights.length} (+${mins} min)`, 18)}${x.crams.length}`);
  }
  L.push('Words = what the day made ready for the nearest exam (its Earned so far in words), by action (study days). Goal met = days at or over the day\'s goal.');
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
  L.push(`${pad('Check', 38)}${pad('Old', 6)}${pad('New', 6)}`);
  for (const [k, name] of CHECKS) {
    // An old run before the split has one check 6: it stands for both
    const o = (a.checks[k] ?? a.checks[k.replace(/[ab]$/, '')])?.result ?? '–';
    const n = b.checks[k]?.result ?? '–';
    const mark = o === n ? '' : o === '–' ? '  (new check)' : o === 'FAIL' && n === 'PASS' ? '  ✓ better' : o === 'PASS' && n === 'FAIL' ? '  ✗ worse' : '  (changed)';
    if (mark.includes('better')) better++;
    if (mark.includes('worse')) worse++;
    L.push(`${pad(name, 38)}${pad(o, 6)}${pad(n, 6)}${mark}`);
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
  L.push('', examTable(a.reports, b.reports));
  L.push('', wordsTable(b.reports));
  L.push('', scopeTable(b.reports));
  L.push('', goalsTable(b.reports));
  const b6 = batch6Table(b.reports);
  if (b6) L.push('', b6);
  L.push('', `${better} better, ${worse} worse.`);
  return `${L.join('\n')}\n`;
}
