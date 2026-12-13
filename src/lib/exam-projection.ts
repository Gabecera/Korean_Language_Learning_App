import { getCourseSettings } from './course-settings';
import { db, loadSavedCards } from './db';
import { BOOST_STEPS, allBoosts, getBoost, putBoost, removeBoost, wordsPerNight } from './exam-boost';
import { coversAll, dayStart, daysUntil, examMoment, examUnits, getExam, listExams, relativeDay, scopeLabel, studyDay, type Exam } from './exams';
import { PREP, examPrep, todaysPrep, type PrepWord } from './prep';
import { examDayRecall, recallChance } from './scheduler';
import { listUnits, listUserGroups } from './user-words';
import { isDev } from './dev';

// Progress projection for one exam (Exams tab + exam details page, docs/plans/exams-tab.md).
// The same numbers as Home's exam pill (exam-status.ts). Bot findings Batch 4: the main number is the
// EXPECTED SCORE = the average predicted recall at exam time over ALL the exam's Keep words in scope
// (never-studied words count 0):
// - scoreNow = with only the reviews already scheduled (each counted as an Okay) → the "You" line, gear
// - score = scoreNow plus the prep reviews still planned for shaky words (they come in Wave 3) → the forecast
// - goal = 90% expected score
// - ready = words predicted at the course's prep target or more ("120 of 150 words solid", a detail line)
// Predictions are made for max(exam time (noon without one), now). On exam day no more reviews are
// assumed: the expected score is the plain FSRS recall at exam time (once it starts, right now). Chart lines (all 0–1): You (one point a day, SQLite
// exam_progress), Forecast (today → exam day, rising as the planned prep happens, flat before the
// prep window), Goal path (start → 90%).

export const GOAL_SHARE = 0.9;
const DAY = 86_400_000;
const CHART_DAYS = 30; // the chart never starts more than this many days before the exam
const PREP_HOUR = 20;  // planned prep reviews are assumed in the evening

db.execSync(`
  CREATE TABLE IF NOT EXISTS exam_progress (
    exam_id TEXT NOT NULL,
    day INTEGER NOT NULL,               -- local midnight
    ready INTEGER NOT NULL,             -- words ready on exam day (the latest count of the day)
    total INTEGER NOT NULL,             -- studied Keep words that day
    PRIMARY KEY (exam_id, day)
  );
`);
// Batch 4: the expected score that day (scoreNow, 0–1) and per unit (JSON { unitId: [recall sum, words] })
const progressColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(exam_progress)').map((c) => c.name);
if (!progressColumns.includes('score')) db.execSync('ALTER TABLE exam_progress ADD COLUMN score REAL');
if (!progressColumns.includes('units')) db.execSync('ALTER TABLE exam_progress ADD COLUMN units TEXT');

export type Point = { day: number; value: number };
type UnitSums = Record<string, [number, number]>; // unit id ('' = no unit) → [recall sum, words]

export type Projection = {
  exam: Exam;
  days: number;            // until exam day (0 = today, negative = past)
  words: number;           // Keep words in the exam's scope (the expected score's words)
  total: number;           // of those, studied
  notStudied: number;
  ready: number;           // studied words at the prep target or more on exam day ("solid")
  scoreNow: number;        // expected score with what's scheduled (0–1)
  score: number;           // expected score with the planned prep too: the forecast (0–1)
  goal: number;            // GOAL_SHARE
  short: boolean;          // score under the goal
  planned: number;         // pool words with prep reviews still planned
  pool: PrepWord[];        // still shaky, shakiest first
  hasPrep: boolean;        // this exam gets prep reviews (course settings)
  prepStart: number;       // first prep day (local midnight)
  history: Point[];        // You line (scoreNow a day), up to today (or exam day for past exams)
  forecastLine: Point[];   // today → exam day
  goalLine: Point[];       // start → goal
  start: number;           // chart's first day
  boost: BoostState | null; // "Add 5 min tonight" (null = can't be offered: no prep, not in the window, exam day)
  amber: boolean;          // status color: short, unless the extra minutes on now get there
  milestones: Milestone[]; // the smaller exams on the way (unit quizzes), with their goals (docs/plans/exam-milestones.md)
};

