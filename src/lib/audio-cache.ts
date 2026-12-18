import { Asset } from 'expo-asset';

// Copies recordings to a local file ahead of time, so a new card's audio
// loads from the phone instantly instead of being fetched when it appears.
const local = new Map<number, string>();
const inflight = new Map<number, Promise<string | null>>();

// The fastest source for a recording: the local copy if ready, else the original.
// Downloaded recordings (file:// strings) are already on the phone.
export function cachedSource(mod: number | string): number | { uri: string } {
  if (typeof mod === 'string') return { uri: mod };
  const uri = local.get(mod);
  return uri ? { uri } : mod;
}

export function prefetch(mod: number): Promise<string | null> {
  const done = local.get(mod);
  if (done) return Promise.resolve(done);
  const running = inflight.get(mod);
  if (running) return running;
  const p = Asset.fromModule(mod)
    .downloadAsync()
    .then((a) => {
      if (a.localUri) local.set(mod, a.localUri);
      return a.localUri ?? null;
    })
    .catch(() => null)
    .finally(() => inflight.delete(mod));
  inflight.set(mod, p);
  return p;
}

// Not on the phone yet? (A built-in recording that hasn't been copied this launch; downloaded ones always are.)
export const needsCopy = (mod: number | string): boolean => typeof mod === 'number' && !local.has(mod);

// Copy one recording now and wait for it, but no longer than `ms`. False = not here in time
export function copyNow(mod: number | string, ms: number): Promise<boolean> {
  if (typeof mod === 'string') return Promise.resolve(true);
  return Promise.race([
    prefetch(mod).then((uri) => uri !== null),
    new Promise<boolean>((done) => setTimeout(() => done(false), ms)),
  ]);
}

// Prefetch many recordings, a few at a time, in the order given
export async function prefetchAll(mods: number[], concurrency = 4) {
  const queue = [...mods];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) await prefetch(queue.shift()!);
    }),
  );
}
