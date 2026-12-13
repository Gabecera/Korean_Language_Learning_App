// Loaded before any app code in the bot's process:
// 1. localStorage in memory (expo-sqlite/localStorage/install on the phone)
// 2. a fetch guard: only TEST_SUPABASE_URL, never /functions/v1/ (no Edge Functions, no AI, no Google)
// 3. a fake clock for Date and timers, moved forward by the harness; time zone switching
import FakeTimers from '@sinonjs/fake-timers';
import { hash, makeRng } from './rng.mjs';

// The app's own Math.random (voice ties, new ids) is seeded too, so the same seed gives the same run
Math.random = makeRng(hash(`${process.env.SIM_SEED ?? 1}:app:${process.env.SIM_BOT}`));

// ---------- localStorage ----------
class MemoryStorage {
  #m = new Map();
  get length() {
    return this.#m.size;
  }
  key(i) {
    return [...this.#m.keys()][i] ?? null;
  }
  getItem(k) {
    return this.#m.has(String(k)) ? this.#m.get(String(k)) : null;
  }
  setItem(k, v) {
    this.#m.set(String(k), String(v));
  }
  removeItem(k) {
    this.#m.delete(String(k));
  }
  clear() {
    this.#m.clear();
  }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true });

// ---------- Fetch guard ----------
const allowed = new URL(process.env.SIM_SUPABASE_URL).origin;
const realFetch = globalThis.fetch.bind(globalThis);
function blocked(why) {
  // Names only where the request went; never headers, keys or bodies
  console.error(`\nSTOPPED: blocked a request ${why}. The simulator only talks to the test project's database and login.`);
  process.exit(1);
}
export function guardedFetch(input, init) {
  const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (u.origin !== allowed) blocked(`to ${u.host}${u.pathname}`);
  if (u.pathname.startsWith('/functions/v1/')) blocked(`to an Edge Function (${u.pathname})`);
  return realFetch(input, init);
}
globalThis.fetch = guardedFetch;

// ---------- Time zone + fake clock ----------
export function setTimeZone(tz) {
  process.env.TZ = tz; // Node picks up a new TZ for local-time Date methods right away
}
setTimeZone(process.env.SIM_TZ || 'UTC');

// supabase-js keeps the real clock (its login-expiry checks must use real time); the bundler gives
// its files these instead of the globals.
globalThis.__simRealClock = {
  Date,
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
};

// SIM_START = "YYYY-MM-DDTHH:MM" in the bot's local time zone
function localStart(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s ?? '');
  if (!m) throw new Error(`SIM_START should look like 2026-09-29T19:00, got ${s}`);
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}
export const clock = FakeTimers.install({
  now: localStart(process.env.SIM_START),
  toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  shouldClearNativeTimers: true, // Node's own network code clears its real timers through the patched globals
});

// Moves the app's time forward, running any of its timers that come due (sync pushes etc.)
export async function advance(ms) {
  await clock.tickAsync(ms);
}
// A moment passing inside a synchronous loop (e.g. a phone inserting rows one by one): ~2 ms each
export function tickSync(ms) {
  clock.tick(ms);
}
// Jumps to a local time on another day (e.g. next evening), running timers on the way
export async function advanceTo(localMs) {
  if (localMs > Date.now()) await clock.tickAsync(localMs - Date.now());
}
export const realSleep = (ms) => new Promise((r) => globalThis.__simRealClock.setTimeout(r, ms));
