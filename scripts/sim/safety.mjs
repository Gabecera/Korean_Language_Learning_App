// Safety lock shared by the bot scripts: they only ever talk to the TEST Supabase project.
// Stops with a clear message if .env.test.local is missing a value, holds ANTHROPIC_API_KEY,
// or points at the app's real project (EXPO_PUBLIC_SUPABASE_URL in .env.local).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ACCOUNTS = join(ROOT, 'scripts', 'sim', 'bot-accounts.local.json');

export function stop(message, after = 'Nothing was changed.') {
  console.error(`\nSTOPPED: ${message}\n${after}`);
  process.exit(1);
}

// Plain KEY=value lines; quotes around the value are removed
function readEnv(path) {
  const text = readFileSync(path, 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return { env, text };
}

// Just https://<project>.supabase.co: a copied /rest/v1/ breaks the auth calls
function projectUrl(value, name) {
  try {
    return new URL(value.trim()).origin.toLowerCase();
  } catch {
    stop(`${name} isn't a web address. It should look like https://<project>.supabase.co`);
  }
}

// keys: the .env.test.local names this script needs besides TEST_SUPABASE_URL.
// Returns { url, values } where values[name] is each key.
export function testProject(keys) {
  const testPath = [join(ROOT, '.env.test.local'), join(ROOT, 'supabase', 'sql', '.env.test.local')].find(existsSync);
  if (!testPath) stop('.env.test.local not found (looked in the project folder and supabase/sql/).');
  const test = readEnv(testPath);
  console.log(`Using ${testPath.slice(ROOT.length + 1)}`);

  if (test.text.includes('ANTHROPIC_API_KEY')) {
    stop('.env.test.local contains ANTHROPIC_API_KEY. The Anthropic key lives only in Supabase secrets; remove it from this file.');
  }
  for (const name of ['TEST_SUPABASE_URL', ...keys]) {
    if (!test.env[name]) stop(`${name} is missing or empty in .env.test.local.`);
  }
  const url = projectUrl(test.env.TEST_SUPABASE_URL, 'TEST_SUPABASE_URL');

  const realPath = join(ROOT, '.env.local');
  if (!existsSync(realPath)) stop('.env.local not found, so the script can\'t check that the test project isn\'t the real one.');
  const realUrl = readEnv(realPath).env.EXPO_PUBLIC_SUPABASE_URL;
  if (!realUrl) stop('EXPO_PUBLIC_SUPABASE_URL is missing or empty in .env.local, so the script can\'t compare the projects.');
  if (projectUrl(realUrl, 'EXPO_PUBLIC_SUPABASE_URL') === url) {
    stop('TEST_SUPABASE_URL is the same as the app\'s real project (EXPO_PUBLIC_SUPABASE_URL in .env.local). Bots only go in the test project.');
  }

  const values = Object.fromEntries(keys.map((k) => [k, test.env[k]]));
  return { url, values };
}

// The passwords file must be gitignored before anything is written to it
export function requireAccountsIgnored() {
  try {
    execFileSync('git', ['check-ignore', '-q', ACCOUNTS], { cwd: ROOT, stdio: 'ignore' });
  } catch {
    stop('scripts/sim/bot-accounts.local.json is not in .gitignore. Add it first.');
  }
}
