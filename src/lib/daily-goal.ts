import type { Card } from 'ts-fsrs';

import { isKept } from '../data/words';
import { db } from './db';
import { dayStart, studyDay } from './day';
import { GOAL_SHARE, projection } from './exam-projection';
import { daysUntil, examMoment, examWords, listExams, type Exam } from './exams';
import { onAnswer, recallAt, type AnswerEvent } from './scheduler';
import { weekDays, type DayKind } from './streak';
import { listUserGroups } from './user-words';

// THIS WEEK (Batch 6c, docs/plans/progress-minutes-cram.md §1): what each action did for the next exam.
// A POINT = one point of an exam's "Earned so far" (projection().earned × 100): the recall each of its words
// would have at exam time with no more reviews, averaged over all its words (never studied = 0).
// Every rating that changes a card (scheduler.ts onAnswer) adds (recall at the exam after − before) ÷ the
// exam's word count × 100 to that exam, filed under the action it came from: Homework (homework, and new
// words learned in Today's review), Reviews (Today's review waves, a group's Study), Cram, Extra (the bonus
// wave, make-up, prep, exam review, warm-up, mastery checks, quiz misses). An answer counts for every
// upcoming exam whose words include it (the week card can switch between exams).
// The daily goal = the average still needed per study day: (90% − earned at the day's start) ÷ study days
// left before the exam (away days skipped). A missed day doesn't lower Earned so far, it just adds nothing,
// so the next day's goal goes up. SQLite (phone only): day_actions (points by day, exam, action) and
// day_goal (each exam's start and goal for the day, set at the day's first look).

const DAY = 86_400_000;

export const ACTIONS = ['homework', 'reviews', 'cram', 'extra'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = { homework: 'Homework', reviews: 'Reviews', cram: 'Cram', extra: 'Extra' };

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
    const words = examWords(e).filter(isKept).map((w) => w.id);
    return { id: e.id, at: examMoment(e) ?? e.date!, words: new Set(words), n: words.length };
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

// Study days from today up to the exam (exam day counts only until the exam: it's 1 when it's today)
function studyDaysLeft(e: Exam, now = Date.now()): number {
  const today = dayStart(now);
  const away = awayDayStarts();
  let days = 0;
  for (let i = 0; i < Math.max(1, daysUntil(e.date!)); i++) if (!away.has(dayStart(today + i * DAY + DAY / 2))) days++;
  return Math.max(1, days);
}

const goalFrom = (start: number, days: number) => Math.max(0, (GOAL_SHARE - start) * 100) / days;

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
    db.runSync('INSERT OR IGNORE INTO day_goal (day, exam_id, start, goal) VALUES (?, ?, ?, ?)',
      [day, e.id, start, goalFrom(start, studyDaysLeft(e, now))]);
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
  const when = new Date(e.date!).toLocaleDateString('en-US', { weekday: 'short' });
  const chain = [...(last && last.id !== e.id ? [last] : []), ...mid].map((x) => x.name);
  return [...chain, `${e.name} ${when}`].join(' → ');
}

// ---------- This week (Progress's THIS WEEK card) ----------

export type WeekColumn = {
  day: number;                       // local midnight
  kind: DayKind;
  actions: Record<Action, number>;   // points per action (each at least 0 in the chart; `net` keeps misses)
  total: number;                     // what the column shows: the sum of the actions above 0
  net: number;                       // with misses taken off
  goal: number | null;               // that day's goal (null = not tracked yet)
};

export type Week = {
  exam: Exam | null;
  exams: Exam[];                     // the switch: every upcoming exam, nearest first
  chain: string | null;              // "Final → Midterm 2 → Quiz 7 Fri"
  earned: number | null;             // the exam's Earned so far now (0–1)
  daysLeft: number | null;           // study days left before the exam (today included)
  needPerDay: number | null;         // points a day on average from now to reach the goal (0 = reached)
  columns: WeekColumn[];             // Mon..Sun
  today: WeekColumn;
  goalToday: number | null;
  todayLine: string;                 // "+1.8 of 2.5 points needed today"
  behindLine: string | null;         // "Behind after Tuesday: today's goal went up to 2.9."
  missed: WeekColumn[];
};

