import { isKept } from '../data/words';
import { pausedByHand } from './course-settings';
import { dayStart, studyDay, studyDayStart } from './day';
import { db, loadSavedCards } from './db';
import { awayDays } from './events';
import { ALL_CHOICES, allBoosts, getBoost, getDone, putBoost, putDone, removeBoost, type Boost, type PlanChoice } from './exam-boost';
import { examHappenedAt, examMoment, examUnits, examWords, getExam, listExams, type Exam } from './exams';
import { allWords } from './groups';
import { recallChance } from './scheduler';
import { reviewSecondsPerCard } from './timing';
import { listUnits } from './user-words';
import { weakWords } from './weak-words';

// Plan extra study (Dec 18): extra minutes a night for one exam, on words you choose. The planner (/exam-plan)
// and each night's words come from the same `planWith`, so what the planner shows is what the nights do:
//   1. weak words (weak-words.ts), each on 2 different nights, with a day between when that still fits
//   2. then the exam's other studied words ("past units"), 1 night each, the ones most likely forgotten by exam
//      day first
// A night a word was answered anywhere else (a normal review, homework…) counts as one of its nights, from the
// day the plan was added. Worked out again every night: a skipped night, an away day or a new weak word just
// changes the nights after it. Nothing here touches the normal reviews: the words are their own block
// ("Extra for Final", night.ts nightPlan), in their own session (/review?mode=extra&exam=).

const DAY = 86_400_000;
export const WEAK_TIMES = 2;

type Item = { id: string; unit: string; seen: number; last: number | null }; // seen = nights so far, last = the latest one
export type PlanKit = {
  exam: Exam;
  nights: number[];   // study days left, tonight through the night before the exam, away days left out
  sec: number;        // your real seconds per card
  times: number;      // nights each weak word gets: 2, or 1 when there's only one night in all
  weak: Item[];       // missed on tests first
  owed: Item[];       // weak when the plan took them, not any more, but not on 2 nights yet: still get those, uncounted
  past: Item[];       // most likely forgotten first
  doneTonight: number; // extra words already done tonight: they count toward tonight's minutes
};

export const choiceOf = (b: Boost | null): PlanChoice => b?.choice ?? ALL_CHOICES;

// Words answered since a time, with the nights (any mode but a paper quiz's marked misses)
function nightsSeen(since: number): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const r of db.getAllSync<{ word_id: string; reviewed_at: number }>(
    "SELECT word_id, reviewed_at FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ?", [studyDayStart(since)],
  )) {
    if (!out.has(r.word_id)) out.set(r.word_id, new Set());
    out.get(r.word_id)!.add(studyDay(r.reviewed_at));
  }
  return out;
}
const answeredTonight = () => new Set(nightsSeen(Date.now()).keys());

export function nightsLeft(e: Exam): number[] {
  if (e.date === null) return [];
  const away = awayDays();
  const out: number[] = [];
  for (let d = studyDay(); d < dayStart(e.date); d = dayStart(d + 1.5 * DAY)) if (!away.has(d)) out.push(d);
  return out;
}

// This exam's extra words already done tonight, also under a plan that was changed or turned off since
function doneTonight(examId: string, b: Boost | null): string[] {
  const today = studyDay();
  const answered = answeredTonight();
  const ids = [...getDone(examId, today), ...(b?.day === today ? b.ids ?? [] : [])];
  return [...new Set(ids)].filter((id) => answered.has(id));
}

