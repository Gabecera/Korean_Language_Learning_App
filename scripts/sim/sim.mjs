// Runs bot students through the app's real logic (src/lib) in Node, against the TEST Supabase project.
//
//   node scripts/sim/sim.mjs --bot rosa --until-final --seed 1
//   node scripts/sim/sim.mjs --all --days 14 --seed 7
//   node scripts/sim/sim.mjs --all --check-adds        (only: which words the Add screen refuses)
//
// --bot <name>[,<name>] | --all     which bots (as in bot-accounts.local.json)
// --days <n> | --until-final        how long (until-final = through the day after the final exam)
// --seed <n>                        same seed, same run (default 1)
// --start YYYY-MM-DD                first day (default: the course's real start date, else 2026-09-07)
// --keep-remote                     don't clear the bot's rows in the test project first
// --check-adds                      add every course word on a fresh phone and count the refusals; no login, no study
// --no-restore / --no-repeat        skip report card check 3 (restore) / check 9 (the second run with the same seed)
// --rosa-skips-hospital-homework    check 8, second version: Rosa never does the set taught while she's in hospital
// --marcus-no-cram                  Batch 6: Marcus never uses the Cram button (same nights, Today's review instead)
// --ava-joins-late                  study schedule Batch 4: Ava joins the class in week 4 (adds weeks 1–3 on her first day)
// --ava-five-min                    study schedule Batch 5: Ava taps Only 5 minutes every Wednesday
// --ava-repeats                     one word in two units: Ava's book lists 4 earlier words again in units 3, 5 and 7 (Add to … too)
// --ava-plan                        Plan extra study: Ava adds a plan a week before the midterm and the final; check 25
// --rosa-trip                       study schedule Batch 5: Rosa adds a Fri–Sun trip in week 10 on the Monday before
// --rosa-break                      study schedule Batch 8: Rosa adds a one-week school break in week 6
// --past-final <n>                  with --until-final: keep going n more days after the final (Batch 8)
// --after-final light|stop          Batch 8: the answer the bots tap on Home's course-end card (none = leave it)
// --parts recall,ahead              study schedule Batch 6: only these parts on (goal, recall, ahead, known, thirdmiss (Batch 7); none = all off)
// --adjust                          bots change their settings as they go, like a real student (personas.mjs ADJUST):
//                                   Tom, Rosa and Marcus set Vocab time, Tom and Priya change New words a day, Tom drops
//                                   his review limit after his break; Ava and Danny change nothing (the comparison)
// --split-homework [always]         test of docs/plans/split-homework.md (simulator only, the app has no such thing): on a night
//                                   with a big pile the bots do half of a new set and leave the rest for the next nights
//                                   (always = every set, whatever the pile: the most it could ever do)
// --priya-aplus                     study schedule Batch 6: Priya's course aims at A+ and she says Yes to the target question
// --no-mock                         every course has Mock tests for → Midterm & final off (compare with the same seed
//                                   without it: node scripts/sim/harness/mock-table.mjs <run> <no-mock run>)
// --free-play [bots]                Free play Part 2: these bots (default ava,tom) play 20 min of Free play on Saturday and
//                                   Sunday afternoons and get the next class's list early (compare with the same seed
//                                   without it: node scripts/sim/harness/free-play-table.mjs <run> <run without>)
// --save-phone <bot>@<date>         (repeatable) at the end of that study day, a copy of the bot's phone database in
//                                   runs/<run>/phones/<bot>-<date>.db + .json (date, time zone, localStorage), for the
//                                   app's Developer tools → Open bot's phone (start node scripts/sim/phone-server.mjs)
// --compare <old run>               side by side with an older run (a folder name in runs/, e.g. 2026-12-13-seed1):
//                                   after this run, or on its own (no --bot/--all) for the newest other run
//
// Each bot runs in its own process with a fresh database in scripts/sim/runs/<date>-seed<n>/<bot>/. Then the
// restore check (a wiped phone restores the backup) and, for check 9, the same run again in repeat/.
// The report card: summary.md (checks 1–9, PASS/FAIL), days.csv, <bot>.log, <bot>-diary.json.
// Never prints passwords or keys.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNTS, ROOT, requireAccountsIgnored, stop, testProject } from './safety.mjs';
import { bundleBot } from './harness/build.mjs';
import { makeCalendar } from './harness/calendar.mjs';
import { CHECKS, daysCsv, mark, summaryMd } from './harness/report.mjs';
import { reviewsMd } from './harness/reviews.mjs';
import { compareRuns } from './harness/compare.mjs';