export const weekdayName = (day: number) => new Date(day).toLocaleDateString('en-US', { weekday: 'long' });
export const fmtPts = (x: number) => {
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
// Points are percentage points of the exam's score: always one decimal, so small days still show
export const fmtPct = (x: number) => `${(Math.round(x * 10) / 10).toFixed(1)}%`;

export function columnDetail(col: WeekColumn, exam: Exam | null): string {
  const name = new Date(col.day).toLocaleDateString('en-US', { weekday: 'short' });
  if (col.kind === 'future') return `${name} · still to come`;
  if (col.kind === 'away') return `${name} · away`;
  const parts = ACTIONS.filter((a) => Math.abs(col.actions[a]) >= 0.05).map((a) => `${ACTION_LABEL[a]} ${col.actions[a] > 0 ? '+' : ''}${fmtPct(col.actions[a])}`);
  const goal = col.goal !== null ? ` (goal +${fmtPct(col.goal)})` : '';
  return parts.length
    ? `${name} · +${fmtPct(col.total)} toward ${exam?.name ?? 'the exam'}${goal} · ${parts.join(', ')}`
    : `${name} · nothing toward ${exam?.name ?? 'the exam'}${goal}`;
}

export function thisWeek(): Week {
  const days = weekDays();
  const exams = upcomingExams();
  const exam = weekExam();
  const todayDay = studyDay();
  const zero = (): Record<Action, number> => ({ homework: 0, reviews: 0, cram: 0, extra: 0 });
  const acts = new Map<number, Record<Action, number>>();
  const goals = new Map<number, number>();
  if (exam) {
    for (const r of db.getAllSync<{ day: number; action: Action; points: number }>(
      'SELECT day, action, points FROM day_actions WHERE exam_id = ? AND day >= ?', [exam.id, days[0].day],
    )) {
      const a = acts.get(r.day) ?? zero();
      if (r.action in a) a[r.action] += r.points;
      acts.set(r.day, a);
    }
    for (const r of db.getAllSync<{ day: number; goal: number }>(
      'SELECT day, goal FROM day_goal WHERE exam_id = ? AND day >= ?', [exam.id, days[0].day],
    )) goals.set(r.day, r.goal);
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
  if (!exam) todayLine = 'No exam coming up. Add one to a course to see what each night does for it.';
  else if (goalToday === null) todayLine = `Today +${fmtPct(today.total)} toward ${exam.name}`;
  else if (goalToday <= 0) todayLine = `${exam.name}: goal reached · today +${fmtPct(today.total)} keeps it there`;
  else todayLine = `Today +${fmtPct(today.total)} of the +${fmtPct(goalToday)} needed`;
  // Behind: a past day this week that didn't reach its goal raised today's
  let behindLine: string | null = null;
  const short = columns.filter((c) => c.day < todayDay && c.goal !== null && c.goal > 0 && c.net < c.goal && c.kind !== 'away');
  if (exam && goalToday !== null && goalToday > 0 && short.length) {
    const prev = short.at(-1)!;
    if (goalToday > (prev.goal ?? 0) + 0.05) behindLine = `Behind after ${weekdayName(prev.day)}: today’s goal went up to +${fmtPct(goalToday)}.`;
  }
  return {
    exam, exams, chain: exam ? goalChain(exam) : null, earned: p?.earned ?? null,
    daysLeft: exam ? studyDaysLeft(exam) : null,
    needPerDay: exam && p ? goalFrom(p.earned, studyDaysLeft(exam)) : null,
    columns, today, goalToday, todayLine, behindLine, missed,
  };
}