// A milestone on the way to a midterm / final: a smaller exam before it whose units are all inside it.
// goal = 90% expected score (on the big exam's day) over every unit covered by milestones so far.
export type Milestone = {
  exam: Exam;
  day: number;             // its date (local midnight)
  short: string;           // chart label: "Q3"
  scope: string;           // "Unit 3" / "4A"
  goal: number;            // GOAL_SHARE
  value: number | null;    // those units' expected score: past = that day's, later = the forecast for that day
  past: boolean;
  ok: boolean;             // value reaches the goal
};

// Extra minutes a night (Part 3c-3, docs/plans/exam-boost.md)
export type BoostState = {
  on: boolean;
  minutes: number;         // on: the chosen minutes; off: the offer (5, or 10 when 5 isn't enough)
  forecast: number;        // expected score with them (0–1)
  reachable: boolean;      // that forecast reaches the goal
  tonight: number;         // words in tonight's round
  line: Point[];           // the chart's "With +5 min" line
  offToday: boolean;       // switched itself off today: back on track
};

// One saved count a day; the first time an exam is seen, earlier at-risk counts from the
// readiness bar (exam_readiness) fill in what they can (no score: not drawn)
function saveToday(e: Exam, ready: number, total: number, score: number, units: UnitSums) {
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
  db.runSync('INSERT OR REPLACE INTO exam_progress (exam_id, day, ready, total, score, units) VALUES (?, ?, ?, ?, ?, ?)',
    [e.id, today, ready, total, score, JSON.stringify(units)]);
}

type ProgressRow = { day: number; ready: number; total: number; score: number | null; units: string | null };
function progressRows(examId: string, upTo: number): ProgressRow[] {
  return db.getAllSync<ProgressRow>(
    'SELECT day, ready, total, score, units FROM exam_progress WHERE exam_id = ? AND day <= ? ORDER BY day', [examId, upTo],
  );
}

const cache = new Map<string, { at: number; date: number | null; value: Projection | null }>();

// Development only (Settings → Developer tools): pretend every exam is a little short, so "Add 5 min tonight"
// can be tried without a real shortfall. Every studied word counts as stuck, so the extra minutes can help.
const PRETEND_KEY = 'dev.examShort';
export const getPretendShort = () => isDev() && localStorage.getItem(PRETEND_KEY) === '1';
export function setPretendShort(on: boolean) {
  if (on) localStorage.setItem(PRETEND_KEY, '1');
  else localStorage.removeItem(PRETEND_KEY);
  cache.clear();
}

const unitShare = (sums: UnitSums, ids: Iterable<string>): number | null => {
  let s = 0, n = 0;
  for (const id of ids) {
    s += sums[id]?.[0] ?? 0;
    n += sums[id]?.[1] ?? 0;
  }
  return n > 0 ? s / n : null;
};

