import { State } from 'ts-fsrs';

import { loadSavedCards } from './db';
import { allWords } from './groups';
import { studyDay } from './day';
import { t } from './i18n';
import { getCompanion, getGrowthBaseline, getMaxStage, getMaxStep, getStepShown, setGrowthBaseline, setMaxStage, setMaxStep, setStepShown, type Companion } from './settings';
import { isDev } from './dev';

// The growth system (docs/plans/simple-home-and-add.md, "Growth system").
// What makes it grow: words remembered = words that graduated in FSRS and hold for 3+ weeks
// (state Review, stability ≥ 21 days). Not minutes, streaks or taps.
// It never shrinks: the highest stage reached is saved (app_settings `growthMaxStage`), so a
// lapsed word can dip the count but never the stage.

export const REMEMBERED_STABILITY_DAYS = 21;

// Where each word stands in memory (the set pages' New · Learning · Remembered strip, like Quizlet's
// buckets but by the same rule as growth): new = never studied, remembered = state Review with
// stability ≥ 21 days, learning = everything in between (including words that slipped back).
export type MemoryStage = 'new' | 'learning' | 'remembered';
export function memoryStages(ids: string[]): Map<string, MemoryStage> {
  const saved = loadSavedCards();
  const out = new Map<string, MemoryStage>();
  for (const id of ids) {
    const s = saved.get(id);
    let stage: MemoryStage = 'new';
    if (s) {
      try {
        const card = JSON.parse(s.fsrs) as { state?: number; stability?: number };
        stage = card.state === State.New ? 'new'
          : card.state === State.Review && (card.stability ?? 0) >= REMEMBERED_STABILITY_DAYS ? 'remembered' : 'learning';
      } catch {
        stage = 'learning';
      }
    }
    out.set(id, stage);
  }
  return out;
}

// Words remembered to reach each stage. Tune here. Dec 13: lowered from 0/50/150/450/900, which a one-term
// class (100–300 words) never got past: in the simulator Rosa and Marcus stayed seeds all term. A word only
// counts after ~3 weeks, so nobody moves in the first 2–3 weeks; with these, most bots sprout in weeks 2–4
// and reach Sapling during the term, and the top stays a long-term goal (Danny: day ~50 of 85).
export const STAGES: { min: number; plant: [string, string]; warrior: [string, string] }[] = [
  { min: 0, plant: ['씨앗', 'Seed'], warrior: ['수련생', 'Trainee'] },
  { min: 10, plant: ['새싹', 'Sprout'], warrior: ['검객', 'Swordsman'] },
  { min: 30, plant: ['묘목', 'Sapling'], warrior: ['무사', 'Warrior'] },
  { min: 100, plant: ['나무', 'Tree'], warrior: ['장수', 'Commander'] },
  { min: 400, plant: ['꽃나무', 'Blossom tree'], warrior: ['장군', 'General'] },
];

// Small steps inside stage 1 only, so a new student sees a change in the first week: words "safe for a week"
// = state Review with stability ≥ 7 days. The plant's seed cracks, shoots and opens a leaf; the warrior's
// belt goes white → yellow → green → blue. Like the stage, a step never goes back (app_settings `growthMaxStep`).
export const SAFE_STABILITY_DAYS = 7;
export type GrowthStep = 0 | 1 | 2 | 3;
// plant / warrior = what VoiceOver says, line = shown once when the step is reached (step-moment.tsx)
export const STEPS: { min: number; plant: string; warrior: string; line: Record<Companion, string> }[] = [
  { min: 0, plant: t('Seed', '씨앗'), warrior: t('Trainee with a white belt', '흰 띠를 맨 수련생'), line: { plant: '', warrior: '' } },
  { min: 1, plant: t('Seed, cracked open', '껍질이 갈라진 씨앗'), warrior: t('Trainee with a yellow belt', '노란 띠를 맨 수련생'),
    line: { plant: t('Your seed cracked open', '씨앗 껍질이 갈라졌어요'), warrior: t('You earned your yellow belt', '노란 띠를 땄어요') } },
  { min: 5, plant: t('Seed with a pale shoot', '연한 싹이 올라온 씨앗'), warrior: t('Trainee with a green belt', '초록 띠를 맨 수련생'),
    line: { plant: t('A shoot is coming up', '싹이 올라오고 있어요'), warrior: t('You earned your green belt', '초록 띠를 땄어요') } },
  { min: 10, plant: t('Seed with its first green leaf', '첫 초록 잎이 난 씨앗'), warrior: t('Trainee with a blue belt', '파란 띠를 맨 수련생'),
    line: { plant: t('Your first leaf', '첫 잎이 났어요'), warrior: t('You earned your blue belt', '파란 띠를 땄어요') } },
];

// Placeholder art until the Figma PNGs are exported to assets/growth/
export const PLACEHOLDER: Record<Companion, string[]> = {
  plant: ['🌰', '🌱', '🌿', '🌳', '🌸'], // no pot: they stand in the drawn pot (components/home/watering.tsx)
  warrior: ['🥋', '🤺', '🗡️', '🛡️', '⚔️'],
};

// Words that graduated in FSRS and hold for at least this many days
function stableCounts(): { safe: number; remembered: number } {
  const exists = new Set(allWords().map((w) => w.id));
  let safe = 0;
  let remembered = 0;
  for (const [id, saved] of loadSavedCards()) {
    if (!exists.has(id)) continue;
    try {
      const card = JSON.parse(saved.fsrs) as { state?: number; stability?: number };
      if (card.state !== State.Review) continue;
      if ((card.stability ?? 0) >= SAFE_STABILITY_DAYS) safe++;
      if ((card.stability ?? 0) >= REMEMBERED_STABILITY_DAYS) remembered++;
    } catch {
      // a broken card row doesn't count
    }
  }
  return { safe, remembered };
}
export const rememberedCount = (): number => stableCounts().remembered;
export const safeCount = (): number => stableCounts().safe;

