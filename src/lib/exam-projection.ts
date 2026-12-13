import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { BOOST_STEPS, allBoosts, getBoost, putBoost, removeBoost, wordsPerNight } from './exam-boost';
import { coversAll, dayStart, daysUntil, examUnits, examWords, getExam, listExams, relativeDay, scopeLabel, studyDay, type Exam } from './exams';
import { isKept } from '../data/words';
import { PREP, examPrep, todaysPrep, type PrepWord } from './prep';
import { listUnits, listUserGroups } from './user-words';
import { isDev } from './dev';

// Progress projection for one exam (Exams tab + exam details page, docs/plans/exams-tab.md).
// The same numbers as Home's exam pill (exam-status.ts):
// - total = the exam's studied Keep words (never-studied words are homework's job)
// - ready = words predicted at the course's prep target or more on exam day with only what's scheduled
// - forecast = ready + pool words that still have prep reviews planned (they come in Wave 3)
// - goal = 95% of total
// Chart lines: You (one point a day, saved in SQLite exam_progress), Forecast (today → exam day,
// rising as the planned prep reviews happen, flat before the prep window), Goal path (start → goal).

export const GOAL_SHARE = 0.95;
const DAY = 86_400_000;
const CHART_DAYS = 30; // the chart never starts more than this many days before the exam

db.execSync(`
  CREATE TABLE IF NOT EXISTS exam_progress (
    exam_id TEXT NOT NULL,
    day INTEGER NOT NULL,               -- local midnight
    ready INTEGER NOT NULL,             -- words ready on exam day (the latest count of the day)
    total INTEGER NOT NULL,             -- studied Keep words that day
    PRIMARY KEY (exam_id, day)
  );
`);

export type Point = { day: number; value: number };

export type Projection = {
  exam: Exam;
  days: number;            // until exam day (0 = today, negative = past)
  total: number;
  notStudied: number;
  ready: number;
  forecast: number;
  goal: number;
  short: boolean;          // forecast under the goal
  planned: number;         // pool words with prep reviews still planned
  pool: PrepWord[];        // still shaky, shakiest first
  hasPrep: boolean;        // this exam gets prep reviews (course settings)
  prepStart: number;       // first prep day (local midnight)
  history: Point[];        // You line, up to today (or exam day for past exams)
  forecastLine: Point[];   // today → exam day
  goalLine: Point[];       // start → each milestone's goal → exam goal
  start: number;           // chart's first day
  boost: BoostState | null; // "Add 5 min tonight" (null = can't be offered: no prep, not in the window, exam day)
  amber: boolean;          // status color: short, unless the extra minutes on now get there
  milestones: Milestone[]; // the smaller exams on the way (unit quizzes), with their goals (docs/plans/exam-milestones.md)
};

// A milestone on the way to a midterm / final: a smaller exam before it whose units are all inside it.
// goal = the exam's goal share of its words in every unit covered by milestones so far (cumulative).
export type Milestone = {
  exam: Exam;
  day: number;             // its date (local midnight)
  short: string;           // chart label: "Q3"
  scope: string;           // "Unit 3" / "4A"
  goal: number;            // words that should be ready by then
  value: number | null;    // past: your count that day; later: the forecast for that day
  past: boolean;
  ok: boolean;             // value reaches the goal
};

// Extra minutes a night (Part 3c-3, docs/plans/exam-boost.md)
export type BoostState = {
  on: boolean;
  minutes: number;         // on: the chosen minutes; off: the offer (5, or 10 when 5 isn't enough)
  forecast: number;        // words ready on exam day with them
  reachable: boolean;      // that forecast reaches the goal
  tonight: number;         // words in tonight's round
  line: Point[];           // the chart's "With +5 min" line
  offToday: boolean;       // switched itself off today: back on track
};

