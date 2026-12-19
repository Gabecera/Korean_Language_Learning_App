// The report card for one run: days.csv and summary.md, from each bot's <bot>-report.json (and the
// restore check's <bot>-restore.json). Every check gives PASS / FAIL with a one-line reason.
import { createHash } from 'node:crypto';

const DAY = 86_400_000;
const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => iso(utc(d) + n * DAY);
const between = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
// What the app shows for a predicted / earned exam number: never above 99% (like pct() in exam-projection.ts).
// Bot scores and FSRS recall stay as measured.
export const appPct = (x) => (x == null ? '–' : `${Math.min(99, Math.floor(x * 100 + 1e-6))}%`);
const pts = (x) => (x == null ? '–' : `${Math.round(x * 100)}`);
const short = (d) => new Date(utc(d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

// ---------- days.csv ----------
export function daysCsv(reports) {
  const head = 'bot,date,minutes,new,reviews,due_left,streak,next_exam,forecast_pct,growth_stage,remembered,safe_week,away,stronger,tomorrow_min,review_plan_min';
  const q = (v) => (v == null ? '' : /[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = reports.flatMap((r) => r.days.map((d) => [
    r.bot, d.date, d.minutes, d.new, d.reviews, d.dueLeft, d.streak, d.nextExam,
    d.forecast == null ? null : Math.round(d.forecast * 100), d.stage, d.remembered, d.safeWeek, d.away, d.stronger, d.tomorrowMin, d.reviewPlan,
  ].map(q).join(',')));
  return `${[head, ...rows].join('\n')}\n`;
}

// ---------- The checks (each returns { pass, reason, detail[] }) ----------
const ok = (reason, detail = []) => ({ pass: true, reason, detail });
const bad = (reason, detail = []) => ({ pass: false, reason, detail });
const skip = (reason) => ({ pass: null, reason, detail: [] });
const info = (reason, detail = []) => ({ pass: null, info: true, reason, detail }); // reported, never PASS/FAIL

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
    for (const d of r.limits.byDate) {
      const { newLimit: newPerDay, reviewLimit: reviewsPerDay } = d; // the limits in force that day (--adjust changes them)
      if (d.new > newPerDay) problems.push(`${r.bot} ${d.date}: ${d.new} new words in Today's review (limit ${newPerDay})`);
      // Over the review limit is fine only when the bot chose it: it took the "N exam words left · do them
      // tonight?" bonus, or a "+5 min a night" was on (bot findings Batch 3), or it tapped Get ahead (Dec 16)
      if (reviewsPerDay != null && d.reviews > reviewsPerDay) {
        if (d.examYes) chosen.push(`${r.bot} ${d.date}: ${d.reviews} reviews, over ${reviewsPerDay} after taking the exam words (allowed)`);
        else if (d.aheadYes) chosen.push(`${r.bot} ${d.date}: ${d.reviews} reviews, over ${reviewsPerDay} after tapping Get ahead (allowed)`);
        else problems.push(`${r.bot} ${d.date}: ${d.reviews} reviews (limit ${reviewsPerDay})`);
      }
    }
  }
  const lines = BREAKS.map(([bot, reason]) => reports.find((r) => r.bot === bot) && backlogLine(backlog(reports.find((r) => r.bot === bot), reason))).filter(Boolean);
  // Tom sets a review limit (Settings → Limit reviews, 40): it has to be there and hold every day
  const tom = reports.find((r) => r.bot === 'tom');
  if (tom && !tom.limits.byDate.some((d) => d.reviewLimit != null)) problems.push('tom: no review limit set, so it can\'t be tested');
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
// Days the app's streak differs from the rule. A made-up day (Batch 6) counts from the night it was filled in.
export function streakWrong(r) {
  const done = new Set(r.days.filter((d) => d.done).map((d) => d.date));
  const away = new Set(r.awayDays ?? []);
  const filled = (r.batch6?.makeups ?? []).filter((m) => m.filled);
  const doneOn = (date) => (filled.some((m) => m.filled <= date) ? new Set([...done, ...filled.filter((m) => m.filled <= date).map((m) => m.day)]) : done);
  return r.days.map((d) => ({ ...d, expected: expectedStreak(doneOn(d.date), d.date, away) })).filter((d) => d.expected !== d.streak);
}
export function checkStreak(reports) {
  const problems = [];
  const notes = [];
  for (const r of reports) {
    const done = new Set(r.days.filter((d) => d.done).map((d) => d.date));
    const away = new Set(r.awayDays ?? []);
    const wrong = streakWrong(r);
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

// ---------- Batch 6 checks (docs/plans/progress-minutes-cram.md §5) ----------

// 10: a made-up day counts for the streak only if it was made up in the same Mon–Sun week; away days never get one
export function checkMakeup(reports) {
  const rs = reports.filter((r) => r.batch6);
  if (!rs.length) return skip('No Batch 6 data in this run.');
  const problems = [];
  const notes = [];
  for (const r of rs) {
    const away = new Set(r.awayDays ?? []);
    const { makeups, madeUp } = r.batch6;
    for (const m of makeups) {
      if (away.has(m.day)) problems.push(`${r.bot}: a make-up was offered for ${m.day}, an away day`);
      if (m.filled && mondayOf(m.filled) !== mondayOf(m.day)) problems.push(`${r.bot}: ${m.day} counted again on ${m.filled}, a later week`);
    }
    for (const d of madeUp) {
      const m = makeups.find((x) => x.day === d && x.filled);
      if (!m) problems.push(`${r.bot}: ${d} is a made-up streak day with no finished make-up`);
    }
    const unfilledLater = makeups.filter((m) => !m.filled && m.how === 'spread').length;
    if (makeups.length) notes.push(`${r.bot}: ${makeups.length} make-up(s) (${makeups.map((m) => `${m.day} ${m.how} ${m.cards} cards → ${m.filled ? `counted ${m.filled}` : 'not counted'}`).join('; ')})${unfilledLater ? `; ${unfilledLater} spread one(s) not finished inside the week` : ''}`);
  }
  const n = rs.reduce((a, r) => a + r.batch6.makeups.length, 0);
  const filled = rs.reduce((a, r) => a + r.batch6.makeups.filter((m) => m.filled).length, 0);
  // Batch 6 scenarios (personas.mjs): each scenario bot in this run must have used its make-up, the way it chose
  for (const r of rs.filter((x) => x.scenario?.makeup)) {
    const mine = r.batch6.makeups.filter((m) => m.how === r.scenario.makeup);
    if (!mine.length) problems.push(`${r.bot}: the scenario skipped a day, but no "${r.scenario.makeup}" make-up was offered or chosen`);
    // Study schedule Batch 5: a spread make-up stays inside the nightly limits and can run past the week's end
    // (a Thursday spread over Fri–Sun for a weekday student); then the cards just go back to the waves
    else if (!mine.some((m) => m.filled) && r.scenario.makeup !== 'spread') problems.push(`${r.bot}: the ${r.scenario.makeup} make-up (${mine[0].day}) was never finished inside its week`);
  }
  if (!n && !problems.length) return rs.some((x) => x.scenario?.makeup) ? bad('No make-up happened.', notes) : skip('No make-up scenario bot in this run.', notes);
  return problems.length ? bad(problems[0], [...problems, ...notes]) : ok(`${n} make-up(s), ${filled} counted for the streak, all inside their week; none offered for an away day.`, notes);
}

// 11: with N minutes on, a night's extra words fit the minutes at the bot's real pace, and none is in tonight's reviews
export function checkBoostNights(reports) {
  const rows = reports.flatMap((r) => (r.batch6?.boostNights ?? []).map((b) => ({ bot: r.bot, ...b })));
  const want = reports.filter((r) => r.scenario?.boost);
  if (!rows.length) return want.length ? bad(`${want.map((r) => r.bot).join(', ')} set extra minutes, but no night got extra words.`) : skip('No extra-minutes scenario bot in this run.');
  const wrongMin = want.filter((r) => !(r.batch6?.boostNights ?? []).some((b) => b.minutes === r.scenario.boost.minutes));
  if (wrongMin.length) return bad(`${wrongMin.map((r) => `${r.bot} never had +${r.scenario.boost.minutes} min a night`).join('; ')}.`);
  const off = rows.filter((b) => b.got > b.want || b.twice > 0);
  const mins = [...new Set(rows.map((b) => `${b.bot} ${b.exam} +${b.minutes}`))];
  const detail = [...off.map((b) => `${b.bot} ${b.date} ${b.exam}: +${b.minutes} min → ${b.got} words (room for ${b.want}), ${b.twice} also in the reviews`), `Minutes used: ${mins.join('; ')}`];
  const full = rows.filter((b) => b.got === b.want).length;
  return off.length ? bad(`${off.length} of ${rows.length} nights had too many extra words, or words the reviews asked too.`, detail)
    : ok(`${rows.length} nights with extra minutes: the words fit the minutes (${full} full, ${rows.length - full} with fewer words left), none also in the reviews.`, detail);
}

// 17 (study schedule Batch 2): tonight's blocks keep to their limits (night.ts). Each review block's time
// (gaps between its answers, waves 0–3) stays within its limit plus one slow card (2 min: a block closes
// after the card that reaches it); the night (homework + review blocks; the optional bonus is a choice) stays
// within its limit + "+N min a night", unless the bot asked for more (cram, exam words past the limit,
// a make-up) or homework alone fills it. Also: the longest any due Tricky word waited.
const BLOCK_SLACK_MIN = 2;
export function checkNights(reports) {
  const rows = reports.flatMap((r) => r.days.filter((d) => d.night && d.night.limitMin).map((d) => ({ bot: r.bot, date: d.date, ...d.night })));
  if (!rows.length) return skip('No night with a plan.');
  const overBlock = [];
  const overNight = [];
  for (const n of rows) {
    for (const k of ['exam', 'tricky', 'check', 'fresh', 'catchup', 'early']) {
      if (n.spentMin[k] === undefined) continue;
      if (n.spentMin[k] > n.limitMin[k] + BLOCK_SLACK_MIN) overBlock.push(`${n.bot} ${n.date} ${k}: ${n.spentMin[k].toFixed(1)} min (limit ${n.limitMin[k].toFixed(1)})`);
    }
    const total = n.homeworkMin + Object.values(n.spentMin).reduce((a, b) => a + b, 0);
    if (!n.asked && n.homeworkMin < n.nightMin && total > n.nightMin + n.boostMin + BLOCK_SLACK_MIN) {
      overNight.push(`${n.bot} ${n.date}: ${total.toFixed(0)} min (homework ${n.homeworkMin}, limit ${n.nightMin}${n.boostMin ? ` + ${n.boostMin}` : ''})`);
    }
  }
  const worst = rows.reduce((a, n) => (n.trickyWait > (a?.trickyWait ?? -1) ? n : a), null);
  const closed = rows.filter((n) => n.closed.length).length;
  const per = reports.map((r) => {
    const ns = r.days.filter((d) => d.night && d.night.limitMin);
    const tot = ns.map((d) => d.night.homeworkMin + Object.values(d.night.spentMin).reduce((a, b) => a + b, 0));
    return `${r.bot}: required ${tot.length ? (tot.reduce((a, b) => a + b, 0) / tot.length).toFixed(1) : '–'} min a night on average, longest ${tot.length ? Math.max(...tot).toFixed(0) : '–'}`;
  });
  const detail = [...overBlock.slice(0, 15), ...overNight.slice(0, 15), ...per, `Blocks closed at their limit on ${closed} nights.`];
  const wait = worst ? ` Longest Tricky wait ${worst.trickyWait} ${worst.trickyWait === 1 ? 'day' : 'days'} (${worst.bot} ${worst.date}).` : '';
  if (overBlock.length || overNight.length) return bad(`${overBlock.length} block(s) over their limit, ${overNight.length} night(s) over 45 min without asking.${wait}`, detail);
  return ok(`${rows.length} nights: every review block within its limit, no night over its limit unless asked or homework needed it.${wait}`, detail);
}

// 20 (study schedule Batch 5): life gets in the way. Only 5 minutes stops near 5 minutes (one card over at
// most), the day counts for the streak and homework left stays open (--ava-five-min). A trip planned ahead
// gets Early words on the nights before it, inside the block's limit (--rosa-trip).
const SHORT_SLACK_MIN = 1;
export function checkLife(reports) {
  const shorts = reports.flatMap((r) => (r.batch6?.shorts ?? []).map((s) => ({ bot: r.bot, ...s })));
  const trips = reports.flatMap((r) => (r.batch6?.trip ?? []).map((t) => ({ bot: r.bot, ...t })));
  if (!shorts.length && !trips.length) return skip('No Only 5 minutes or trip in this run (--ava-five-min, --rosa-trip).');
  const problems = [];
  const notes = [];
  for (const s of shorts) {
    if (s.minutes > 5 + SHORT_SLACK_MIN) problems.push(`${s.bot} ${s.date}: Only 5 minutes ran ${s.minutes.toFixed(1)} min`);
    if (s.ended && !s.streak) problems.push(`${s.bot} ${s.date}: 5 minutes done, but the day didn't count for the streak`);
  }
  if (shorts.length) {
    const hw = shorts.filter((s) => s.hwLeft > 0);
    notes.push(`Only 5 minutes: ${shorts.length} nights (${shorts.filter((s) => s.ended).length} stopped at 5 min), ${shorts.reduce((a, s) => a + s.answers, 0)} cards; homework left open on ${hw.length} (${hw.map((s) => `${s.date}: ${s.hwLeft} words`).join(', ') || 'none'})`);
  }
  for (const t of trips) {
    const nights = t.early.filter((e) => e.studied);
    const withEarly = nights.filter((e) => e.words > 0);
    for (const e of nights) if (e.spentMin > e.limitMin + 0.5) problems.push(`${t.bot} ${e.date}: Early words ${e.spentMin.toFixed(1)} min (limit ${e.limitMin.toFixed(1)})`);
    if (nights.length && !withEarly.length && t.dueDuring > 0) problems.push(`${t.bot}: trip ${t.from}–${t.to} with ${t.dueDuring} words due, but no Early words on the ${nights.length} night(s) before`);
    notes.push(`${t.bot} trip ${t.from}–${t.to} (added ${t.added}): ${t.dueDuring} words due then, ${t.reviewedEarly ?? 0} reviewed early; nights before: ${t.early.map((e) => `${e.date} ${e.studied ? `${e.words} words, ${e.spentMin.toFixed(1)} of ${e.limitMin.toFixed(1)} min` : 'no study'}`).join('; ')}; first night back ${t.backDate ?? '–'}: ${t.backPile ?? '–'} cards waiting`);
  }
  return problems.length ? bad(problems[0], [...problems, ...notes]) : ok(`${shorts.length} Only 5 minutes night(s), ${trips.length} trip(s): all within their limits.`, notes);
}

// 21 (study schedule Batch 6): how she's doing. Real grades only: a course's Target recall steps stay 90–95,
// missed quiz words never stay "I know it". Reports the nights stepped up / ahead, the target questions and
// Home's lines.
export function checkDoing(reports) {
  const problems = [];
  const notes = [];
  let any = false;
  for (const r of reports) {
    const nights = r.days.filter((d) => d.night?.plan);
    const b6 = r.batch6 ?? {};
    if (nights.length || b6.goalAsks?.length || b6.knownLeft?.length) any = true;
    for (const d of nights) {
      const p = d.night.plan;
      if (p.recall > 95 || p.recall < 80) problems.push(`${r.bot} ${d.date}: Target recall ${p.recall}`);
    }
    for (const k of b6.knownLeft ?? []) if (k.knownLeft > 0) problems.push(`${r.bot} ${k.date}: ${k.knownLeft} missed word(s) on ${k.exam} still "I know it"`);
    const studied = r.days.filter((d) => d.night);
    const sooner = nights.filter((d) => d.night.plan.step > 0);
    const ahead = nights.filter((d) => d.night.plan.ahead);
    const avg = (xs) => (xs.length ? xs.reduce((a, d) => a + (d.minutes ?? 0), 0) / xs.length : 0);
    const asks = b6.goalAsks ?? [];
    notes.push(`${r.bot}: ${studied.length} nights; words sooner on ${sooner.length} (${sooner.filter((d) => d.night.plan.step === 2).length} at the top step), ahead on ${ahead.length}; minutes a night ${avg(studied).toFixed(1)} (sooner ${avg(sooner).toFixed(1)}, ahead ${avg(ahead).toFixed(1)}); target question on ${asks.length} day(s)${asks.some((a) => a.yes) ? `, said yes ${asks.filter((a) => a.yes).length}×` : ''}; Home lines ${b6.planLines?.length ?? 0}`);
  }
  if (!any) return skip('No course plan data in this run.');
  return problems.length ? bad(problems[0], [...problems, ...notes]) : ok('Target recall steps stay 90–95; no missed quiz word stays "I know it".', notes);
}

// 22 (study schedule Batch 7): the third miss. Bots have no real reason (screens.mjs picks one per word and night),
// so only the rules are checked: at most one question a night, and Tricky (activities included) stays within its
// limit (check 17 measures the same minutes; this one reports where the activities were).
export function checkThirdMiss(reports) {
  const rows = reports.flatMap((r) => r.days.filter((d) => d.night?.thirdMiss).map((d) => ({ bot: r.bot, date: d.date, ...d.night })));
  if (!rows.length) return skip('No studied night in this run.');
  const problems = [];
  for (const n of rows) {
    if (n.thirdMiss.asked > 1) problems.push(`${n.bot} ${n.date}: ${n.thirdMiss.asked} questions in one night`);
    if (n.thirdMiss.activities && n.limitMin && n.spentMin.tricky > n.limitMin.tricky + BLOCK_SLACK_MIN) {
      problems.push(`${n.bot} ${n.date}: Tricky ${n.spentMin.tricky.toFixed(1)} min with ${n.thirdMiss.activities} activit${n.thirdMiss.activities === 1 ? 'y' : 'ies'} (limit ${n.limitMin.tricky.toFixed(1)})`);
    }
  }
  const notes = reports.map((r) => {
    const ns = r.days.filter((d) => d.night?.thirdMiss);
    const asked = ns.reduce((a, d) => a + d.night.thirdMiss.asked, 0);
    const acts = ns.reduce((a, d) => a + d.night.thirdMiss.activities, 0);
    const sec = ns.reduce((a, d) => a + d.night.thirdMiss.activitySec, 0);
    return `${r.bot}: asked ${asked}×, ${acts} activit${acts === 1 ? 'y' : 'ies'} (${(sec / 60).toFixed(0)} min in all)`;
  });
  const asked = rows.reduce((a, n) => a + n.thirdMiss.asked, 0);
  if (problems.length) return bad(problems[0], [...problems, ...notes]);
  if (!asked) return skip('No word reached its third miss.');
  return ok(`${asked} questions over ${rows.length} nights: never more than one a night, Tricky stayed within its limit.`, notes);
}

// 18 (study schedule Batch 3): every studied word of a test comes up at least once in its prep window.
// Coverage = studied Keep words answered in the window ÷ studied Keep words, on exam day. A moved exam's
// prep set must be rebuilt the day it moved (Ava's scenario).
const COVER_GOAL = 0.9;
export function checkCoverage(reports) {
  const rows = reports.flatMap((r) => (r.exams ?? []).filter((x) => x.prep && x.prep.window > 0 && x.prep.studied > 0).map((x) => ({ bot: r.bot, ...x })));
  if (!rows.length) return skip('No exam with prep.');
  const share = (x) => x.prep.shown / x.prep.studied;
  const low = rows.filter((x) => share(x) < COVER_GOAL);
  const moves = reports.flatMap((r) => (r.batch6?.examMoves ?? []).map((m) => ({ bot: r.bot, ...m })));
  const per = reports.map((r) => {
    const xs = rows.filter((x) => x.bot === r.bot);
    if (!xs.length) return null;
    return `${r.bot}: ${xs.map((x) => `${x.exam} ${Math.round(share(x) * 100)}%${x.prep.moved ? ' (moved)' : ''}`).join(', ')}`;
  }).filter(Boolean);
  const detail = [
    ...per,
    ...moves.map((m) => `${m.bot}: ${m.exam} moved ${m.from} → ${m.to} on ${m.date}; that night's set ${m.rebuilt ? 'rebuilt the same day ✓' : 'NOT rebuilt'} (${m.before} → ${m.after} of its words)`),
    ...low.slice(0, 15).map((x) => `${x.bot} ${x.exam} (${x.date}): ${x.prep.shown} of ${x.prep.studied} studied words came up in the ${x.prep.window}-day window`),
  ];
  const avg = rows.reduce((a, x) => a + share(x), 0) / rows.length;
  const head = `${rows.length} exams: on average ${Math.round(avg * 100)}% of studied words came up before the test; ${low.length} under ${Math.round(COVER_GOAL * 100)}%.`;
  const notRebuilt = moves.filter((m) => !m.rebuilt);
  if (notRebuilt.length) return bad(`${notRebuilt.length} moved exam(s) kept the old prep set. ${head}`, detail);
  return info(head, detail);
}

// 19 (study schedule Batch 4): tonight's homework is always the whole set (never split or cut), and late
// homework comes back as Catch-up: unstudied words in each test's scope on test day, and how many are late
export function checkHomework(reports) {
  const starts = reports.flatMap((r) => (r.batch6?.homeworkStarts ?? []).map((s) => ({ bot: r.bot, ...s })));
  const cut = starts.filter((s) => s.sessionWords < s.setWords);
  const tests = reports.flatMap((r) => (r.exams ?? []).filter((x) => x.unstudied).map((x) => ({ bot: r.bot, ...x })));
  const lateLeft = tests.filter((x) => x.unstudied.late > 0);
  const per = reports.map((r) => {
    const xs = tests.filter((x) => x.bot === r.bot);
    const nights = r.days.filter((d) => d.night?.spentMin?.catchup > 0).length;
    return xs.length ? `${r.bot}${r.variant ? ` (${r.variant})` : ''}: unstudied on test day ${xs.reduce((a, x) => a + x.unstudied.all, 0)} words over ${xs.length} tests (${xs.reduce((a, x) => a + x.unstudied.late, 0)} from late sets); Catch-up on ${nights} nights` : null;
  }).filter(Boolean);
  const detail = [
    ...cut.slice(0, 10).map((s) => `${s.bot}: ${s.title} started with ${s.sessionWords} of ${s.setWords} words`),
    ...per,
    ...lateLeft.slice(0, 15).map((x) => `${x.bot} ${x.exam} (${x.date}): ${x.unstudied.late} late words never studied (${x.unstudied.all} unstudied in all)`),
  ];
  if (!starts.length) return skip('No homework started.');
  if (cut.length) return bad(`${cut.length} of ${starts.length} homework sessions didn't hold the whole set.`, detail);
  return ok(`${starts.length} homework sessions, every one the whole set. ${lateLeft.length} of ${tests.length} tests had late words never studied.`, detail);
}

// 12: a cram never lowers the expected score, and its answers never count against the review limit
export function checkCram(reports) {
  const rows = reports.flatMap((r) => (r.batch6?.crams ?? []).map((c) => ({ bot: r.bot, ...c })));
  if (!rows.length) return info('No bot crammed this run.');
  // Batch 6b: before/after = Earned so far (a cram is real study, so it should go up); forecast kept for comparison
  const down = rows.filter((c) => c.answers > 0 && Math.round(c.after * 1000) < Math.round(c.before * 1000));
  const up = rows.filter((c) => c.after > c.before);
  const counted = rows.filter((c) => c.counted[0] !== c.counted[1]);
  const detail = [
    ...down.map((c) => `${c.bot} ${c.exam} (${c.date}): earned so far ${appPct(c.before)} → ${appPct(c.after)}`),
    ...counted.map((c) => `${c.bot} ${c.exam} (${c.date}): reviews counted today ${c.counted[0]} → ${c.counted[1]}`),
    ...rows.map((c) => `${c.bot} ${c.exam} ${c.date}: ${c.minutes} min, ${c.answers} answers, earned ${appPct(c.before)} → ${appPct(c.after)}${c.forecastBefore != null ? ` (forecast ${appPct(c.forecastBefore)} → ${appPct(c.forecastAfter)})` : ''}`),
  ];
  const gain = sum(rows.map((c) => c.after - c.before)) / rows.length;
  if (down.length || counted.length) {
    return bad(`${down.length} cram(s) lowered Earned so far; ${counted.length} counted against the review limit.`, detail);
  }
  const fgain = rows.every((c) => c.forecastBefore != null) ? sum(rows.map((c) => c.forecastAfter - c.forecastBefore)) / rows.length : null;
  return ok(`${rows.length} crams: Earned so far went up on ${up.length} and never down (average +${pts(gain)} points${fgain != null ? `; the forecast moved +${pts(fgain)}` : ''}), and no cram answer counted against the limit.`, detail);
}

// 15 (Dec 13): an exam chart's past days are rebuilt from the answer log (scheduler.ts replayEarned) when the
// app never saved them. Each evening before the exam day the replay must match the live Earned so far within 2 points on 95% of days.
export function checkReplay(reports) {
  // Exam days aren't rebuilt (the chart saves them live, and after the exam the live number keeps moving)
  const rows = reports.flatMap((r) => (r.batch6?.weekLines ?? []).filter((w) => w.replay != null && w.end != null && !w.examDay).map((w) => ({ bot: r.bot, ...w })));
  if (!rows.length) return skip('No exam days in this run.');
  const gap = (w) => Math.abs(w.replay - w.end) * 100;
  const off = rows.filter((w) => gap(w) > 2);
  const avg = sum(rows.map(gap)) / rows.length;
  const detail = off.sort((a, b) => gap(b) - gap(a)).slice(0, 15).map((w) => `${w.bot} ${w.date} ${w.exam}: rebuilt ${(w.replay * 100).toFixed(1)}% vs live ${(w.end * 100).toFixed(1)}%`);
  const msg = `${rows.length - off.length} of ${rows.length} evenings within 2 points (average gap ${avg.toFixed(2)})`;
  return off.length / rows.length > 0.05 ? bad(`${msg}.`, detail) : ok(`${msg}.`, detail);
}

// 14: words crammed for an exam come back soon after it. Once the exam is over the app (settleCrams) makes every
// crammed word due no later than 3 days after it; measured the first time the app settled that exam.
export function checkCramFollowUp(reports) {
  const rows = reports.flatMap((r) => (r.batch6?.cramFollowUp ?? []).map((c) => ({ bot: r.bot, ...c })));
  if (!rows.length) return info('No bot crammed this run.');
  const measured = rows.filter((c) => c.measured);
  const words = sum(measured.map((c) => c.words));
  const late = measured.flatMap((c) => c.late);
  const detail = rows.map((c) => (c.measured
    ? `${c.bot} ${c.exam} (exam over ${c.examAt}, checked ${c.measured}): ${c.words} words crammed, ${c.words - c.late.length} due within 3 days or already back${c.late.length ? `; ${c.late.length} later (${c.late.slice(0, 6).map((l) => (l.dueDays == null ? 'no card' : `${l.dueDays} d`)).join(', ')})` : ''}`
    : `${c.bot} ${c.exam}: run ended before the exam, not checked`));
  if (!measured.length) return info('No crammed exam was over before the run ended.', detail);
  return late.length ? bad(`${late.length} of ${words} crammed words weren't due within 3 days after their exam.`, detail)
    : ok(`All ${words} words crammed in ${measured.length} crams were due again within 3 days after their exam (or had already come back).`, detail);
}

// 13 (Batch 6c): THIS WEEK's points add up. Each day the points filed under Homework / Reviews / Cram / Extra
// should equal the exam's Earned so far at day end minus the day's start (days the exam got new words skipped,
// since adding words lowers the average, and exam days). Also: the day's goal = (90% − start) ÷ study days left is never negative.
export function checkCatchUp(reports) {
  const rows = reports.flatMap((r) => (r.batch6?.weekLines ?? []).map((w) => ({ bot: r.bot, ...w })));
  if (!rows.length) return skip('No Batch 6 data in this run.');
  // Exam day skipped: answers after the exam don't count for it, but the live projection keeps measuring now
  const usable = rows.filter((w) => w.start != null && w.end != null && w.sameWords && !w.examDay);
  // THIS WEEK is in words since Dec 13 (points × the exam's words ÷ 100); older runs saved points
  const pts = (w) => (w.size ? (w.net * 100) / w.size : w.net);
  const off = usable.filter((w) => Math.abs(pts(w) - (w.end - w.start) * 100) > 0.5);
  const badGoal = rows.filter((w) => w.goal != null && w.goal < 0);
  const detail = [
    ...off.slice(0, 20).map((w) => `${w.bot} ${w.date} ${w.exam}: actions ${pts(w).toFixed(2)} points vs earned ${(w.start * 100).toFixed(1)} → ${(w.end * 100).toFixed(1)}`),
    ...badGoal.slice(0, 5).map((w) => `${w.bot} ${w.date}: goal ${w.goal}`),
  ];
  const behind = rows.filter((w) => w.behindLine != null).length;
  const share = usable.length ? off.length / usable.length : 0;
  if (badGoal.length || share > 0.05) return bad(`${off.length} of ${usable.length} days don't add up (more than half a point off)${badGoal.length ? `; ${badGoal.length} negative goals` : ''}.`, detail);
  return ok(`Points add up on ${usable.length - off.length} of ${usable.length} days (within half a point); "behind" shown on ${behind} days.`, detail);
}

export const trophyLabel = (t) => (t ? `${t.tier} (${t.basis === 'score' ? 'score' : 'expected'} ${t.basis === 'score' ? Math.round(t.value * 100) : Math.min(99, Math.round(t.value * 100))}%)` : '–');
export function examRows(reports) {
  return reports.flatMap((r) => r.exams.map((e) => ({
    bot: r.bot, ...e, raw: e.forecastRaw === undefined ? e.forecast : e.forecastRaw, gap: e.forecast == null ? null : e.forecast - e.score,
  })));
}
// 6a: the app's forecast on exam day (its expected score, the one the trophy uses) against the app's own
// FSRS recall at class time over the same words (the exam's Keep words; never studied = 0). Must match.
export const RECALL_GAP = 0.03;
export function checkForecastRecall(reports) {
  // Exams sat while Priya's scenario had the pretend-short switch on: their forecast is capped on purpose
  const pretend = examRows(reports).filter((e) => e.appExam && e.pretend);
  const rows = examRows(reports).filter((e) => e.appExam && !e.pretend);
  if (!rows.length) return skip('No exams in the app in this run.');
  const none = rows.filter((e) => e.forecast == null || e.appRecall == null);
  // The raw forecast (before the correction from real results, check 16) is what must match FSRS
  const off = rows.filter((e) => e.raw != null && e.appRecall != null && Math.abs(e.raw - e.appRecall) > RECALL_GAP);
  const worst = rows.filter((e) => e.raw != null && e.appRecall != null)
    .sort((a, b) => Math.abs(b.raw - b.appRecall) - Math.abs(a.raw - a.appRecall))[0];
  const detail = [
    ...off.map((e) => `${e.bot} ${e.exam}: raw forecast ${appPct(e.raw)}, FSRS recall ${pct(e.appRecall)}`),
    ...none.map((e) => `${e.bot} ${e.exam}: the app had no forecast (nothing studied)`),
  ];
  const gap = worst ? ` (largest gap ${pts(Math.abs(worst.raw - worst.appRecall))}, ${worst.bot} ${worst.exam})` : '';
  return off.length ? bad(`${off.length} of ${rows.length} exams more than ${pts(RECALL_GAP)} points from the app's FSRS recall; worst ${worst.bot} ${worst.exam}: ${appPct(worst.raw)} vs ${pct(worst.appRecall)}.`, detail)
    : ok(`All ${rows.length - none.length} raw forecasts within ${pts(RECALL_GAP)} points of the app's own FSRS recall${gap}${none.length ? `; ${none.length} exam(s) had nothing studied` : ''}${pretend.length ? `; ${pretend.length} left out (pretend-short switch on: ${pretend.map((e) => `${e.bot} ${e.exam} ${e.date}`).join(', ')})` : ''}.`, detail);
}

// 16: the forecast correction from real results (scoreBias in exam-projection.ts). On exams that had at
// least one earlier result (a score the bot typed in, or quiz misses it marked), the corrected forecast must
// miss the bot's score by less than the raw one on average, and by at most BIAS_MAX_MISS points.
export const BIAS_MAX_MISS = 0.13;
export function biasRows(reports) {
  return examRows(reports).filter((e) => !e.pretend && e.forecast != null && e.raw != null && e.biasFrom > 0);
}
export function checkBias(reports) {
  const rows = biasRows(reports);
  if (!rows.length) return skip('No exam had an earlier result.');
  const miss = (rs, k) => sum(rs.map((e) => Math.abs(e[k] - e.score))) / rs.length;
  const raw = miss(rows, 'raw');
  const adj = miss(rows, 'forecast');
  const byBot = [...new Set(rows.map((e) => e.bot))].map((bot) => {
    const rs = rows.filter((e) => e.bot === bot);
    return `${bot}: ${rs.length} exams, raw miss ${pts(miss(rs, 'raw'))} → corrected ${pts(miss(rs, 'forecast'))} points (last correction ${Math.round(rs.at(-1).bias * 100)})`;
  });
  const msg = `${rows.length} exams with an earlier result: average miss ${pts(raw)} points raw → ${pts(adj)} corrected`;
  return adj < raw && adj <= BIAS_MAX_MISS ? ok(`${msg}.`, byBot) : bad(`${msg} (must be lower, and at most ${pts(BIAS_MAX_MISS)}).`, byBot);
}

// 6b: forecast vs the bot's score. Reported only: the bots' memory model is made up, so it can't
// prove what the right number is.
export function checkExams(reports) {
  const rows = examRows(reports).filter((e) => !e.pretend);
  if (!rows.length) return skip('No exams in this run.');
  const far = rows.filter((e) => e.gap != null && Math.abs(e.gap) > 0.15);
  const none = rows.filter((e) => e.forecast == null);
  const scored = rows.filter((e) => e.gap != null);
  const worst = [...scored].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
  const avg = scored.length ? sum(scored.map((e) => Math.abs(e.gap))) / scored.length : null;
  const detail = [
    ...far.map((e) => `${e.bot} ${e.exam}: forecast ${appPct(e.forecast)}, score ${pct(e.score)} (${pts(Math.abs(e.gap))} points)`),
    ...none.map((e) => `${e.bot} ${e.exam}: the app had no forecast`),
  ];
  return info(`Average gap ${pts(avg)} points; ${far.length} of ${scored.length} exams more than 15 points off${worst ? ` (worst ${worst.bot} ${worst.exam}: forecast ${appPct(worst.forecast)} vs score ${pct(worst.score)})` : ''}. Reported only.`, detail);
}

function checkDanny(reports, { maskTimings }) {
  const r = reports.find((x) => x.bot === 'danny');
  if (!r) return skip('Danny not in this run.');
  const over = r.limits.byDate.filter((d) => d.new > d.newLimit);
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
    // Batch 4: a set with a newer one is late; it comes back as Catch-up (and stays in the Tonight screen's Late list)
    const listed = firstBack && s.app.some((id) => id === firstBack.tonight || firstBack.upcoming.includes(id) || (firstBack.late ?? []).includes(id));
    const how = !firstBack ? '' : s.app.some((id) => id === firstBack.tonight) ? 'as tonight\'s homework' : s.app.some((id) => firstBack.upcoming.includes(id)) ? 'under Coming up' : 'as late homework (Catch-up)';
    detail.push(`${s.id} (${short(s.date)}): ${listed ? `still listed ${how} on her first day back (${short(firstBack.date)})` : 'not listed on her first day back'}`);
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

// 23 (study schedule Batch 8): school breaks and the end of a course. On a resting day (break, or the course
// over and waiting for / given an answer) no new words and no homework; light review only on Mon, Wed, Fri;
// stopped = no answers at all; Home's course-end card shows until it's answered, then never again; a studied
// resting day still counts for the streak. Minutes per night are check 17's job (a rest night's limit is 6 or 5).
export function checkBreaks(reports) {
  const problems = [];
  const notes = [];
  let any = false;
  const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
  for (const r of reports) {
    const days = r.days.filter((d) => d.course);
    const resting = days.filter((d) => d.course.state !== 'active');
    const ends = r.batch6?.courseEnds ?? [];
    const breaks = r.batch6?.breaks ?? [];
    if (!resting.length && !ends.length && !breaks.length) continue;
    any = true;
    for (const d of resting) {
      const st = d.course.state;
      if (d.new > 0) problems.push(`${r.bot} ${d.date} (${st}): ${d.new} new word(s)`);
      if (d.course.homework > 0) problems.push(`${r.bot} ${d.date} (${st}): ${d.course.homework} homework answer(s)`);
      if (st === 'light' && d.course.answers > 0 && ![1, 3, 5].includes(weekday(d.date))) problems.push(`${r.bot} ${d.date} (light, not Mon/Wed/Fri): ${d.course.answers} answers`);
      if (st === 'stop' && d.course.answers > 0) problems.push(`${r.bot} ${d.date} (stopped): ${d.course.answers} answers`);
      if (d.studied && !d.streakTodayDone) problems.push(`${r.bot} ${d.date} (${st}): opened the app, but the day didn't count for the streak`);
    }
    const answered = ends.find((e) => e.answer);
    if (answered && ends.some((e) => e.date > answered.date)) problems.push(`${r.bot}: the course-end card came back after it was answered on ${answered.date}`);
    const count = (st) => resting.filter((d) => d.course.state === st).length;
    const mins = (st) => {
      const ns = resting.filter((d) => d.course.state === st && d.studied && d.night);
      const tot = ns.map((d) => d.night.homeworkMin + Object.values(d.night.spentMin).reduce((a, b) => a + b, 0));
      return tot.length ? `${(tot.reduce((a, b) => a + b, 0) / tot.length).toFixed(1)} min a studied night (longest ${Math.max(...tot).toFixed(1)})` : 'no studied night';
    };
    notes.push(`${r.bot}: ${breaks.map((b) => `break ${b.from}–${b.to}`).join(', ') || 'no break'}; break days ${count('break')} (${mins('break')}); waiting for an answer ${count('ask')}; light ${count('light')} (${mins('light')}); stopped ${count('stop')} (${resting.filter((d) => d.course.state === 'stop').reduce((a, d) => a + d.course.answers, 0)} answers); card shown ${ends.length}×${answered ? `, answered ${answered.answer} on ${answered.date}` : ''}`);
  }
  if (!any) return skip('No break or course end in this run (--rosa-break, --past-final).');
  if (problems.length) return bad(problems[0], [...problems.slice(0, 20), ...notes]);
  return ok('Resting days had no new words or homework, light review kept to Mon/Wed/Fri, stopped meant stopped, and the streak counted.', notes);
}

// Check 24 (one word in two units, Dec 17): a word added to a second unit stays one word with one card, comes up
// once a night, counts once in each exam, and is in every exam that covers either of its units (--ava-repeats)
export function checkLinks(reports) {
  const problems = [];
  const notes = [];
  let any = false;
  for (const r of reports) {
    const linked = r.words?.linked ?? [];
    if (!linked.length) continue;
    any = true;
    const ds = r.days.filter((d) => d.links);
    const what = { dupWaves: 'a word twice in tonight\'s waves', dupExam: 'a word twice in an exam', missingExam: 'a linked word missing from an exam covering its unit', twice: 'the same word added twice as a new word' };
    for (const [k, label] of Object.entries(what)) {
      const hit = ds.filter((d) => d.links[k] > 0);
      if (hit.length) problems.push(`${r.bot}: ${label} on ${hit.length} days (first ${hit[0].date}: ${hit[0].links[k]})`);
    }
    const last = ds.at(-1)?.links;
    notes.push(`${r.bot}: ${linked.length} words added to a second unit (${linked.map((x) => `${x.word} → ${x.unit}`).join(', ')}); ${last?.links ?? 0} links at the end, ${last?.cards ?? 0} of their words studied (one card each)`);
  }
  if (!any) return skip('No word was added to a second unit in this run (--ava-repeats).');
  if (problems.length) return bad(problems[0], [...problems, ...notes]);
  return ok('Words added to a second unit stayed one word with one card: once a night, once per exam, in every exam that covers either unit.', notes);
}

// Check 25 (Plan extra study, Dec 18): the words the planner said get covered before the exam were really studied
// (weak words on 2 nights, past units once), and Undo brings a plan back without touching an answer (--ava-plan).
// A plan with a skipped night is reported, not judged: skipping changes what fits.
export function checkPlan(reports) {
  const plans = reports.flatMap((r) => (r.batch6?.plans ?? []).map((p) => ({ bot: r.bot, ...p }))).filter((p) => p.over);
  if (!plans.length) return skip('No plan in this run (--ava-plan).');
  const problems = [];
  const notes = [];
  for (const p of plans) {
    const got = `${p.bot} ${p.exam} +${p.minutes} min a night from ${p.date}, ${p.nights} nights${p.skipped ? ` (skipped ${p.skipped})` : ''}: weak words ${p.weakPromised - p.weakMissed.length} of ${p.weakPromised} promised came up ${p.times} nights, past units ${p.pastPromised - p.pastMissed.length} of ${p.pastPromised} promised came up`;
    notes.push(got, ...[...p.weakMissed, ...p.pastMissed].slice(0, 12).map((x) => `  ${x.word}: ${x.nights} night(s)`));
    if (!p.skipped && (p.weakMissed.length || p.pastMissed.length)) problems.push(got);
    for (const u of p.undo) for (const x of u.problems) problems.push(`${p.bot} ${u.date}: ${x}`);
  }
  const undo = plans.flatMap((p) => p.undo);
  const mid = undo.filter((u) => u.done > 0 && u.left >= 0).length;
  notes.push(`Undo tried ${undo.length} times, ${mid} of them with extra words already done that night`);
  if (problems.length) return bad(problems[0], [...problems.slice(0, 20), ...notes]);
  return ok(`Every word the planner promised was studied before the exam${plans.some((p) => p.skipped) ? ' (a plan with a skipped night is listed, not judged)' : ''}; Undo tried ${undo.length} times (${mid} mid-plan): minutes, choices and tonight's words came back, no answer lost.`, notes);
}

// ---------- summary.md ----------
export const mark = (c) => (c.pass === true ? 'PASS' : c.pass === false ? 'FAIL' : c.info ? 'INFO' : 'SKIP');
// Check 6 was split in bot findings Batch 4: 6a must pass, 6b is reported only
export const CHECKS = [
  ['1', '1. No crashes or errors'], ['2', '2. Sync'], ['3', '3. Restore'], ['4', '4. Daily limits + backlog'], ['5', '5. Streak'],
  ['6a', '6a. Exams: forecast vs FSRS recall'], ['6b', '6b. Exams: forecast vs bot score'],
  ['7', '7. Danny: limits + speed'], ['8', '8. Rosa: hospital homework'], ['9', '9. Same seed, same summary'],
  ['10', '10. Make-up days'], ['11', '11. Extra minutes: words a night'], ['12', '12. Cram'], ['13', '13. THIS WEEK points add up'], ['14', '14. Crammed words come back after the exam'],
  ['15', '15. Exam chart past days rebuilt'], ['16', '16. Forecast correction from real results'], ['17', '17. Time per block'],
  ['18', '18. Every exam word once'], ['19', '19. Homework whole, late words'], ['20', '20. Life gets in the way'], ['21', '21. How she\'s doing'],
  ['22', '22. The third miss'], ['23', '23. Breaks and the end of a course'], ['24', '24. One word in two units'], ['25', '25. Plan extra study: promise and Undo'],
];

// Checks 2 and 4–8 come only from the run's data, so they make the hash for check 9
export function dataChecks(reports, { maskTimings = false } = {}) {
  return {
    2: checkSync(reports), 4: checkLimits(reports), 5: checkStreak(reports), '6a': checkForecastRecall(reports), '6b': checkExams(reports),
    7: checkDanny(reports, { maskTimings }), 8: checkRosa(reports),
    10: checkMakeup(reports), 11: checkBoostNights(reports), 12: checkCram(reports), 13: checkCatchUp(reports), 14: checkCramFollowUp(reports), 15: checkReplay(reports),
    16: checkBias(reports), 17: checkNights(reports), 18: checkCoverage(reports), 19: checkHomework(reports), 20: checkLife(reports), 21: checkDoing(reports), 22: checkThirdMiss(reports), 23: checkBreaks(reports), 24: checkLinks(reports), 25: checkPlan(reports),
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
  for (const [k, name] of CHECKS) L.push(`| ${name} | **${mark(c[k])}** | ${c[k].reason.replace(/\|/g, '/')} |`);
  L.push('');
  const passed = Object.values(c).filter((x) => x.pass === true).length;
  const failed = Object.values(c).filter((x) => x.pass === false).length;
  const infos = Object.values(c).filter((x) => x.info).length;
  const skipped = CHECKS.length - passed - failed - infos;
  L.push(`${passed} passed, ${failed} failed${infos ? `, ${infos} reported only` : ''}${skipped ? `, ${skipped} skipped` : ''}.`, '');

  L.push('## Exams (check 6)', '', '| Bot | Exam | Date | Forecast (exam day) | Raw (correction, results) | 7 days before | FSRS recall (app) | Bot score | Forecast − score | Trophy |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const e of examRows(reports)) {
    const gap = e.gap == null ? '–' : `${e.gap > 0 ? '+' : ''}${Math.round(e.gap * 100)}`;
    const recall = e.appRecall === undefined ? pct(e.avgRecall) : `${pct(e.appRecall)}${e.raw != null && e.appRecall != null && Math.abs(e.raw - e.appRecall) > RECALL_GAP ? ' ✗' : ''}`;
    const raw = e.raw == null || !e.biasFrom ? '–' : `${appPct(e.raw)} (${e.bias > 0 ? '+' : ''}${Math.round(e.bias * 100)}, ${e.biasFrom})`;
    L.push(`| ${e.bot} | ${e.exam} | ${e.date} | ${appPct(e.forecast)} | ${raw} | ${appPct(e.forecast7)} | ${recall} | ${pct(e.score)} | ${gap} | ${trophyLabel(e.trophy)} |`);
  }
  L.push('', 'Forecast = the app\'s expected score on exam day, corrected by the student\'s earlier real results (check 16; Raw = before it, with the correction in points and how many results it came from). Raw = (average predicted recall over the exam\'s Keep words, never studied = 0; the Exams tab, Home\'s pill, the trophy). 7 days before = the same a week out. FSRS recall = the app\'s own recall at class time over those words (check 6a: within 3 points). Score = the bot\'s hidden memory on the test, over all the class\'s words (check 6b, reported only). Trophy = tier (by the score the bot typed in, or the expected score when it skipped).', '');

  const lines = BREAKS.map(([bot, reason]) => reports.find((r) => r.bot === bot) && backlogLine(backlog(reports.find((r) => r.bot === bot), reason))).filter(Boolean);
  if (lines.length) L.push('## Backlog after a break (check 4)', '', ...lines.map((x) => `- ${x}`), '', '"Due" = Keep cards due by the end of the day and not reviewed. Pre-break level = the most due at the end of any day in the 2 weeks before.', '');

  L.push('## Details', '');
  for (const [k, name] of CHECKS) {
    if (!c[k].detail.length) continue;
    L.push(`### ${name}`, '', ...c[k].detail.slice(0, 40).map((x) => `- ${x}`), '');
  }
  L.push('## Files', '', '- days.csv: one row per bot per day', '- <bot>.log: everything the bot printed; <bot>-diary.json: its diary', '- <bot>-report.json, <bot>-restore.json, <bot>-weeks.json, <bot>-summary.json: the raw data', '');
  return { text: `${L.join('\n')}\n`, checks: c };
}
