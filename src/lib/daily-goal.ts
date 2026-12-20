import type { Card } from 'ts-fsrs';

import { countsForExam, isKept } from '../data/words';
import { pausedByHand } from './course-settings';
import { db } from './db';
import { dayStart, studyDay } from './day';
import { GOAL_SHARE, goalShare, projection } from './exam-projection';
import { examMoment, examWords, getExam, listExams, type Exam } from './exams';
import { onAnswer, recallAt, type AnswerEvent } from './scheduler';
import { weekDays, type DayKind } from './streak';
import { listUserGroups } from './user-words';
import { getDailyGoal } from './settings';
import { locale, t } from './i18n';

// THIS WEEK (Batch 6c, docs/plans/progress-minutes-cram.md §1): what each action did for the next exam.
// A POINT = one point of an exam's "Earned so far" (projection().earned × 100): the recall each of its words
// would have at exam time with no more reviews, averaged over all its words (never studied = 0).
// Every rating that changes a card (scheduler.ts onAnswer) adds (recall at the exam after − before) ÷ the
// exam's word count × 100 to that exam, filed under the action it came from: Homework (homework, and new
// words learned in Today's review), Reviews (Today's review waves, a group's Study), Cram, Extra (the bonus
// wave, make-up, prep, exam review, warm-up, mastery checks, quiz misses). An answer counts for every
// upcoming exam whose words include it (the week card can switch between exams).
// The daily goal (set once a study day, at its first look): your own number from Settings → STUDYING, or
// Auto (the default), smoothed over the week:
//   week target = what's left to 90% at the week's first look × (this week's study days ÷ study days left
//                 to the exam), so the gap is shared evenly between the weeks;
//   today = (week target − points already earned this week) ÷ study days left this week (4 AM days, away days
//           skipped, the exam day itself not counted unless it's today);
//   never more than 1.5 × your usual day (average points on the days you studied in the last 14 days, once
//   there are 3 of them; a day's points = the most it added toward one exam), and never under GOAL_FLOOR (1 word) on a study day while the exam is coming.
// A missed day doesn't lower Earned so far, it just adds nothing, so the rest of the week's days get more
// (up to the cap). SQLite (phone only): day_actions (points by day, exam, action) and day_goal (each exam's
// start and goal for the day, in points).
// SHOWN IN WORDS (Dec 13): what a student sees is "words you'd remember on exam day" = points × the exam's
// word count ÷ 100 (two words you're 50% sure of count as one), so the numbers are the same size on a
// 13-word quiz and a 150-word midterm. The typed goal, the floor (1 word) and the usual day are in words
// too and turned into the exam's points when the goal is set. thisWeek() returns words.

const DAY = 86_400_000;