// The milestones of exam e (none for quizzes): see Milestone. Past values come from that day's saved
// per-unit sums; later ones ramp from today's (scheduled only) to the forecast's like the forecast line.
function milestonesFor(e: Exam, rows: ProgressRow[], unitsNow: UnitSums, unitsWith: UnitSums, ramp: (day: number) => number): Milestone[] {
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
  const today = dayStart(Date.now());
  const covered = new Set<string>();
  let quizNo = 0;
  return smaller.map(({ m, ids }) => {
    ids.forEach((id) => covered.add(id));
    const day = dayStart(m.date!);
    let value: number | null;
    if (day >= today) {
      const now = unitShare(unitsNow, covered);
      const withPrep = unitShare(unitsWith, covered);
      value = now === null || withPrep === null ? null : now + (withPrep - now) * ramp(day);
    } else {
      const row = [...rows].reverse().find((r) => r.day <= day && r.units);
      value = row ? unitShare(JSON.parse(row.units!) as UnitSums, covered) : null;
    }
    if (m.kind === 'quiz') quizNo++;
    const num = m.name.match(/\d+/)?.[0];
    const short = m.kind === 'quiz' ? `Q${num ?? quizNo}` : m.name.slice(0, 3);
    return { exam: m, day, short, scope: scopeLabel(m, units), goal: GOAL_SHARE, value, past: day < today, ok: value !== null && value >= GOAL_SHARE - 1e-9 };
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

// `count` review times spread evenly over the days from..to (local midnights), in the evening
function spread(count: number, from: number, to: number): number[] {
  if (count <= 0 || to < from) return [];
  const days = Math.round((to - from) / DAY) + 1;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = count === 1 ? Math.floor((days - 1) / 2) : Math.round((i * (days - 1)) / (count - 1));
    const d = new Date(from + k * DAY);
    d.setHours(PREP_HOUR, 0, 0, 0);
    out.push(d.getTime());
  }
  return out;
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
    const rows = progressRows(e.id, examDay);
    const last = rows.at(-1);
    if (!last || last.total <= 0) return null;
    const scored = rows.filter((r) => r.score !== null);
    // Rows from before Batch 4 have no score: then the old ready share stands in
    const h: Point[] = scored.length ? scored.map((r) => ({ day: r.day, value: r.score! })) : rows.map((r) => ({ day: r.day, value: r.total ? r.ready / r.total : 0 }));
    const final = h.at(-1)!.value;
    return {
      exam: e, days, words: last.total, total: last.total, notStudied: 0, ready: last.ready, scoreNow: final, score: final,
      goal: GOAL_SHARE, short: final < GOAL_SHARE, planned: 0, pool: [], hasPrep, prepStart, boost: null, amber: final < GOAL_SHARE,
      history: h, forecastLine: [], goalLine: [{ day: h[0].day, value: h[0].value }, { day: examDay, value: GOAL_SHARE }], start: h[0].day,
      milestones: [],
    };
  }

  const p = examPrep(e, saved);
  const total = p.total - p.notStudied;
  if (total <= 0) return null;
  const ready = total - p.pool.length;
  const now = Date.now();
  const moment = examMoment(e)!;
  const at = Math.max(moment, now);
  // On exam day no more reviews are assumed (an overdue word isn't counted as reviewed before the exam):
  // the plain FSRS recall at exam time, or right now once it has started
  const examDay_ = days === 0;
  const predict = (fsrs: string, extra: number[] = []) => (examDay_ ? recallChance(fsrs, at) : examDayRecall(fsrs, at, now, extra));

  // Planned prep: each pool word's remaining prep reviews, spread over the prep days left
  const firstPrep = Math.max(today, prepStart);
  const lastPrep = examDay - DAY;
  const planning = hasPrep && days > 0;
  const poolBy = new Map(p.pool.map((w) => [w.word.id, w]));
  const planned = planning ? p.pool.filter((w) => w.reps < PREP.reviewsPerWord).length : 0;

  type Scored = { id: string; unit: string; fsrs: string | null; now: number; withPrep: number };
  const scored: Scored[] = p.words.map((w) => {
    const card = saved.get(w.id);
    if (!card) return { id: w.id, unit: w.unitId ?? '', fsrs: null, now: 0, withPrep: 0 };
    const r = predict(card.fsrs);
    const pw = poolBy.get(w.id);
    const left = planning && pw ? Math.max(0, PREP.reviewsPerWord - pw.reps) : 0;
    return { id: w.id, unit: w.unitId ?? '', fsrs: card.fsrs, now: r, withPrep: left ? predict(card.fsrs, spread(left, firstPrep, lastPrep)) : r };
  });
  const n = Math.max(1, scored.length);
  const scoreNow = scored.reduce((a, x) => a + x.now, 0) / n;
  const pretend = getPretendShort();
  const realScore = scored.reduce((a, x) => a + x.withPrep, 0) / n;
  const score = pretend ? Math.min(realScore, GOAL_SHARE - 0.04) : realScore; // (can be under today's: test only)
  const unitsNow: UnitSums = {};
  const unitsWith: UnitSums = {};
  for (const x of scored) {
    const a = (unitsNow[x.unit] ??= [0, 0]);
    a[0] += x.now; a[1]++;
    const b = (unitsWith[x.unit] ??= [0, 0]);
    b[0] += x.withPrep; b[1]++;
  }
  // Exam day's saved count is what the trophy uses: with a time, it stops at the exam (studying after it
  // doesn't count); without one the app can't know, so the day's last count stands
  if (!(days === 0 && e.time !== null && now >= moment)) saveToday(e, ready, total, scoreNow, unitsNow);
  noteDayStart(e.id, scoreNow);

  const rows = progressRows(e.id, today);
  const h = rows.filter((r) => r.score !== null && r.day >= examDay - CHART_DAYS * DAY).map((r) => ({ day: r.day, value: r.score! }));
  const start = Math.min(h[0]?.day ?? today, today);

  // Forecast: the planned prep lifts the score evenly over the prep days left (exam day has no prep)
  const prepDaysLeft = Math.max(1, Math.round((examDay - firstPrep) / DAY));
  const ramp = (d: number) => (d <= firstPrep ? 0 : Math.min(1, Math.round((d - firstPrep) / DAY) / prepDaysLeft));
  const forecastLine: Point[] = [];
  for (let d = today; d <= examDay; d += DAY) forecastLine.push({ day: d, value: scoreNow + (score - scoreNow) * ramp(d) });
  if (forecastLine.length) forecastLine[forecastLine.length - 1].value = score;

  const first = h[0] ?? { day: today, value: scoreNow };
  const pool = [...p.pool].sort((a, b) => Number(b.tricky) - Number(a.tricky) || a.recall - b.recall);
  const short = score < GOAL_SHARE;

  // Extra minutes: they can fix "stuck" words (had their prep reviews, still shaky; the forecast
  // doesn't plan more for them). Like prep, each gets 2 more reviews on different days.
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
    // What two more reviews do for each stuck word, shakiest first
    const stuck = scored
      .filter((x) => x.fsrs !== null && (pretend || (poolBy.get(x.id)?.reps ?? 0) >= PREP.reviewsPerWord && poolBy.has(x.id)))
      .sort((a, b2) => a.withPrep - b2.withPrep);
    const twice = spread(2, today, lastPrep);
    const gains = stuck.map((x) => Math.max(0, predict(x.fsrs!, twice) - x.withPrep));
    const nights = days; // tonight through the night before the exam
    const withMin = (m: number) => {
      const fix = Math.min(gains.length, Math.floor((wordsPerNight(m) * nights) / PREP.reviewsPerWord));
      const gain = gains.slice(0, fix).reduce((a, g) => a + g, 0) / n;
      return Math.min(1, pretend ? Math.max(score + gain, GOAL_SHARE + 0.01) : score + gain);
    };
    const on = !!b && !b.offDay;
    const minutes = on ? b!.minutes : BOOST_STEPS.find((m) => withMin(m) >= GOAL_SHARE) ?? BOOST_STEPS[BOOST_STEPS.length - 1];
    const bf = withMin(minutes);
    const extra = bf - score;
    const line = forecastLine.map((pt, i) => ({
      day: pt.day,
      value: i === forecastLine.length - 1 ? bf : pt.value + (extra * Math.round((pt.day - today) / DAY)) / Math.max(1, nights),
    }));
    boost = {
      on, minutes, forecast: bf, reachable: bf >= GOAL_SHARE, line, offToday: b?.offDay === today,
      tonight: on && b!.day === today && b!.ids ? b!.ids.length : wordsPerNight(minutes),
    };
  }
  // Milestones (unit quizzes on the way): the goal path reaches 90% at the first one and stays there
  const historyPts = h.length ? h : [{ day: today, value: scoreNow }];
  const milestones = milestonesFor(e, rows, unitsNow, unitsWith, ramp);
  const goalLine: Point[] = [{ day: first.day, value: Math.min(first.value, GOAL_SHARE) }];
  const firstMark = milestones.find((m) => m.day > first.day);
  if (firstMark) goalLine.push({ day: firstMark.day, value: GOAL_SHARE });
  goalLine.push({ day: examDay, value: GOAL_SHARE });
  return {
    exam: e, days, words: scored.length, total, notStudied: p.notStudied, ready, scoreNow, score, goal: GOAL_SHARE, short,
    planned, pool, hasPrep, prepStart, history: historyPts,
    forecastLine, goalLine, start, milestones,
    boost, amber: short && !(boost?.on && boost.reachable),
  };
}