// One saved count a day; the first time an exam is seen, earlier at-risk counts from the
// readiness bar (exam_readiness) fill in what they can
function saveToday(e: Exam, ready: number, total: number) {
  const today = dayStart(Date.now());
  const seen = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM exam_progress WHERE exam_id = ?', [e.id])?.n ?? 0;
  if (!seen) {
    for (const r of db.getAllSync<{ day: number; at_risk: number }>(
      'SELECT day, at_risk FROM exam_readiness WHERE exam_id = ? AND day < ?', [e.id, today],
    )) {
      db.runSync('INSERT OR IGNORE INTO exam_progress (exam_id, day, ready, total) VALUES (?, ?, ?, ?)',
        [e.id, r.day, Math.max(0, total - r.at_risk), total]);
    }
  }
  db.runSync('INSERT OR REPLACE INTO exam_progress (exam_id, day, ready, total) VALUES (?, ?, ?, ?)', [e.id, today, ready, total]);
}

function history(examId: string, upTo: number): Point[] {
  return db.getAllSync<{ day: number; ready: number }>(
    'SELECT day, ready FROM exam_progress WHERE exam_id = ? AND day <= ? ORDER BY day', [examId, upTo],
  ).map((r) => ({ day: r.day, value: r.ready }));
}

const cache = new Map<string, { at: number; date: number | null; value: Projection | null }>();

// Development only (Settings → Developer tools): pretend every exam is a little short, so "Add 5 min tonight"
// can be tried without a real shortfall. Every shaky word counts as stuck, so the extra minutes can help.
const PRETEND_KEY = 'dev.examShort';
export const getPretendShort = () => isDev() && localStorage.getItem(PRETEND_KEY) === '1';
export function setPretendShort(on: boolean) {
  if (on) localStorage.setItem(PRETEND_KEY, '1');
  else localStorage.removeItem(PRETEND_KEY);
  cache.clear();
}

// The milestones of exam e (none for quizzes): see Milestone. history / forecastLine give the values.
function milestonesFor(e: Exam, saved: ReturnType<typeof loadSavedCards>, history: Point[], forecastLine: Point[]): Milestone[] {
  if (e.kind === 'quiz' || e.date === null) return [];
  const examDay = dayStart(e.date);
  const units = listUnits(e.groupId);
  const inside = new Set(examUnits(e, units).map((u) => u.id));
  const smaller = listExams(e.groupId)
    .filter((m) => m.id !== e.id && m.date !== null && dayStart(m.date) < examDay && !coversAll(m))
    .map((m) => ({ m, ids: examUnits(m, units).map((u) => u.id) }))
    .filter(({ ids }) => ids.length > 0 && ids.every((id) => inside.has(id)))
    .sort((a, b) => a.m.date! - b.m.date!);
  if (!smaller.length) return [];
  // Studied Keep words of the exam, by unit (the words the exam's goal counts)
  const byUnit = new Map<string, number>();
  for (const w of examWords(e)) {
    if (!isKept(w) || !saved.has(w.id) || !w.unitId) continue;
    byUnit.set(w.unitId, (byUnit.get(w.unitId) ?? 0) + 1);
  }
  const today = dayStart(Date.now());
  const valueOn = (day: number): number | null => {
    if (day >= today) {
      const f = forecastLine.find((pt) => pt.day >= day) ?? forecastLine.at(-1);
      return f ? f.value : null;
    }
    const h = [...history].reverse().find((pt) => pt.day <= day);
    return h ? h.value : null;
  };
  const covered = new Set<string>();
  let quizNo = 0;
  return smaller.map(({ m, ids }) => {
    ids.forEach((id) => covered.add(id));
    const words = [...covered].reduce((n, id) => n + (byUnit.get(id) ?? 0), 0);
    const goal = Math.ceil(words * GOAL_SHARE);
    const day = dayStart(m.date!);
    const value = valueOn(day);
    if (m.kind === 'quiz') quizNo++;
    const num = m.name.match(/\d+/)?.[0];
    const short = m.kind === 'quiz' ? `Q${num ?? quizNo}` : m.name.slice(0, 3);
    return { exam: m, day, short, scope: scopeLabel(m, units), goal, value, past: day < today, ok: value !== null && value >= goal };
  });
}

