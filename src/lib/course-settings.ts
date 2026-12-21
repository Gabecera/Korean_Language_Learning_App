import { db } from './db';
import { queueChange } from './sync';
import { isUserGroup } from './user-words';
import type { Track } from '../data/words';

// Each group you made in the app is a "course" with its own study rules. Only the values you
// change are saved (SQLite course_settings, backed up to Supabase user_course_settings);
// everything else uses the defaults below. Built-in groups always use the defaults.
// Phase 2 has the homework numbers, Phase 3 the exam ones; daily limits come in Phase 4.

export type TonightCard = 'any' | 'quiz' | 'off';
export type FinalCovers = 'all' | 'last';
export type CourseLevel = '초급' | '중급' | '고급';
export type WritingWords = 'set' | 'unit' | 'tricky';
export type WritingTimer = 'off' | 'up' | 'down';
export const COURSE_LEVELS: CourseLevel[] = ['초급', '중급', '고급'];

export type CourseSettings = {
  correctInARow: number;     // correct answers in a row that finish a word in homework
  easyFirstFinishes: boolean; // Easy the first time a word appears finishes it
  repeatAfter: number;       // Repeat: the word comes back after this many other cards
  hardAfter: number;         // Hard: comes back after this many
  secondsPerWord: number;    // for Home's "about N min"
  tonightCard: TonightCard;  // when Home shows the Tonight card ('quiz' = only units with an exam coming up)
  finalCovers: FinalCovers;  // + Add exam → Final: every book, or only the last one
  // Exam review (Phase 3). Repeat / Hard come back after the homework numbers above.
  examCorrectInARow: number;     // 0 = same as homework
  examBatchSmall: number;        // "Weakest 50"
  examBatchLarge: number;        // "Weakest 100"
  examWeakestFirst: boolean;     // off = units in order
  examChangesSchedule: boolean;  // exam answers also move FSRS due dates
  // Exam prep (Phase 3 part 2): a small daily set of at-risk words before a dated exam
  prepDays: number;          // starts this many days before (0 = off)
  prepTarget: number;        // % chance of remembering on exam day; words below it are at risk
  prepQuizzes: boolean;      // also for quizzes (midterms, finals and "other" always)
  quizPrepDays: number;      // a quiz's window (study schedule Batch 3; 0 = no prep for quizzes)
  prepNightBefore: boolean;  // the night before: "Last words" (words learned in the last 4 days, then the longest unseen)
  // Mock tests (docs/plans/mock-test.md Part 3, lib/mock-plan.ts): a practice test in tonight's plan before an exam
  mockBig: boolean;          // before midterms and finals
  mockQuizzes: boolean;      // before unit quizzes
  mockMinutes: number;       // its length (5 / 10 / 15); the retest is always about 5
  // Adding words (Phase 4)
  defaultTrack: Track;       // the track new words start with
  courseLevel: CourseLevel;  // compared with the dictionary level for "Already know?" / "Quiz only?" hints
  // Real-speech checks (mastery test Part 3)
  masteryLearned: boolean;   // Keep words that look learned (21+ day gap, last 3 answers right) get one check
  masteryPrep: boolean;      // during exam prep: checks for the exam's ever-tricky words
  // Writing practice (Part 1)
  writingWords: WritingWords;      // Home's "Write" picks chips from tonight's set, its unit, or tricky words
  writingChips: number;            // how many word chips
  writingStyle: 'haeyo' | 'handa'; // style a new piece starts in (the screen can switch it)
  writingFormat: 'paragraph' | 'sentences'; // 3–5 sentences, or one sentence per word
  writingTimer: WritingTimer;      // off, counting up, or a 10-minute countdown
  writingTricky: boolean;          // words the AI check marks as used wrongly join tricky words
  // Vocab time budget (review waves Part 3): homework + Today's review waves 1–3, minutes a day
  vocabBudget: number;
  // Busy nights (review waves Part 5): the nights before a project or presentation
  busyBudget: number;        // vocab minutes on a busy night (homework + wave 1 only)
  busyNights: number;        // how many nights before (0 = off)
  weekendCatchUp: boolean;   // the weekend after a busy night: offer a Catch-up
  catchUpMin: number;        // its length
  // Target grade (study schedule Batch 6): every exam of the course aims at it (C 70 · B 80 · A 90 · A+ 95)
  goalGrade: GoalGrade;
  // After the course's last final (study schedule Batch 8, lib/course-state.ts): the answer on Home's card,
  // and the final it answers (a later final asks again). '' = not answered. 'stop' with no final = paused by you.
  afterEnd: AfterEnd;
  afterEndExam: string;
  // A textbook course only (lib/course-pause.ts): no new words from the other lists while it's on
  pauseOthers: boolean;
};
export type AfterEnd = '' | 'light' | 'stop' | 'again';
export type GoalGrade = 'C' | 'B' | 'A' | 'A+';
export const GOAL_GRADES: GoalGrade[] = ['C', 'B', 'A', 'A+'];