const DEFAULT_START = '2026-09-07'; // a Monday, for courses without real dates (week numbers and weekdays are kept)
const FLAGS = ['--bot', '--days', '--start', '--seed', '--all', '--until-final', '--keep-remote', '--check-adds', '--no-restore', '--no-repeat', '--rosa-skips-hospital-homework', '--marcus-no-cram', '--ava-joins-late', '--ava-five-min', '--ava-repeats', '--ava-plan', '--rosa-trip', '--rosa-break', '--past-final', '--after-final', '--priya-aplus', '--adjust', '--split-homework', '--parts', '--compare', '--save-phone', '--no-mock', '--free-play'];
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const has = (name) => argv.includes(`--${name}`);

// --compare <old run> on its own: the newest other run against it, nothing is run
const RUNS = join(ROOT, 'scripts', 'sim', 'runs');
const runPath = (name) => {
  const p = existsSync(name) ? name : join(RUNS, name);
  if (!existsSync(join(p, 'summary.md'))) stop(`--compare: no summary.md in ${p}`);
  return p;
};
if (has('compare') && !has('all') && !has('bot')) {
  const old = runPath(opt('compare') ?? '');
  const newest = readdirSync(RUNS).map((d) => join(RUNS, d)).filter((d) => d !== old && existsSync(join(d, 'summary.md')))
    .sort((x, y) => statSync(join(x, 'summary.md')).mtimeMs - statSync(join(y, 'summary.md')).mtimeMs).at(-1);
  if (!newest) stop('--compare: no newer run with a summary.md to compare.');
  console.log(compareRuns(old, newest));
  process.exit(0);
}
const compareTo = has('compare') ? runPath(opt('compare') ?? '') : null;
for (const a of argv) if (a.startsWith('--') && !FLAGS.includes(a)) stop(`Unknown option ${a}. Options: ${FLAGS.join(' ')}`);

const accounts = existsSync(ACCOUNTS) ? JSON.parse(readFileSync(ACCOUNTS, 'utf8')) : null;
const known = (Array.isArray(accounts) ? accounts : (accounts?.bots ?? [])).map((b) => b.persona);
const bots = has('all') ? known : (opt('bot') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (!bots.length) stop('Say which bot: --bot rosa, or --all');
if (has('days') && has('until-final')) stop('Use --days or --until-final, not both.');
const seed = Number(opt('seed') ?? 1);
if (!Number.isInteger(seed)) stop('--seed should be a whole number.');
const start = opt('start');
if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) stop('--start should look like 2026-09-29.');
const checkAdds = has('check-adds');
const rosaSkips = has('rosa-skips-hospital-homework');
if (rosaSkips && !bots.includes('rosa')) stop('--rosa-skips-hospital-homework needs Rosa in the run (--bot rosa).');
const noCram = has('marcus-no-cram');
if (noCram && !bots.includes('marcus')) stop('--marcus-no-cram needs Marcus in the run (--bot marcus).');
const lateJoin = has('ava-joins-late');
if (lateJoin && !bots.includes('ava')) stop('--ava-joins-late needs Ava in the run (--bot ava).');
const fiveMin = has('ava-five-min');
if (fiveMin && !bots.includes('ava')) stop('--ava-five-min needs Ava in the run (--bot ava).');
const repeats = has('ava-repeats');
const avaPlan = has('ava-plan');
if (avaPlan && !bots.includes('ava')) stop('--ava-plan needs Ava in the run (--bot ava).');
if (repeats && !bots.includes('ava')) stop('--ava-repeats needs Ava in the run (--bot ava).');
// Study schedule Batch 6: --parts recall,ahead = only those parts on (goal, recall, ahead, known; default all);
// --priya-aplus = Priya's course aims at A+ and she says Yes to the target question
const parts = opt('parts') ?? null;
if (parts !== null && !/^(goal|recall|ahead|known|thirdmiss|none)(,(goal|recall|ahead|known|thirdmiss))*$/.test(parts)) stop('--parts takes a comma list of goal, recall, ahead, known, thirdmiss (or none).');
const adjust = has('adjust');
const noMock = has('no-mock');
const freePlayArg = opt('free-play');
const freePlay = has('free-play') ? (freePlayArg && !freePlayArg.startsWith('--') ? freePlayArg : 'ava,tom') : null;
const split = has('split-homework') ? (opt('split-homework') === 'always' ? 'always' : 'pile') : null;
const priyaAplus = has('priya-aplus');
if (priyaAplus && !bots.includes('priya')) stop('--priya-aplus needs Priya in the run (--bot priya).');
const rosaTrip = has('rosa-trip');
if (rosaTrip && !bots.includes('rosa')) stop('--rosa-trip needs Rosa in the run (--bot rosa).');
const rosaBreak = has('rosa-break');
if (rosaBreak && !bots.includes('rosa')) stop('--rosa-break needs Rosa in the run (--bot rosa).');
const pastFinal = has('past-final') ? Number(opt('past-final')) : 0;
if (has('past-final') && (!has('until-final') || !Number.isInteger(pastFinal) || pastFinal < 1)) stop('--past-final takes a whole number of days and needs --until-final.');
const afterFinal = opt('after-final') ?? null;
if (has('after-final') && !['light', 'stop'].includes(afterFinal)) stop('--after-final takes light or stop.');

