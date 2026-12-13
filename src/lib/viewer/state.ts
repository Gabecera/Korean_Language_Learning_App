// Developer tools → Open bot's phone: is this launch showing a simulator bot's phone instead of yours?
// Set once at launch by lib/viewer/boot.ts (imported first by index.ts), before any other app code runs,
// and never changed while the app runs: opening and closing a bot's phone reloads the app.
// No imports, so db.ts and supabase.ts can use it without import loops.

export type BotPhone = {
  bot: string; // rosa
  name: string; // Rosa
  date: string; // the study day it was saved at the end of, 2026-11-15
  tz: string; // the bot's phone time zone then
  wallClock: string; // the bot's clock when it was saved, 2026-11-15T21:40 (its local time)
  run: string; // the simulator run folder
  id: string; // rosa-2026-11-15
};

export type ViewerState = BotPhone & {
  dir: string; // folder of the throwaway copy (a plain path, for expo-sqlite)
  file: string; // its file name
};

declare global {
  var __botViewer: ViewerState | undefined;
}

export const viewing = (): boolean => !!globalThis.__botViewer;
export const viewerInfo = (): ViewerState | null => globalThis.__botViewer ?? null;

// Where a saved phone can be downloaded from: scripts/sim/phone-server.mjs on the Mac, port 8099, at the
// Mac's address the app already uses for the Expo dev server (lib/viewer/boot.ts phoneServer()). The iOS
// Simulator can't reach the Mac at 127.0.0.1 (it has its own localhost), only at the Mac's network address.
export const PHONE_PORT = 8099;
// The marker in your own localStorage that says "open this bot's phone at the next launch"
export const MARKER = 'dev.viewer';