// ---------- Gear checkpoints and tonight's gain (Part 3c-4, docs/plans/exam-gear-buds.md) ----------

// Expected now = scoreNow (the details page's bar; bot findings Batch 4). Each checkpoint reached = one
// piece of gear (plant: a bud opens). It can drop back if words slip: then it's just not earned, no message.
export const CHECKPOINTS = [
  { key: 'shield', label: 'Shield', at: 0.7 },
  { key: 'helmet', label: 'Helmet', at: 0.85 },
  { key: 'sword', label: 'Sword', at: 0.95 },
] as const;
export type GearKey = (typeof CHECKPOINTS)[number]['key'];

export const gearShare = (p: Pick<Projection, 'scoreNow'>) => p.scoreNow;
export const earnedGear = (share: number) => CHECKPOINTS.map((cp) => share >= cp.at);

// The first count of each day, per exam (localStorage, phone only): "tonight" starts there
type DayStart = { day: number; score?: number }; // (older entries had ready/total: ignored)
const START_KEY = 'examReady.start';
function dayStarts(): Record<string, DayStart> {
  try {
    return JSON.parse(localStorage.getItem(START_KEY) ?? '{}') as Record<string, DayStart>;
  } catch {
    return {};
  }
}
function noteDayStart(examId: string, score: number) {
  const today = dayStart(Date.now());
  const all = dayStarts();
  if (all[examId]?.day === today) return;
  for (const id of Object.keys(all)) if (all[id].day !== today) delete all[id]; // only today's are needed
  all[examId] = { day: today, score };
  localStorage.setItem(START_KEY, JSON.stringify(all));
}

