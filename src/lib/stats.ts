import { isKept, type Word } from '../data/words';
import { finishedHomework } from './homework';
import { getGroups } from './groups';
import { db, loadSavedCards } from './db';
import { examWhen, listExams, dayStart } from './exams';
import { isUserGroup, listUnits } from './user-words';
import { newWordsSession, requiredReviewedToday } from './waves';
import { todaysWaves } from './budget';
import { getNewPerDay } from './settings';
import { masteredWords } from './mastery';
import { studyStreak } from './progress';

const DAY_MS = 24 * 60 * 60 * 1000;
// For the "About N min" estimates: your real seconds per review card (lib/timing.ts, counts
// the ~1.2 showings a review gets); a new word is shown ~3 times (learning steps, Repeat).
const SHOWINGS_PER_REVIEW = 1.2;
const SHOWINGS_PER_NEW = 3;

// A course = a group you made that has units or exams. Home shows courses first, bigger.
export type CourseInfo = {
  books: { name: string; words: number }[]; // "4A · 120 words"
  units: number;
  nextExam: string | null;                  // "Midterm Thu 12/10"
  unitShares: number[];                     // each unit's homework done (0–1), in order: the card's little rings
};

export type GroupSummary = {
  id: string; name: string; total: number; learned: number; due: number; lastActive: number;
  course: CourseInfo | null;
};

// Every group with its numbers, most recent first: the one you studied or added words to last.
export function groupSummaries(saved = loadSavedCards()): GroupSummary[] {
  const now = Date.now();
  // When each word was last answered, and when each of your groups last got a word
  const lastAnswer = new Map(
    db.getAllSync<{ id: string; t: number }>('SELECT word_id AS id, MAX(reviewed_at) AS t FROM review_log GROUP BY word_id')
      .map((r) => [r.id, r.t] as const),
  );
  const lastAdded = new Map(
    db.getAllSync<{ id: string; t: number }>(
      `SELECT g.id, MAX(MAX(COALESCE(w.created_at, 0)), g.created_at) AS t
       FROM user_groups g LEFT JOIN user_words w ON w.group_id = g.id GROUP BY g.id`,
    ).map((r) => [r.id, r.t] as const),
  );
  const finished = finishedHomework();
  return getGroups()
    .map((g) => {
      let learned = 0;
      let due = 0;
      let lastActive = lastAdded.get(g.id) ?? 0;
      for (const w of g.words) {
        const card = saved.get(w.id);
        if (card) {
          learned++;
          if (card.due <= now) due++;
        }
        const t = lastAnswer.get(w.id);
        if (t && t > lastActive) lastActive = t;
      }
      return { id: g.id, name: g.name, total: g.words.length, learned, due, lastActive, course: courseInfo(g.id, g.words, finished) };
    })
    .sort((a, b) => b.lastActive - a.lastActive);
}

function courseInfo(groupId: string, words: Word[], finished: Set<string>): CourseInfo | null {
  if (!isUserGroup(groupId)) return null;
  const units = listUnits(groupId);
  const exams = listExams(groupId);
  if (units.length === 0 && exams.length === 0) return null;
  const books: CourseInfo['books'] = [];
  for (const u of units) {
    if (!u.book) continue;
    let b = books.find((x) => x.name === u.book);
    if (!b) books.push((b = { name: u.book, words: 0 }));
    b.words += words.filter((w) => w.unitId === u.id).length;
  }
  const today = dayStart(Date.now());
  const next = exams.find((e) => e.date !== null && e.date >= today);
  const unitShares = units.map((u) => {
    const hw = words.filter((w) => w.unitId === u.id && w.track !== 'known');
    return hw.length ? hw.filter((w) => finished.has(w.id)).length / hw.length : 0;
  });
  return { books, units: units.length, nextExam: next ? examWhen(next) : null, unitShares };
}

