import type { Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db } from './db';
import { boostLeftToday } from './exam-projection';
import { busyTonight, catchUpDay, catchUpSkipped, type CourseEvent } from './events';
import { homeworkDoneToday, tonight } from './homework';
import { getGroups } from './groups';
import { reviewSecondsPerCard, spentTodaySec } from './timing';
import { isUserGroup } from './user-words';
import { buildWaves } from './waves';
import { prepLeftToday } from './prep';
import { heldForMakeup, spreadTonight } from './makeup';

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
// Exam prep (Part 3c) is part of it: today's prep words (lib/prep.ts, already capped per day) and the
// "+5 min a night" words join Wave 3 · Words to keep fresh, so a night is still just three waves. They're
// inside the review limit (bot findings Batch 3): the ones past it are offered as the optional bonus
// (`examExtra`), unless a "+5 min a night" is on, which counts as yes. Busy nights leave them out.
// Make-ups (Batch 6, lib/makeup.ts): cards waiting for a make-up are held out; a make-up spread over 3 nights
// adds tonight's share to wave 3 (busy nights too: it was your choice).
export function todaysWaves(allWords: Word[]) {
  const b = tonightBudget();
  const hold = heldForMakeup();
  const extra = spreadTonight();
  if (b.busy) return { ...buildWaves(allWords, b.leftSec, b.secPerCard, true, { wholePile: true, hold, extra }), budget: b };
  const w = buildWaves(allWords, b.leftSec, b.secPerCard, false, {
    wholePile: true,
    hold,
    extra,
    exam: (dueIds) => {
      const prep = prepLeftToday().map((i) => i.id);
      // "Add 5 min tonight" (exam-projection.ts): the night's extra shaky exam words
      const boost = boostLeftToday(dueIds).map((i) => i.id);
      return { ids: [...new Set([...prep, ...boost])], pastLimit: boost.length > 0 };
    },
  });
  return { ...w, budget: b };
}