// null = no date, or none of its words studied yet. fresh = skip the 3-second cache (right after answers)
export function projection(e: Exam, saved = loadSavedCards(), fresh = false): Projection | null {
  const hit = cache.get(e.id);
  if (!fresh && hit && hit.date === e.date && Date.now() - hit.at < 3000) return hit.value;
  const value = build(e, saved);
  cache.set(e.id, { at: Date.now(), date: e.date, value });
  return value;
}

function build(e: Exam, saved: ReturnType<typeof loadSavedCards>): Projection | null {
  if (e.date === null) return null;
  const examDay = dayStart(e.date);
  const today = dayStart(Date.now());
  const days = daysUntil(examDay);
  const s = getCourseSettings(e.groupId);
  const hasPrep = s.prepDays > 0 && (e.kind !== 'quiz' || s.prepQuizzes);
  const prepStart = examDay - s.prepDays * DAY;

  // A past exam: frozen at exam day (its saved counts only)
  if (days < 0) {
    const h = history(e.id, examDay);
    const last = h.at(-1);
    const row = last && db.getFirstSync<{ total: number }>('SELECT total FROM exam_progress WHERE exam_id = ? AND day = ?', [e.id, last.day]);
    if (!last || !row || row.total <= 0) return null;
    const goal = Math.ceil(row.total * GOAL_SHARE);
    return {
      exam: e, days, total: row.total, notStudied: 0, ready: last.value, forecast: last.value, goal,
      short: last.value < goal, planned: 0, pool: [], hasPrep, prepStart, boost: null, amber: last.value < goal,
      history: h, forecastLine: [], goalLine: [{ day: h[0].day, value: h[0].value }, { day: examDay, value: goal }], start: h[0].day,
      milestones: [],
    };
  }

  const p = examPrep(e, saved);
  const total = p.total - p.notStudied;
  if (total <= 0) return null;
  const ready = total - p.pool.length;
  const planned = hasPrep && days > 0 ? p.pool.filter((w) => w.reps < PREP.reviewsPerWord).length : 0;
  const goal = Math.ceil(total * GOAL_SHARE);
  const pretend = getPretendShort();
  const forecast = pretend
    ? Math.min(ready + planned, goal - Math.max(1, Math.round(total * 0.04))) // (can be under today's count: test only)
    : Math.min(total, ready + planned);
  saveToday(e, ready, total);
  noteDayStart(e.id, ready, total);

  const h = history(e.id, today).filter((pt) => pt.day >= examDay - CHART_DAYS * DAY);
  const start = Math.min(h[0]?.day ?? today, today);

  // Forecast: planned words become ready evenly over the prep days left (exam day has no prep)
  const firstPrep = Math.max(today, prepStart);
  const prepDaysLeft = Math.max(1, Math.round((examDay - firstPrep) / DAY));
  const forecastLine: Point[] = [];
  for (let d = today; d <= examDay; d += DAY) {
    const done = d <= firstPrep ? 0 : Math.min(1, Math.round((d - firstPrep) / DAY) / prepDaysLeft);
    forecastLine.push({ day: d, value: Math.round(ready + planned * done) });
  }
  if (forecastLine.length) forecastLine[forecastLine.length - 1].value = forecast;

  const first = h[0] ?? { day: today, value: ready };
  const pool = [...p.pool].sort((a, b) => Number(b.tricky) - Number(a.tricky) || a.recall - b.recall);
  const short = forecast < goal;

  // Extra minutes: they can fix "stuck" words (had their prep reviews, still not ready; the forecast
  // doesn't count them). Like prep, each needs 2 more reviews on different days.
  let boost: BoostState | null = null;
  const saved_ = getBoost(e.id);
  const offerable = hasPrep && days >= 1 && prepStart <= today;
  if (saved_) {
    if (saved_.offDay !== undefined) {
      if (saved_.offDay !== today) removeBoost(e.id); // yesterday's "back on track" note is done
    } else if (!offerable) removeBoost(e.id);      // exam day, or out of the window
    else if (!short) putBoost(e.id, { ...saved_, offDay: today }); // back on track: off, and the card says so today
  }
  const b = getBoost(e.id);
  if (offerable) {
    const stuck = pretend ? total : pool.filter((w) => w.reps >= PREP.reviewsPerWord).length;
    const nights = days; // tonight through the night before the exam
    const withMin = (m: number) => Math.min(total, forecast + Math.min(stuck, Math.floor((wordsPerNight(m) * nights) / PREP.reviewsPerWord)));
    const on = !!b && !b.offDay;
    const minutes = on ? b!.minutes : BOOST_STEPS.find((m) => withMin(m) >= goal) ?? BOOST_STEPS[BOOST_STEPS.length - 1];
    const bf = withMin(minutes);
    const extra = bf - forecast;
    const line = forecastLine.map((pt, i) => ({
      day: pt.day,
      value: i === forecastLine.length - 1 ? bf : Math.round(pt.value + (extra * Math.round((pt.day - today) / DAY)) / Math.max(1, nights)),
    }));
    boost = {
      on, minutes, forecast: bf, reachable: bf >= goal, line, offToday: b?.offDay === today,
      tonight: on && b!.day === today && b!.ids ? b!.ids.length : wordsPerNight(minutes),
    };
  }
  // Milestones (unit quizzes on the way): the goal path steps up through their goals. The line never
  // goes down: when you're already past a milestone's goal it stays level (the diamond sits below it).
  const historyPts = h.length ? h : [{ day: today, value: ready }];
  const milestones = milestonesFor(e, saved, historyPts, forecastLine);
  const goalLine: Point[] = [{ day: first.day, value: first.value }];
  for (const m of milestones) {
    if (m.day <= first.day) continue;
    goalLine.push({ day: m.day, value: Math.max(goalLine.at(-1)!.value, Math.min(goal, m.goal)) });
  }
  goalLine.push({ day: examDay, value: Math.max(goalLine.at(-1)!.value, goal) });
  return {
    exam: e, days, total, notStudied: p.notStudied, ready, forecast, goal, short,
    planned, pool, hasPrep, prepStart, history: historyPts,
    forecastLine, goalLine, start, milestones,
    boost, amber: short && !(boost?.on && boost.reachable),
  };
}

