// Extra minutes a night for an exam (the planner, /exam-plan, Dec 18; before it, a slider): what's stored.
// Phone only (localStorage `examBoost`): { [examId]: Boost }. Which words come up on which night is worked out in
// extra-plan.ts; this file only keeps the choice.

// What to study: weak words, other words from past units, and which units (null = all of them)
export type PlanChoice = { weak: boolean; past: boolean; units: string[] | null };
export const ALL_CHOICES: PlanChoice = { weak: true, past: true, units: null };

export type Boost = {
  minutes: number;         // 1–30 a night
  since: number;           // when it was added: a word's nights count from then
  choice?: PlanChoice;     // missing = added with the old slider: everything
  known?: Record<string, number>; // weak word → the study day it joined the plan: its nights count from that day
  day?: number;            // the study day `ids` were picked
  ids?: string[];          // that night's words, fixed for the night
  done?: { day: number; ids: string[] }; // the plan changed mid-night: these were already done and still count
};

const KEY = 'examBoost';
export const MAX_BOOST_MIN = 30;

export function allBoosts(): Record<string, Boost> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Boost & { offDay?: number }>;
    // offDay: the old slider had switched itself off that day
    return Object.fromEntries(Object.entries(all).filter(([, b]) => b.offDay === undefined));
  } catch {
    return {};
  }
}

function save(all: Record<string, Boost>) {
  if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all));
  else localStorage.removeItem(KEY);
}

export function getBoost(examId: string): Boost | null {
  return allBoosts()[examId] ?? null;
}

export function putBoost(examId: string, b: Boost) {
  save({ ...allBoosts(), [examId]: b });
}

export function removeBoost(examId: string) {
  const all = allBoosts();
  delete all[examId];
  save(all);
}
