import { getCourseSettings, pausedByHand } from './course-settings';
import { isPaused } from './course-pause';
import { dataVersion } from './data-version';
import { db, loadSavedCards } from './db';
import { studyDay } from './day';
import { daysUntil, examWords, listExams } from './exams';
import { finishedHomework, getSession, lateHomework, startSession, unitWords } from './homework';
import { homeworkSecondsPerWord } from './timing';

// Catch-up (study schedule Batch 4, docs/plans/study-schedule.md): late homework comes back a few words a
// night. A set is late when its course has a newer set or its quiz passed (homework.ts candidates()); its
// words nobody has studied yet (no card, not through homework, not "I know it") are the Catch-up words.
// Order: words on the next dated test first (soonest), then the late sets in the Late list's order.
// One course a night. The night's pile is fixed the first time it's worked out that day (localStorage
// `catchup.tonight`), sized by the Catch-up block's limit (night.ts: 5 min, 10 when a test within 3 days
// needs them) at your homework pace. It runs as a homework session of kind 'catchup' (key 'catchup').
// Tonight's homework (the newest set) is never cut for it: long homework shrinks Catch-up first-ish
// (planLimits' give-up order).

const KEY = 'catchup.tonight';
const TEST_SOON_DAYS = 3;

type Stored = { day: number; groupId: string; ids: string[]; session: string | null; limitMin?: number; secPerWord?: number; testSoon?: boolean };

export type CatchupWords = { groupId: string; ids: string[]; secPerWord: number; testSoon: boolean };

// Every Catch-up word waiting, in order, for the first course in line (null = none). Home asks several times
// per look (limits, tonight's pile, the next step): kept until an answer, a finished word, a homework
// session or a word changes (check 7: Home's first look stays fast)
let cache: { key: string; value: CatchupWords | null } | null = null;
export function catchupWords(): CatchupWords | null {
  const r = db.getFirstSync<{ a: number | null; b: number; c: number | null }>(
    'SELECT (SELECT MAX(id) FROM review_log) AS a, (SELECT COUNT(*) FROM homework_done) AS b, (SELECT MAX(updated_at) FROM homework_sessions) AS c',
  );
  const key = `${r?.a}|${r?.b}|${r?.c}|${dataVersion()}|${studyDay()}`;
  if (cache?.key !== key) cache = { key, value: findCatchupWords() };
  return cache.value;
}

function findCatchupWords(): CatchupWords | null {
  const late = lateHomework();
  if (!late.length) return null;
  const saved = loadSavedCards();
  const finished = finishedHomework();
  // Each word's soonest upcoming dated test in its course
  const testOf = new Map<string, number>();
  for (const groupId of new Set(late.map((x) => x.groupId))) {
    for (const e of listExams(groupId)) {
      if (e.date === null || daysUntil(e.date) < 0) continue;
      for (const w of examWords(e)) if (!testOf.has(w.id) || testOf.get(w.id)! > e.date) testOf.set(w.id, e.date);
    }
  }
  const words: { id: string; groupId: string; test: number; order: number }[] = [];
  const seen = new Set<string>();
  late.forEach((set, order) => {
    for (const w of unitWords(set.groupId, set.unitId)) {
      if (seen.has(w.id) || saved.has(w.id) || finished.has(w.id)) continue;
      seen.add(w.id);
      words.push({ id: w.id, groupId: set.groupId, test: testOf.get(w.id) ?? Number.MAX_SAFE_INTEGER, order });
    }
  });
  if (!words.length) return null;
  words.sort((a, b) => a.test - b.test || a.order - b.order);
  const groupId = words[0].groupId;
  const mine = words.filter((w) => w.groupId === groupId);
  const testSoon = mine.some((w) => w.test !== Number.MAX_SAFE_INTEGER && daysUntil(w.test) <= TEST_SOON_DAYS);
  return {
    groupId, ids: mine.map((w) => w.id), testSoon,
    secPerWord: homeworkSecondsPerWord(getCourseSettings(groupId).secondsPerWord),
  };
}

