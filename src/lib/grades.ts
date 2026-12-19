import type { useTheme } from '../constants/colors';

// Letter grades for an exam's readiness (Dec 15, the Earned so far card): C 70 · B 80 · A 90 · A+ 95.
// Under 70% = no grade yet. A = the default exam goal (GOAL_SHARE 90%); each course picks its own (goalGrade, Batch 6).
export type Grade = 'C' | 'B' | 'A' | 'A+';
export const GRADES: { key: Grade; at: number }[] = [
  { key: 'C', at: 0.7 },
  { key: 'B', at: 0.8 },
  { key: 'A', at: 0.9 },
  { key: 'A+', at: 0.95 },
];

// The share a grade starts at (C 0.7 · B 0.8 · A 0.9 · A+ 0.95)
export const shareOf = (g: Grade) => GRADES.find((x) => x.key === g)!.at;

// 0.896 → 89: rounded down, so a percent never reaches a grade its letter didn't (the tiny bit added is for
// numbers like 0.57 × 100 = 56.99999…)
export const wholePct = (share: number) => Math.floor(share * 100 + 1e-6);

// The grade a readiness share reaches (null = under C)
export function gradeOf(share: number): Grade | null {
  let g: Grade | null = null;
  for (const x of GRADES) if (share >= x.at - 1e-9) g = x.key;
  return g;
}

// The letter for any grade, for text: A+ / A / B / C, then D (60–69) and F (under 60)
export function letterOf(share: number): string {
  return gradeOf(share) ?? (share >= 0.6 - 1e-9 ? 'D' : 'F');
}

// The next grade above a share (null = A+ already)
export const nextGrade = (share: number) => GRADES.find((x) => share < x.at - 1e-9) ?? null;

// A grade's color (no grade = gray)
export function gradeColor(g: Grade | null, c: ReturnType<typeof useTheme>): string {
  return g === 'A+' ? c.gradeAPlus : g === 'A' ? c.gradeA : g === 'B' ? c.gradeB : g === 'C' ? c.gradeC : c.muted;
}
