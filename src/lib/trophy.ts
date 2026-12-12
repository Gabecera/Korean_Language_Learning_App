import { CHECKPOINTS, allExams, earnedGear, projection, readyShare, type GearKey } from './exam-projection';
import { dayStart, type Exam } from './exams';

// Exam trophies (docs/plans/warrior-trophy.md): after a midterm, final or other exam, a trophy by how
// ready you were on exam day (the same checkpoints as the gear). Worked out from past exams each time
// (past projections are frozen at exam day); nothing new is stored but "seen" (localStorage).

export type TrophyTier = 'gold' | 'silver' | 'bronze' | 'ribbon';

export type Trophy = {
  exam: Exam;
  groupName: string;
  tier: TrophyTier;
  ready: number;
  total: number;
  share: number;   // ready ÷ studied words on exam day
  gear: GearKey[]; // earned on exam day
};

const DAY = 86_400_000;
const SHOW_DAYS = 14; // the moment opens for exams up to this many days back
const SEEN_KEY = (id: string) => `trophy.seen.${id}`;

export function tierFor(share: number): TrophyTier {
  return share >= 0.95 ? 'gold' : share >= 0.85 ? 'silver' : share >= 0.7 ? 'bronze' : 'ribbon';
}

export const TIER_LABEL: Record<TrophyTier, string> = { gold: 'Gold trophy', silver: 'Silver trophy', bronze: 'Bronze trophy', ribbon: 'Finisher ribbon' };

// Exams with a boss get a trophy (quizzes are milestones on the way)
const hasTrophy = (e: Exam) => e.kind !== 'quiz' && e.date !== null;

export function trophyFor(e: Exam, groupName = ''): Trophy | null {
  if (!hasTrophy(e) || e.date! >= dayStart(Date.now())) return null; // the day after the exam on
  const p = projection(e);
  if (!p || p.total === 0) return null;
  const share = readyShare(p);
  const earned = earnedGear(share);
  return {
    exam: e, groupName, tier: tierFor(share), ready: p.ready, total: p.total, share,
    gear: CHECKPOINTS.filter((_, i) => earned[i]).map((cp) => cp.key),
  };
}

// The Progress page's shelf: every past exam's trophy, newest first
export function trophies(): Trophy[] {
  const { past, groupNames } = allExams();
  return past.map((e) => trophyFor(e, groupNames.get(e.groupId) ?? '')).filter((t): t is Trophy => !!t);
}

// Home: the newest trophy from the last two weeks that hasn't been shown yet
export function trophyToShow(): Trophy | null {
  const since = dayStart(Date.now()) - SHOW_DAYS * DAY;
  return trophies().find((t) => t.exam.date! >= since && !localStorage.getItem(SEEN_KEY(t.exam.id))) ?? null;
}
export const markTrophySeen = (examId: string) => localStorage.setItem(SEEN_KEY(examId), '1');
