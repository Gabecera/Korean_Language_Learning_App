import { dataVersion } from './data-version';
import { goalShare, onForgetProjections, realResults } from './exam-projection';
import { getGroups } from './groups';
import { studyDay } from './day';
import { partOn } from './sched-parts';
import { setRecallFor } from './scheduler';
import { getTargetRecall } from './settings';
import { t } from './i18n';

// Study schedule Batch 6: how a course's real grades change its nights. Only real grades count (a typed
// score, or a quiz's marked misses), never the app's guess, which runs high.
//   - A real grade under the course's target: words come back a little sooner. Target recall for its words
//     goes up one step (90 → 93 → 95, never above 95); a grade at or above the target takes a step back.
//   - Ahead: the last 2 real grades at or above the target = shorter nights (night.ts: Keep fresh 4 min,
//     Tricky 7 min instead of 7 and 10). One grade under the target ends it.
// Worked out from the results each time, oldest first, so nothing is stored or synced: restore, Undo of a
// score and a moved exam just work.

export type CoursePlan = { step: 0 | 1 | 2; recall: number; ahead: boolean; results: number };

const STEP_UP = [0, 3, 5]; // added to your Target recall, capped at 95
const MAX_RECALL = 95;
// Kept for the study day and until the words, groups or course settings change (dataVersion) or Target recall
// does; saving a result (score, quiz misses, "I didn't miss any") calls forgetProjections, which clears it
let cache: { key: string; plans: Map<string, CoursePlan> } | null = null;

function allPlans(): Map<string, CoursePlan> {
  const base = getTargetRecall();
  const key = `${studyDay()}|${dataVersion()}|${base}`;
  if (cache?.key === key) return cache.plans;
  const plans = new Map<string, CoursePlan>();
  const steps = new Map<string, { step: number; ok: boolean[] }>();
  for (const r of realResults()) {
    const g = r.exam.groupId;
    const s = steps.get(g) ?? { step: 0, ok: [] };
    const ok = r.real >= goalShare(r.exam) - 1e-9;
    s.step = Math.max(0, Math.min(2, s.step + (ok ? -1 : 1)));
    s.ok.push(ok);
    steps.set(g, s);
  }
  for (const [g, s] of steps) {
    const step = (partOn('recall') ? s.step : 0) as 0 | 1 | 2;
    const ahead = partOn('ahead') && s.ok.length >= 2 && s.ok.at(-1)! && s.ok.at(-2)!;
    plans.set(g, { step, recall: Math.max(base, Math.min(MAX_RECALL, base + STEP_UP[step])), ahead, results: s.ok.length });
  }
  cache = { key, plans };
  return plans;
}

export function coursePlan(groupId: string | null | undefined): CoursePlan | null {
  return groupId ? allPlans().get(groupId) ?? null : null;
}
export function forgetCoursePlans() {
  cache = null;
}
onForgetProjections(forgetCoursePlans); // a real result changed

// The word → course map for the scheduler (getGroups is cached until the words change)
let owner: { v: number; map: Map<string, string> } | null = null;
function courseOfWord(wordId: string): string | null {
  if (owner?.v !== dataVersion()) {
    const map = new Map<string, string>();
    for (const g of getGroups()) for (const w of g.words) if (!w.homeGroupId) map.set(w.id, g.id); // its home course
    owner = { v: dataVersion(), map };
  }
  return owner.map.get(wordId) ?? null;
}

// scheduler.ts asks this for a word's Target recall when it plans the next review (registered at import,
// so scheduler.ts imports nothing back)
setRecallFor((wordId) => {
  const p = coursePlan(courseOfWord(wordId));
  return p && p.step > 0 ? p.recall : null;
});

// Home's one quiet line (part 5): on the first 3 study days after a course's plan changes. Seen states are
// kept per course in localStorage `coursePlan.seen` ({ state, since }).
const SEEN_KEY = 'coursePlan.seen';
const SHOW_DAYS = 3;
export function planLine(groupId: string | null): string | null {
  const p = coursePlan(groupId);
  if (!groupId) return null;
  const state = !p ? 'normal' : p.step > 0 ? `sooner${p.step}` : p.ahead ? 'ahead' : 'normal';
  let seen: Record<string, { state: string; since: number }> = {};
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}'); } catch { /* start fresh */ }
  const today = studyDay();
  const was = seen[groupId];
  if (!was || was.state !== state) {
    seen[groupId] = { state, since: was ? today : 0 }; // the first look only records the state (no line)
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  }
  const since = seen[groupId].since;
  const days = Math.round((today - since) / 86_400_000);
  if (since <= 0 || days >= SHOW_DAYS) return null;
  if (state.startsWith('sooner')) return t('Words come back a little sooner until your next test.', '다음 시험까지 단어가 조금 더 자주 나와요.');
  if (state === 'ahead') return t('Two good grades in a row · a little less review each night.', '두 번 연속 좋은 성적이에요 · 매일 밤 복습이 조금 줄어요.');
  return null;
}
