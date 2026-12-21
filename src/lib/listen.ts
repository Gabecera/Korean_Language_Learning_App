import type { Word } from '../data/words';
import { tonightWords } from './course-state';
import { db } from './db';
import { studyDay, studyDayEnd } from './day';
import { allWords, placesOf } from './groups';
import { newId } from './new-id';
import { allTricky } from './tricky';

// Listen (docs/plans/free-play.md Part 3): /listen, a podcast of your words. Each word: the Korean word in a
// recorded voice → a 2 s pause → the English meaning (iPhone voice) → the 해요체 sentence. Nothing is tested:
// no answer is logged, FSRS and review_log are never touched. Only the minutes are kept, in their own table.

export type ListenItem = { word: Word; from: 'homework' | 'tricky' };

// Monday (local midnight) of this study week
function weekStart(): number {
  const d = new Date(studyDay());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

// What plays, in order: this week's homework words (the newest set first; sets for a later day aren't homework
// yet, so they wait), then words that went through homework this week from older sets (catch-up), then tricky
// words (tricky before improving, most misses first). "I know it" words are left out, and everything goes
// through tonightWords (no stopped course, no course waiting for a textbook one).
export function listenWords(): ListenItem[] {
  const from = weekStart();
  const sets = db.getAllSync<{ id: string }>(
    'SELECT id FROM homework_sets WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC, position DESC',
    [from, studyDayEnd()],
  );
  const setRank = new Map(sets.map((s, i) => [s.id, i] as const));
  const doneThisWeek = new Map(db.getAllSync<{ word_id: string; finished_at: number }>(
    'SELECT word_id, finished_at FROM homework_done WHERE finished_at >= ?', [from],
  ).map((r) => [r.word_id, r.finished_at] as const));
  const tricky = allTricky();

  const words = tonightWords(allWords()).filter((w) => w.track !== 'known' && w.word && w.meaning);
  const homework: { w: Word; rank: number; at: number }[] = [];
  const hard: { w: Word; tricky: boolean; misses: number }[] = [];
  for (const w of words) {
    const ranks = placesOf(w).map((p) => (p.setId ? setRank.get(p.setId) : undefined)).filter((r) => r !== undefined);
    const done = doneThisWeek.get(w.id);
    if (ranks.length || done !== undefined) {
      homework.push({ w, rank: ranks.length ? Math.min(...ranks) : sets.length, at: done ?? 0 });
      continue;
    }
    const t = tricky.get(w.id);
    if (t && (t.status === 'tricky' || t.status === 'improving')) hard.push({ w, tricky: t.status === 'tricky', misses: t.miss_count });
  }
  homework.sort((a, b) => a.rank - b.rank || b.at - a.at); // inside a set: the order it was added in (stable sort)
  hard.sort((a, b) => Number(b.tricky) - Number(a.tricky) || b.misses - a.misses);
  return [
    ...homework.map((x) => ({ word: x.w, from: 'homework' as const })),
    ...hard.map((x) => ({ word: x.w, from: 'tricky' as const })),
  ];
}

// Listening minutes (phone only, never backed up or restored: it's only for Progress)
db.execSync(`
  CREATE TABLE IF NOT EXISTS listen_log (
    id TEXT PRIMARY KEY NOT NULL,
    day INTEGER NOT NULL,          -- study day (lib/day.ts)
    started_at INTEGER NOT NULL,
    seconds INTEGER NOT NULL,      -- time it was really playing (paused time left out)
    words INTEGER NOT NULL         -- words heard to the end
  );
`);

export const newListenId = () => newId('ls');

// One row per time the screen is open, saved again as it goes
export function saveListening(id: string, startedAt: number, ms: number, words: number) {
  if (ms < 1000 && words === 0) return;
  db.runSync(
    'INSERT OR REPLACE INTO listen_log (id, day, started_at, seconds, words) VALUES (?, ?, ?, ?, ?)',
    [id, studyDay(startedAt), startedAt, Math.round(ms / 1000), words],
  );
}

// Minutes listened over the last `days` study days (today included)
export function listeningMinutes(days = 14): number {
  const d = new Date(studyDay());
  d.setDate(d.getDate() - (days - 1));
  const r = db.getFirstSync<{ s: number | null }>('SELECT SUM(seconds) AS s FROM listen_log WHERE day >= ?', [d.getTime()]);
  return Math.round((r?.s ?? 0) / 60);
}
