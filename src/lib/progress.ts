import { pausedByHand } from './course-settings';
import { db, loadSavedCards, voiceStats } from './db';
import { STUDY_DAY_SQL_SHIFT, studyDay } from './day';
import { dayStart, getExam } from './exams';
import { allWords } from './groups';
import { masteredWords } from './mastery';
import { readiness, type Readiness } from './prep';
import { getTargetRecall } from './settings';
import { streak } from './streak';
import { allTricky } from './tricky';
import { VOICES } from './voices';

// The Progress tab's numbers (all from SQLite on the phone, so it works offline).

const DAY = 86_400_000;

// "2026-12-03" for a date in the phone's time zone (same format as SQLite's date())
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The day streak, the same number as Home's pill (lib/streak.ts: 4 AM study day, rest day, away days)
export function studyStreak(): number {
  return streak().days;
}

export type DayCount = { day: number; answers: number };

// Answers per study day (every mode: review, homework, exams, prep…; 4 AM rule), oldest first, today last
export function answersByDay(days = 14): DayCount[] {
  const start = dayStart(studyDay() - (days - 1) * DAY + DAY / 2); // safe across daylight-saving changes
  const counts = new Map(
    db.getAllSync<{ day: string; n: number }>(
      `SELECT date(reviewed_at / 1000 - ${STUDY_DAY_SQL_SHIFT}, 'unixepoch', 'localtime') AS day, COUNT(*) AS n FROM review_log
       WHERE reviewed_at >= ? GROUP BY day`, [start + STUDY_DAY_SQL_SHIFT * 1000],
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
  // Only words the app shows (hidden starter words keep their cards, but don't count)
  const shown = new Set(allWords().map((w) => w.id));
  let learning = 0;
  for (const id of loadSavedCards().keys()) if (shown.has(id)) learning++;
  return { learning, mastered: masteredWords().size, tricky, improving, solid };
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
    .getAllSync<{ id: string }>('SELECT id FROM exams WHERE exam_date >= ? ORDER BY exam_date, created_at', [dayStart(Date.now())])
    .map((r) => getExam(r.id))
    .filter((e) => !!e && !pausedByHand(e.groupId))
    .slice(0, 5)
    .map((e) => readiness(e))
    .filter((r): r is Readiness => !!r);
}