function stored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    if (!s || s.day !== studyDay() || pausedByHand(s.groupId)) return null;
    return !s.session && isPaused(s.groupId) ? null : s; // a textbook course started today: this pile waits
  } catch {
    return null;
  }
}

// What night.ts needs to size the block: seconds the Catch-up words would take tonight (spent + left)
// and whether a test within 3 days needs them
export function catchupDemand(): { sec: number; testSoon: boolean } {
  const s = stored();
  if (s) {
    const sec = s.secPerWord ?? 25;
    const part = partOf(s, sec);
    return { sec: part.spentSec + part.left * sec, testSoon: !!s.testSoon };
  }
  const w = catchupWords();
  return w ? { sec: w.ids.length * w.secPerWord, testSoon: w.testSoon } : { sec: 0, testSoon: false };
}

export type CatchupPart = { groupId: string; cards: number; left: number; minutes: number; spentSec: number; done: boolean };

function partOf(s: Stored, secPerWord: number): CatchupPart {
  const session = s.session ? getSession(s.session) : null;
  if (session) {
    const left = new Set(session.state.queue).size;
    const spentSec = session.state.activeMs / 1000;
    const done = left === 0;
    return { groupId: s.groupId, cards: s.ids.length, left, spentSec, done, minutes: Math.max(1, Math.round((done ? spentSec : spentSec + left * secPerWord) / 60)) };
  }
  // Not started: words still unstudied (the Late list may have done some)
  const saved = loadSavedCards();
  const finished = finishedHomework();
  const left = s.ids.filter((id) => !saved.has(id) && !finished.has(id)).length;
  return { groupId: s.groupId, cards: s.ids.length, left, spentSec: 0, done: left === 0, minutes: Math.max(1, Math.round((left * secPerWord) / 60)) };
}

// Tonight's Catch-up (null = none): fixed the first time it's worked out that day, `limitMin` = the block's
// limit tonight (planLimits). A night with no room (long homework) has none.
export function catchupTonight(limitMin: number): CatchupPart | null {
  const s = stored();
  if (s) return partOf(s, s.secPerWord ?? 25);
  if (limitMin <= 0) return null;
  const w = catchupWords();
  if (!w) return null;
  const n = Math.min(w.ids.length, Math.floor((limitMin * 60) / Math.max(1, w.secPerWord)));
  if (n <= 0) return null;
  const next: Stored = { day: studyDay(), groupId: w.groupId, ids: w.ids.slice(0, n), session: null, limitMin, secPerWord: w.secPerWord, testSoon: w.testSoon };
  localStorage.setItem(KEY, JSON.stringify(next));
  return partOf(next, w.secPerWord);
}

// Home's Catch-up button: resume tonight's session, or start it (made only when you tap)
export function startCatchupHref(): { pathname: '/review'; params: Record<string, string> } | null {
  const s = stored();
  if (!s) return null;
  let session = s.session && getSession(s.session) ? s.session : null;
  if (!session) {
    const saved = loadSavedCards();
    const finished = finishedHomework();
    const ids = s.ids.filter((id) => !saved.has(id) && !finished.has(id));
    if (!ids.length) return null;
    session = startSession(s.groupId, 'catchup', ids, 'catchup');
    localStorage.setItem(KEY, JSON.stringify({ ...s, session }));
  }
  return { pathname: '/review', params: { mode: 'homework', group: s.groupId, unit: 'catchup', session } };
}

// The block's limit is real (like a review wave's, night.ts): once tonight's Catch-up time reaches it, the
// session ends. Words not shown yet wait for tomorrow's Catch-up; answered ones go on in Today's review.
export function catchupOverLimit(activeMs: number): boolean {
  const limit = stored()?.limitMin;
  return limit !== undefined && activeMs >= limit * 60_000;
}

// The words in tonight's Catch-up (the bots' check: never a word of tonight's homework set)
export function catchupIds(): string[] {
  return stored()?.ids ?? [];
}
