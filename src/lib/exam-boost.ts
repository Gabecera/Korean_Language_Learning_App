// "Add 5 min tonight" (Part 3c-3, docs/plans/exam-boost.md): which exams have extra minutes on.
// Phone only (localStorage `examBoost`): { [examId]: Boost }. The math and the night's words are in
// exam-projection.ts; this file only stores the choice.

export type Boost = {
  minutes: number;   // 1–30 (Batch 6: a slider; before, 5 or 10)
  since: number;
  day?: number;      // the day `ids` were picked (local midnight)
  ids?: string[];    // that night's words, fixed for the day
  offDay?: number;   // switched itself off that day (back on track): the card says so, then it's gone
};

const KEY = 'examBoost';
export const MAX_BOOST_MIN = 30; // the exam page's slider: 0–30 extra minutes a night (Batch 6)

const SEC_PER_WORD = 20; // as prep's PREP.secondsPerWord (not imported: prep.ts reads night.ts, which reads this file)
export const wordsPerNight = (minutes: number) => Math.round((minutes * 60) / SEC_PER_WORD);

export function allBoosts(): Record<string, Boost> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Boost>;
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