// Safety first: the test project only, never the real one; the passwords file is gitignored
const { url, values } = testProject(['TEST_SUPABASE_PUBLISHABLE_KEY']);
requireAccountsIgnored();
if (!accounts) stop('scripts/sim/bot-accounts.local.json not found. Run node scripts/sim/create-bots.mjs first.');

// Each bot's course, built words, time zone and calendar
const BUILT = join(ROOT, 'scripts', 'sim', 'courses', 'built');
const COURSES = join(ROOT, 'scripts', 'sim', 'courses');
const TZ_OF = { ET: 'America/New_York', PT: 'America/Los_Angeles', CT: 'America/Chicago', KST: 'Asia/Seoul' };
const TZ_BY_PLACE = [[/Seoul|Busan|Korea/, 'Asia/Seoul'], [/Vermont|NYC|New York|Queens|NJ|New Jersey/, 'America/New_York'], [/Ohio/, 'America/New_York']];
function botSetup(bot) {
  if (!known.includes(bot)) stop(`No bot called ${bot} in bot-accounts.local.json.`);
  const coursePath = join(BUILT, `${bot}.json`);
  if (!existsSync(coursePath)) stop(`${bot} has no built course (scripts/sim/courses/built/${bot}.json).`);
  const built = JSON.parse(readFileSync(coursePath, 'utf8'));
  const src = readdirSync(COURSES).find((f) => f === built.source_file);
  if (!src) stop(`${bot}'s course file ${built.source_file} is missing.`);
  const planPath = join(COURSES, src);
  const plan = JSON.parse(readFileSync(planPath, 'utf8'));
  const lives = plan.persona?.lives ?? '';
  const tz = TZ_OF[(built.term?.class_time ?? '').match(/\b(ET|PT|CT|KST)\b/)?.[1]]
    ?? TZ_BY_PLACE.find(([re]) => re.test(lives.split('→')[0]))?.[1] ?? 'America/New_York';
  const first = start ?? built.term?.real_dates?.start ?? DEFAULT_START;
  const cal = makeCalendar(built, first);
  let days = Number(opt('days') ?? 1);
  if (has('until-final')) {
    if (!cal.lastDate) stop(`${bot}'s course has no final exam, so --until-final can't work; use --days.`);
    days = cal.dayNumber(cal.lastDate) + 1 + pastFinal; // through the day after the final (marking misses, the trophy), + --past-final
  }
  if (!Number.isInteger(days) || days < 1) stop('--days should be a whole number, 1 or more.');
  return { coursePath, planPath, tz, start: first, days, end: cal.addDays(first, days) };
}
const setups = Object.fromEntries(bots.map((b) => [b, botSetup(b)]));

// --save-phone rosa@2026-11-15 (any number of times): which bot's phone to copy at the end of which day
const savePhones = {};
argv.forEach((a, i) => {
  if (a !== '--save-phone') return;
  const m = /^([a-z]+)@(\d{4}-\d{2}-\d{2})$/.exec(argv[i + 1] ?? '');
  if (!m) stop(`--save-phone should look like rosa@2026-11-15, got ${argv[i + 1] ?? 'nothing'}.`);
  const [, bot, date] = m;
  if (!setups[bot]) stop(`--save-phone ${bot}@${date}: ${bot} isn't in this run (add --bot ${bot}).`);
  const s = setups[bot];
  if (date < s.start || date >= s.end) stop(`--save-phone ${bot}@${date}: ${bot}'s run covers ${s.start} to the day before ${s.end}.`);
  (savePhones[bot] ??= []).push(date);
});
if (Object.keys(savePhones).length && checkAdds) stop('--save-phone can\'t be used with --check-adds.');

