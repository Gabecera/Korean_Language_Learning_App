import { isKept } from '../data/words';
import { getCourseSettings, pausedByHand } from './course-settings';
import { db, loadSavedCards } from './db';
import { studyDay, studyDayStart } from './day';
import { goalShare, realScore, quizWordsAt } from './exam-projection';
import { examHappenedAt, examMoment, examUnits, examWords, listExams, type Exam } from './exams';
import { letterOf, wholePct } from './grades';
import { recallChance } from './scheduler';
import { reviewSecondsPerCard } from './timing';
import { nowTricky } from './tricky';
import { listUnits, listUserGroups, type Unit } from './user-words';
import { stillMissed, weakWords } from './weak-words';

// "To reach your goal" (the Tonight screen, Dec 16): a unit whose quiz came back under the course's Target grade
// (a real result: a typed score, or missed words marked) gets its own optional review, as long as a midterm /
// final / other exam still to come covers that unit. Its words, in this order:
// 1. missed on a quiz or test, until you've been right on 2 different days since (weak-words.ts)
// 2. tricky now (tricky.ts)
// 3. shaky: your chance of remembering it on the big exam's day (no more reviews) under the course's prep
//    target (85%); never studied counts as 0
// at most GOAL_MAX words. The button starts /review?mode=goal (normal loop, the schedule updates, logged as
// prep for the big exam). Nothing here is ever required; tonight's plan doesn't change.

export const GOAL_MAX = 20;

export type UnitFix = {
  groupId: string;
  courseName: string;
  unit: Unit;
  quiz: Exam;
  real: number;        // the quiz's real result, 0–1
  goal: number;        // the course's target share
  target: Exam;        // the nearest upcoming midterm / final / other that covers the unit
  ids: string[];       // words to review, in order
  missed: number;
  tricky: number;
  shaky: number;
  gain: number;        // at most this many points on `target` if every word reaches the goal recall (0–1 share)
  minutes: number;
  doneToday: boolean;  // a goal review of this unit finished tonight
};

const DONE_KEY = (unitId: string) => `goalReview.${unitId}`;
export function markGoalReviewDone(unitId: string) {
  localStorage.setItem(DONE_KEY(unitId), String(studyDay()));
}

// "Fix your weak words" on the exam page of a midterm / final / other (Dec 18): one round over the WHOLE exam,
// up to GOAL_MAX words (/review?mode=goal&exam=): its weak words (weak-words.ts, missed on tests first), then
// the studied words you're most likely to forget by exam day. Words answered tonight are left out: a second
// answer the same day can't make a word less weak, so another round tonight brings the next ones.
// null = no weak word left to do tonight.
export type ExamFix = { ids: string[]; weak: number; minutes: number };
export function examFix(e: Exam): ExamFix | null {
  if (pausedByHand(e.groupId)) return null;
  const tonight = new Set(db.getAllSync<{ word_id: string }>("SELECT DISTINCT word_id FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ?", [studyDayStart()]).map((r) => r.word_id));
  const ids = weakWords(e).map((w) => w.word.id).filter((id) => !tonight.has(id)).slice(0, GOAL_MAX);
  const weak = ids.length;
  if (!weak) return null;
  if (weak < GOAL_MAX) {
    const saved = loadSavedCards();
    const at = Math.max(examMoment(e) ?? 0, Date.now());
    const have = new Set(ids);
    ids.push(...examWords(e)
      .filter((w) => isKept(w) && saved.has(w.id) && !have.has(w.id) && !tonight.has(w.id))
      .map((w) => ({ id: w.id, r: recallChance(saved.get(w.id)!.fsrs, at) }))
      .sort((a, b) => a.r - b.r)
      .slice(0, GOAL_MAX - weak)
      .map((x) => x.id));
  }
  return { ids, weak, minutes: Math.max(1, Math.round((ids.length * reviewSecondsPerCard()) / 60)) };
}

export function goalReviews(): UnitFix[] {
  const now = Date.now();
  const today = studyDay();
  const saved = loadSavedCards();
  const tricky = nowTricky();
  const still = stillMissed();
  const sec = reviewSecondsPerCard();
  const out: UnitFix[] = [];
  for (const g of listUserGroups()) {
    if (pausedByHand(g.id)) continue;
    const exams = listExams(g.id);
    const big = exams.filter((e) => e.kind !== 'quiz' && e.date !== null && e.date >= today);
    if (!big.length) continue;
    const units = listUnits(g.id);
    const goal = goalShare({ groupId: g.id });
    const prepTarget = getCourseSettings(g.id).prepTarget / 100;
    const best = new Map<string, UnitFix>(); // per unit: the worst quiz
    for (const quiz of exams) {
      if (quiz.kind !== 'quiz' || quiz.date === null) continue;
      const over = examHappenedAt(quiz);
      if (over === null || over > now) continue;
      const real = realScore(quiz);
      if (real === null || real >= goal) continue;
      const words = quizWordsAt(quiz).filter(isKept);
      for (const unit of examUnits(quiz, units)) {
        const target = big.find((e) => examUnits(e, units).some((u) => u.id === unit.id));
        if (!target) continue;
        const prev = best.get(unit.id);
        if (prev && prev.real <= real) continue;
        const at = examMoment(target) ?? now;
        const inUnit = words.filter((w) => w.unitId === unit.id);
        const recall = (id: string) => { const c = saved.get(id); return c ? recallChance(c.fsrs, at) : 0; };
        const missed = inUnit.filter((w) => still.has(w.id)).map((w) => w.id);
        const trick = inUnit.filter((w) => tricky.has(w.id) && !missed.includes(w.id)).map((w) => w.id);
        const shaky = inUnit
          .filter((w) => !missed.includes(w.id) && !trick.includes(w.id))
          .map((w) => ({ id: w.id, r: recall(w.id) }))
          .filter((x) => x.r < prepTarget)
          .sort((a, b) => a.r - b.r)
          .map((x) => x.id);
        const ids = [...missed, ...trick, ...shaky].slice(0, GOAL_MAX);
        if (!ids.length) { best.delete(unit.id); continue; }
        const bigWords = Math.max(1, examWords(target).filter(isKept).length);
        const gain = ids.reduce((a, id) => a + Math.max(0, goal - recall(id)), 0) / bigWords;
        best.set(unit.id, {
          groupId: g.id, courseName: g.name, unit, quiz, real, goal, target, ids,
          missed: Math.min(missed.length, ids.length),
          tricky: Math.max(0, Math.min(trick.length, ids.length - missed.length)),
          shaky: Math.max(0, ids.length - missed.length - trick.length),
          gain,
          minutes: Math.max(1, Math.round((ids.length * 1.4 * sec) / 60)), // misses come back once or so
          doneToday: Number(localStorage.getItem(DONE_KEY(unit.id)) ?? 0) === today,
        });
      }
    }
    out.push(...best.values());
  }
  return out.sort((a, b) => (a.target.date ?? 0) - (b.target.date ?? 0) || a.real - b.real || a.unit.position - b.unit.position);
}

// The words of one unit's review, worked out when the session opens
export function goalReviewFor(unitId: string): UnitFix | null {
  return goalReviews().find((f) => f.unit.id === unitId) ?? null;
}

export const gradeLine = (f: UnitFix) => `${letterOf(f.real)} · ${wholePct(f.real)}%`;
