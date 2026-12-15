import { letterOf } from './grades';
import { CHECKPOINTS, allExams, earnedGear, forgetProjections, pct, projection, type GearKey } from './exam-projection';
import { dayStart, getExam, setExamScore, type Exam } from './exams';
import { t as tr } from './i18n';

// Exam trophies (docs/plans/warrior-trophy.md): after a midterm, final or other exam, a trophy by your
// real score if you entered it (asked once on the trophy screen, or Edit exam), otherwise by the
// expected score on exam day (bot findings Batch 4). Same 70 / 85 / 95 tiers as the gear. Worked out
// from past exams each time (past projections are frozen at exam day); only "seen" is stored
// (localStorage), and the score on the exam.

export type TrophyTier = 'gold' | 'silver' | 'bronze' | 'ribbon';

export type Trophy = {
  exam: Exam;
  groupName: string;
  tier: TrophyTier;
  basis: 'score' | 'expected'; // what the tier used
  value: number;               // that score (0–1)
  expected: number;            // expected score on exam day (0–1)
  ready: number;               // words solid on exam day
  words: number;               // of
  gear: GearKey[];             // earned on exam day (from the expected score)
};

const DAY = 86_400_000;
const SHOW_DAYS = 14; // the moment opens for exams up to this many days back
const SEEN_KEY = (id: string) => `trophy.seen.${id}`;

export function tierFor(share: number): TrophyTier {
  return share >= 0.95 ? 'gold' : share >= 0.85 ? 'silver' : share >= 0.7 ? 'bronze' : 'ribbon';
}

export const TIER_LABEL: Record<TrophyTier, string> = {
  gold: tr('Gold trophy', '금 트로피'), silver: tr('Silver trophy', '은 트로피'), bronze: tr('Bronze trophy', '동 트로피'), ribbon: tr('Finisher ribbon', '완주 리본'),
};

// Exams with a boss get a trophy (quizzes are milestones on the way)
export const hasTrophy = (e: Exam) => e.kind !== 'quiz' && e.date !== null;

export function trophyFor(e: Exam, groupName = ''): Trophy | null {
  if (!hasTrophy(e) || e.date! >= dayStart(Date.now())) return null; // the day after the exam on
  const p = projection(e);
  if (!p || p.total === 0) return null;
  const expected = p.score;
  const basis = e.score !== null ? 'score' : 'expected';
  const value = e.score !== null ? e.score / 100 : expected;
  const earned = earnedGear(expected);
  return {
    exam: e, groupName, tier: tierFor(value), basis, value, expected, ready: p.ready, words: p.words,
    gear: CHECKPOINTS.filter((_, i) => earned[i]).map((cp) => cp.key),
  };
}

// "Your grade 82%" / "Expected 88%"
export const trophyBasisLine = (t: Pick<Trophy, 'basis' | 'value'>) =>
  t.basis === 'score' ? tr(`Your Grade ${letterOf(t.value)} · ${Math.round(t.value * 100)}%`, `내 성적 ${letterOf(t.value)} · ${Math.round(t.value * 100)}%`) : tr(`Expected ${letterOf(t.value)} · ${pct(t.value)}`, `예상 ${letterOf(t.value)} · ${pct(t.value)}`);

// Saves your real score (0–100, null clears it) next to the exam-day expected score (raw, before the
// correction), so later forecasts learn from it (scoreBias in exam-projection.ts)
export function saveExamScore(examId: string, score: number | null) {
  const e = getExam(examId);
  if (!e) return;
  setExamScore(examId, score, score === null ? null : projection(e)?.rawScore ?? null);
  forgetProjections();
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