export const COURSE_DEFAULTS: CourseSettings = {
  correctInARow: 2,
  easyFirstFinishes: true,
  repeatAfter: 3,
  hardAfter: 6,
  secondsPerWord: 25,
  tonightCard: 'any',
  finalCovers: 'all',
  examCorrectInARow: 0,
  examBatchSmall: 50,
  examBatchLarge: 100,
  examWeakestFirst: true,
  examChangesSchedule: false,
  prepDays: 14,
  prepTarget: 85,
  prepQuizzes: true,
  quizPrepDays: 7,
  prepNightBefore: true,
  mockBig: true,
  mockQuizzes: false,
  mockMinutes: 10,
  defaultTrack: 'keep',
  courseLevel: '중급',
  masteryLearned: true,
  masteryPrep: false,
  writingWords: 'set',
  writingChips: 6,
  writingStyle: 'haeyo',
  writingFormat: 'paragraph',
  writingTimer: 'off',
  writingTricky: true,
  vocabBudget: 45,
  busyBudget: 20,
  busyNights: 2,
  weekendCatchUp: true,
  catchUpMin: 60,
  goalGrade: 'A',
  afterEnd: '',
  afterEndExam: '',
  pauseOthers: true,
};

// Allowed ranges (the settings screen's steppers use them too)
export const LIMITS = {
  correctInARow: { min: 1, max: 5, step: 1 },
  repeatAfter: { min: 1, max: 20, step: 1 },
  hardAfter: { min: 1, max: 30, step: 1 },
  secondsPerWord: { min: 5, max: 120, step: 5 },
  examCorrectInARow: { min: 0, max: 5, step: 1 },
  examBatchSmall: { min: 10, max: 300, step: 10 },
  examBatchLarge: { min: 20, max: 1000, step: 10 },
  prepDays: { min: 0, max: 30, step: 1 },
  prepTarget: { min: 70, max: 95, step: 5 },
  quizPrepDays: { min: 0, max: 14, step: 1 },
  writingChips: { min: 3, max: 12, step: 1 },
  vocabBudget: { min: 10, max: 120, step: 5 },
  busyBudget: { min: 10, max: 45, step: 5 },
  busyNights: { min: 0, max: 3, step: 1 },
  catchUpMin: { min: 15, max: 120, step: 15 },
  mockMinutes: { min: 5, max: 15, step: 5 },
} as const;

type NumberKey = keyof typeof LIMITS;

function saved(groupId: string): Partial<CourseSettings> {
  const row = db.getFirstSync<{ settings: string }>('SELECT settings FROM course_settings WHERE group_id = ?', [groupId]);
  if (!row) return {};
  try {
    return JSON.parse(row.settings) as Partial<CourseSettings>;
  } catch {
    return {};
  }
}

