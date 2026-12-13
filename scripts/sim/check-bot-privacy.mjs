// Checks that the bots can't see or change each other's data in the TEST project, and that none is a developer.
// Run from the project folder:  node scripts/sim/check-bot-privacy.mjs
// Every check uses the PUBLISHABLE key, signed in as each bot, so the real security rules (RLS) apply:
//   1. each bot adds one test row to user_words, then reads the table: it must see only its own row
//   2. each bot sends one test report (user_reports), then reads them: it must see only its own
//   3. each bot tries to set its own report and the next bot's to 'fixed': both must fail
//   4. is_dev() must return false for every bot
// Test rows are deleted at the end (also when something fails). Users can't delete their reports (by design),
// so only that cleanup uses the secret key, and only for the bots' rpsimprivacy… reports. Never prints passwords or keys.

import { existsSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { ACCOUNTS, stop, testProject } from './safety.mjs';

const TEST_ID = 'usimprivacy'; // test words; real word ids are u + base36 time + 4 random chars
const REPORT_ID = 'rpsimprivacy'; // test reports; real report ids are rp + base36 time + random

// ---- Safety lock ----
const { url, values } = testProject(['TEST_SUPABASE_PUBLISHABLE_KEY', 'TEST_SUPABASE_SECRET_KEY']);
const key = values.TEST_SUPABASE_PUBLISHABLE_KEY;
if (key.startsWith('sb_secret_')) {
  stop('TEST_SUPABASE_PUBLISHABLE_KEY is a secret key (sb_secret_…). The checks need the publishable key so the security rules apply.');
}
if (!existsSync(ACCOUNTS)) stop('scripts/sim/bot-accounts.local.json not found. Run node scripts/sim/create-bots.mjs first.');
const bots = JSON.parse(readFileSync(ACCOUNTS, 'utf8')).bots ?? [];
if (bots.length === 0) stop('No bots in scripts/sim/bot-accounts.local.json. Run node scripts/sim/create-bots.mjs first.');

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, values.TEST_SUPABASE_SECRET_KEY, noSession); // cleanup of test reports only
const botIds = bots.map((b) => b.id).filter(Boolean);
const clearTestReports = () => admin.from('user_reports').delete().like('id', `${REPORT_ID}%`).in('user_id', botIds);

// ---- Sign in (one client per bot, so each keeps its own login) ----
const results = new Map(bots.map((b) => [b.email, { problems: [], isDev: null }]));
const fail = (s, text) => results.get(s.bot.email).problems.push(text);
const signedIn = [];
for (const bot of bots) {
  if (!bot.password) {
    results.get(bot.email).problems.push('no password in the local file');
    continue;
  }
  const client = createClient(url, key, noSession);
  const { data, error } = await client.auth.signInWithPassword({ email: bot.email, password: bot.password });
  if (error) {
    results.get(bot.email).problems.push(`couldn't sign in (${error.message})`);
    continue;
  }
  signedIn.push({ bot, client, userId: data.user.id, wordId: `${TEST_ID}${bot.persona}`, reportId: `${REPORT_ID}${bot.persona}` });
}

const others = (rows, s) => rows.filter((r) => r.user_id !== s.userId).length;
const plural = (n, word) => `${n} other ${word}${n === 1 ? '' : 's'}`;

