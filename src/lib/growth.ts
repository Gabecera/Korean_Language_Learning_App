import { State } from 'ts-fsrs';

import { loadSavedCards } from './db';
import { getGroups } from './groups';
import { getCompanion, getMaxStage, setMaxStage, type Companion } from './settings';

// The growth system (docs/plans/simple-home-and-add.md, "Growth system").
// What makes it grow: words remembered = words that graduated in FSRS and hold for 3+ weeks
// (state Review, stability ≥ 21 days). Not minutes, streaks or taps.
// It never shrinks: the highest stage reached is saved (app_settings `growthMaxStage`), so a
// lapsed word can dip the count but never the stage.

export const REMEMBERED_STABILITY_DAYS = 21;

// Words remembered to reach each stage. Tune here.
export const STAGES: { min: number; plant: [string, string]; warrior: [string, string] }[] = [
  { min: 0, plant: ['씨앗', 'Seed'], warrior: ['수련생', 'Trainee'] },
  { min: 50, plant: ['새싹', 'Sprout'], warrior: ['검객', 'Swordsman'] },
  { min: 150, plant: ['묘목', 'Sapling'], warrior: ['무사', 'Warrior'] },
  { min: 450, plant: ['나무', 'Tree'], warrior: ['장수', 'Commander'] },
  { min: 900, plant: ['꽃나무', 'Blossom tree'], warrior: ['장군', 'General'] },
];

// Placeholder art until the Figma PNGs are exported to assets/growth/
export const PLACEHOLDER: Record<Companion, string[]> = {
  plant: ['🌰', '🌱', '🪴', '🌳', '🌸'],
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
  next: { name: string; left: number; share: number } | null; // null at the last stage
  stageUp: boolean;       // the stage went up just now (celebrate once)
};

export function growth(): Growth {
  const companion = getCompanion();
  const remembered = rememberedCount();
  let byCount = 1;
  STAGES.forEach((s, i) => { if (remembered >= s.min) byCount = i + 1; });
  const before = getMaxStage();
  const stage = Math.max(before, byCount);
  if (stage > before) setMaxStage(stage);
  const here = STAGES[stage - 1];
  const after = STAGES[stage];
  const next = after
    ? {
        name: after[companion][1],
        left: Math.max(0, after.min - remembered),
        share: Math.min(1, Math.max(0, (remembered - here.min) / (after.min - here.min))),
      }
    : null;
  return { companion, stage, name: here[companion], art: PLACEHOLDER[companion][stage - 1], remembered, next, stageUp: stage > before };
}