// ---------- Gear checkpoints and tonight's gain (Part 3c-4, docs/plans/exam-gear-buds.md) ----------

// Ready now = ready ÷ studied words (the details page's bar). Each checkpoint reached = one piece of
// gear (plant: a bud opens). It can drop back if words slip: then it's just not earned, no message.
export const CHECKPOINTS = [
  { key: 'shield', label: 'Shield', at: 0.7 },
  { key: 'helmet', label: 'Helmet', at: 0.85 },
  { key: 'sword', label: 'Sword', at: 0.95 },
] as const;
export type GearKey = (typeof CHECKPOINTS)[number]['key'];

export const readyShare = (p: Pick<Projection, 'ready' | 'total'>) => (p.total > 0 ? p.ready / p.total : 0);
export const earnedGear = (share: number) => CHECKPOINTS.map((cp) => share >= cp.at);

// The first count of each day, per exam (localStorage, phone only): "tonight" starts there
type DayStart = { day: number; ready: number; total: number };
const START_KEY = 'examReady.start';
function dayStarts(): Record<string, DayStart> {
  try {
    return JSON.parse(localStorage.getItem(START_KEY) ?? '{}') as Record<string, DayStart>;
  } catch {
    return {};
  }
}
function noteDayStart(examId: string, ready: number, total: number) {
  const today = dayStart(Date.now());
  const all = dayStarts();
  if (all[examId]?.day === today) return;
  for (const id of Object.keys(all)) if (all[id].day !== today) delete all[id]; // only today's are needed
  all[examId] = { day: today, ready, total };
  localStorage.setItem(START_KEY, JSON.stringify(all));
}

export type TonightGain = {
  exam: Exam;
  before: number;          // Ready now at the start of today (0–1)
  after: number;           // now
  earned: GearKey[];       // checkpoints crossed tonight, not announced before
};

const PREVIEW_GAIN_KEY = 'dev.readyGain';
export const getPreviewGain = () => isDev() && localStorage.getItem(PREVIEW_GAIN_KEY) === '1';
export function setPreviewGain(on: boolean) {
  if (on) localStorage.setItem(PREVIEW_GAIN_KEY, '1');
  else localStorage.removeItem(PREVIEW_GAIN_KEY);
}

