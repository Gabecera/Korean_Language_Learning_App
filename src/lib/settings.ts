import { dataChanged } from './data-version';
import { db } from './db';

// ---------- Daily limits (changed in Settings, saved on the phone) ----------
db.execSync(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
`);

function read(key: string): string | null {
  return db.getFirstSync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key])?.value ?? null;
}
function write(key: string, value: string) {
  db.runSync(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

export const DEFAULT_NEW_PER_DAY = 15;
export const NEW_PER_DAY_STEP = 5;
export const NEW_PER_DAY_MAX = 100;
// When you turn the review limit on, it starts here
export const DEFAULT_REVIEW_LIMIT = 200;
export const REVIEW_LIMIT_STEP = 25;
export const REVIEW_LIMIT_MAX = 1000;

// New words introduced per day
export function getNewPerDay(): number {
  const v = read('newPerDay');
  return v !== null && Number.isFinite(Number(v)) ? Number(v) : DEFAULT_NEW_PER_DAY;
}
export function setNewPerDay(n: number) {
  write('newPerDay', String(Math.max(0, Math.min(NEW_PER_DAY_MAX, Math.round(n)))));
}

// Reviews per day; null = no limit (the default, so due cards never pile up)
export function getReviewsPerDay(): number | null {
  const v = read('reviewsPerDay');
  return v === null || v === 'none' ? null : Number(v);
}
export function setReviewsPerDay(n: number | null) {
  write('reviewsPerDay', n === null ? 'none' : String(Math.max(1, Math.min(REVIEW_LIMIT_MAX, Math.round(n)))));
}

// THIS WEEK's daily goal (Settings → STUDYING): null = Auto (the default, lib/daily-goal.ts works it out),
// else your own number of words a day (words you'd remember on exam day; one decimal, 0.1–200)
export const DAILY_GOAL_MAX = 200;
export function getDailyGoal(): number | null {
  const v = read('dailyGoal');
  const n = Number(v);
  return v === null || v === 'auto' || !Number.isFinite(n) || n <= 0 ? null : Math.min(DAILY_GOAL_MAX, n);
}
export function setDailyGoal(n: number | null) {
  write('dailyGoal', n === null || !(n > 0) ? 'auto' : String(Math.min(DAILY_GOAL_MAX, Math.round(n * 10) / 10)));
}

// Settings → STUDYING → Starter words (study schedule Batch 1, Dec 15): the practice words that come with the
// app (words.json). Off unless you turn them on; while off getGroups() leaves them out, but their cards and
// answers stay on the phone, so turning them back on brings back their progress.
export function getStarterWords(): boolean {
  return read('starterWords') === '1';
}
export function setStarterWords(on: boolean) {
  write('starterWords', on ? '1' : '0');
  dataChanged();
}

// Target recall (FSRS desired retention), in %: how likely you should be to remember a word when
// it comes back. Lower = longer gaps and fewer reviews, but more forgetting. Changes future intervals only.
export const DEFAULT_TARGET_RECALL = 90;
export const TARGET_RECALL_MIN = 80;
export const TARGET_RECALL_MAX = 95;
export function getTargetRecall(): number {
  const n = Number(read('targetRecall'));
  return read('targetRecall') !== null && Number.isFinite(n)
    ? Math.min(TARGET_RECALL_MAX, Math.max(TARGET_RECALL_MIN, n))
    : DEFAULT_TARGET_RECALL;
}
export function setTargetRecall(n: number) {
  write('targetRecall', String(Math.min(TARGET_RECALL_MAX, Math.max(TARGET_RECALL_MIN, Math.round(n)))));
}

// Real-speech checks (mastery test Part 3): how many a day come up on their own (0 = off; checks
// you start with 🎧 count too), and how many replays a clip gets after its first play.
export const DEFAULT_MASTERY_PER_DAY = 3;
export const MASTERY_PER_DAY_MAX = 10;
export const DEFAULT_MASTERY_REPLAYS = 3;
export const MASTERY_REPLAYS_MIN = 1;
export const MASTERY_REPLAYS_MAX = 5;
function readNumber(key: string, fallback: number, min: number, max: number): number {
  const v = read(key);
  const n = Number(v);
  return v !== null && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}
export function getMasteryPerDay(): number {
  return readNumber('masteryPerDay', DEFAULT_MASTERY_PER_DAY, 0, MASTERY_PER_DAY_MAX);
}
export function setMasteryPerDay(n: number) {
  write('masteryPerDay', String(Math.min(MASTERY_PER_DAY_MAX, Math.max(0, Math.round(n)))));
}
// Use your tricky words (lib/use-tricky.ts): how many a night
export const DEFAULT_USE_TRICKY = 5;
export const USE_TRICKY_MAX = 10;
export function getUseTrickyCount(): number {
  return readNumber('useTrickyCount', DEFAULT_USE_TRICKY, 1, USE_TRICKY_MAX);
}
export function setUseTrickyCount(n: number) {
  write('useTrickyCount', String(Math.min(USE_TRICKY_MAX, Math.max(1, Math.round(n)))));
}
export function getMasteryReplays(): number {
  return readNumber('masteryReplays', DEFAULT_MASTERY_REPLAYS, MASTERY_REPLAYS_MIN, MASTERY_REPLAYS_MAX);
}
export function setMasteryReplays(n: number) {
  write('masteryReplays', String(Math.min(MASTERY_REPLAYS_MAX, Math.max(MASTERY_REPLAYS_MIN, Math.round(n)))));
}

// A card due again within this window (a "Repeat" or a short learning step)
// comes back later in the same session instead of waiting for another day.
export const RELEARN_WINDOW_MS = 20 * 60 * 1000;

// Where "Email it" sends problem reports. Leave empty to only save reports on the phone.
// (Use a support address here before sharing the app, not a personal one.)
export const SUPPORT_EMAIL = '';

// Your first name for Home's greeting ("좋은 저녁이에요, 게이브"); '' = no name
export function getUserName(): string {
  return read('userName') ?? '';
}
export function setUserName(name: string) {
  write('userName', name.trim().slice(0, 30));
}
// The same name in Hangul for the Korean line (게이브); '' = use the name above
export function getUserNameKo(): string {
  return read('userNameKo') ?? '';
}
export function setUserNameKo(name: string) {
  write('userNameKo', name.trim().slice(0, 30));
}

// The app's own language (Settings → LANGUAGE; docs/plans/korean-ui.md). Word meanings and sentence
// translations stay English either way. Read once at launch by lib/i18n.ts; changing it reloads the app.
export type UiLanguage = 'en' | 'ko';
export function getUiLanguage(): UiLanguage {
  return read('uiLanguage') === 'ko' ? 'ko' : 'en';
}
export function setUiLanguage(l: UiLanguage) {
  write('uiLanguage', l);
}

// ---------- Growth (docs/plans/simple-home-and-add.md, Part 2) ----------
// What grows on Home (chosen on the "Choose what grows" screen later; Plant until then), and the
// highest stage reached, so the companion never shrinks when a remembered word lapses.
export type Companion = 'plant' | 'warrior';
export function getCompanion(): Companion {
  return read('companion') === 'warrior' ? 'warrior' : 'plant';
}
export function setCompanion(c: Companion) {
  write('companion', c);
}
// Whether "Choose what grows" was answered (Home shows the chooser once until it is)
export function getCompanionChosen(): boolean {
  return read('companionChosen') === '1';
}
export function setCompanionChosen() {
  write('companionChosen', '1');
}
export function getMaxStage(): number {
  return readNumber('growthMaxStage', 1, 1, 5);
}
export function setMaxStage(n: number) {
  write('growthMaxStage', String(Math.min(5, Math.max(1, Math.round(n)))));
}
// The highest small step reached inside stage 1 (0–3, lib/growth.ts STEPS): it never goes back either
export function getMaxStep(): number {
  return readNumber('growthMaxStep', 0, 0, 3);
}
export function setMaxStep(n: number) {
  write('growthMaxStep', String(Math.min(3, Math.max(0, Math.round(n)))));
}
// The highest step whose moment has played (components/home/growth-moment.tsx); behind growthMaxStep = one is waiting
export function getStepShown(): number {
  return readNumber('growthStepShown', 0, 0, 3);
}
export function setStepShown(n: number) {
  write('growthStepShown', String(Math.min(3, Math.max(getStepShown(), Math.round(n)))));
}
// The highest stage whose moment has played; null = never saved (before Dec 18), growth() then starts it at the stage you have
export function getStageShown(): number | null {
  return read('growthStageShown') === null ? null : readNumber('growthStageShown', 1, 1, 5);
}
export function setStageShown(n: number) {
  write('growthStageShown', String(Math.min(5, Math.max(getStageShown() ?? 1, Math.round(n)))));
}
// Words remembered (and safe for a week, stage 1) at the start of today (for Home's "+3 today"); day = local midnight
export function getGrowthBaseline(): { day: number; count: number; safe: number | null } | null {
  const v = read('growthBaseline');
  if (!v) return null;
  const [day, count, safe] = v.split(':').map(Number);
  return Number.isFinite(day) && Number.isFinite(count) ? { day, count, safe: Number.isFinite(safe) ? safe : null } : null;
}
export function setGrowthBaseline(day: number, count: number, safe: number) {
  write('growthBaseline', `${day}:${count}:${safe}`);
}
