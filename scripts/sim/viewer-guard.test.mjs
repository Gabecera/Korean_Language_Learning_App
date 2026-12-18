// Developer tools → Open bot's phone (src/lib/viewer) must never reach Supabase or an Edge Function.
// Run: node --test scripts/sim/viewer-guard.test.mjs
//
// 1. The network guard (src/lib/viewer/guard.ts) refuses everything but the phone server and the dev server.
// 2. The app's real network modules (supabase, sync, dictionary, AI, reports, account, restore, dev check,
//    hanja) are bundled with a pretend bot phone open and a fake Supabase URL + key present: the Supabase
//    client is null and calling them makes no request at all. The same bundle without the bot phone does
//    get a client, so it's the viewer that turns it off.
// 3. No file in src/ reaches Supabase any other way (its own client, the URL, /functions/v1, a raw fetch).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './safety.mjs';
import { makeSimPlugin } from './harness/build.mjs';

const LIB = join(ROOT, 'src', 'lib');
const FAKE_URL = 'https://abcdefghijklmnop.supabase.co';
// Inside the repo (runs/ is gitignored), so the bundle finds better-sqlite3 in node_modules
mkdirSync(join(ROOT, 'scripts', 'sim', 'runs'), { recursive: true });
const tmp = mkdtempSync(join(ROOT, 'scripts', 'sim', 'runs', '.viewer-guard-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

// The setup module runs before any app code in the bundle: localStorage, the request spy, the bot phone
const setup = (viewer) => `
  class MemoryStorage { #m = new Map(); get length() { return this.#m.size; } key(i) { return [...this.#m.keys()][i] ?? null; }
    getItem(k) { return this.#m.get(String(k)) ?? null; } setItem(k, v) { this.#m.set(String(k), String(v)); }
    removeItem(k) { this.#m.delete(String(k)); } clear() { this.#m.clear(); } }
  globalThis.localStorage = new MemoryStorage();
  process.env.EXPO_PUBLIC_SUPABASE_URL = '${FAKE_URL}';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY = 'test-site-key';
  globalThis.__requests = [];
  globalThis.fetch = (input) => { globalThis.__requests.push(String(input?.url ?? input)); return Promise.reject(new Error('offline (test)')); };
  globalThis.XMLHttpRequest = class { open(_m, url) { globalThis.__requests.push(String(url)); } send() {} setRequestHeader() {} };
  globalThis.WebSocket = class { constructor(url) { globalThis.__requests.push(String(url)); } };
  delete globalThis.__botViewer; // both bundles run in this one process
  ${viewer ? `globalThis.__botViewer = { bot: 'rosa', name: 'Rosa', date: '2026-11-15', tz: 'America/New_York', wallClock: '2026-11-15T21:00', run: 'test', id: 'rosa-2026-11-15', file: 'bot.db', dir: '/unused' };` : ''}
`;

const ENTRY = `
  import 'viewer-test:setup';
  import { installNetworkGuard } from '${LIB}/viewer/guard';
  import { supabase } from '${LIB}/supabase';
  import { pushQueue, startSync, downloadVoices, fetchAudioFor } from '${LIB}/sync';
  import { searchWord, sentencesWith } from '${LIB}/krdict';
  import { explainWord } from '${LIB}/explain-word';
  import { prepareHook } from '${LIB}/word-hook';
  import { sendReportsSoon, refreshReports, allReports } from '${LIB}/reports';
  import { getAccount, sendCode, confirmCode } from '${LIB}/account';
  import { sendRestoreCode, confirmRestoreCode, recoverInterruptedRestore, applyRestore, undoRestore } from '${LIB}/restore';
  import { getCaptchaToken, testCaptcha } from '${LIB}/captcha';
  import { checkDevAccount } from '${LIB}/dev';
  import { prefetchHanja } from '${LIB}/hanja';
  export const client = () => supabase;
  export async function exercise() {
    const blocked = [];
    if (globalThis.__botViewer) installNetworkGuard(globalThis, ['127.0.0.1:8099'], (u) => blocked.push(u));
    const tries = [
      () => startSync(), () => pushQueue(), () => downloadVoices(['w1']), () => fetchAudioFor(['w1']),
      () => searchWord('사과'), () => sentencesWith('사과'), () => explainWord('사과하다', '중급'),
      () => prepareHook({ id: 'w1', word: '사과', meaning: 'apple', sentenceKo: '', sentenceEn: '' }),
      () => sendReportsSoon(), () => refreshReports(), () => allReports('all'),
      () => getAccount(), () => sendCode('a@example.com'), () => confirmCode('a@example.com', '123456'),
      () => sendRestoreCode('a@example.com'), () => confirmRestoreCode('a@example.com', '123456'),
      () => recoverInterruptedRestore(), () => applyRestore(), () => undoRestore(),
      () => getCaptchaToken(), () => testCaptcha(), () => checkDevAccount(), () => prefetchHanja(),
    ];
    for (const t of tries) { try { await t(); } catch {} }
    await new Promise((r) => setTimeout(r, 300)); // anything started in the background
    return { requests: [...globalThis.__requests], blocked };
  }
`;

async function bundle(name, viewer) {
  const dbDir = mkdtempSync(join(tmp, `${name}-db-`));
  const outfile = join(tmp, `${name}.mjs`);
  await build({
    stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'ts' },
    outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22',
    external: ['better-sqlite3'],
    define: { __DEV__: 'true', 'process.env.EXPO_OS': '"ios"' },
    banner: { js: "import { createRequire as __c } from 'node:module'; const require = __c(import.meta.url);" },
    plugins: [
      { name: 'viewer-test', setup(b) {
        b.onResolve({ filter: /^viewer-test:setup$/ }, () => ({ path: 'setup', namespace: 'viewer-test' }));
        b.onLoad({ filter: /.*/, namespace: 'viewer-test' }, () => ({ contents: setup(viewer), loader: 'js' }));
      } },
      makeSimPlugin({ fakes: false }),
    ],
    logLevel: 'error',
  });
  process.env.SIM_DB_DIR = dbDir; // the expo-sqlite shim opens the database here
  return import(pathToFileURL(outfile).href);
}

test('the guard lets only the phone server and the dev server through', async () => {
  const { viewerAllows } = await import(pathToFileURL(await (async () => {
    const out = join(tmp, 'guard.mjs');
    await build({ entryPoints: [join(LIB, 'viewer', 'guard.ts')], outfile: out, format: 'esm', platform: 'node', logLevel: 'error' });
    return out;
  })()).href);
  const allowed = ['127.0.0.1:8099', '192.168.1.20:8081'];
  for (const url of [
    `${FAKE_URL}/rest/v1/user_words?select=*`, `${FAKE_URL}/functions/v1/krdict`, `${FAKE_URL}/auth/v1/token`,
    `${FAKE_URL}/storage/v1/object/sign/word-audio/x.mp3`, 'wss://abcdefghijklmnop.supabase.co/realtime/v1/websocket',
    'https://texttospeech.googleapis.com/v1/text:synthesize', 'https://krdict.korean.go.kr/api/search',
    'http://127.0.0.1:8098/phones', 'http://localhost:8099/phones', 'not a url', 'file:///etc/hosts',
  ]) assert.equal(viewerAllows(url, allowed), false, `should block ${url}`);
  for (const url of ['http://127.0.0.1:8099/phones', 'http://127.0.0.1:8099/phones/run/rosa-2026-11-15.db', 'ws://192.168.1.20:8081/hot', 'http://192.168.1.20:8081/symbolicate']) {
    assert.equal(viewerAllows(url, allowed), true, `should allow ${url}`);
  }
});

test('with a bot phone open, Supabase is off and nothing is sent', async () => {
  const app = await bundle('viewer', true);
  assert.equal(app.client(), null, 'the Supabase client must be null while viewing');
  const { requests, blocked } = await app.exercise();
  assert.deepEqual(requests, [], `requests were made: ${requests.join(', ')}`);
  assert.deepEqual(blocked, [], `requests reached the guard: ${blocked.join(', ')}`);
});

test('without a bot phone the same bundle does make a Supabase client (so the viewer is what turns it off)', async () => {
  const app = await bundle('normal', false);
  assert.notEqual(app.client(), null);
});

test('nothing in src/ reaches Supabase except through lib/supabase.ts', () => {
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f)) files.push(p);
    }
  };
  walk(join(ROOT, 'src'));
  const rules = [
    [/\bcreateClient\s*\(/, 'its own Supabase client'],
    [/EXPO_PUBLIC_SUPABASE_URL/, 'the Supabase URL'],
    [/functions\/v1/, 'an Edge Function URL'],
    [/supabase\.co/, 'a Supabase address'],
    [/from ['"]expo\/fetch['"]/, 'expo/fetch directly'],
    [/(?<![\w.])fetch\s*\(/, 'a raw fetch()'],
  ];
  // captcha.ts: Developer tools → Test CAPTCHA makes a throwaway client; testCaptcha() is called in the test above
  const ok = new Set(['src/lib/supabase.ts', 'src/lib/viewer/index.ts', 'src/lib/viewer/guard.ts', 'src/lib/captcha.ts']);
  const problems = [];
  for (const f of files) {
    const rel = relative(ROOT, f);
    if (ok.has(rel)) continue;
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      for (const [re, what] of rules) if (re.test(code)) problems.push(`${rel}:${i + 1} uses ${what}`);
    });
  }
  assert.deepEqual(problems, []);
  // lib/viewer/index.ts may fetch, but only from the phone server
  const viewer = readFileSync(join(LIB, 'viewer', 'index.ts'), 'utf8');
  for (const m of viewer.matchAll(/(?<![\w.])fetch\s*\(([^)]*)\)/g)) assert.match(m[1], /PHONE_SERVER|phoneServer\(\)/);
});
