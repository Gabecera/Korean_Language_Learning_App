import type { Word } from '../data/words';
import { getCourseSettings } from './course-settings';
import { db } from './db';
import { busyTonight, catchUpDay, catchUpSkipped, type CourseEvent } from './events';
import { homeworkDoneToday, tonight } from './homework';
import { getGroups } from './groups';
import { reviewSecondsPerCard, spentTodaySec } from './timing';
import { isUserGroup } from './user-words';
import { buildWaves } from './waves';
import { prepLeftToday } from './prep';
import { heldForMakeup } from './makeup';
import { catchupDemand } from './catchup';
import { earlyDemand } from './early';
import { capsFor, homeworkMinutes, type Limits } from './night';
import { coursePlan } from './course-plan';
import { firstNightBack } from './comeback';
import { courseState, restNight, tonightWords, type RestNight } from './course-state';
import { mockTonight } from './mock-plan';

// Vocab time budget (review waves Part 3): each course's "Vocab time a day" (default 45 min)
// covers tonight's homework + Today's review waves 1–3. Today's review uses the budget of the
// course you're working on tonight: the one with homework done today, else Tonight's homework,
// else the course you studied last. Built-in groups use the default.
// Busy nights (Part 5, lib/events.ts): the course's busyBudget, and only wave 1 is required.

export type TonightBudget = {
  groupId: string | null;   // whose budget (null = default)
  courseName: string | null;
  budgetMin: number;
  vocabMin: number;          // the course's Vocab time (busy or not): the review limits scale with it
  spentMin: number;         // homework + review already done today
  homeworkLeftMin: number;  // Tonight's homework still to do
  leftSec: number;          // time left for review (never below 0)
  secPerCard: number;       // your real seconds per review card
  busy: CourseEvent | null; // tonight is a busy night before this project / presentation (Part 5)
  catchUp: boolean;         // a weekend Catch-up is offered today
  catchUpMin: number;
  rest: RestNight | null;   // Batch 8: no course active tonight (a break, or every course over): a few minutes of review
};

function budgetCourse(): string | null {
  const done = homeworkDoneToday();
  if (done && isUserGroup(done.groupId)) return done.groupId;
  const t = tonight();
  if (t) return t.groupId;
  // The course studied last (not a paused one: its settings rest too)
  const last = db.getAllSync<{ group_id: string }>(
    `SELECT group_id FROM homework_sessions WHERE kind IN ('unit', 'tricky') GROUP BY group_id ORDER BY MAX(updated_at) DESC`,
  ).find((r) => courseState(r.group_id) !== 'stop');
  return last && isUserGroup(last.group_id) ? last.group_id : null;
}

export function tonightBudget(): TonightBudget {
  const groupId = budgetCourse();
  const s = getCourseSettings(groupId ?? '');
  const rest = restNight();
  const busy = rest ? null : busyTonight();
  const budgetMin = rest ? rest.min : busy ? getCourseSettings(busy.groupId).busyBudget : s.vocabBudget; // the busy class's setting
  const spent = spentTodaySec();
  const t = tonight();
  // Homework you'll still do tonight (not counted if it was started on an earlier day and is left over)
  const homeworkLeftMin = t && t.groupId === groupId && !rest ? t.minutes : 0;
  const leftSec = Math.max(0, budgetMin * 60 - spent - homeworkLeftMin * 60);
  return {
    groupId,
    courseName: groupId ? (getGroups().find((g) => g.id === groupId)?.name ?? null) : null,
    budgetMin,
    vocabMin: rest ? 45 : s.vocabBudget, // a rest night's blocks aren't scaled by the course's Vocab time
    spentMin: Math.round(spent / 60),
    homeworkLeftMin,
    leftSec,
    secPerCard: reviewSecondsPerCard(),
    busy,
    catchUp: !rest && catchUpDay() && !catchUpSkipped(),
    catchUpMin: s.catchUpMin,
    rest,
  };
}

// Today's review across every group (Home), with tonight's minutes per block (night.ts, study schedule Batch 2).
// Exam words: today's prep words (lib/prep.ts, already capped per day) are
// wave 0 · Exam words, their own block with its own limit (busy and comeback nights keep them). They're
// inside the review limit (bot findings Batch 3): the ones past it are offered as the optional bonus
// (`examExtra`). The planner's extra words aren't here: they're their own block (extra-plan.ts).
// Make-ups (Batch 6, lib/makeup.ts): the cards of a "make it up now" session are held out. A spread one holds
// nothing (study schedule Batch 5): its cards are due anyway, so the blocks take them most-at-risk first.
export function todaysWaves(allWords: Word[]) {
  const b = tonightBudget();
  const hold = heldForMakeup();
  const night: { limits: Limits | null } = { limits: null };
  const kind = b.rest ? 'rest' : b.busy ? 'busy' : firstNightBack() ? 'comeback' : 'normal';
  // The mock test or its retest (mock test Part 3, lib/mock-plan.ts): a normal night only. The mock test's night
  // has no Exam words block: the test takes its place (prep spreads those words over the nights left)
  const mock = kind === 'normal' ? mockTonight() : null;
  const noExamWords = mock?.kind === 'first';
  const caps = capsFor({
    nightMin: b.budgetMin, vocabMin: b.vocabMin, homeworkMin: b.rest ? 0 : homeworkMinutes(), secPerCard: b.secPerCard,
    kind: () => kind,
    mock: () => (mock ? mock.minutes * 60 : 0),
    catchup: catchupDemand, // late homework's words (Batch 4)
    early: earlyDemand, // words due during a trip, the nights before it (Batch 5)
    ahead: !b.busy && !!coursePlan(b.groupId)?.ahead, // 2 good real grades in a row (Batch 6)
  }, night);
  // Batch 8 (course-state.ts): stopped courses out, light courses only on their days, no new words from a resting course
  const w = buildWaves(tonightWords(allWords), null, b.secPerCard, false, {
    wholePile: true,
    hold,
    caps,
    exam: () => ({ ids: noExamWords ? [] : prepLeftToday().map((i) => i.id) }),
  });
  return { ...w, budget: b, limits: night.limits, mock };
}