export function homeStats() {
  const saved = loadSavedCards();
  const groups = getGroups();

  // Today's review across every group, in waves (lib/waves.ts): due = the required waves 1–3,
  // bonus = the optional easy ones; new words are their own session
  const all = groups.flatMap((g) => g.words);
  const waves = todaysWaves(all); // with tonight's vocab budget (lib/budget.ts)
  const due = waves.required.length;
  const leftover = waves.leftover.length; // at-risk words that didn't fit tonight's budget
  const bonus = leftover + waves.bonus.length; // offered first in the bonus, then the easy words
  const fresh = newWordsSession(all).length;
  const reviewedToday = requiredReviewedToday(all); // word ids, for Go over today's N again
  const b = waves.budget;
  const mins = (cards: number, secEach: number) => Math.max(1, Math.round((cards * secEach) / 60));
  const perShowing = b.secPerCard / SHOWINGS_PER_REVIEW;
  // Weekend Catch-up (Part 5): the words that waited, then easy ones, up to the course's catch-up time
  const catchUpCards = b.catchUp ? Math.min(bonus, Math.max(1, Math.floor((b.catchUpMin * 60) / Math.max(1, b.secPerCard)))) : 0;

  const perGroup = groupSummaries(saved);

  // "Mastered" = passed a real-speech check (the latest one was Got it), mastery test Part 3
  const mastered = masteredWords().size;

  const streak = studyStreak(); // lib/progress.ts

  // Different speakers you've heard (voice ids look like "banjjak-zephyr")
  const speakers = new Set(
    db.getAllSync<{ v: string }>('SELECT DISTINCT voice_id AS v FROM heard').map((r) => r.v.slice(r.v.lastIndexOf('-') + 1)),
  ).size;

  return {
    due,
    bonus,
    fresh,
    reviewedToday,
    leftover,
    minutes: mins(due, b.secPerCard),
    bonusMinutes: mins(bonus, b.secPerCard),
    newMinutes: mins(fresh * SHOWINGS_PER_NEW, perShowing),
    budget: b, // tonight's vocab time (lib/budget.ts)
    catchUp: catchUpCards ? { cards: catchUpCards, minutes: mins(catchUpCards, b.secPerCard) } : null,
    perGroup,
    learning: saved.size,
    mastered,
    streak,
    speakers,
  };
}

// Are words being added faster than they're learned? Shown on Home and Add words.
export function newWordBacklog() {
  const saved = loadSavedCards();
  const waiting = getGroups().flatMap((g) => g.words).filter((w) => isKept(w) && !saved.has(w.id)).length;
  const perDay = getNewPerDay();
  const addedThisWeek =
    db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM user_words WHERE created_at >= ?', [Date.now() - 7 * DAY_MS])?.n ?? 0;
  const addedPerDay = Math.round(addedThisWeek / 7);
  const days = perDay > 0 ? Math.ceil(waiting / perDay) : Infinity;

  let message: string | null = null;
  if (waiting > 0 && perDay === 0) {
    message = `${waiting} new words are waiting, but new words are set to 0 a day.`;
  } else if (waiting > 0 && addedPerDay > perDay) {
    message = `You're adding about ${addedPerDay} words a day but learning ${perDay}. ${waiting} new words are waiting (about ${days} days).`;
  } else if (days >= 7) {
    message = `${waiting} new words are waiting: about ${days} days at ${perDay} a day.`;
  }
  return { waiting, perDay, days, addedPerDay, message };
}

// ---------- Cost preview (Phase 4) ----------
// How many Today's-review showings a kept word costs in its first 30 days, from your own history:
// words first answered 30+ days ago, counting their Today's review and prep answers in those 30 days.
// Until there are enough such words, a typical FSRS number is used.
export const COST = {
  defaultShowings: 6, // learning steps + ~1, 3, 8, 20-day reviews
  minWords: 20,       // words with 30 days of history needed before your own number is used
  secondsPerShowing: 15,
};

let costCache: { at: number; showings: number; own: boolean } | null = null;
function showingsPerWord(): { showings: number; own: boolean } {
  if (costCache && Date.now() - costCache.at < 10 * 60_000) return costCache;
  const row = db.getFirstSync<{ words: number; showings: number }>(
    `WITH firsts AS (SELECT word_id, MIN(reviewed_at) AS first FROM review_log GROUP BY word_id HAVING first <= ?)
     SELECT COUNT(DISTINCT f.word_id) AS words,
            (SELECT COUNT(*) FROM review_log l JOIN firsts f2 ON f2.word_id = l.word_id
              WHERE l.mode IN ('review', 'prep') AND l.reviewed_at < f2.first + ?) AS showings
     FROM firsts f`,
    [Date.now() - 30 * DAY_MS, 30 * DAY_MS],
  );
  const own = !!row && row.words >= COST.minWords;
  costCache = { at: Date.now(), showings: own ? row!.showings / row!.words : COST.defaultShowings, own };
  return costCache;
}

// "Keeping these 30 words adds about 12 reviews a day next month (about 3 min)."
export function keepCost(n: number): string | null {
  if (n <= 0) return null;
  const perDay = (n * showingsPerWord().showings) / 30;
  const minutes = Math.round((perDay * COST.secondsPerShowing) / 60);
  const reviews = perDay < 1 ? 'less than 1 review' : `about ${Math.round(perDay)} review${Math.round(perDay) === 1 ? '' : 's'}`;
  return `Keeping ${n === 1 ? 'this word' : `these ${n} words`} adds ${reviews} a day next month${minutes >= 1 ? ` (about ${minutes} min)` : ''}.`;
}
