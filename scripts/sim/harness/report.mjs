// The report card for one run: days.csv and summary.md, from each bot's <bot>-report.json (and the
// restore check's <bot>-restore.json). Every check gives PASS / FAIL with a one-line reason.
import { createHash } from 'node:crypto';

const DAY = 86_400_000;
const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => iso(utc(d) + n * DAY);
const between = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const pts = (x) => (x == null ? '–' : `${Math.round(x * 100)}`);
const short = (d) => new Date(utc(d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

// ---------- days.csv ----------
export function daysCsv(reports) {
  const head = 'bot,date,minutes,new,reviews,due_left,streak,next_exam,forecast_pct,growth_stage,away';
  const q = (v) => (v == null ? '' : /[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = reports.flatMap((r) => r.days.map((d) => [
    r.bot, d.date, d.minutes, d.new, d.reviews, d.dueLeft, d.streak, d.nextExam,
    d.forecast == null ? null : Math.round(d.forecast * 100), d.stage, d.away,
  ].map(q).join(',')));
  return `${[head, ...rows].join('\n')}\n`;
}

// ---------- The checks (each returns { pass, reason, detail[] }) ----------
const ok = (reason, detail = []) => ({ pass: true, reason, detail });
const bad = (reason, detail = []) => ({ pass: false, reason, detail });
const skip = (reason) => ({ pass: null, reason, detail: [] });

function checkErrors(reports, exits) {
  const problems = [];
  for (const e of exits) if (e.code !== 0) problems.push(`${e.bot} ${e.what} exited with code ${e.code}`);
  for (const r of reports) {
    if (r.errors.console.length) problems.push(`${r.bot}: ${r.errors.console.length} error(s) logged, first: ${r.errors.console[0]}`);
    if (r.errors.rejections.length) problems.push(`${r.bot}: ${r.errors.rejections.length} unhandled promise rejection(s), first: ${r.errors.rejections[0]}`);
  }
  return problems.length ? bad(problems[0], problems) : ok(`${exits.length} processes exited cleanly; nothing logged as an error.`);
}

function checkSync(reports) {
  const problems = [];
  for (const r of reports) {
    if (r.syncQueueLeft) problems.push(`${r.bot}: ${r.syncQueueLeft} change(s) still waiting to send`);
    for (const t of r.sync) {
      if (t.missingCount) problems.push(`${r.bot}: ${t.missingCount} ${t.local} row(s) not in ${t.remote} (e.g. ${t.missing.join(', ')})`);
      if (t.extraCount) problems.push(`${r.bot}: ${t.extraCount} ${t.remote} row(s) not on the phone (e.g. ${t.extra.join(', ')})`);
    }
  }
  const rows = sum(reports.flatMap((r) => r.sync.map((t) => t.localRows)));
  return problems.length ? bad(problems[0], problems)
    : ok(`Queue empty for every bot; all ${rows.toLocaleString('en-US')} rows in ${reports[0]?.sync.length ?? 0} tables match the test project by id.`);
}

function checkRestore(reports, restores) {
  if (!restores.length) return skip('Not run (--no-restore).');
  const problems = [];
  const detail = [];
  for (const r of reports) {
    const x = restores.find((y) => y.bot === r.bot);
    if (!x) {
      problems.push(`${r.bot}: the restore check didn't finish`);
      continue;
    }
    if (x.error) problems.push(`${r.bot}: ${x.error}`);
    const c = x.cards;
    detail.push(`${r.bot}: ${c.matched}/${c.original} cards identical after restoring onto a wiped phone (${x.tables.map((t) => `${t.table} ${t.after}/${t.before}`).join(', ')})`);
    if (x.before !== 0) problems.push(`${r.bot}: the phone wasn't empty before restoring (${x.before} cards)`);
    if (c.original === 0) problems.push(`${r.bot}: no cards to compare`);
    if (c.missing.length) problems.push(`${r.bot}: ${c.original - c.restored} card(s) missing after restore (e.g. ${c.missing.join(', ')})`);
    if (c.mismatchCount) problems.push(`${r.bot}: ${c.mismatchCount} card(s) with different FSRS data (e.g. ${c.mismatched[0]?.word})`);
  }
  const n = sum(restores.map((x) => x.cards.original));
  return problems.length ? bad(problems[0], [...problems, ...detail]) : ok(`All ${n.toLocaleString('en-US')} cards of ${restores.length} bot${restores.length === 1 ? "" : "s"} came back with identical FSRS data and due dates.`, detail);
}

// Backlog after a break: due-left at the end of each day back, until it's back to what it was before
export function backlog(r, reason) {
  const block = r.away.find((a) => a.reason === reason);
  if (!block) return null;
  const back = addDays(block.to, 1);
  const before = r.days.filter((d) => d.date < block.from && d.date >= addDays(block.from, -14));
  const baseline = before.length ? Math.max(...before.map((d) => d.dueLeft)) : 0;
  const after = r.days.filter((d) => d.date >= back);
  const peak = after.length ? Math.max(...after.slice(0, 3).map((d) => d.dueLeft)) : null;
  const cleared = after.find((d) => d.dueLeft <= baseline);
  const zero = after.find((d) => d.dueLeft === 0);
  return {
    bot: r.bot, reason, from: block.from, to: block.to, back, baseline, peak,
    clearedOn: cleared?.date ?? null, days: cleared ? between(back, cleared.date) + 1 : null,
    zeroOn: zero?.date ?? null, zeroDays: zero ? between(back, zero.date) + 1 : null,
    daysLeft: after.length,
  };
}
const BREAKS = [['tom', 'away'], ['rosa', 'hospital']];
export function backlogLine(b) {
  if (!b) return null;
  const where = `${b.bot} (${b.reason} ${short(b.from)}–${short(b.to)}, back ${short(b.back)})`;
  const cleared = b.days ? `back to the pre-break level (≤ ${b.baseline} due) after ${b.days} day${b.days === 1 ? '' : 's'} (${short(b.clearedOn)})`
    : `not back to the pre-break level (≤ ${b.baseline} due) in the ${b.daysLeft} days left`;
  const zero = b.zeroDays ? `; 0 due after ${b.zeroDays} day${b.zeroDays === 1 ? '' : 's'}` : '; never 0 due at day end';
  return `${where}: ${b.peak} due at the end of the first days back, ${cleared}${zero}.`;
}

export function checkLimits(reports) {
  const problems = [];
  const chosen = [];
  for (const r of reports) {
    const { newPerDay, reviewsPerDay, byDate } = r.limits;
    for (const d of byDate) {
      if (d.new > newPerDay) problems.push(`${r.bot} ${d.date}: ${d.new} new words in Today's review (limit ${newPerDay})`);
      // Over the review limit is fine only when the bot chose it: it took the "N exam words left · do them
      // tonight?" bonus, or a "+5 min a night" was on (bot findings Batch 3)
      if (reviewsPerDay != null && d.reviews > reviewsPerDay) {
        if (d.examYes) chosen.push(`${r.bot} ${d.date}: ${d.reviews} reviews, over ${reviewsPerDay} after taking the exam words (allowed)`);
        else problems.push(`${r.bot} ${d.date}: ${d.reviews} reviews (limit ${reviewsPerDay})`);
      }
    }
  }
  const lines = BREAKS.map(([bot, reason]) => reports.find((r) => r.bot === bot) && backlogLine(backlog(reports.find((r) => r.bot === bot), reason))).filter(Boolean);
  // Tom sets a review limit (Settings → Limit reviews, 40): it has to be there and hold every day
  const tom = reports.find((r) => r.bot === 'tom');
  if (tom && tom.limits.reviewsPerDay == null) problems.push('tom: no review limit set, so it can\'t be tested');
  const limited = reports.filter((r) => r.limits.reviewsPerDay != null)
    .map((r) => `${r.bot} at most ${Math.max(0, ...r.limits.byDate.map((d) => d.reviews))} reviews a day (limit ${r.limits.reviewsPerDay}, as Today's review counts them)`);
  const maxRev = Math.max(0, ...reports.filter((r) => r.limits.reviewsPerDay == null).flatMap((r) => r.limits.byDate.map((d) => d.reviews)));
  const what = limited.length ? `${limited.join('; ')}; the others have no limit (most in a day ${maxRev})` : `no bot sets a review limit (the app's default: none; most in a day ${maxRev})`;
  const extra = chosen.length ? ` ${chosen.length} day(s) over by choice (exam words).` : '';
  return problems.length ? bad(problems[0], [...problems, ...chosen, ...lines]) : ok(`New-word limit held every day for every bot; ${what}.${extra}`, [...chosen, ...lines]);
}

// The streak by the app's rule, recomputed on calendar dates from the nights each bot finished
function mondayOf(d) {
  const dow = (new Date(utc(d)).getUTCDay() + 6) % 7;
  return addDays(d, -dow);
}
// Days are study days (4 AM rule): the bot's `date` is the night a session started. Away days put in the
// app (bot findings Batch 2) that weren't studied are skipped: no count, no break, no rest day used.
export function expectedStreak(done, today, away = new Set()) {
  const skipped = (d) => !done.has(d) && away.has(d);
  const before = (d) => { let x = addDays(d, -1); for (let i = 0; i < 400 && skipped(x); i++) x = addDays(x, -1); return x; };
  let d = done.has(today) ? today : addDays(today, -1);
  let n = 0;
  const rest = new Set();
  for (let i = 0; i < 2000; i++) {
    if (done.has(d)) n++;
    else if (!away.has(d)) {
      const w = mondayOf(d);
      if (rest.has(w) || !done.has(before(d))) break;
      rest.add(w);
    }
    d = addDays(d, -1);
  }
  return n;
}
export function checkStreak(reports) {
  const problems = [];
  const notes = [];
  for (const r of reports) {
    const done = new Set(r.days.filter((d) => d.done).map((d) => d.date));
    const away = new Set(r.awayDays ?? []);
    const wrong = r.days.map((d) => ({ ...d, expected: expectedStreak(done, d.date, away) })).filter((d) => d.expected !== d.streak);
    for (const d of wrong.slice(0, 3)) problems.push(`${r.bot} ${d.date}${d.away ? ` (${d.away})` : ''}: app says ${d.streak}, the rule gives ${d.expected}`);
    if (wrong.length > 3) problems.push(`${r.bot}: ${wrong.length} days differ in all`);
    const dates = r.streakKeys.map((k) => k.date);
    const twice = dates.filter((x, i) => x && dates.indexOf(x) !== i);
    if (twice.length) problems.push(`${r.bot}: day(s) counted twice: ${[...new Set(twice)].join(', ')}`);
    const odd = r.streakKeys.filter((k) => !(k.ok ?? k.tz)); // old runs: k.tz (local-midnight keys)
    if (odd.length) problems.push(`${r.bot}: ${odd.length} streak day(s) that aren't a date key`);
    const late = r.days.filter((d) => d.done && d.appToday !== d.date).length;
    if (late) notes.push(`${r.bot}: ${late} night(s) ran past midnight`);
    const tzs = [...new Set(r.days.map((d) => d.tz))];
    if (tzs.length > 1) notes.push(`${r.bot}: phone time zone ${tzs.join(' → ')}`);
  }
  const awayList = reports.flatMap((r) => r.away.filter((a) => /hospital|flying/.test(a.reason)).map((a) => `${r.bot} ${a.reason} ${short(a.from)}–${short(a.to)}`));
  for (const r of reports.filter((x) => x.awayDays?.length)) notes.push(`${r.bot}: away days in the app ${short(r.awayDays[0])}–${short(r.awayDays.at(-1))}`);
  return problems.length ? bad(problems[0], [...problems, ...notes])
    : ok(`Matches the rule (4 AM study day, away days) on every day for every bot${awayList.length ? `, including ${awayList.join(' and ')}` : ''}; no day counted twice.`, notes);
}

export function examRows(reports) {
  return reports.flatMap((r) => r.exams.map((e) => ({ bot: r.bot, ...e, gap: e.forecast == null ? null : e.forecast - e.score })));
}
export function checkExams(reports) {
  const rows = examRows(reports);
  if (!rows.length) return skip('No exams in this run.');
  const far = rows.filter((e) => e.gap != null && Math.abs(e.gap) > 0.15);
  const none = rows.filter((e) => e.forecast == null);
  const worst = [...rows].filter((e) => e.gap != null).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
  const detail = [
    ...far.map((e) => `${e.bot} ${e.exam}: forecast ${pct(e.forecast)}, score ${pct(e.score)} (${pts(Math.abs(e.gap))} points)`),
    ...none.map((e) => `${e.bot} ${e.exam}: the app had no forecast`),
  ];
  return far.length ? bad(`${far.length} of ${rows.length} exams are more than 15 points off; worst ${worst.bot} ${worst.exam}: forecast ${pct(worst.forecast)} vs score ${pct(worst.score)}.`, detail)
    : ok(`All ${rows.length - none.length} forecasts within 15 points of the score${worst ? ` (largest gap ${pts(Math.abs(worst.gap))}, ${worst.bot} ${worst.exam})` : ''}${none.length ? `; ${none.length} exam(s) had no forecast` : ''}.`, detail);
}

function checkDanny(reports, { maskTimings }) {
  const r = reports.find((x) => x.bot === 'danny');
  if (!r) return skip('Danny not in this run.');
  const over = r.limits.byDate.filter((d) => d.new > r.limits.newPerDay);
  const first = r.timings.filter((t) => t.first).map((t) => t.ms);
  const max = Math.max(...first);
  const words = r.sync.find((t) => t.local === 'user_words')?.localRows ?? r.words.inApp; // every word added in the app
  const slow = max >= 200;
  const time = maskTimings ? 'today() timed' : `today() first look each day: median ${Math.round(median(first))} ms, max ${Math.round(max)} ms (Node on the Mac)`;
  const maxNew = Math.max(0, ...r.limits.byDate.map((d) => d.new));
  const detail = over.map((d) => `${d.date}: ${d.new} new (limit ${r.limits.newPerDay})`);
  if (over.length) return bad(`${over.length} day(s) over ${r.limits.newPerDay} new words, e.g. ${over[0].date}: ${over[0].new}.`, detail);
  if (!maskTimings && slow) return bad(`${time}, with ${words.toLocaleString('en-US')} words: over 200 ms.`);
  return ok(`At most ${maxNew} new words a day (limit ${r.limits.newPerDay}) with ${words.toLocaleString('en-US')} words; ${time}.`);
}

function checkRosa(reports) {
  const r = reports.find((x) => x.bot === 'rosa');
  if (!r) return skip('Rosa not in this run.');
  const block = r.away.find((a) => a.reason === 'hospital');
  if (!block) return skip('Rosa had no hospital stay in this run (too few days?).');
  const back = addDays(block.to, 1);
  const missed = r.sets.filter((s) => s.date >= block.from && s.date <= block.to);
  const newer = r.sets.filter((s) => s.date > block.to);
  const problems = [];
  const detail = [];
  const firstBack = r.homeOffers.find((o) => o.date >= back && !o.step); // the first card Home shows when she's back
  if (!missed.length) problems.push('no homework set fell in the hospital days');
  const skips = r.variant === 'rosa-skips-hospital-homework';
  for (const s of missed) {
    if (skips) {
      // Second version: she never does it. It must stay unfinished, and not block newer homework.
      const unfinished = s.app.length > 0 && s.finishedSessions === 0 && s.homeworkDone < s.words;
      detail.push(`${s.id} (${short(s.date)}): ${s.app.length ? `${s.homeworkDone} of ${s.words} words through homework, ${s.finishedSessions} finished session(s) at the end` : 'never made it into the app'}`);
      if (!unfinished) problems.push(s.app.length ? `${s.id} counts as done (${s.homeworkDone}/${s.words} words, ${s.finishedSessions} finished) although she never did it` : `${s.id} never made it into the app`);
      continue;
    }
    if (!s.app.length) {
      problems.push(`${s.id} never made it into the app`);
      continue;
    }
    const listed = firstBack && s.app.some((id) => id === firstBack.tonight || firstBack.upcoming.includes(id));
    detail.push(`${s.id} (${short(s.date)}): ${listed ? `still listed as homework to do on her first day back (${short(firstBack.date)})` : 'not listed on her first day back'}`);
    if (!listed) problems.push(`${s.id} wasn't listed as homework to do when she came back`);
  }
  for (const s of newer) {
    // It has to reach Home within a week of its class, and before the next set
    const nextSet = newer.find((x) => x.date > s.date)?.date;
    const end = nextSet && nextSet < addDays(s.date, 7) ? nextSet : addDays(s.date, 7);
    const offer = r.homeOffers.find((o) => o.date >= s.date && o.date < end && o.next === 'homework' && s.app.includes(o.tonight));
    const later = offer ? null : r.homeOffers.find((o) => o.date >= end && o.next === 'homework' && s.app.includes(o.tonight));
    detail.push(`${s.id} (${short(s.date)}): ${offer ? `on Home ${short(offer.date)}` : `not Home's next step until ${short(end)}${later ? ` (it got there ${short(later.date)})` : ' (never)'}`}`);
    if (!offer) problems.push(`${s.id} (${short(s.date)}) didn't reach Home's next step within a week${later ? `: it got there ${short(later.date)}` : ''}`);
  }
  if (problems.length) return bad(problems[0], [...problems, ...detail]);
  if (skips) return ok(`Skipping ${missed.map((s) => s.id).join(', ')} for good: it stays unfinished, and all ${newer.length} newer set(s) still reached Home.`, detail);
  return ok(`${missed.map((s) => s.id).join(', ')} was still waiting as homework when she came back ${short(back)}; all ${newer.length} newer set(s) reached Home.`, detail);
}

// ---------- summary.md ----------
const mark = (c) => (c.pass === true ? 'PASS' : c.pass === false ? 'FAIL' : 'SKIP');
const NAMES = [
  '1. No crashes or errors', '2. Sync', '3. Restore', '4. Daily limits + backlog', '5. Streak',
  '6. Exams: forecast vs score', '7. Danny: limits + speed', '8. Rosa: hospital homework', '9. Same seed, same summary',
];

// Checks 2 and 4–8 come only from the run's data, so they make the hash for check 9
export function dataChecks(reports, { maskTimings = false } = {}) {
  return {
    2: checkSync(reports), 4: checkLimits(reports), 5: checkStreak(reports), 6: checkExams(reports),
    7: checkDanny(reports, { maskTimings }), 8: checkRosa(reports),
  };
}
export function hashOf(reports) {
  const c = dataChecks(reports, { maskTimings: true });
  const text = JSON.stringify({ c, prints: reports.map((r) => [r.bot, r.fingerprint]) });
  return createHash('sha256').update(text).digest('hex');
}

export function summaryMd({ meta, reports, restores, exits, repeat }) {
  const c = { 1: checkErrors(reports, exits), ...dataChecks(reports), 3: checkRestore(reports, restores) };
  if (!repeat) c[9] = skip('Not run (--no-repeat).');
  else {
    const a = hashOf(reports);
    const b = hashOf(repeat);
    const diffBots = reports.filter((r) => repeat.find((x) => x.bot === r.bot)?.fingerprint !== r.fingerprint).map((r) => r.bot);
    c[9] = a === b && !diffBots.length ? ok(`Ran every bot twice with seed ${meta.seed}: both summaries hash to ${a.slice(0, 12)}.`)
      : bad(`Second run differs (${a.slice(0, 12)} vs ${b.slice(0, 12)})${diffBots.length ? `: ${diffBots.join(', ')}` : ''}.`);
  }
  const L = [];
  L.push(`# Simulator report card · seed ${meta.seed}`, '');
  if (reports.some((r) => r.variant)) L.push(`Variant: ${[...new Set(reports.map((r) => r.variant).filter(Boolean))].join(', ')} (check 8, second version).`, '');
  L.push(`Run ${meta.runId}: ${reports.map((r) => `${r.bot} (${r.days.length} days from ${r.start})`).join(', ')}. Made ${meta.made}.`, '');
  L.push('| Check | Result | Why |', '|---|---|---|');
  for (let i = 1; i <= 9; i++) L.push(`| ${NAMES[i - 1]} | **${mark(c[i])}** | ${c[i].reason.replace(/\|/g, '/')} |`);
  L.push('');
  const passed = Object.values(c).filter((x) => x.pass === true).length;
  const failed = Object.values(c).filter((x) => x.pass === false).length;
  L.push(`${passed} passed, ${failed} failed${9 - passed - failed ? `, ${9 - passed - failed} skipped` : ''}.`, '');

  L.push('## Exams (check 6)', '', '| Bot | Exam | Date | App forecast | App avg recall (FSRS) | Bot score | Forecast − score |', '|---|---|---|---|---|---|---|');
  for (const e of examRows(reports)) {
    const gap = e.gap == null ? '–' : `${e.gap > 0 ? '+' : ''}${Math.round(e.gap * 100)}${Math.abs(e.gap) > 0.15 ? ' ✗' : ''}`;
    L.push(`| ${e.bot} | ${e.exam} | ${e.date} | ${pct(e.forecast)} | ${pct(e.avgRecall)} | ${pct(e.score)} | ${gap} |`);
  }
  L.push('', 'App forecast = ready on exam day ÷ studied Keep words (the Exams tab). Avg recall = FSRS recall at class time over all the exam\'s words (0 for words never studied or not in the app). Score = the bot\'s hidden memory on the test.', '');

  const lines = BREAKS.map(([bot, reason]) => reports.find((r) => r.bot === bot) && backlogLine(backlog(reports.find((r) => r.bot === bot), reason))).filter(Boolean);
  if (lines.length) L.push('## Backlog after a break (check 4)', '', ...lines.map((x) => `- ${x}`), '', '"Due" = Keep cards due by the end of the day and not reviewed. Pre-break level = the most due at the end of any day in the 2 weeks before.', '');

  L.push('## Details', '');
  for (let i = 1; i <= 9; i++) {
    if (!c[i].detail.length) continue;
    L.push(`### ${NAMES[i - 1]}`, '', ...c[i].detail.slice(0, 40).map((x) => `- ${x}`), '');
  }
  L.push('## Files', '', '- days.csv: one row per bot per day', '- <bot>.log: everything the bot printed; <bot>-diary.json: its diary', '- <bot>-report.json, <bot>-restore.json, <bot>-weeks.json, <bot>-summary.json: the raw data', '');
  return { text: `${L.join('\n')}\n`, checks: c };
}
