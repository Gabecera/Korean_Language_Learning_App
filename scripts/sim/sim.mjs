// Runs bot students through the app's real logic (src/lib) in Node, against the TEST Supabase project.
//
//   node scripts/sim/sim.mjs --bot rosa --days 1
//   node scripts/sim/sim.mjs --bot rosa,tom --days 3 --start 2026-09-29
//
// --bot          one or more bots (comma-separated), as in bot-accounts.local.json
// --days         days to simulate (default 1)
// --start        first day, YYYY-MM-DD (default: the course's real start date)
// --keep-remote  don't clear the bot's rows in the test project first
//
// Each bot runs in its own process with a fresh database in scripts/sim/runs/<run>/<bot>/.
// Never prints passwords or keys.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNTS, ROOT, requireAccountsIgnored, stop, testProject } from './safety.mjs';
import { bundleBot } from './harness/build.mjs';

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
for (const a of argv) {
  if (a.startsWith('--') && !['--bot', '--days', '--start', '--keep-remote'].includes(a)) stop(`Unknown option ${a}.`);
}
const bots = (opt('bot') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (!bots.length) stop('Say which bot: --bot rosa');
const days = Number(opt('days') ?? 1);
if (!Number.isInteger(days) || days < 1) stop('--days should be a whole number, 1 or more.');
const start = opt('start');
if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) stop('--start should look like 2026-09-29.');

// Safety first: the test project only, never the real one; the passwords file is gitignored
const { url, values } = testProject(['TEST_SUPABASE_PUBLISHABLE_KEY']);
requireAccountsIgnored();
if (!existsSync(ACCOUNTS)) stop('scripts/sim/bot-accounts.local.json not found. Run node scripts/sim/create-bots.mjs first.');
const accounts = JSON.parse(readFileSync(ACCOUNTS, 'utf8'));
const known = new Set((Array.isArray(accounts) ? accounts : (accounts.bots ?? [])).map((b) => b.persona));

// Each bot's built course and its time zone
const BUILT = join(ROOT, 'scripts', 'sim', 'courses', 'built');
const COURSES = join(ROOT, 'scripts', 'sim', 'courses');
const TZ_OF = { ET: 'America/New_York', PT: 'America/Los_Angeles', CT: 'America/Chicago', KST: 'Asia/Seoul' };
function botSetup(bot) {
  if (!known.has(bot)) stop(`No bot called ${bot} in bot-accounts.local.json.`);
  const coursePath = join(BUILT, `${bot}.json`);
  if (!existsSync(coursePath)) stop(`${bot} has no built course (scripts/sim/courses/built/${bot}.json).`);
  const built = JSON.parse(readFileSync(coursePath, 'utf8'));
  const src = readdirSync(COURSES).find((f) => f === built.source_file);
  const plan = src ? JSON.parse(readFileSync(join(COURSES, src), 'utf8')) : {};
  const tz = plan.time_zone ?? TZ_OF[(built.term?.class_time ?? '').match(/\b(ET|PT|CT|KST)\b/)?.[1]] ?? 'America/New_York';
  const day = start ?? built.term?.real_dates?.start;
  if (!day) stop(`${bot}'s course has no start date; give one with --start YYYY-MM-DD.`);
  return { coursePath, tz, startAt: `${day}T19:00` };
}
const setups = Object.fromEntries(bots.map((b) => [b, botSetup(b)]));

// One bundle for this run
const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = join(ROOT, 'scripts', 'sim', 'runs', runId);
mkdirSync(runDir, { recursive: true });
const bundle = join(runDir, 'bot-bundle.mjs');
await bundleBot(bundle);
console.log(`Run ${runId}: ${bots.join(', ')}, ${days} day(s). Files in scripts/sim/runs/${runId}/`);

function runBot(bot) {
  const s = setups[bot];
  const dbDir = join(runDir, bot);
  mkdirSync(dbDir, { recursive: true });
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--enable-source-maps', bundle], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SIM_BOT: bot,
        SIM_DAYS: String(days),
        SIM_START: s.startAt,
        SIM_TZ: s.tz,
        SIM_COURSE: s.coursePath,
        SIM_DB_DIR: dbDir,
        SIM_ACCOUNTS: ACCOUNTS,
        SIM_SUPABASE_URL: url,
        SIM_SUPABASE_KEY: values.TEST_SUPABASE_PUBLISHABLE_KEY, // publishable only; the child never prints it
        SIM_KEEP_REMOTE: argv.includes('--keep-remote') ? '1' : '0',
        NODE_NO_WARNINGS: '1',
      },
    });
    child.on('exit', (code) => done({ bot, code }));
  });
}

const results = [];
for (const bot of bots) results.push(await runBot(bot)); // one at a time, so their output doesn't mix
const failed = results.filter((r) => r.code !== 0);
console.log(failed.length ? `\n✗ Failed: ${failed.map((r) => r.bot).join(', ')}` : `\n✓ All ${results.length} bot run(s) finished.`);
process.exit(failed.length ? 1 : 0);
