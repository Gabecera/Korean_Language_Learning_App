import { db } from './db';
import { queueChange } from './sync';
import { isUserGroup } from './user-words';

// Each group you made in the app is a "course" with its own study rules. Only the values you
// change are saved (SQLite course_settings, backed up to Supabase user_course_settings);
// everything else uses the defaults below. Built-in groups always use the defaults.
// Phase 2 has the homework numbers, Phase 3 the exam ones; daily limits come in Phase 4.

export type TonightCard = 'any' | 'quiz' | 'off';
export type FinalCovers = 'all' | 'last';

export type CourseSettings = {
  correctInARow: number;     // correct answers in a row that finish a word in homework
  easyFirstFinishes: boolean; // Easy the first time a word appears finishes it
  repeatAfter: number;       // Repeat: the word comes back after this many other cards
  hardAfter: number;         // Hard: comes back after this many
  secondsPerWord: number;    // for Home's "about N min"
  tonightCard: TonightCard;  // when Home shows the Tonight card ('quiz' = only units with an exam coming up)
  finalCovers: FinalCovers;  // + Add exam → Final: every book, or only the last one
};

export const COURSE_DEFAULTS: CourseSettings = {
  correctInARow: 2,
  easyFirstFinishes: true,
  repeatAfter: 3,
  hardAfter: 6,
  secondsPerWord: 25,
  tonightCard: 'any',
  finalCovers: 'all',
};

// Allowed ranges (the settings screen's steppers use them too)
export const LIMITS = {
  correctInARow: { min: 1, max: 5, step: 1 },
  repeatAfter: { min: 1, max: 20, step: 1 },
  hardAfter: { min: 1, max: 30, step: 1 },
  secondsPerWord: { min: 5, max: 120, step: 5 },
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
  if (key === 'easyFirstFinishes') return (typeof value === 'boolean' ? value : fallback) as CourseSettings[K];
  if (key === 'tonightCard') return (['any', 'quiz', 'off'].includes(value as string) ? value : fallback) as CourseSettings[K];
  if (key === 'finalCovers') return (['all', 'last'].includes(value as string) ? value : fallback) as CourseSettings[K];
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

export function resetCourseSettings(groupId: string) {
  if (isUserGroup(groupId)) write(groupId, {});
}