// One bundle for this run, in runs/<today>-seed<n>/ (-2, -3… if that exists)
const localToday = new Date().toLocaleDateString('en-CA');
const baseId = checkAdds ? `${localToday}-check-adds` : `${localToday}-seed${seed}${rosaSkips ? '-rosa-skips-hospital-homework' : ''}${noCram ? '-marcus-no-cram' : ''}${lateJoin ? '-ava-joins-late' : ''}${fiveMin ? '-ava-five-min' : ''}${repeats ? '-ava-repeats' : ''}${avaPlan ? '-ava-plan' : ''}${rosaTrip ? '-rosa-trip' : ''}${rosaBreak ? '-rosa-break' : ''}${pastFinal ? `-past-final-${pastFinal}` : ''}${afterFinal ? `-after-final-${afterFinal}` : ''}${priyaAplus ? '-priya-aplus' : ''}${adjust ? '-adjust' : ''}${split ? `-split-homework${split === 'always' ? '-always' : ''}` : ''}${parts !== null ? `-parts-${parts.replace(/,/g, '+')}` : ''}${noMock ? '-no-mock' : ''}${freePlay ? `-free-play-${freePlay.replace(/,/g, '+')}` : ''}`;
let runId = baseId;
for (let n = 2; existsSync(join(ROOT, 'scripts', 'sim', 'runs', runId)); n++) runId = `${baseId}-${n}`;
const runDir = join(ROOT, 'scripts', 'sim', 'runs', runId);
mkdirSync(runDir, { recursive: true });
const bundle = join(runDir, 'bot-bundle.mjs');
await bundleBot(bundle);
console.log(`Run ${runId}: ${bots.join(', ')}${checkAdds ? ' (check adds only)' : `, seed ${seed}`}. Files in scripts/sim/runs/${runId}/`);

// One child process. Its output goes to the terminal and to the log file.
function child(bot, { mode = 'run', outDir = runDir, dbDir, startAt, tz, log, extra = {} }) {
  const s = setups[bot];
  mkdirSync(dbDir, { recursive: true });
  return new Promise((done) => {
    const p = spawn(process.execPath, ['--enable-source-maps', bundle], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SIM_BOT: bot,
        SIM_SEED: String(seed),
        SIM_DAYS: String(s.days),
        SIM_START: startAt ?? `${s.start}T07:00`, // the clock starts the morning of day 1
        SIM_START_DATE: s.start,
        SIM_TZ: tz ?? s.tz,
        SIM_COURSE: s.coursePath,
        SIM_PLAN: s.planPath,
        SIM_DB_DIR: dbDir,
        SIM_RUN_DIR: runDir,
        SIM_OUT_DIR: outDir,
        SIM_ACCOUNTS: ACCOUNTS,
        SIM_SUPABASE_URL: url,
        SIM_SUPABASE_KEY: values.TEST_SUPABASE_PUBLISHABLE_KEY, // publishable only; the child never prints it
        SIM_KEEP_REMOTE: has('keep-remote') ? '1' : '0',
        SIM_MODE: mode,
        ...(rosaSkips && bot === 'rosa' ? { SIM_VARIANT: 'rosa-skips-hospital-homework' } : {}),
        ...(noCram && bot === 'marcus' ? { SIM_VARIANT: 'marcus-no-cram' } : {}),
        ...(lateJoin && bot === 'ava' ? { SIM_VARIANT: 'ava-joins-late' } : {}),
        ...(fiveMin && bot === 'ava' ? { SIM_VARIANT: 'ava-five-min' } : {}),
        ...(repeats && bot === 'ava' ? { SIM_VARIANT: 'ava-repeats' } : {}),
        ...(avaPlan && bot === 'ava' ? { SIM_VARIANT: 'ava-plan' } : {}),
        ...(rosaTrip && bot === 'rosa' ? { SIM_VARIANT: 'rosa-trip' } : {}),
        ...(rosaBreak && bot === 'rosa' ? { SIM_VARIANT: 'rosa-break' } : {}),
        ...(afterFinal ? { SIM_AFTER_FINAL: afterFinal } : {}),
        ...(priyaAplus && bot === 'priya' ? { SIM_VARIANT: 'priya-aplus' } : {}),
        ...(adjust ? { SIM_ADJUST: '1' } : {}),
        ...(split ? { SIM_SPLIT: split } : {}),
        ...(noMock ? { SIM_MOCK: 'off' } : {}),
        ...(freePlay ? { SIM_FREE_PLAY: freePlay } : {}),
        ...(parts !== null ? { SIM_PARTS: parts } : {}),
        NODE_NO_WARNINGS: '1',
        ...(process.env.SIM_DEBUG ? { SIM_DEBUG: '1' } : {}),
        ...extra,
      },
    });
    const file = log ? createWriteStream(log, { flags: 'a' }) : null;
    p.stdout.on('data', (b) => {
      process.stdout.write(b);
      file?.write(b);
    });
    p.stderr.on('data', (b) => {
      process.stderr.write(b);
      file?.write(b);
    });
    p.on('exit', (code) => {
      file?.end();
      done({ bot, code: code ?? 1 });
    });
  });
}