export type TonightGain = {
  exam: Exam;
  before: number;          // Expected now at the start of today (0–1)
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
// day, and only when it went up by 1 point or more. Nothing negative, ever.
export function tonightGain(e: Exam | null): TonightGain | null {
  if (!e) return null;
  const today = dayStart(Date.now());
  const p = projection(e, loadSavedCards(), true);
  // Development only (Settings → Developer tools): show it every time, as if tonight added 6%
  if (getPreviewGain() && p && p.days >= 0) {
    const after = gearShare(p);
    const before = Math.max(0, after - 0.06);
    return { exam: e, before, after, earned: CHECKPOINTS.filter((cp) => before < cp.at && after >= cp.at).map((cp) => cp.key) };
  }
  if (Number(localStorage.getItem(SHOWN_KEY)) === today) return null;
  const start = dayStarts()[e.id];
  if (!p || p.days < 0 || !start || start.day !== today || start.score === undefined) return null;
  const before = start.score;
  const after = gearShare(p);
  if (Math.round(after * 100) - Math.round(before * 100) < 1) return null;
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

// 0.92 → "92%"
export const pct = (x: number) => `${Math.round(x * 100)}%`;

// "On track: about 92% by Dec 30" / "A little short: about 84% (goal 90%)"
export function statusText(p: Projection): { title: string; detail: string } {
  const date = new Date(p.exam.date!).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const goal = pct(GOAL_SHARE);
  const solid = `${p.ready} of ${p.words} words solid`;
  if (p.days < 0) {
    const real = p.exam.score !== null ? `Your score ${p.exam.score}% · ` : '';
    return p.short
      ? { title: `${real}Expected ${pct(p.score)} on exam day`, detail: `${solid}. Exam done. 수고했어요!` }
      : { title: `${real}Reached ${goal} expected ✓`, detail: `Expected ${pct(p.score)} on exam day · ${solid}. 수고했어요!` };
  }
  if (p.days === 0) return { title: `Expected score today: ${pct(p.score)}`, detail: '화이팅! A short warm-up of your shakiest words is on Home.' };
  // Words never studied count 0: the extra minutes can't help them, homework does
  const unstudied = p.notStudied > 0 ? ` ${p.notStudied} ${p.notStudied === 1 ? 'word isn’t' : 'words aren’t'} studied yet: homework brings ${p.notStudied === 1 ? 'it' : 'them'} in.` : '';
  const b = p.boost;
  if (b?.on) {
    const tonight = b.tonight ? `Tonight: ${b.tonight} shaky ${examWord(p.exam)} words in your words to keep fresh.` : 'Tonight’s extra words are done ✓';
    return b.reachable
      ? { title: `On track with +${b.minutes} min a night: about ${pct(b.forecast)}`, detail: tonight }
      : { title: `About ${pct(b.forecast)} with +${b.minutes} min (goal ${goal})`, detail: `${tonight} Your shakiest words come first.${unstudied}` };
  }
  if (p.short) {
    const title = `A little short: about ${pct(p.score)} (goal ${goal})`;
    if (b) {
      return {
        title,
        detail: b.reachable
          ? `${b.minutes} extra minutes a night on your shakiest ${examWord(p.exam)} words gets you to about ${pct(b.forecast)}.`
          : `Even ${b.minutes} extra minutes won’t quite reach ${goal} by ${date}: about ${pct(b.forecast)}.${unstudied}`,
      };
    }
    return {
      title,
      detail: (!p.hasPrep
        ? 'Prep reviews are off for this exam. Exam review on its words helps.'
        : `Prep starts ${new Date(p.prepStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: a few minutes a night on your shakiest words.`) + unstudied,
    };
  }
  if (b?.offToday) return { title: `Back on track: about ${pct(p.score)} by ${date}`, detail: 'So the extra minutes are off ✓ Keep doing your nightly waves.' };
  return { title: `On track: about ${pct(p.score)} by ${date}`, detail: 'Keep doing your nightly waves. No cramming needed.' };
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