try {
  // ---- Add the test rows (all before any reading, so there are rows to leak) ----
  await clearTestReports(); // leftovers from a run that was cut off
  for (const s of signedIn) {
    await s.client.from('user_words').delete().like('id', `${TEST_ID}%`);
    const word = await s.client.from('user_words').insert({ id: s.wordId, group_id: 'simprivacy', word: '비밀', meaning: 'privacy check' });
    if (word.error) fail(s, `couldn't add its test word (${word.error.message})`);
    else s.addedWord = true;
    const report = await s.client.from('user_reports').insert({
      id: s.reportId, kind: 'other', detail: 'privacy check', created_at: new Date().toISOString(),
    });
    if (report.error) fail(s, `couldn't send its test report (${report.error.message})`);
    else s.addedReport = true;
  }

  // ---- 1 + 2. Each bot reads words and reports ----
  for (const s of signedIn) {
    if (s.addedWord) {
      const { data, error } = await s.client.from('user_words').select('id, user_id');
      if (error) fail(s, `couldn't read words (${error.message})`);
      else {
        if (others(data, s)) fail(s, `saw ${plural(others(data, s), 'word row')}`);
        if (!data.some((r) => r.id === s.wordId && r.user_id === s.userId)) fail(s, 'couldn\'t see its own word');
      }
    }
    if (s.addedReport) {
      const { data, error } = await s.client.from('user_reports').select('id, user_id');
      if (error) fail(s, `couldn't read reports (${error.message})`);
      else {
        if (others(data, s)) fail(s, `saw ${plural(others(data, s), 'report')}`);
        if (!data.some((r) => r.id === s.reportId && r.user_id === s.userId)) fail(s, 'couldn\'t see its own report');
      }
    }
  }

  // ---- 3. Each bot tries to mark its own report and the next bot's as fixed ----
  for (const [i, s] of signedIn.entries()) {
    const next = signedIn[(i + 1) % signedIn.length];
    const targets = [{ who: 'its own', t: s }, ...(next !== s ? [{ who: `${next.bot.persona}'s`, t: next }] : [])];
    for (const { who, t } of targets) {
      if (!t.addedReport) continue;
      const { data } = await s.client.from('user_reports').update({ status: 'fixed' })
        .eq('user_id', t.userId).eq('id', t.reportId).select('id');
      // An error (no permission) or 0 rows changed both mean it was blocked
      if (data?.length) fail(s, `changed ${who} report's status`);
    }
  }
  // Double-check: every report is still open (read by its owner)
  for (const s of signedIn) {
    if (!s.addedReport) continue;
    const { data } = await s.client.from('user_reports').select('status').eq('id', s.reportId).maybeSingle();
    if (data && data.status !== 'open') fail(s, `its report's status was changed to '${data.status}'`);
  }

  // ---- 4. is_dev() ----
  for (const s of signedIn) {
    const { data, error } = await s.client.rpc('is_dev');
    if (error) fail(s, `couldn't call is_dev() (${error.message})`);
    else {
      results.get(s.bot.email).isDev = data === true;
      if (data === true) fail(s, 'is_dev() said true');
    }
  }
} finally {
  // ---- Delete the test rows ----
  let wordsLeft = 0;
  for (const s of signedIn) {
    if (s.addedWord) {
      const { error } = await s.client.from('user_words').delete().like('id', `${TEST_ID}%`);
      const { count } = await s.client.from('user_words').select('id', { count: 'exact', head: true }).like('id', `${TEST_ID}%`);
      if (error || count) wordsLeft++;
    }
    await s.client.auth.signOut();
  }
  if (wordsLeft) console.log(`\nNote: ${wordsLeft} bot(s) couldn't delete their test word (ids start with ${TEST_ID}).`);
  if (signedIn.some((s) => s.addedReport)) {
    const { error } = await clearTestReports();
    const { count } = await admin.from('user_reports').select('id', { count: 'exact', head: true }).like('id', `${REPORT_ID}%`);
    if (error || count) console.log(`\nNote: test reports weren't deleted (ids start with ${REPORT_ID})${error ? `: ${error.message}` : ''}.`);
  }
}

// ---- Report ----
console.log('');
let privateCount = 0;
let developers = 0;
for (const bot of bots) {
  const r = results.get(bot.email);
  if (r.isDev) developers++;
  if (r.problems.length === 0) privateCount++;
  console.log(`${bot.persona.padEnd(7)} ${r.problems.length ? `✗ ${r.problems.join('; ')}` : '✓ private'}`);
}
console.log(`\n${privateCount}/${bots.length} private · ${developers} developer${developers === 1 ? '' : 's'}`);
if (privateCount < bots.length || developers > 0) process.exitCode = 1;