const SHOWN_KEY = 'examReady.shown'; // the day the bar was last shown: once a night
const gearKey = (examId: string) => `examGear.${examId}`;

// For the last wave's "Watered today ✓": tonight's gain for the Home pill's exam, at most once a
// day, and only when it went up by a word and +1% or more. Nothing negative, ever.
export function tonightGain(e: Exam | null): TonightGain | null {
  if (!e) return null;
  const today = dayStart(Date.now());
  const p = projection(e, loadSavedCards(), true);
  // Development only (Settings → Developer tools): show it every time, as if tonight added 6%
  if (getPreviewGain() && p && p.days >= 0) {
    const after = readyShare(p);
    const before = Math.max(0, after - 0.06);
    return { exam: e, before, after, earned: CHECKPOINTS.filter((cp) => before < cp.at && after >= cp.at).map((cp) => cp.key) };
  }
  if (Number(localStorage.getItem(SHOWN_KEY)) === today) return null;
  const start = dayStarts()[e.id];
  if (!p || p.days < 0 || !start || start.day !== today || start.total <= 0) return null;
  const before = start.ready / start.total;
  const after = readyShare(p);
  if (p.ready - start.ready < 1 || Math.round(after * 100) - Math.round(before * 100) < 1) return null;
  const announced = new Set((localStorage.getItem(gearKey(e.id)) ?? '').split(',').filter(Boolean));
  const earned = CHECKPOINTS.filter((cp) => before < cp.at && after >= cp.at && !announced.has(cp.key)).map((cp) => cp.key);
  localStorage.setItem(SHOWN_KEY, String(today));
  if (earned.length) localStorage.setItem(gearKey(e.id), [...announced, ...earned].join(','));
  return { exam: e, before, after, earned };
}

// Turn the extra minutes on/off (the details page). The cached projection is dropped so the page redraws.
export function startBoost(e: Exam, minutes: number) {
  putBoost(e.id, { minutes, since: Date.now() });
  cache.delete(e.id);
}
export function stopBoost(e: Exam) {
  removeBoost(e.id);
  cache.delete(e.id);
}

// Tonight's extra words for every exam with the minutes on, not answered yet (budget.ts puts them in
// Wave 3, like prep). Picked once a day: stuck words first (shakiest first), then other shaky words;
// never words in `exclude` (tonight's waves) or today's prep set.
export function boostLeftToday(exclude: Set<string>): { id: string; exam: string }[] {
  const all = allBoosts();
  if (!Object.keys(all).length) return [];
  const today = studyDay(); // tonight's words stay the same past midnight
  const taken = new Set([...exclude, ...todaysPrep().map((i) => i.id)]);
  const out: { id: string; exam: string }[] = [];
  for (const id of Object.keys(all)) {
    const e = getExam(id);
    if (!e) {
      removeBoost(id);
      continue;
    }
    const p = projection(e); // may switch it off
    const b = getBoost(id);
    if (!p?.boost?.on || !b) continue;
    let ids = b.day === today && b.ids ? b.ids : null;
    if (!ids) {
      const stuck = p.pool.filter((w) => w.reps >= PREP.reviewsPerWord);
      const rest = p.pool.filter((w) => w.reps < PREP.reviewsPerWord);
      ids = [...stuck, ...rest].map((w) => w.word.id).filter((w) => !taken.has(w)).slice(0, wordsPerNight(b.minutes));
      putBoost(id, { ...b, day: today, ids });
    }
    for (const w of ids) {
      if (!taken.has(w)) out.push({ id: w, exam: id });
      taken.add(w);
    }
  }
  const answered = new Set(db.getAllSync<{ word_id: string }>(
    `SELECT DISTINCT word_id FROM review_log WHERE mode IN ('review', 'prep') AND reviewed_at >= ?`, [today],
  ).map((r) => r.word_id));
  return out.filter((i) => !answered.has(i.id));
}

const examWord = (e: Exam) => (EN[e.kind] ?? (e.kind === 'quiz' ? 'quiz' : 'exam')).toLowerCase();

