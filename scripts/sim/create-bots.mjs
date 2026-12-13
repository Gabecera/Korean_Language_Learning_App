// Creates the 6 bot tester accounts in the TEST Supabase project (never the real one).
// Run from the project folder:  node scripts/sim/create-bots.mjs
// Reads TEST_SUPABASE_URL + TEST_SUPABASE_SECRET_KEY from .env.test.local (project root, else supabase/sql/).
// Saves emails, ids and passwords to scripts/sim/bot-accounts.local.json (gitignored). Safe to run twice:
// emails that already exist are skipped. Never prints passwords or keys.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { ACCOUNTS as OUT, requireAccountsIgnored, stop as stopWith, testProject } from './safety.mjs';

const BOTS = [
  { email: 'bot.ava@example.com', persona: 'ava', course: 'Sogang KLEC KGP200 level 3' },
  { email: 'bot.marcus@example.com', persona: 'marcus', course: 'Rutgers 01:574:101 Elementary Korean' },
  { email: 'bot.priya@example.com', persona: 'priya', course: 'Middlebury 8-week immersion, level 1' },
  { email: 'bot.tom@example.com', persona: 'tom', course: 'Yonsei First Step Korean (Coursera)' },
  { email: 'bot.rosa@example.com', persona: 'rosa', course: 'King Sejong 1A, KCCNY online' },
  { email: 'bot.danny@example.com', persona: 'danny', course: 'KIIP', outlier: true },
];

const stop = (message) => stopWith(message, 'Nothing was created.');

// ---- Safety lock ----
const { url, values } = testProject(['TEST_SUPABASE_SECRET_KEY']);
const secret = values.TEST_SUPABASE_SECRET_KEY;
requireAccountsIgnored();

// ---- Create the bots ----
const supabase = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

async function existingUsers() {
  const byEmail = new Map();
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) stop(`Couldn't list users in the test project: ${error.message}`);
    for (const u of data.users) if (u.email) byEmail.set(u.email.toLowerCase(), u);
    if (data.users.length < 1000) return byEmail;
  }
}

// 24 characters from a-z A-Z 0-9 - _
const newPassword = () => randomBytes(24).toString('base64url').slice(0, 24);

const saved = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { bots: [] };
const savedByEmail = new Map(saved.bots.map((b) => [b.email, b]));
const existing = await existingUsers();
const results = [];
let created = 0;

for (const bot of BOTS) {
  const metadata = { bot: true, persona: bot.persona, course: bot.course, ...(bot.outlier ? { outlier: true } : {}) };
  const found = existing.get(bot.email);
  if (found) {
    const old = savedByEmail.get(bot.email);
    results.push({ ...old, email: bot.email, id: found.id, persona: bot.persona, password: old?.password ?? null });
    console.log(`- ${bot.email}: already exists, skipped${old?.password ? '' : ' (password not in the local file)'}`);
    continue;
  }
  const password = newPassword();
  // app_metadata is never set: bots must never get the developer flag
  const { data, error } = await supabase.auth.admin.createUser({
    email: bot.email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (error) {
    console.error(`- ${bot.email}: couldn't create (${error.message})`);
    continue;
  }
  results.push({ email: bot.email, id: data.user.id, persona: bot.persona, password });
  created++;
  console.log(`- ${bot.email}: created`);
}

writeFileSync(OUT, JSON.stringify({ project: url, bots: results }, null, 2) + '\n', { mode: 0o600 });
chmodSync(OUT, 0o600);
console.log(`\n${created} created, ${results.length - created} already there. Saved to scripts/sim/bot-accounts.local.json`);
if (results.length < BOTS.length) {
  console.log(`${BOTS.length - results.length} failed; run again to retry.`);
  process.exitCode = 1;
}