export type Growth = {
  companion: Companion;
  stage: number;          // 1–5, never lower than before
  step: GrowthStep | null; // the small step to draw inside stage 1 (the last one shown); null from stage 2 on
  newStep: GrowthStep | null; // a higher step reached whose moment hasn't played yet (useStepMoment plays it)
  name: [string, string]; // ['묘목', 'Sapling']
  art: string;            // placeholder emoji
  remembered: number;
  safe: number;           // words safe for a week (7+ days): Home's line in stage 1
  today: number;          // gained today, remembered or (stage 1) safe words (never negative; Home shows "+3 today" only when > 0)
  stageUp: boolean;       // the stage went up just now (celebrate once)
};

// Dev only (Settings → Developer tools → Preview plant stage): show this stage (1–5) instead of the real
// one. Nothing is saved: the real highest stage and the "stage up" moment are left alone.
const PREVIEW_STAGE_KEY = 'dev.growthStage';
export const getPreviewStage = (): number | null => {
  if (!isDev()) return null;
  const n = Number(localStorage.getItem(PREVIEW_STAGE_KEY));
  return n >= 1 && n <= STAGES.length ? n : null;
};
const PREVIEW_STEP_KEY = 'dev.growthStep'; // which step, while stage 1 is previewed
export const getPreviewStep = (): GrowthStep => asStep(Number(localStorage.getItem(PREVIEW_STEP_KEY)));
export function setPreviewStage(stage: number | null, step: GrowthStep = 0) {
  if (stage) localStorage.setItem(PREVIEW_STAGE_KEY, String(stage));
  else localStorage.removeItem(PREVIEW_STAGE_KEY);
  localStorage.setItem(PREVIEW_STEP_KEY, String(step));
}
const asStep = (n: number): GrowthStep => (n === 1 || n === 2 || n === 3 ? n : 0);

// The companion as it was last worked out, without counting words (Settings, Choose what grows)
export function growthLook(): { stage: number; step: GrowthStep | null } {
  const preview = getPreviewStage();
  const stage = preview ?? getMaxStage();
  return { stage, step: stage > 1 ? null : preview ? getPreviewStep() : asStep(getStepShown()) };
}
// Dev only: pretend this step was just reached, so its moment plays once on Home (Developer tools). Saves nothing.
const PREVIEW_MOMENT_KEY = 'dev.growthMoment';
export function setPreviewMoment(step: GrowthStep) {
  localStorage.setItem(PREVIEW_MOMENT_KEY, String(step));
}
const getPreviewMoment = (): GrowthStep => (isDev() ? asStep(Number(localStorage.getItem(PREVIEW_MOMENT_KEY))) : 0);

// A step's moment just played: every screen draws the new step from now on
export function markStepShown(step: GrowthStep) {
  if (getPreviewMoment()) localStorage.removeItem(PREVIEW_MOMENT_KEY);
  else setStepShown(step);
}

// What VoiceOver says for the companion: its stage, or inside stage 1 its step
export function growthLabel(g: Pick<Growth, 'companion' | 'step' | 'name'>): string {
  return g.step === null ? t(g.name[1], g.name[0]) : STEPS[g.step][g.companion];
}

export function growth(): Growth {
  const companion = getCompanion();
  const { safe, remembered } = stableCounts();
  let byCount = 1;
  STAGES.forEach((s, i) => { if (remembered >= s.min) byCount = i + 1; });
  const before = getMaxStage();
  const stage = Math.max(before, byCount);
  if (stage > before) setMaxStage(stage);
  let step: GrowthStep | null = null;
  let newStep: GrowthStep | null = null;
  if (stage === 1) {
    const had = getMaxStep();
    const reached = STEPS.reduce((n, s, i) => (safe >= s.min ? i : n), 0);
    if (reached > had) setMaxStep(reached);
    const top = Math.max(had, reached);
    step = asStep(getStepShown());
    if (top > step) newStep = asStep(top); // two at once: only the higher one
  }
  // Today's gain = now minus the count at the first look today. No bar toward the next stage:
  // a bar you can't fill in a day felt like falling short every night (Gabe, Dec 2026).
  const day = studyDay(); // a day key
  const base = getGrowthBaseline();
  if (!base || base.day !== day) setGrowthBaseline(day, remembered, safe);
  else if (base.safe === null) setGrowthBaseline(day, base.count, safe); // saved before safe words were counted
  const since = (now: number, then: number | null) => (base && base.day === day && then !== null ? Math.max(0, now - then) : 0);
  const gained = since(remembered, base?.count ?? null);
  const gainedSafe = since(safe, base?.safe ?? null);
  const moment = getPreviewMoment();
  if (moment) {
    return { companion, stage: 1, step: asStep(moment - 1), newStep: moment, name: STAGES[0][companion], art: PLACEHOLDER[companion][0], remembered, safe, today: gainedSafe, stageUp: false };
  }
  const preview = getPreviewStage();
  if (preview) {
    const p = STAGES[preview - 1];
    return { companion, stage: preview, step: preview === 1 ? getPreviewStep() : null, newStep: null, name: p[companion], art: PLACEHOLDER[companion][preview - 1], remembered, safe, today: preview === 1 ? gainedSafe : gained, stageUp: false };
  }
  const here = STAGES[stage - 1];
  return { companion, stage, step, newStep, name: here[companion], art: PLACEHOLDER[companion][stage - 1], remembered, safe, today: stage === 1 ? gainedSafe : gained, stageUp: stage > before };
}
