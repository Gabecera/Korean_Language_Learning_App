// One bot's run, in its own process (started by scripts/sim/sim.mjs, bundled by harness/build.mjs).
// guards.mjs is imported first: localStorage, the fetch guard and the fake clock exist before app code loads.
import { advance, advanceTo, realSleep } from './guards.mjs';
import { readFileSync } from 'node:fs';
import { supabase, signInBot } from './fakes/supabase.mjs';
import * as screen from './screens.mjs';
import { db } from '../../../src/lib/db';

const BOT = process.env.SIM_BOT;
const DAYS = Number(process.env.SIM_DAYS || 1);
const KEEP_REMOTE = process.env.SIM_KEEP_REMOTE === '1';
const course = JSON.parse(readFileSync(process.env.SIM_COURSE, 'utf8'));

// The backup tables sync.ts writes (children before parents, for deleting)
const REMOTE_TABLES = [
  'user_review_log', 'user_cards', 'user_homework_done', 'user_homework_sessions', 'user_app_settings',
  'user_tricky_words', 'user_mastery_checks', 'user_mastery_clips', 'user_writing', 'user_course_events',
  'user_exams', 'user_course_settings', 'word_edits', 'user_words', 'user_homework_sets', 'user_units', 'user_groups',
];

const log = (s) => console.log(`[${BOT}] ${s}`);
const localTime = () => new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

async function resetRemote(userId) {
  for (const t of REMOTE_TABLES) {
    const { error } = await supabase.from(t).delete().eq('user_id', userId);
    if (error) throw new Error(`Couldn't clear ${t} in the test project: ${error.message}`);
  }
}

async function remoteCounts() {
  const out = {};
  for (const t of [...REMOTE_TABLES].reverse()) {
    const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
    out[t] = error ? `error: ${error.message}` : count;
  }
  return out;
}

// Pushes until the outbox is empty (a push may already be running from a timer)
async function drainSync() {
  for (let i = 0; i < 60; i++) {
    await screen.pushQueue();
    if (screen.backupState().waiting === 0) return 0;
    await realSleep(1000);
  }
  return screen.backupState().waiting;
}

// Day 1: make the course and add unit 1's words the way the Add screen does
async function setUp() {
  const groupId = screen.newGroup(course.course?.program ?? BOT, course.level_band ?? '초급');
  const unit = course.units[0];
  const unitId = screen.newUnit(groupId, unit.key);
  const byId = new Map(course.words.map((w) => [w.id, w]));
  let added = 0;
  for (const id of unit.word_ids) {
    const r = await screen.addOneWord(groupId, unitId, byId.get(id));
    if (r.skipped) log(`skipped: ${r.skipped}`);
    else added++;
    await advance(20_000); // about 20 s a word on the Add screen
  }
  return { groupId, unitId, added, unitKey: unit.key };
}

// Tonight: Home → main button → review screen, until Home says done
async function tonight() {
  const answers = [];
  const steps = [];
  for (let i = 0; i < 20; i++) {
    const t = screen.homeFocus();
    const next = t.next;
    if (next.kind === 'done') {
      steps.push('done');
      return { answers, steps };
    }
    const params = screen.go(next);
    if (!params) {
      steps.push(`${next.kind} (skipped)`);
      continue;
    }
    const got = await screen.review(params, () => 'okay'); // every card "Good" (= Okay)
    steps.push(`${next.kind}: ${got.length} answers`);
    if (!got.length && steps.at(-2) === steps.at(-1)) throw new Error(`Home keeps offering "${next.kind}" with nothing to study`);
    answers.push(...got);
    await advance(60_000); // back to Home
  }
  throw new Error(`Still not done after 20 steps: ${steps.join(' → ')}`);
}

async function main() {
  const userId = await signInBot();
  log(`signed in to the test project (${BOT}), local time ${localTime()} (${process.env.TZ})`);
  if (!KEEP_REMOTE) {
    await resetRemote(userId);
    log('cleared this bot\'s rows in the test project (fresh start)');
  }
  screen.launch();

  const totals = [];
  let set;
  for (let day = 1; day <= DAYS; day++) {
    if (day > 1) {
      const evening = new Date();
      evening.setDate(evening.getDate() + 1);
      evening.setHours(19, 0, 0, 0);
      await advanceTo(evening.getTime());
    }
    log(`day ${day}: ${localTime()}`);
    if (day === 1) {
      set = await setUp();
      log(`added ${set.added} words to unit ${set.unitKey}`);
    }
    const { answers, steps } = await tonight();
    log(`Home → ${steps.join(' → ')}`);
    totals.push(...answers);
  }

  const left = await drainSync();

  // Report
  const byMode = {};
  for (const a of totals) {
    byMode[a.mode] ??= { answers: 0, words: new Set() };
    byMode[a.mode].answers++;
    byMode[a.mode].words.add(a.id);
  }
  console.log(`\n=== ${BOT}: ${DAYS} day(s) ===`);
  console.log(`Cards studied: ${totals.length} answers, ${new Set(totals.map((a) => a.id)).size} different words`);
  for (const [m, v] of Object.entries(byMode)) console.log(`  ${m}: ${v.answers} answers, ${v.words.size} words`);
  const local = db.getFirstSync('SELECT COUNT(*) AS n FROM review_log');
  console.log(`Local review_log rows: ${local.n}`);
  console.log(`Sync queue left: ${left}${left === 0 ? ' ✓' : '  ✗ (should be 0)'}`);
  console.log(`${BOT}'s rows in the test project:`);
  const counts = await remoteCounts();
  for (const [t, n] of Object.entries(counts)) console.log(`  ${t.padEnd(24)} ${n}`);
  process.exit(left === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`\n[${BOT}] FAILED: ${e instanceof Error ? e.stack : e}`);
  process.exit(1);
});
