// Developer tools → Open bot's phone (development builds only). A bot's phone saved by the simulator
// (node scripts/sim/sim.mjs … --save-phone rosa@2026-11-15) is downloaded from the Mac's phone server
// (node scripts/sim/phone-server.mjs) as a fresh throwaway copy, then the app reloads into it
// (lib/viewer/boot.ts). Your own database, localStorage and files are never opened or changed;
// Close deletes the copy and reloads with yours. Nothing done while viewing is saved or sent.
import { reloadAppAsync } from 'expo';
import { router } from 'expo-router';
import { Directory, File } from 'expo-file-system';
import { ownStorage, phoneServer, viewerDir } from './boot';
import { MARKER, type BotPhone } from './state';

export { viewing, viewerInfo } from './state';

export type SavedPhone = BotPhone & { size: number; savedAt: number; store: Record<string, string> };

// Every saved phone on the Mac, newest run first. Throws a plain message when the server isn't running.
export async function listBotPhones(): Promise<SavedPhone[]> {
  let res: Response;
  const PHONE_SERVER = phoneServer();
  try {
    res = await fetch(`${PHONE_SERVER}/phones`);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[bot viewer] ${PHONE_SERVER}/phones failed: ${why}`);
    throw new Error(`Couldn’t reach the phone server (${why}). Is it running? On the Mac: node scripts/sim/phone-server.mjs`);
  }
  if (!res.ok) throw new Error(`The phone server said ${res.status}.`);
  const list = (await res.json()) as (SavedPhone & { localStorage?: Record<string, string> })[];
  return list.map(({ localStorage: store, ...p }) => ({ ...p, store: store ?? {} }));
}

export async function openBotPhone(p: SavedPhone): Promise<void> {
  if (!__DEV__) return;
  const dir = new Directory(viewerDir());
  if (dir.exists) dir.delete(); // never reuse an old copy: each open starts from the saved day
  dir.create({ intermediates: true });
  const file = `${p.run}__${p.id}.db`;
  await File.downloadFileAsync(`${phoneServer()}/phones/${encodeURIComponent(p.run)}/${p.id}.db`, new File(dir, file));
  const { bot, name, date, tz, wallClock, run, id, store } = p;
  ownStorage().setItem(MARKER, JSON.stringify({ bot, name, date, tz, wallClock, run, id, file, store }));
  await homeFirst();
  await reloadAppAsync('Open bot’s phone');
}

export async function closeBotPhone(): Promise<void> {
  ownStorage().removeItem(MARKER);
  try {
    const dir = new Directory(viewerDir());
    if (dir.exists) dir.delete();
  } catch {
    // the database is still open: the copy is replaced on the next open anyway
  }
  await homeFirst();
  await reloadAppAsync('Close bot’s phone');
}

// Close every open screen before reloading, so the app comes back on Home (not on a screen with nothing under it)
async function homeFirst() {
  try {
    if (router.canDismiss()) router.dismissAll();
  } catch {}
  await new Promise((r) => setTimeout(r, 400));
}

// "Rosa's phone was on Asia/Seoul time" when it differs from this phone's
export function timeZoneNote(p: BotPhone): string | null {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return p.tz && p.tz !== here ? `${p.name}’s phone was on ${p.tz} time (this one: ${here}), so times can be a few hours off.` : null;
}

export const phoneDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