export const ACTIONS = ['homework', 'reviews', 'cram', 'extra'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = { homework: t('Homework', '숙제'), reviews: t('Reviews', '복습'), cram: t('Cram', '벼락치기'), extra: t('Extra', '추가') };

db.execSync(`
  CREATE TABLE IF NOT EXISTS day_actions (
    day INTEGER NOT NULL,      -- study day (local midnight, lib/day.ts)
    exam_id TEXT NOT NULL,
    action TEXT NOT NULL,      -- homework / reviews / cram / extra
    points REAL NOT NULL,      -- 0–100 scale; a miss can be negative
    PRIMARY KEY (day, exam_id, action)
  );
  CREATE TABLE IF NOT EXISTS day_goal (
    day INTEGER NOT NULL,
    exam_id TEXT NOT NULL,
    start REAL NOT NULL,       -- Earned so far (0–1) at the day's first look
    goal REAL NOT NULL,        -- points needed today: the average over the study days left
    PRIMARY KEY (day, exam_id)
  );
`);

// ---------- Which exams ----------

// Upcoming dated exams in every course, nearest first (exam day included)
export function upcomingExams(now = Date.now()): Exam[] {
  const today = dayStart(now);
  return listUserGroups()
    .filter((g) => !pausedByHand(g.id))
    .flatMap((g) => listExams(g.id))
    .filter((e) => e.date !== null && e.date >= today)
    .sort((a, b) => a.date! - b.date! || (examMoment(a) ?? 0) - (examMoment(b) ?? 0));
}

const PICK_KEY = 'progress.weekExam';
// The exam THIS WEEK shows: the one picked with the chips (while it's still coming), else the nearest
export function weekExam(): Exam | null {
  const list = upcomingExams();
  const picked = localStorage.getItem(PICK_KEY);
  return list.find((e) => e.id === picked) ?? list[0] ?? null;
}
export function pickWeekExam(id: string) {
  localStorage.setItem(PICK_KEY, id);
}

// ---------- Points per answer ----------

type Scope = { id: string; at: number; words: Set<string>; n: number };
let scopes: { made: number; list: Scope[] } | null = null;
function examScopes(now: number): Scope[] {
  if (scopes && now - scopes.made < 30_000) return scopes.list;
  const list = upcomingExams(now).map((e) => {
    const all = examWords(e);
    const words = all.filter(isKept).map((w) => w.id);
    // n = the grade's word count (Keep + "I know it" words, like the projection); points come from Keep words
    return { id: e.id, at: examMoment(e) ?? e.date!, words: new Set(words), n: all.filter(countsForExam).length };
  }).filter((s) => s.n > 0);
  scopes = { made: now, list };
  return list;
}

function actionOf(e: AnswerEvent): Action {
  if (e.mode === 'homework') return 'homework';
  if (e.mode === 'cram') return 'cram';
  if (e.mode === 'review') {
    if (e.wave === 4) return 'extra';
    return e.isNew ? 'homework' : 'reviews'; // a new word learned in Today's review counts as learning
  }
  return 'extra';
}

function addPoints(e: AnswerEvent) {
  const day = studyDay(e.at);
  const action = actionOf(e);
  for (const s of examScopes(e.at)) {
    if (!s.words.has(e.wordId) || e.at >= s.at) continue;
    const before = e.before ? recallAt(e.before as Card, s.at) : 0;
    const pts = ((recallAt(e.after, s.at) - before) / s.n) * 100;
    if (!Number.isFinite(pts) || pts === 0) continue;
    db.runSync(
      `INSERT INTO day_actions (day, exam_id, action, points) VALUES (?, ?, ?, ?)
       ON CONFLICT(day, exam_id, action) DO UPDATE SET points = points + excluded.points`,
      [day, s.id, action, pts],
    );
  }
}
onAnswer(addPoints);

// ---------- The goal ----------

// Away days as local midnights (plain SQL: events.ts imports sync.ts)
function awayDayStarts(): Set<number> {
  const out = new Set<number>();
  for (const r of db.getAllSync<{ from: number; to: number | null }>(
    "SELECT event_date AS \"from\", end_date AS \"to\" FROM course_events WHERE kind = 'away'",
  )) {
    for (let d = dayStart(r.from); d <= dayStart(r.to ?? r.from); d = dayStart(d + DAY + DAY / 2)) out.add(d);
  }
  return out;
}

// Study days in [from, until): days that aren't away (local midnights). At least 1.
function studyDaysBetween(from: number, until: number): number {
  const away = awayDayStarts();
  let days = 0;
  for (let d = dayStart(from); d < until; d = dayStart(d + DAY + DAY / 2)) if (!away.has(d)) days++;
  return Math.max(1, days);
}

// Study days from today up to the exam (exam day counts only until the exam: it's 1 when it's today)
function studyDaysLeft(e: Exam, now = Date.now()): number {
  return studyDaysBetween(dayStart(now), Math.max(dayStart(now) + DAY / 2, dayStart(e.date!)));
}

// The plain average still needed per study day (THIS WEEK's "Needed a day"), in points
const goalFrom = (goal: number, start: number, days: number) => Math.max(0, (goal - start) * 100) / days;

// An exam's Keep words (the "N" that turns points into words: words = points × N ÷ 100). Past exams too.
const sizes = new Map<string, { n: number; at: number }>();
export function examSize(id: string, now = Date.now()): number {
  const hit = sizes.get(id);
  if (hit && now - hit.at < 30_000) return hit.n;
  const e = getExam(id);
  const n = e ? examWords(e).filter(countsForExam).length : 0;
  sizes.set(id, { n, at: now });
  return n;
}
const toWords = (pts: number, n: number) => (pts * n) / 100;
const toPoints = (words: number, n: number) => (n > 0 ? (words * 100) / n : 0);

export const GOAL_FLOOR = 1;     // words: never less on a study day while an exam is coming
export const USUAL_CAP = 1.5;    // never more than 1.5 × your usual day
const USUAL_DAYS = 14;
const REBASE_DROP = 0.02; // Earned so far down 2+ points since the last look = words were added

// Your usual day, in words: average on the days you studied in the 14 days before today, 3+ days needed.
// A day's words = the most it made ready for any one exam (each answer counts for every exam that has the
// word, so adding exams up would count it twice). Not per exam: weekly quizzes are new every week.
function usualDay(day: number): number | null {
  const rows = db.getAllSync<{ day: number; exam_id: string; pts: number }>(
    `SELECT day, exam_id, SUM(points) AS pts FROM day_actions WHERE day < ? AND day >= ? GROUP BY day, exam_id`,
    [day, day - USUAL_DAYS * DAY - DAY / 2],
  );
  const best = new Map<number, number>();
  for (const r of rows) best.set(r.day, Math.max(best.get(r.day) ?? 0, toWords(r.pts, examSize(r.exam_id))));
  const days = [...best.values()].filter((w) => w > 0);
  return days.length >= 3 ? days.reduce((a, w) => a + w, 0) / days.length : null;
}

// Today's Auto goal for an exam (in its points), given Earned so far at today's start
export function autoGoal(e: Exam, start: number, now = Date.now()): number {
  const today = studyDay(now);
  if (awayDayStarts().has(today)) return 0; // an away day isn't a study day
  const examDay = dayStart(e.date!);
  const end = Math.max(today + DAY / 2, examDay); // study days stop at the exam day (today counts if it's the day)
  const monday = weekDays()[0].day;
  const weekEnd = Math.min(dayStart(monday + 7.5 * DAY), end);
  // The week starts at its first look for this exam: the start then, and the points since
  const first = db.getFirstSync<{ day: number; start: number }>(
    'SELECT day, start FROM day_goal WHERE exam_id = ? AND day >= ? AND day < ? ORDER BY day LIMIT 1', [e.id, monday, today],
  );
  // New words joined the exam since the last look (Earned so far only drops that way, or a little after a
  // miss): the gap grew, so the week starts again from today
  const last = db.getFirstSync<{ start: number }>(
    'SELECT start FROM day_goal WHERE exam_id = ? AND day >= ? AND day < ? ORDER BY day DESC LIMIT 1', [e.id, monday, today],
  );
  const rebase = !!last && start < last.start - REBASE_DROP;
  const from = rebase ? today : first?.day ?? today;
  const start0 = rebase ? start : first?.start ?? start;
  const target = Math.max(0, (goalShare(e) - start0) * 100) * (studyDaysBetween(from, weekEnd) / studyDaysBetween(from, end));
  const done = db.getFirstSync<{ pts: number | null }>(
    'SELECT SUM(points) AS pts FROM day_actions WHERE exam_id = ? AND day >= ? AND day < ?', [e.id, from, today],
  )?.pts ?? 0;
  let goal = Math.max(0, target - done) / studyDaysBetween(today, Math.max(today + DAY / 2, weekEnd));
  const n = examSize(e.id, now);
  const usual = usualDay(today);
  if (usual !== null) goal = Math.min(goal, toPoints(USUAL_CAP * usual, n));
  return Math.max(toPoints(GOAL_FLOOR, n), goal);
}

// Settings changed the goal: today's rows are set again at the next look
export function resetTodayGoals() {
  db.runSync('DELETE FROM day_goal WHERE day = ?', [studyDay()]);
}

let lastCheck = 0;
// Sets today's start and goal for every upcoming exam, once a study day (Home / Progress focus)
export function noteGain(force = false) {
  const now = Date.now();
  if (!force && now - lastCheck < 3000) return;
  lastCheck = now;
  const day = studyDay(now);
  const have = new Set(db.getAllSync<{ exam_id: string }>('SELECT exam_id FROM day_goal WHERE day = ?', [day]).map((r) => r.exam_id));
  for (const e of upcomingExams(now)) {
    if (have.has(e.id)) continue;
    const p = projection(e);
    if (!p || p.days < 0) continue;
    // Points already added today (opened after studying): the day started that much lower
    const already = db.getFirstSync<{ pts: number | null }>(
      'SELECT SUM(points) AS pts FROM day_actions WHERE day = ? AND exam_id = ?', [day, e.id],
    )?.pts ?? 0;
    const start = Math.max(0, p.earned - already / 100);
    const typed = getDailyGoal(); // words a day
    db.runSync('INSERT OR IGNORE INTO day_goal (day, exam_id, start, goal) VALUES (?, ?, ?, ?)',
      [day, e.id, start, typed !== null ? toPoints(typed, examSize(e.id, now)) : autoGoal(e, start, now)]);
  }
}

// ---------- The goal chain ----------

// "Final 90% → Midterm 2 → Quiz 7 Fri": the course's last dated exam (its final, else whatever comes last),
// then the bigger exams on the way whose units include this one's, then this exam
export function goalChain(e: Exam): string {
  const all = listExams(e.groupId).filter((x) => x.date !== null).sort((a, b) => a.date! - b.date!);
  const last = all.filter((x) => x.kind === 'final').at(-1) ?? all.at(-1);
  const units = new Set(examWords(e).map((w) => w.unitId ?? ''));
  const covers = (x: Exam) => x.id !== e.id && x.date! >= e.date! && examWords(x).some((w) => units.has(w.unitId ?? ''));
  const mid = all.filter((x) => x.kind !== 'quiz' && x.id !== last?.id && covers(x)).slice(0, 1);
  const when = new Date(e.date!).toLocaleDateString(locale() ?? 'en-US', { weekday: 'short' });
  const chain = [...(last && last.id !== e.id ? [last] : []), ...mid].map((x) => x.name);
  return [...chain, `${e.name} ${when}`].join(' → ');
}

// ---------- This week (Progress's THIS WEEK card) ----------

// Everything below is in WORDS you'd remember on exam day (points × the exam's word count ÷ 100)
export type WeekColumn = {
  day: number;                       // local midnight
  kind: DayKind;
  actions: Record<Action, number>;   // words per action (each at least 0 in the chart; `net` keeps misses)
  total: number;                     // what the column shows: the sum of the actions above 0
  net: number;                       // with misses taken off
  goal: number | null;               // that day's goal (null = not tracked yet)
};

export type Week = {
  exam: Exam | null;
  exams: Exam[];                     // the switch: every upcoming exam, nearest first
  chain: string | null;              // "Final → Midterm 2 → Quiz 7 Fri"
  earned: number | null;             // the exam's Earned so far now (0–1)
  size: number;                      // the exam's words (Keep words in its scope)
  earnedWords: number | null;        // Earned so far in words ("93 of 150")
  goalWords: number;                 // 90% of them
  daysLeft: number | null;           // study days left before the exam (today included)
  needPerDay: number | null;         // words a day on average from now to reach the goal (0 = reached)
  columns: WeekColumn[];             // Mon..Sun
  today: WeekColumn;
  goalToday: number | null;
  todayLine: string;                 // "Today +3 words ready for the Midterm · goal 4"
  behindLine: string | null;         // "Behind after Tuesday: today's goal went up to 5 words."
  missed: WeekColumn[];
};

export const weekdayName = (day: number) => new Date(day).toLocaleDateString(locale() ?? 'en-US', { weekday: 'long' });
// Words: one decimal under 10 (so a small day still shows), whole words from 10
export const fmtWords = (x: number) => {
  if (Math.abs(x) >= 9.95) return String(Math.round(x));
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
const words = (x: number) => t(`${fmtWords(x)} ${Math.abs(Math.round(x * 10) / 10) === 1 ? 'word' : 'words'}`, `${fmtWords(x)}단어`);
export const wordsLabel = words;

export function columnDetail(col: WeekColumn, exam: Exam | null): string {
  const name = new Date(col.day).toLocaleDateString(locale() ?? 'en-US', { weekday: 'short' });
  if (col.kind === 'future') return t(`${name} · still to come`, `${name} · 아직`);
  if (col.kind === 'away') return t(`${name} · away`, `${name} · 자리 비움`);
  const parts = ACTIONS.filter((a) => Math.abs(col.actions[a]) >= 0.05).map((a) => `${ACTION_LABEL[a]} ${col.actions[a] > 0 ? '+' : ''}${fmtWords(col.actions[a])}`);
  const goal = col.goal !== null ? t(` (goal ${fmtWords(col.goal)})`, ` (목표 ${fmtWords(col.goal)})`) : '';
  return parts.length
    ? t(`${name} · +${words(col.total)} ready for ${exam?.name ?? 'the exam'}${goal} · ${parts.join(', ')}`, `${name} · ${exam?.name ?? '시험'} 대비 +${words(col.total)}${goal} · ${parts.join(', ')}`)
    : t(`${name} · nothing toward ${exam?.name ?? 'the exam'}${goal}`, `${name} · ${exam?.name ?? '시험'} 대비 없음${goal}`);
}

export function thisWeek(): Week {
  const days = weekDays();
  const exams = upcomingExams();
  const exam = weekExam();
  const todayDay = studyDay();
  const zero = (): Record<Action, number> => ({ homework: 0, reviews: 0, cram: 0, extra: 0 });
  const acts = new Map<number, Record<Action, number>>();
  const goals = new Map<number, number>();
  const size = exam ? examSize(exam.id) : 0;
  const w = (pts: number) => toWords(pts, size);
  if (exam) {
    for (const r of db.getAllSync<{ day: number; action: Action; points: number }>(
      'SELECT day, action, points FROM day_actions WHERE exam_id = ? AND day >= ?', [exam.id, days[0].day],
    )) {
      const a = acts.get(r.day) ?? zero();
      if (r.action in a) a[r.action] += w(r.points);
      acts.set(r.day, a);
    }
    for (const r of db.getAllSync<{ day: number; goal: number }>(
      'SELECT day, goal FROM day_goal WHERE exam_id = ? AND day >= ?', [exam.id, days[0].day],
    )) goals.set(r.day, w(r.goal));
  }
  const columns: WeekColumn[] = days.map((d) => {
    const a = acts.get(d.day) ?? zero();
    const total = ACTIONS.reduce((n, k) => n + Math.max(0, a[k]), 0);
    const net = ACTIONS.reduce((n, k) => n + a[k], 0);
    return { day: d.day, kind: d.kind, actions: a, total, net, goal: d.day > todayDay ? null : goals.get(d.day) ?? null };
  });
  const today = columns.find((c) => c.day === todayDay) ?? columns[columns.length - 1];
  const p = exam ? projection(exam) : null;
  const goalToday = today.goal;
  const missed = columns.filter((c) => c.kind === 'missed' || (c.kind === 'rest' && c.day < todayDay));
  let todayLine: string;
  if (!exam) todayLine = t('No exam coming up. Add one to a course to see what each night does for it.', '다가오는 시험이 없어요. 과정에 시험을 추가하면 매일 밤의 공부가 시험에 얼마나 도움이 되는지 볼 수 있어요.');
  else if (goalToday === null) todayLine = t(`Today +${words(today.total)} ready for ${exam.name}`, `오늘 ${exam.name} 대비 +${words(today.total)}`);
  else if (goalToday <= 0) todayLine = t(`${exam.name}: goal reached · today +${words(today.total)} keeps it there`, `${exam.name}: 목표 달성 · 오늘 +${words(today.total)}로 유지`);
  else todayLine = t(`Today +${words(today.total)} ready for ${exam.name} · goal ${fmtWords(goalToday)}`, `오늘 ${exam.name} 대비 +${words(today.total)} · 목표 ${fmtWords(goalToday)}`);
  // Behind: a past day this week that didn't reach its goal raised today's
  let behindLine: string | null = null;
  const short = columns.filter((c) => c.day < todayDay && c.goal !== null && c.goal > 0 && c.net < c.goal && c.kind !== 'away');
  if (exam && goalToday !== null && goalToday > 0 && short.length) {
    const prev = short.at(-1)!;
    if (goalToday > (prev.goal ?? 0) + 0.05) behindLine = t(`Behind after ${weekdayName(prev.day)}: today’s goal went up to ${words(goalToday)}.`, `${weekdayName(prev.day)}에 부족했어요: 오늘 목표가 ${words(goalToday)}로 올라갔어요.`);
  }
  return {
    exam, exams, chain: exam ? goalChain(exam) : null, earned: p?.earned ?? null,
    size, earnedWords: p ? Math.min(0.99, p.earned) * size : null, goalWords: (p?.goal ?? (exam ? goalShare(exam) : GOAL_SHARE)) * size,
    daysLeft: exam ? studyDaysLeft(exam) : null,
    needPerDay: exam && p ? w(goalFrom(p.goal, p.earned, studyDaysLeft(exam))) : null,
    columns, today, goalToday, todayLine, behindLine, missed,
  };
}
