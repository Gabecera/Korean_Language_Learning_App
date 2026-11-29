import { getGroups } from './groups';
import { db, loadSavedCards } from './db';
import { buildSession, startOfToday } from './scheduler';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECONDS_PER_CARD = 20; // rough guess for the "About N min" estimate

function dayStart(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function homeStats() {
  const saved = loadSavedCards();
  const now = Date.now();
  const groups = getGroups();

  // Today's session across every group (same limits as the review screen)
  const session = buildSession(groups.flatMap((g) => g.words));
  const due = session.filter((w) => saved.has(w.id)).length;
  const fresh = session.length - due;

  const perGroup = groups.map((g) => ({
    id: g.id,
    name: g.name,
    total: g.words.length,
    learned: g.words.filter((w) => saved.has(w.id)).length,
    due: g.words.filter((w) => saved.has(w.id) && saved.get(w.id)!.due <= now).length,
  }));

  // "Mastered" = next review is 3+ weeks after the last one
  let mastered = 0;
  for (const { fsrs } of saved.values()) {
    const c = JSON.parse(fsrs);
    if (c.last_review && Date.parse(c.due) - Date.parse(c.last_review) >= 21 * DAY_MS) mastered++;
  }

  // Streak = days in a row with at least one review, ending today (or yesterday)
  const days = new Set(
    db.getAllSync<{ t: number }>('SELECT reviewed_at AS t FROM review_log').map((r) => dayStart(r.t)),
  );
  let streak = 0;
  const d = new Date(startOfToday());
  if (!days.has(d.getTime())) d.setDate(d.getDate() - 1);
  while (days.has(d.getTime())) {
    streak++;
    d.setDate(d.getDate() - 1);
  }

  // Different speakers you've heard (voice ids look like "banjjak-zephyr")
  const speakers = new Set(
    db.getAllSync<{ v: string }>('SELECT DISTINCT voice_id AS v FROM heard').map((r) => r.v.slice(r.v.lastIndexOf('-') + 1)),
  ).size;

  return {
    due,
    fresh,
    minutes: Math.max(1, Math.round((session.length * SECONDS_PER_CARD) / 60)),
    perGroup,
    learning: saved.size,
    mastered,
    streak,
    speakers,
  };
}