// tonight = words that come up tonight anyway (the reviews): never picked tonight, and tonight counts for them.
// null = no date, or no night left
export function planKit(e: Exam, tonight: Set<string> = new Set()): PlanKit | null {
  const nights = nightsLeft(e);
  if (!nights.length) return null;
  const b = getBoost(e.id);
  const today = studyDay();
  const since = b?.since ?? Date.now();
  const saved = loadSavedCards();
  const seen = nightsSeen(since);
  // from = the night a word joined the plan: nights before that don't count for it
  const item = (id: string, unit: string, from = 0): Item => {
    const days = [...(seen.get(id) ?? [])];
    if (tonight.has(id) && !days.includes(today)) days.push(today);
    return { id, unit, seen: days.filter((d) => d >= from).length, last: days.length ? Math.max(...days) : null };
  };
  // Weak from the start counts from the plan's start; a word that got weak later gets its own nights
  const weak = weakWords(e).map(({ word }) => item(word.id, word.unitId ?? '', b?.known ? b.known[word.id] ?? today : 0));
  const isWeak = new Set(weak.map((w) => w.id));
  const started = nights.length + (b && studyDay(b.since) < today ? 1 : 0); // a plan already running had a night before
  const times = Math.min(WEAK_TIMES, started);
  // One right answer can end "weak" (a tricky word turns improving): the plan promised it 2 nights, so it keeps them
  const owed = examWords(e).filter((w) => isKept(w) && b?.known?.[w.id] !== undefined && !isWeak.has(w.id))
    .map((w) => item(w.id, w.unitId ?? '', b!.known![w.id])).filter((x) => x.seen < times);
  owed.forEach((x) => isWeak.add(x.id));
  const at = Math.max(examMoment(e) ?? 0, Date.now());
  const past = examWords(e)
    .filter((w) => isKept(w) && saved.has(w.id) && !isWeak.has(w.id))
    .map((w) => ({ w, r: recallChance(saved.get(w.id)!.fsrs, at) }))
    .sort((a, x) => a.r - x.r)
    .map(({ w }) => item(w.id, w.unitId ?? ''));
  return { exam: e, nights, sec: Math.max(1, reviewSecondsPerCard()), times, weak, owed, past, doneTonight: doneTonight(e.id, b).length };
}

export type PlanResult = {
  weakTotal: number; weakCovered: number;  // covered = comes up `times` nights before the exam
  pastTotal: number; pastCovered: number;  // covered = comes up once
  picks: string[][];                       // the words of each night in kit.nights
};

// Which words come up on which night with this many extra minutes
export function planWith(kit: PlanKit, choice: PlanChoice, minutes: number): PlanResult {
  const units = choice.units ? new Set(choice.units) : null;
  const mine = (x: Item) => !units || units.has(x.unit);
  const weak = choice.weak ? kit.weak.filter(mine) : [];
  const owed = choice.weak ? kit.owed.filter(mine) : [];
  const due = [...owed, ...weak]; // what gets its nights; only `weak` is counted
  const past = choice.past ? kit.past.filter(mine) : [];
  const cap = minutes > 0 ? Math.max(1, Math.floor((minutes * 60) / kit.sec)) : 0;
  const tonightIn = kit.nights[0] === studyDay();
  const roomOf = (i: number) => Math.max(0, cap - (i === 0 && tonightIn ? kit.doneTonight : 0));
  const readyOn = (x: { last: number | null }, night: number, gap: number) => x.last === null || night - x.last >= (gap - 0.5) * DAY;

  // Weak words that can be covered in full with these minutes, in their order; the others still fill empty places
  let slots = kit.nights.reduce((a, _, i) => a + roomOf(i), 0);
  const full = new Set<string>();
  for (const w of due) {
    const need = kit.times - w.seen;
    if (need <= 0) continue;
    if (need > kit.nights.filter((n) => readyOn(w, n, 1)).length) continue;
    if (need > slots) break;
    slots -= need;
    full.add(w.id);
  }

  const run = (gap: number): PlanResult => {
    const state = new Map<string, { seen: number; last: number | null }>([...due, ...past].map((x) => [x.id, { seen: x.seen, last: x.last }]));
    let first = due.filter((w) => full.has(w.id) && kit.times - w.seen >= 2).map((w) => w.id); // 2 nights to go
    let last = due.filter((w) => full.has(w.id) && kit.times - w.seen === 1)                  // 1 night to go
      .sort((a, b) => (a.last ?? 0) - (b.last ?? 0)).map((w) => w.id);
    let others = due.filter((w) => !full.has(w.id) && w.seen < kit.times).map((w) => w.id);
    let once = past.filter((w) => w.seen < 1).map((w) => w.id);
    const picks = kit.nights.map((night, i) => {
      let room = roomOf(i);
      const tonight: string[] = [];
      const take = (list: string[], g: number): string[] => {
        if (room <= 0) return list;
        const rest: string[] = [];
        for (const id of list) {
          const s = state.get(id)!;
          if (room > 0 && readyOn(s, night, g)) {
            tonight.push(id);
            s.seen++;
            s.last = night;
            room--;
          } else rest.push(id);
        }
        return rest;
      };
      const before = first;
      first = take(first, 1);
      const left = new Set(first);
      const moved = before.filter((id) => !left.has(id));
      last = [...take(last, gap), ...moved];
      others = take(others, 1);
      once = take(once, 1);
      return tonight;
    });
    return {
      weakTotal: weak.length, weakCovered: weak.filter((w) => state.get(w.id)!.seen >= kit.times).length,
      pastTotal: past.length, pastCovered: past.filter((w) => state.get(w.id)!.seen >= 1).length, picks,
    };
  };
  // A day between a weak word's two nights, unless that would leave something out
  const spaced = run(2);
  if (spaced.weakCovered >= weak.filter((w) => w.seen >= kit.times || full.has(w.id)).length) return spaced;
  const close = run(1);
  return close.weakCovered > spaced.weakCovered ? close : spaced;
}

