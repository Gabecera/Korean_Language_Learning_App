import { db, loadSavedCards, voiceStats } from './db';
import { dayStart, getExam } from './exams';
import { masteredWords } from './mastery';
import { readiness, type Readiness } from './prep';
import { getTargetRecall } from './settings';
import { allTricky } from './tricky';
import { VOICES } from './voices';

// The Progress tab's numbers (all from SQLite on the phone, so it works offline).

const DAY = 86_400_000;

// "2026-12-03" for a date in the phone's time zone (same format as SQLite's date())
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Days in a row with at least one answer, ending today (or yesterday). Only the last
// 400 days are read, so this stays fast however many answers you've given.
export function studyStreak(): number {
  const days = new Set(
    db.getAllSync<{ day: string }>(
      `SELECT DISTINCT date(reviewed_at / 1000, 'unixepoch', 'localtime') AS day FROM review_log WHERE reviewed_at >= ?`,
      [Date.now() - 400 * DAY],
    ).map((r) => r.day),
  );
  let streak = 0;
  const d = new Date(dayStart(Date.now()));
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export type DayCount = { day: number; answers: number };

// Answers per day (every mode: review, homework, exams, prep…), oldest first, today last
export function answersByDay(days = 14): DayCount[] {
  const start = dayStart(Date.now()) - (days - 1) * DAY;
  const counts = new Map(
    db.getAllSync<{ day: string; n: number }>(
      `SELECT date(reviewed_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS n FROM review_log
       WHERE reviewed_at >= ? GROUP BY day`, [start],
    ).map((r) => [r.day, r.n] as const),
  );
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return { day: d.getTime(), answers: counts.get(dayKey(d)) ?? 0 };
  });
}

// How often you remembered in Today's review (not Repeat), studied words only, last 30 days
export function recallLast30() {
  const r = db.getFirstSync<{ n: number; right: number }>(
    `SELECT COUNT(*) AS n, SUM(CASE WHEN rating > 1 THEN 1 ELSE 0 END) AS right FROM review_log
     WHERE mode = 'review' AND was_new = 0 AND reviewed_at >= ?`, [Date.now() - 30 * DAY],
  );
  const n = r?.n ?? 0;
  return { answers: n, share: n ? (r?.right ?? 0) / n : null, target: getTargetRecall() / 100 };
}

export function wordCounts() {
  let tricky = 0, improving = 0, solid = 0;
  for (const t of allTricky().values()) {
    if (t.status === 'tricky') tricky++;
    else if (t.status === 'improving') improving++;
    else solid++;
  }
  return { learning: loadSavedCards().size, mastered: masteredWords().size, tricky, improving, solid };
}

export type VoiceRow = { label: string; name: string; heard: number; guessed: number; exact: number; repeats: number };

// Each of the 6 voices: answers with it, exact guesses (of the answers with a guess), Repeats
export function voiceRows(): VoiceRow[] {
  const stats = new Map(voiceStats().map((v) => [v.voice.toLowerCase(), v] as const));
  const rows = VOICES.map((v) => {
    const s = stats.get(v.name.toLowerCase());
    return { label: v.label, name: v.name, heard: s?.reviews ?? 0, guessed: s?.guessed ?? 0, exact: s?.exact ?? 0, repeats: s?.repeats ?? 0 };
  });
  // The dictionary voice (a real person saying the word), once you've heard it
  const d = stats.get('dictionary');
  if (d) rows.push({ label: 'Dictionary', name: '한국어기초사전', heard: d.reviews, guessed: d.guessed, exact: d.exact, repeats: d.repeats });
  return rows;
}

// Readiness for each dated exam from today on (nearest first, up to 5)
export function examReadiness(): Readiness[] {
  return db
    .getAllSync<{ id: string }>('SELECT id FROM exams WHERE exam_date >= ? ORDER BY exam_date, created_at LIMIT 5', [dayStart(Date.now())])
    .map((r) => readiness(getExam(r.id)))
    .filter((r): r is Readiness => !!r);
}
