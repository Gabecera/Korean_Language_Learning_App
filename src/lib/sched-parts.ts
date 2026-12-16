// Study schedule Batch 6 test switch: which parts are on, so the simulator can run each one alone.
// localStorage `dev.schedParts` = a comma list ('recall,ahead'); unset = every part on. Nothing in the app sets
// it (no button anywhere): only the simulator does (sim.mjs --parts).
export type SchedPart = 'goal' | 'recall' | 'ahead' | 'known' | 'thirdmiss'; // thirdmiss = Batch 7's question
const KEY = 'dev.schedParts';

export function partOn(part: SchedPart): boolean {
  const v = localStorage.getItem(KEY);
  return v === null || v.split(',').includes(part);
}
