import { State } from 'ts-fsrs';

import { loadSavedCards } from './db';
import { allWords } from './groups';
import { studyDay } from './day';
import { josa, t } from './i18n';
import { getCompanion, getGrowthBaseline, getMaxStage, getMaxStep, getStageShown, getStepShown, setGrowthBaseline, setMaxStage, setMaxStep, setStageShown, setStepShown, type Companion } from './settings';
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
const asStep = (n: number): GrowthStep => (n === 1 || n === 2 || n === 3 ? n : 0);
// plant / warrior = what VoiceOver says, line = shown once when the step is reached (growth-moment.tsx)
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

// A look = a stage, and inside stage 1 its small step (null from stage 2 on)
export type GrowthLook = { stage: number; step: GrowthStep | null };
export type Growth = GrowthLook & { // the look to draw: the last one shown, never lower than before
  companion: Companion;
  next: GrowthLook | null; // a higher look reached whose moment hasn't played yet (useGrowthMoment plays it)
  name: [string, string]; // ['묘목', 'Sapling']
  art: string;            // placeholder emoji
  remembered: number;
  safe: number;           // words safe for a week (7+ days): Home's line in stages 1 and 2
  today: number;          // words newly remembered today (never negative; Home shows "+3 today" only when > 0)
  safeToday: number;      // the same for safe words (stage 1)
};

// The line when a look is reached: "Your first leaf", "Your plant is a sapling now", "You are a Warrior now"
export function growthLine(companion: Companion, look: GrowthLook): string {
  if (look.step !== null) return STEPS[look.step].line[companion];
  const [ko, en] = STAGES[look.stage - 1][companion];
  return companion === 'plant'
    ? t(`Your plant is a ${en.toLowerCase()} now`, `이제 ${josa(ko, '이에요', '예요')}`)
    : t(`You are a ${en} now`, `이제 ${josa(ko, '이에요', '예요')}`);
}
// The look just before this one (dev previews)
export const lookBefore = (l: GrowthLook): GrowthLook =>
  l.step ? { stage: 1, step: asStep(l.step - 1) } : l.stage <= 2 ? { stage: 1, step: 3 } : { stage: l.stage - 1, step: null };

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

// The companion as it was last worked out, without counting words (Settings, Choose what grows)
export function growthLook(): GrowthLook {
  const preview = getPreviewStage();
  const stage = preview ?? getStageShown() ?? getMaxStage();
  return { stage, step: stage > 1 ? null : preview ? getPreviewStep() : asStep(getStepShown()) };
}
// Dev only: pretend this look was just reached, so its moment plays once on Home (Developer tools). Saves nothing.
// Saved as "1.2" (stage 1, step 2) or "3" (stage 3)
const PREVIEW_MOMENT_KEY = 'dev.growthMoment';
export const lookKey = (l: GrowthLook) => (l.step ? `1.${l.step}` : String(l.stage));
export function lookFromKey(key: string | null | undefined): GrowthLook | null {
  const [stage, step] = (key ?? '').split('.').map(Number);
  if (stage === 1) return asStep(step) ? { stage, step: asStep(step) } : null;
  return stage >= 2 && stage <= STAGES.length ? { stage, step: null } : null;
}
export function setPreviewMoment(look: GrowthLook) {
  localStorage.setItem(PREVIEW_MOMENT_KEY, lookKey(look));
}
const getPreviewMoment = () => (isDev() ? lookFromKey(localStorage.getItem(PREVIEW_MOMENT_KEY)) : null);

// A look's moment just played: every screen draws it from now on
export function markGrowthShown(look: GrowthLook) {
  if (getPreviewMoment()) localStorage.removeItem(PREVIEW_MOMENT_KEY);
  else if (look.step !== null) setStepShown(look.step);
  else setStageShown(look.stage);
}

// What VoiceOver says for the companion: its stage, or inside stage 1 its step
export function growthLabel(g: Pick<Growth, 'companion' | 'step' | 'name'>): string {
  return g.step === null ? t(g.name[1], g.name[0]) : STEPS[g.step][g.companion];
}

// What to draw at a look (and its name)
export function withLook(g: Growth, look: GrowthLook): Growth {
  return { ...g, ...look, name: STAGES[look.stage - 1][g.companion], art: PLACEHOLDER[g.companion][look.stage - 1] };
}

export function growth(): Growth {
  const companion = getCompanion();
  const { safe, remembered } = stableCounts();
  let byCount = 1;
  STAGES.forEach((s, i) => { if (remembered >= s.min) byCount = i + 1; });
  const before = getMaxStage();
  const reached = Math.max(before, byCount);
  if (reached > before) setMaxStage(reached);
  // The first time after the update: the stage you already have isn't news
  let shown = getStageShown();
  if (shown === null) setStageShown(shown = before);
  const stepShown = asStep(getStepShown());
  // What's reached but not shown yet: only the highest (a stage outranks the steps inside stage 1)
  let next: GrowthLook | null = null;
  if (reached > shown) next = { stage: reached, step: null };
  if (reached === 1) {
    const had = getMaxStep();
    const top = Math.max(had, STEPS.reduce((n, s, i) => (safe >= s.min ? i : n), 0));
    if (top > had) setMaxStep(top);
    if (top > stepShown) next = { stage: 1, step: asStep(top) };
  }
  // Today's gain = now minus the count at the first look today. No bar toward the next stage:
  // a bar you can't fill in a day felt like falling short every night (Gabe, Dec 2026).
  const day = studyDay(); // a day key
  const base = getGrowthBaseline();
  if (!base || base.day !== day) setGrowthBaseline(day, remembered, safe);
  else if (base.safe === null) setGrowthBaseline(day, base.count, safe); // saved before safe words were counted
  const since = (now: number, then: number | null) => (base && base.day === day && then !== null ? Math.max(0, now - then) : 0);
  const g: Growth = {
    companion, stage: 1, step: 0, next, name: STAGES[0][companion], art: '', remembered, safe,
    today: since(remembered, base?.count ?? null), safeToday: since(safe, base?.safe ?? null),
  };
  const moment = getPreviewMoment();
  if (moment) return withLook({ ...g, next: moment }, lookBefore(moment));
  const preview = getPreviewStage();
  if (preview) return withLook({ ...g, next: null }, { stage: preview, step: preview === 1 ? getPreviewStep() : null });
  return withLook(g, { stage: shown, step: shown === 1 ? stepShown : null });
}