const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const t0 = Date.now();
const exits = [];
const restores = [];
for (const bot of bots) { // one at a time, so their output doesn't mix
  if (checkAdds) {
    exits.push({ ...(await child(bot, { mode: 'check-adds', dbDir: join(runDir, bot) })), what: 'check' });
    continue;
  }
  const log = join(runDir, `${bot}.log`);
  const phones = savePhones[bot] ? { SIM_SAVE_PHONES: savePhones[bot].join(',') } : {};
  exits.push({ ...(await child(bot, { dbDir: join(runDir, bot), log, extra: phones })), what: 'run' });
  const report = readJson(join(runDir, `${bot}-report.json`));
  if (report && !has('no-restore')) {
    // Check 3: a wiped phone (empty database, nothing saved) restores the backup the run left in the test project
    const dir = join(runDir, `${bot}-restore`);
    exits.push({
      ...(await child(bot, {
        mode: 'restore', dbDir: dir, log, tz: report.finalTz, startAt: `${setups[bot].end}T12:00`,
        extra: { SIM_FILES_DIR: dir, SIM_ORIG_DB_DIR: join(runDir, bot) },
      })),
      what: 'restore',
    });
    const r = readJson(join(runDir, `${bot}-restore.json`));
    if (r) restores.push({ bot, ...r });
  }
}
// Check 9: the same seed again, every bot, in repeat/
let repeat = null;
if (!checkAdds && !has('no-repeat')) {
  const dir = join(runDir, 'repeat');
  mkdirSync(dir, { recursive: true });
  console.log('\nSecond run with the same seed (check 9)…');
  for (const bot of bots) exits.push({ ...(await child(bot, { outDir: dir, dbDir: join(dir, bot), log: join(dir, `${bot}.log`) })), what: 'repeat run' });
  repeat = bots.map((b) => readJson(join(dir, `${b}-report.json`))).filter(Boolean);
}

if (checkAdds) {
  const failed = exits.filter((r) => r.code !== 0);
  console.log(failed.length ? `\n✗ Failed: ${failed.map((r) => r.bot).join(', ')}` : `\n✓ All ${exits.length} bot run(s) finished.`);
  process.exit(failed.length ? 1 : 0);
}

// ---------- The report card ----------
const reports = bots.map((b) => readJson(join(runDir, `${b}-report.json`))).filter(Boolean);
for (const b of bots) if (!reports.find((r) => r.bot === b)) exits.push({ bot: b, code: 1, what: 'report (no report file)' });
writeFileSync(join(runDir, 'days.csv'), daysCsv(reports));
const made = `${new Date().toLocaleString('en-US')} in ${Math.round((Date.now() - t0) / 60000)} min`;
const { text, checks } = summaryMd({ meta: { seed, runId, made }, reports, restores, exits, repeat });
writeFileSync(join(runDir, 'summary.md'), text);
const diaries = Object.fromEntries(bots.map((b) => [b, readJson(join(runDir, `${b}-diary.json`))?.entries ?? []]));
writeFileSync(join(runDir, 'reviews.md'), reviewsMd({ meta: { seed, runId }, reports, diaries }));
console.log(`\nReport card: scripts/sim/runs/${runId}/summary.md (bot reviews: reviews.md)`);
for (const [k] of CHECKS) console.log(`  ${k}. ${mark(checks[k])}  ${checks[k].reason}`);
if (compareTo) {
  const cmp = compareRuns(compareTo, runDir);
  writeFileSync(join(runDir, 'compare.md'), `\`\`\`\n${cmp}\`\`\`\n`);
  console.log(`\n${cmp}`);
}
const crashed = exits.filter((r) => r.code !== 0);
process.exit(crashed.length ? 1 : 0);
