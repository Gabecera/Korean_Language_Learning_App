import type { Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { boostLeftToday } from './exam-projection';
import { busyTonight, catchUpDay, catchUpSkipped, type CourseEvent } from './events';
import { homeworkDoneToday, tonight } from './homework';
import { getGroups } from './groups';
import { reviewSecondsPerCard, spentTodaySec } from './timing';
import { isUserGroup } from './user-words';
import { buildWaves, type WaveCard } from './waves';
import { prepLeftToday } from './prep';
import { recallChance } from './scheduler';

// Vocab time budget (review waves Part 3): each course's "Vocab time a day" (default 45 min)
// covers tonight's homework + Today's review waves 1–3. Today's review uses the budget of the
// course you're working on tonight: the one with homework done today, else Tonight's homework,
// else the course you studied last. Built-in groups use the default.
// Busy nights (Part 5, lib/events.ts): the course's busyBudget, and only wave 1 is required.

export type TonightBudget = {
  groupId: string | null;   // whose budget (null = default)
  courseName: string | null;
  budgetMin: number;
  spentMin: number;         // homework + review already done today
  homeworkLeftMin: number;  // Tonight's homework still to do
  leftSec: number;          // time left for review (never below 0)
  secPerCard: number;       // your real seconds per review card
  busy: CourseEvent | null; // tonight is a busy night before this project / presentation (Part 5)
  catchUp: boolean;         // a weekend Catch-up is offered today
  catchUpMin: number;
};

function budgetCourse(): string | null {
  const done = homeworkDoneToday();
  if (done && isUserGroup(done.groupId)) return done.groupId;
  const t = tonight();
  if (t) return t.groupId;
  const last = db.getFirstSync<{ group_id: string }>(
    `SELECT group_id FROM homework_sessions WHERE kind IN ('unit', 'tricky') ORDER BY updated_at DESC LIMIT 1`,
  );
  return last && isUserGroup(last.group_id) ? last.group_id : null;
}

export function tonightBudget(): TonightBudget {
  const groupId = budgetCourse();
  const s = getCourseSettings(groupId ?? '');
  const busy = busyTonight();
  const budgetMin = busy ? getCourseSettings(busy.groupId).busyBudget : s.vocabBudget; // the busy class's setting
  const spent = spentTodaySec();
  const t = tonight();
  // Homework you'll still do tonight (not counted if it was started on an earlier day and is left over)
  const homeworkLeftMin = t && t.groupId === groupId ? t.minutes : 0;
  const leftSec = Math.max(0, budgetMin * 60 - spent - homeworkLeftMin * 60);
  return {
    groupId,
    courseName: groupId ? (getGroups().find((g) => g.id === groupId)?.name ?? null) : null,
    budgetMin,
    spentMin: Math.round(spent / 60),
    homeworkLeftMin,
    leftSec,
    secPerCard: reviewSecondsPerCard(),
    busy,
    catchUp: catchUpDay() && !catchUpSkipped(),
    catchUpMin: s.catchUpMin,
  };
}

// Today's review across every group (Home), with the budget applied.
// Exam prep (Part 3c) is part of it: today's prep words (lib/prep.ts, already capped per day) join
// Wave 3 · Words to keep fresh, so a night is still just three waves. A prep word that's due anyway moves
// up from the bonus/leftover; one that isn't due is added. Busy nights leave them out too.
export function todaysWaves(allWords: Word[]) {
  const b = tonightBudget();
  const w = buildWaves(allWords, b.leftSec, b.secPerCard, !!b.busy);
  if (b.busy) return { ...w, budget: b };
  const byId = new Map(allWords.map((x) => [x.id, x] as const));
  const inRequired = new Set(w.required.map((c) => c.word.id));
  const prep = prepLeftToday().filter((i) => byId.has(i.id));
  // "Add 5 min tonight" (exam-projection.ts): the night's extra shaky exam words join wave 3 too
  const boost = boostLeftToday(inRequired).filter((i) => byId.has(i.id));
  if (!prep.length && !boost.length) return { ...w, budget: b };
  const prepIds = new Set([...prep, ...boost].map((i) => i.id).filter((id) => !inRequired.has(id)));
  const saved = loadSavedCards();
  const now = Date.now();
  const added: WaveCard[] = [...prepIds].map((id) => ({
    word: byId.get(id)!, wave: 3, recall: saved.has(id) ? recallChance(saved.get(id)!.fsrs, now) : 0,
  }));
  const required = [...w.required, ...added].sort((x, y) => x.wave - y.wave || x.recall - y.recall);
  return {
    required,
    leftover: w.leftover.filter((c) => !prepIds.has(c.word.id)),
    bonus: w.bonus.filter((c) => !prepIds.has(c.word.id)),
    budget: b,
  };
}