export const weakDone = (r: PlanResult) => r.weakCovered >= r.weakTotal;
export const allDone = (r: PlanResult) => weakDone(r) && r.pastCovered >= r.pastTotal;

// The fewest minutes a night (up to 4 hours) that do it; null = the nights left aren't enough. `max` = stop there
export function fewestMinutes(kit: PlanKit, choice: PlanChoice, enough: (r: PlanResult) => boolean, max = 240): number | null {
  if (!enough(planWith(kit, choice, max))) return null;
  let lo = 0;
  let hi = max;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (enough(planWith(kit, choice, mid))) hi = mid;
    else lo = mid;
  }
  return enough(planWith(kit, choice, 0)) ? 0 : hi;
}

// ---------- The plans that are on ----------

// Every exam with extra minutes on and a night left, nearest first. Over (or deleted) = the plan is gone; an exam
// whose date was taken away, or whose course you paused, keeps it, asleep.
export function activePlans(): { exam: Exam; b: Boost }[] {
  const out: { exam: Exam; b: Boost }[] = [];
  for (const [id, b] of Object.entries(allBoosts())) {
    const exam = getExam(id);
    const over = exam ? examHappenedAt(exam) : null;
    if (!exam || (over !== null && over <= Date.now())) removeBoost(id);
    else if (nightsLeft(exam).length && !pausedByHand(exam.groupId)) out.push({ exam, b });
  }
  return out.sort((a, b) => a.exam.date! - b.exam.date!);
}

// Before a plan is replaced: remember what was done tonight under it
const keepDone = (examId: string, b: Boost | null) => putDone(examId, studyDay(), doneTonight(examId, b));

// Add or change: what was done tonight still counts toward the new minutes. Returns the plan before (for Undo).
export function savePlan(e: Exam, minutes: number, choice: PlanChoice): Boost | null {
  const before = getBoost(e.id);
  keepDone(e.id, before);
  const known = noteKnown(e, before, planKit(e));
  putBoost(e.id, { minutes, choice, since: before?.since ?? Date.now(), known });
  return before;
}
// The plan's weak words, each with the night it joined; a word that stopped being weak and had its
// nights is forgotten, so if it comes back it starts over
function noteKnown(e: Exam, b: Boost | null, kit: PlanKit | null): Record<string, number> {
  const start = b?.known ? studyDay() : studyDay(b?.since);
  const ids = [...weakWords(e).map(({ word }) => word.id), ...(kit?.owed ?? []).map((x) => x.id)];
  return Object.fromEntries(ids.map((id) => [id, b?.known?.[id] ?? start]));
}
export function stopPlan(e: Exam): Boost | null {
  const before = getBoost(e.id);
  keepDone(e.id, before);
  removeBoost(e.id);
  return before;
}
// Undo: minutes, choices and tonight's words as they were. Answers are never touched.
export function restorePlan(e: Exam, before: Boost | null) {
  keepDone(e.id, getBoost(e.id));
  if (before) putBoost(e.id, before);
  else removeBoost(e.id);
}

// ---------- Tonight ----------

export type ExtraPart = { exam: Exam; cards: number; left: number; minutes: number; spentSec: number; done: boolean };