// Keeps a value inside its range; anything broken falls back to the default
function clean<K extends keyof CourseSettings>(key: K, value: unknown): CourseSettings[K] {
  const fallback = COURSE_DEFAULTS[key];
  if (key in LIMITS) {
    const { min, max } = LIMITS[key as NumberKey];
    const n = Math.round(Number(value));
    return (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback) as CourseSettings[K];
  }
  if (key === 'easyFirstFinishes' || key === 'examWeakestFirst' || key === 'examChangesSchedule'
    || key === 'prepQuizzes' || key === 'prepNightBefore' || key === 'masteryLearned' || key === 'masteryPrep' || key === 'weekendCatchUp' || key === 'writingTricky' || key === 'pauseOthers'
    || key === 'mockBig' || key === 'mockQuizzes') return (typeof value === 'boolean' ? value : fallback) as CourseSettings[K];
  if (key === 'tonightCard') return (['any', 'quiz', 'off'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'finalCovers') return (['all', 'last'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'defaultTrack') return (['keep', 'quiz', 'known'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'writingWords') return (['set', 'unit', 'tricky'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'writingStyle') return (['haeyo', 'handa'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'writingFormat') return (['paragraph', 'sentences'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'writingTimer') return (['off', 'up', 'down'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'afterEnd') return (['', 'light', 'stop', 'again'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'afterEndExam') return (typeof value === 'string' ? value : fallback) as CourseSettings[K];
  if (key === 'goalGrade') return (GOAL_GRADES.includes(value as GoalGrade) ? value : fallback) as CourseSettings[K];
  if (key === 'courseLevel') return (COURSE_LEVELS.includes(value as CourseLevel) ? value : fallback) as CourseSettings[K];
  return fallback;
}

export function getCourseSettings(groupId: string): CourseSettings {
  const mine = saved(groupId);
  const out = { ...COURSE_DEFAULTS };
  for (const key of Object.keys(COURSE_DEFAULTS) as (keyof CourseSettings)[]) {
    if (mine[key] !== undefined) (out as Record<string, unknown>)[key] = clean(key, mine[key]);
  }
  return out;
}

function write(groupId: string, settings: Partial<CourseSettings>) {
  db.runSync(
    `INSERT INTO course_settings (group_id, settings, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(group_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
    [groupId, JSON.stringify(settings), Date.now()],
  );
  queueChange('course', groupId, 'upsert');
}

// Changes one value (only for groups made in the app). Setting it back to the default removes it.
export function setCourseSetting<K extends keyof CourseSettings>(groupId: string, key: K, value: CourseSettings[K]) {
  if (!isUserGroup(groupId)) return;
  const mine = saved(groupId);
  const v = clean(key, value);
  if (v === COURSE_DEFAULTS[key]) delete mine[key];
  else mine[key] = v;
  write(groupId, mine);
}

// Saves the answer after a course's last final (both values at once). 'stop' with no exam = paused by you, any time
// (pauseCourse in course-state.ts); built-in lists can have that one too
export function setAfterEnd(groupId: string, afterEnd: AfterEnd, examId: string) {
  const mine = saved(groupId);
  if (afterEnd) { mine.afterEnd = afterEnd; mine.afterEndExam = examId; } else { delete mine.afterEnd; delete mine.afterEndExam; }
  write(groupId, mine);
}

// Paused by you: it stays paused until Study again, also when an exam or set is added to it
export function pausedByHand(groupId: string): boolean {
  const s = saved(groupId);
  return s.afterEnd === 'stop' && !s.afterEndExam;
}

// The settings an exam review session uses: the homework ones, with the exam's "right in a row"
export function examSessionSettings(groupId: string): CourseSettings {
  const s = getCourseSettings(groupId);
  return { ...s, correctInARow: s.examCorrectInARow || s.correctInARow };
}

// A hint from the dictionary level (한국어기초사전: 초급 / 중급 / 고급) compared with the course level:
// an easier word → "Already know?", a harder one → "Quiz only?". Null when it matches or is unknown.
export function suggestTrack(level: string | undefined, course: CourseLevel): Track | null {
  const rank = (l: string | undefined) => (l ? COURSE_LEVELS.findIndex((x) => l.includes(x)) : -1);
  const w = rank(level);
  const c = rank(course);
  if (w < 0 || c < 0 || w === c) return null;
  return w < c ? 'known' : 'quiz';
}
