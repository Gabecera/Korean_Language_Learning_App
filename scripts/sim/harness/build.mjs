// Bundles one bot run (harness/bot.mjs + the app's real src/lib) for Node with esbuild.
// Phone packages become small shims, network modules become fakes (see the table in REDIRECT below);
// every other src/lib file is imported as it is. Nothing in src/ is changed.
import { build } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HARNESS = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HARNESS, '..', '..', '..');
const LIB = join(ROOT, 'src', 'lib');
const shim = (f) => join(HARNESS, 'shims', f);
const fake = (f) => join(HARNESS, 'fakes', f);

// Packages the app gets from the phone
const PACKAGES = {
  'expo-sqlite': shim('expo-sqlite.mjs'),
  'expo-sqlite/localStorage/install': shim('localstorage.mjs'),
  'react-native': shim('react-native.mjs'),
  'expo-router': shim('expo-router.mjs'),
  'expo-file-system': shim('expo-file-system.mjs'), // throws unless the restore check turns it on
  'expo-asset': shim('unavailable.mjs'),
  'expo-audio': shim('unavailable.mjs'),
};

// src/lib files replaced by fakes (no network). A fake reaches the real file as 'sim-real:<name>'.
const FAKES = ['supabase', 'captcha', 'explain-word', 'krdict', 'server-audio', 'clip-audio', 'writing-ai'];
const FAKE_FILES = new Map(FAKES.map((n) => [join(LIB, `${n}.ts`), fake(`${n}.mjs`)]));

function resolveTs(dir, spec) {
  const base = resolve(dir, spec);
  for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) if (existsSync(p) && !p.endsWith('/')) return p;
  return null;
}

// fakes: false = the real network modules (scripts/sim/viewer-guard.test.mjs checks they stay quiet)
export const makeSimPlugin = ({ fakes = true } = {}) => ({
  name: 'sim-redirect',
  setup(b) {
    let mp3Count = 0;
    b.onResolve({ filter: /.*/ }, (args) => {
      if (PACKAGES[args.path]) return { path: PACKAGES[args.path] };
      if (args.path.startsWith('sim-real:')) return { path: join(LIB, `${args.path.slice(9)}.ts`) };
      if (/\.mp3$/.test(args.path)) return { path: args.path, namespace: 'sim-mp3' };
      if (args.path.startsWith('.')) {
        const p = resolveTs(args.resolveDir, args.path);
        if (fakes && p && FAKE_FILES.has(p)) return { path: FAKE_FILES.get(p) };
      }
      return undefined;
    });
    // A recording require()d by the audio manifest: a number, like the phone's asset ids
    b.onLoad({ filter: /.*/, namespace: 'sim-mp3' }, () => ({ contents: `module.exports = ${++mp3Count};`, loader: 'js' }));
    // supabase-js keeps the real clock (its login-expiry checks), not the harness's fake one
    if (fakes) b.onLoad({ filter: /node_modules[\\/]@supabase[\\/].*\.(m?js|cjs)$/ }, (args) => {
      const text = readFileSync(args.path, 'utf8');
      if (!/\b(Date|setTimeout|setInterval|clearTimeout|clearInterval)\b/.test(text)) return undefined;
      return {
        contents: `var { Date, setTimeout, clearTimeout, setInterval, clearInterval } = globalThis.__simRealClock;\n${text}`,
        loader: 'js',
      };
    });
  },
});

export async function bundleBot(outfile) {
  await build({
    entryPoints: [join(HARNESS, 'bot.mjs')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['better-sqlite3', '@sinonjs/fake-timers'],
    define: { __DEV__: 'false', 'process.env.EXPO_OS': '"ios"' },
    // CommonJS packages inside an ES module bundle need a require()
    banner: { js: "import { createRequire as __simCreateRequire } from 'node:module'; const require = __simCreateRequire(import.meta.url);" },
    plugins: [makeSimPlugin()],
    logLevel: 'warning',
    sourcemap: 'inline',
  });
}