// Time in tonight's extra session: the gaps between its answers (night.ts's rule: over 2 min counts 15 s)
function spentOn(examId: string, ids: Set<string>): number {
  const rows = db.getAllSync<{ word_id: string; t: number }>(
    "SELECT word_id, reviewed_at AS t FROM review_log WHERE mode = 'prep' AND exam_id = ? AND reviewed_at >= ? ORDER BY reviewed_at", [examId, studyDayStart()],
  ).filter((r) => ids.has(r.word_id));
  let ms = 0;
  for (let i = 0; i < rows.length; i++) {
    const g = i === 0 ? 15_000 : rows[i].t - rows[i - 1].t;
    ms += g > 120_000 ? 15_000 : g;
  }
  return ms / 1000;
}

// Tonight's extra words for every plan, fixed the first time they're worked out that night. `reviews` = the words
// in tonight's reviews, never asked twice.
export function extraTonight(reviews: Set<string>): ExtraPart[] {
  const today = studyDay();
  const plans = activePlans().filter(({ exam }) => nightsLeft(exam)[0] === today);
  if (!plans.length) return [];
  const taken = new Set(reviews);
  const exists = new Set(allWords().filter(isKept).map((w) => w.id));
  const answered = answeredTonight();
  const out: ExtraPart[] = [];
  for (const { exam, b } of plans) {
    let ids = b.day === today && b.ids ? b.ids : null;
    if (!ids) {
      const kit = planKit(exam, taken);
      const done = doneTonight(exam.id, b);
      ids = [...done, ...(kit ? planWith(kit, choiceOf(b), b.minutes).picks[0] : [])];
      putBoost(exam.id, { ...b, known: noteKnown(exam, b, kit), day: today, ids });
    }
    ids.forEach((id) => taken.add(id));
    const mine = ids.filter((id) => exists.has(id));
    if (!mine.length) continue;
    const left = mine.filter((id) => !answered.has(id)).length;
    const spentSec = spentOn(exam.id, new Set(mine));
    out.push({
      exam, cards: mine.length, left, spentSec, done: left === 0,
      minutes: Math.max(1, Math.round((spentSec + left * reviewSecondsPerCard()) / 60)),
    });
  }
  return out;
}

// The review screen (mode=extra): tonight's extra words of this exam not answered yet
export function extraLeft(examId: string): string[] {
  const b = getBoost(examId);
  if (!b || b.day !== studyDay()) return [];
  const answered = answeredTonight();
  return (b.ids ?? []).filter((id) => !answered.has(id));
}

// Minutes the plans ask for on a coming study day (tomorrow's minutes, the reminder): only as many words as there are
export function extraOn(day: number): { min: number; words: number } {
  let sec = 0;
  let words = 0;
  for (const { exam, b } of activePlans()) {
    const kit = planKit(exam);
    const i = kit ? kit.nights.indexOf(day) : -1;
    if (!kit || i < 0) continue;
    const n = planWith(kit, choiceOf(b), b.minutes).picks[i].length;
    words += n;
    sec += n * kit.sec;
  }
  return { min: sec / 60, words };
}

// ---------- The exam page's row ----------

// Which exam the row plans for: a quiz plans for the next big exam that covers one of its units, else for itself
// (also when its own extra minutes are already on). null = no night left or no words
export function planTarget(e: Exam): Exam | null {
  if (e.date === null || pausedByHand(e.groupId)) return null;
  let target = e;
  if (e.kind === 'quiz' && !getBoost(e.id)) {
    const units = listUnits(e.groupId);
    const mine = new Set(examUnits(e, units).map((u) => u.id));
    target = listExams(e.groupId).find((x) => x.kind !== 'quiz' && x.date !== null && nightsLeft(x).length > 0
      && examUnits(x, units).some((u) => mine.has(u.id))) ?? e;
  }
  const kit = planKit(target);
  return kit && kit.weak.length + kit.past.length > 0 ? target : null;
}

// What a plan's minutes really go to
export function planCovers(e: Exam): { minutes: number; weak: boolean; past: boolean } | null {
  const b = getBoost(e.id);
  const kit = b ? planKit(e) : null;
  if (!b || !kit) return null;
  const picked = new Set(planWith(kit, choiceOf(b), b.minutes).picks.flat());
  return { minutes: b.minutes, weak: [...kit.weak, ...kit.owed].some((w) => picked.has(w.id)), past: kit.past.some((w) => picked.has(w.id)) };
}
