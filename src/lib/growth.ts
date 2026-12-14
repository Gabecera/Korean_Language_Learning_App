import { State } from 'ts-fsrs';

import { loadSavedCards } from './db';
import { getGroups } from './groups';
import { startOfToday } from './scheduler';
import { getCompanion, getGrowthBaseline, getMaxStage, setGrowthBaseline, setMaxStage, type Companion } from './settings';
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

// Placeholder art until the Figma PNGs are exported to assets/growth/
export const PLACEHOLDER: Record<Companion, string[]> = {
  plant: ['🌰', '🌱', '🌿', '🌳', '🌸'], // no pot: they stand in the drawn pot (components/home/watering.tsx)
  warrior: ['🥋', '🤺', '🗡️', '🛡️', '⚔️'],
};

export function rememberedCount(): number {
  const exists = new Set(getGroups().flatMap((g) => g.words.map((w) => w.id)));
  let n = 0;
  for (const [id, saved] of loadSavedCards()) {
    if (!exists.has(id)) continue;
    try {
      const card = JSON.parse(saved.fsrs) as { state?: number; stability?: number };
      if (card.state === State.Review && (card.stability ?? 0) >= REMEMBERED_STABILITY_DAYS) n++;
    } catch {
      // a broken card row doesn't count
    }
  }
  return n;
}

export type Growth = {
  companion: Companion;
  stage: number;          // 1–5, never lower than before
  name: [string, string]; // ['묘목', 'Sapling']
  art: string;            // placeholder emoji
  remembered: number;
  today: number;          // words newly remembered today (never negative; Home shows "+3 today" only when > 0)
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
export function setPreviewStage(stage: number | null) {
  if (stage) localStorage.setItem(PREVIEW_STAGE_KEY, String(stage));
  else localStorage.removeItem(PREVIEW_STAGE_KEY);
}

export function growth(): Growth {
  const companion = getCompanion();
  const remembered = rememberedCount();
  let byCount = 1;
  STAGES.forEach((s, i) => { if (remembered >= s.min) byCount = i + 1; });
  const before = getMaxStage();
  const stage = Math.max(before, byCount);
  if (stage > before) setMaxStage(stage);
  // Today's gain = now minus the count at the first look today. No bar toward the next stage:
  // a bar you can't fill in a day felt like falling short every night (Gabe, Dec 2026).
  const day = startOfToday();
  const base = getGrowthBaseline();
  if (!base || base.day !== day) setGrowthBaseline(day, remembered);
  const gained = base && base.day === day ? Math.max(0, remembered - base.count) : 0;
  const preview = getPreviewStage();
  if (preview) {
    const p = STAGES[preview - 1];
    return { companion, stage: preview, name: p[companion], art: PLACEHOLDER[companion][preview - 1], remembered, today: gained, stageUp: false };
  }
  const here = STAGES[stage - 1];
  return { companion, stage, name: here[companion], art: PLACEHOLDER[companion][stage - 1], remembered, today: gained, stageUp: stage > before };
}