// "On track for 95% by Dec 30" / "A little short: about 680 of 713 words"
export function statusText(p: Projection): { title: string; detail: string } {
  const date = new Date(p.exam.date!).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (p.days < 0) {
    return p.short
      ? { title: `${p.ready} of ${p.total} words ready on exam day`, detail: 'Exam done. 수고했어요!' }
      : { title: `Reached ${Math.round(GOAL_SHARE * 100)}% by exam day ✓`, detail: `${p.ready} of ${p.total} words ready. 수고했어요!` };
  }
  if (p.days === 0) return { title: `${p.ready} of ${p.total} words ready today`, detail: '화이팅! A short warm-up of your shakiest words is on Home.' };
  const b = p.boost;
  const pct = `${Math.round(GOAL_SHARE * 100)}%`;
  if (b?.on) {
    const tonight = b.tonight ? `Tonight: ${b.tonight} shaky ${examWord(p.exam)} words in your words to keep fresh.` : 'Tonight’s extra words are done ✓';
    return b.reachable
      ? { title: `On track with +${b.minutes} min a night`, detail: tonight }
      : { title: `About ${b.forecast} of ${p.goal} words with +${b.minutes} min`, detail: `${tonight} Your shakiest words come first.` };
  }
  if (p.short) {
    if (b) {
      return {
        title: `A little short: about ${p.forecast} of ${p.goal} words`,
        detail: b.reachable
          ? `${b.minutes} extra minutes a night on your shakiest ${examWord(p.exam)} words gets you there.`
          : `Even ${b.minutes} extra minutes won’t quite reach ${pct} by ${date}. They’d go to your shakiest words: about ${b.forecast} ready.`,
      };
    }
    return {
      title: `A little short: about ${p.forecast} of ${p.goal} words`,
      detail: !p.hasPrep
        ? 'Prep reviews are off for this exam. Exam review on its words gets you there.'
        : `Prep starts ${new Date(p.prepStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: a few minutes a night on your shakiest words.`,
    };
  }
  if (b?.offToday) return { title: `Back on track for ${pct} by ${date}`, detail: 'So the extra minutes are off ✓ Keep doing your nightly waves.' };
  return { title: `On track for ${pct} by ${date}`, detail: 'Keep doing your nightly waves. No cramming needed.' };
}

// ---------- Titles ----------

const KO: Partial<Record<Exam['kind'], string>> = { midterm: '중간고사', final: '기말고사' };
const EN: Partial<Record<Exam['kind'], string>> = { midterm: 'Midterm', final: 'Final' };

// "중간고사 · Midterm"; quizzes and other exams use their own name
export function examHeading(e: Exam): string {
  const ko = KO[e.kind];
  return ko ? `${ko} · ${e.name || EN[e.kind]}` : e.name || 'Exam';
}

// "Wed, Dec 30 · in 18 days · Sogang 4A · 1과–5과"
export function examSubtitle(e: Exam, groupName?: string): string {
  const parts: string[] = [];
  if (e.date !== null) {
    parts.push(new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }));
    parts.push(relativeDay(e.date));
  } else parts.push('No date yet');
  const group = groupName ?? listUserGroups().find((g) => g.id === e.groupId)?.name;
  if (group) parts.push(group);
  parts.push(scopeLabel(e, listUnits(e.groupId)));
  return parts.join(' · ');
}

// Every exam in every course, split for the Exams tab
export function allExams(): { upcoming: Exam[]; undated: Exam[]; past: Exam[]; groupNames: Map<string, string> } {
  const groups = listUserGroups();
  const exams = groups.flatMap((g) => listExams(g.id));
  const today = dayStart(Date.now());
  const byDate = (a: Exam, b: Exam) => a.date! - b.date!;
  return {
    upcoming: exams.filter((e) => e.date !== null && e.date >= today).sort(byDate),
    undated: exams.filter((e) => e.date === null),
    past: exams.filter((e) => e.date !== null && e.date < today).sort((a, b) => byDate(b, a)),
    groupNames: new Map(groups.map((g) => [g.id, g.name])),
  };
}
