// Runs before any other app code (index.ts imports it first). In a development build only: if Developer
// tools → Open bot's phone left a marker, this launch shows that bot's phone instead of yours:
// 1. the network guard (only the Mac's phone server and the Expo dev server),
// 2. a pretend clock set to the evening the phone was saved,
// 3. the bot's localStorage, in memory (yours is kept aside, untouched),
// 4. globalThis.__botViewer, which makes db.ts open the bot's throwaway copy and supabase.ts stay null.
// Close (lib/viewer/index.ts) removes the marker and reloads: your own phone again.
import 'expo'; // Expo installs its own fetch when it loads; the guard has to wrap that one
import 'expo-sqlite/localStorage/install';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { installNetworkGuard } from './guard';
import { MARKER, PHONE_PORT, type BotPhone } from './state';

type Marker = BotPhone & { file: string; store: Record<string, string> };

export const viewerDir = () => Paths.cache.uri.replace(/\/*$/, '/') + 'bot-viewer';
export const plainPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

// Your own localStorage, kept for Close (it removes the marker there). Null on a normal launch.
let realStorage: Storage | null = null;
export const ownStorage = (): Storage => realStorage ?? globalThis.localStorage;

class MemoryStorage {
  #m: Map<string, string>;
  constructor(init: Record<string, string>) {
    this.#m = new Map(Object.entries(init));
  }
  get length() {
    return this.#m.size;
  }
  key(i: number) {
    return [...this.#m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.#m.get(String(k)) ?? null;
  }
  setItem(k: string, v: string) {
    this.#m.set(String(k), String(v));
  }
  removeItem(k: string) {
    this.#m.delete(String(k));
  }
  clear() {
    this.#m.clear();
  }
}

// The Mac's address as the app sees it (from the Expo dev server's address), else 127.0.0.1
const macHost = (): string => Constants.expoConfig?.hostUri?.split('/')[0]?.replace(/:\d+$/, '') || '127.0.0.1';
// The phone server (scripts/sim/phone-server.mjs) on the Mac
export const phoneServer = (): string => `http://${macHost()}:${PHONE_PORT}`;

// The Expo dev server's host, so reloads and red error screens still work
function devServerHosts(): string[] {
  const host = Constants.expoConfig?.hostUri?.split('/')[0];
  return [host, 'localhost:8081', '127.0.0.1:8081'].filter((h): h is string => !!h && h.includes(':'));
}

function installPretendClock(wallClock: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wallClock);
  if (!m) return;
  const RealDate = Date;
  const target = new RealDate(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
  const offset = target - RealDate.now();
  // A plain function, not a class, so Date() without `new` still works. It returns real Date objects
  // (same prototype), so instanceof Date and every method behave as usual.
  const now = () => RealDate.now() + offset;
  function PretendDate(this: unknown, ...args: unknown[]) {
    if (!new.target) return new RealDate(now()).toString();
    return args.length === 0 ? new RealDate(now()) : new (RealDate as unknown as new (...a: unknown[]) => Date)(...args);
  }
  PretendDate.prototype = RealDate.prototype;
  PretendDate.now = now;
  PretendDate.parse = RealDate.parse;
  PretendDate.UTC = RealDate.UTC;
  globalThis.Date = PretendDate as unknown as DateConstructor;
}

function boot() {
  if (!__DEV__) return;
  let marker: Marker;
  try {
    const raw = globalThis.localStorage.getItem(MARKER);
    if (!raw) return;
    marker = JSON.parse(raw) as Marker;
  } catch {
    return;
  }
  const dir = viewerDir();
  if (!new File(dir, marker.file).exists) {
    globalThis.localStorage.removeItem(MARKER); // the copy is gone: start normally
    return;
  }
  const allowed = [`${macHost()}:${PHONE_PORT}`, ...devServerHosts()];
  installNetworkGuard(globalThis, allowed, (url) => console.warn(`[bot viewer] blocked ${url.split('?')[0]}`));
  installPretendClock(marker.wallClock);
  realStorage = globalThis.localStorage;
  const pretend = new MemoryStorage(marker.store ?? {});
  Object.defineProperty(globalThis, 'localStorage', { value: pretend, configurable: true, writable: true });
  const { store: _store, ...phone } = marker;
  globalThis.__botViewer = { ...phone, dir: plainPath(dir) };
}

boot();
