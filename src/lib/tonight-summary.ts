import { isKept } from '../data/words';
import { tonightBudget } from './budget';
import { coursePlan } from './course-plan';
import { getCourseSettings } from './course-settings';
import { lightDay, restNight, tonightWords } from './course-state';
import { thisWeek } from './daily-goal';
import { studyDay, studyDayEnd } from './day';
import { db, loadSavedCards, wordsInOpenHomework } from './db';
import { awayDays, busyTonight } from './events';
import { catchupWords } from './catchup';
import { getExam, listExams } from './exams';
import { allWords } from './groups';
import { tonight } from './homework';
import { boostMinutes, planLimits, testTomorrow, type BlockKind } from './night';
import { prepExams, todaysPrep } from './prep';
import { onAnswer, recallChance, startOfToday, type AnswerEvent } from './scheduler';
import { getReviewsPerDay } from './settings';
import { homeworkPart, today } from './today';
import { allTricky } from './tricky';
import { listUserGroups } from './user-words';
import { atRiskLine } from './waves';

// What tonight did (Dec 18): the card on the night's last done screen (components/tonight-summary.tsx).
// Every rating that changes a card (scheduler.ts onAnswer) keeps one row per word per study day in SQLite
// `tonight_words` (phone only, made in db.ts): the word's stability before its first answer tonight (0 = new) and
// after its latest. A word is "stronger" when the latest is higher and rounds to at least 1 day.
// Loaded by the root layout (and the simulator's bot), so no answer is missed.

const KEEP_DAYS = 14;
let prunedOn = 0;

function note(e: AnswerEvent) {
  if (e.mode === 'quiz') return; // marking a paper quiz isn't studying
  const day = studyDay(e.at);
  if (prunedOn !== day) {
    prunedOn = day;
    db.runSync('DELETE FROM tonight_words WHERE day < ?', [day - KEEP_DAYS * 86_400_000]);
  }
  db.runSync(
    `INSERT INTO tonight_words (day, word_id, before, after) VALUES (?, ?, ?, ?)
     ON CONFLICT(day, word_id) DO UPDATE SET after = excluded.after`,
    [day, e.wordId, e.before?.stability ?? 0, e.after.stability],
  );
}
onAnswer(note);

type Row = { word_id: string; before: number; after: number };
export function strongerTonight(): Row[] {
  return db.getAllSync<Row>('SELECT word_id, before, after FROM tonight_words WHERE day = ?', [studyDay()])
    .filter((r) => r.after > r.before && Math.round(r.after) >= 1);
}

// Words answered tonight, in any session: from the answer log, since homework answers on words you'd already
// learned don't change a card (no row above)
export function practisedTonight(): number {
  return db.getFirstSync<{ n: number }>(
    `SELECT COUNT(DISTINCT word_id) AS n FROM review_log WHERE mode NOT IN ('quiz', 'writing') AND reviewed_at >= ?`, [startOfToday()],
  )?.n ?? 0;
}

// Everything the app asks for tonight is done (Home's `finished`), and no homework is waiting
export function nightFinished(): boolean {
  const hw = homeworkPart();
  return today().finished && (!hw || hw.done);
}

// Words answered in tonight's Exam words block (prep + "+N min a night")
function examWordsTonight(): number {
  return db.getFirstSync<{ n: number }>(
    `SELECT COUNT(DISTINCT word_id) AS n FROM review_log WHERE mode = 'review' AND wave = 0 AND reviewed_at >= ?`, [startOfToday()],
  )?.n ?? 0;
}

// About how many minutes of review tomorrow asks for: the cards due by the end of tomorrow's study day that would
// be in waves 1–3 (the easy ones are optional), plus exam words at tonight's pace while a test is still ahead, at
// your real seconds per card and inside the night's block limits (night.ts). Homework isn't counted, also not the
// minutes it would take from the reviews. null = tomorrow is an away day.
export function tomorrowMinutes(now = Date.now()): number | null {
  return dayPlan(studyDayEnd(now) + 8 * 3_600_000, false)?.min ?? null; // noon tomorrow
}

// A coming study day's plan, guessed from today (`at` = noon of that day). The daily reminder (reminder-plan.ts)
// asks for it with homework: the waiting set and late homework's few words, whose minutes come first, as on a real
// night. first = the block the night starts with. null = an away day.
export type DayPlan = { min: number; first: { kind: BlockKind; n: number } | null };
export function dayPlan(at: number, withHomework: boolean): DayPlan | null {
  const day = studyDay(at);
  if (awayDays().has(day)) return null;
  const end = studyDayEnd(at);
  const b = tonightBudget();
  const s = getCourseSettings(b.groupId ?? '');
  const light = lightDay(day);
  const rest = restNight(light);
  const busy = rest ? null : busyTonight(at);
  const sec = Math.max(1, b.secPerCard);

  const saved = loadSavedCards();
  const held = wordsInOpenHomework();
  const tricky = allTricky();
  const line = atRiskLine();
  const n = { exam: 0, tricky: 0, check: 0, fresh: 0 };
  const prep = new Set(prepExams().length
    ? todaysPrep().filter((i) => { const e = getExam(i.exam); return !!e && e.date !== null && e.date > day; }).map((i) => i.id)
    : []);
  n.exam = prep.size;
  for (const w of tonightWords(allWords(), light)) {
    const card = saved.get(w.id);
    if (!isKept(w) || !card || card.due >= end || held.has(w.id)) continue;
    const status = tricky.get(w.id)?.status;
    if (status === 'tricky' || status === 'improving') n.tricky++;
    else if (status) n.check++;
    else if (recallChance(card.fsrs, end) < line) n.fresh++;
  }
  const hw = withHomework && !rest ? tonight() : null;
  const late = withHomework && !rest && !busy ? catchupWords() : null;
  const limits = planLimits({
    nightMin: rest ? rest.min : busy ? getCourseSettings(busy.groupId).busyBudget : s.vocabBudget,
    vocabMin: rest ? 45 : s.vocabBudget, homeworkMin: hw?.minutes ?? 0, kind: rest ? 'rest' : busy ? 'busy' : 'normal',
    demandSec: { exam: n.exam * sec, tricky: n.tricky * sec, check: n.check * sec, fresh: n.fresh * sec, catchup: late ? late.ids.length * late.secPerWord : 0, early: 0 },
    boostMin: 0, testTomorrow: false, catchupTest: !!late?.testSoon, ahead: !busy && !!coursePlan(b.groupId)?.ahead,
  });
  let min = limits.order.reduce((a, k) => a + limits.plannedMin[k], 0);
  // "+N min a night" comes on top, but only as many words as it really found tonight (the shaky ones run out)
  if (!testTomorrow()) min += Math.min(boostMinutes(), (Math.max(0, examWordsTonight() - prep.size) * sec) / 60);
  const cap = getReviewsPerDay();
  if (cap !== null) min = Math.min(min, (cap * sec) / 60);
  min += hw?.minutes ?? 0;
  // The first block: homework, except that exam words go first the night before a test (night.ts)
  const testNext = withHomework && listUserGroups().some((g) => listExams(g.id).some((e) => e.date !== null && e.date > day && e.date <= studyDayEnd(at)));
  const block = limits.order.find((k) => limits.plannedMin[k] > 0) ?? null;
  const first: DayPlan['first'] = hw && !(testNext && block === 'exam') ? { kind: 'homework', n: hw.words }
    : block ? { kind: block, n: Math.max(1, Math.min(
      block === 'catchup' ? late!.ids.length : block === 'early' ? 1 : n[block],
      Math.round((limits.plannedMin[block] * 60) / (block === 'catchup' ? Math.max(1, late!.secPerWord) : sec)))) }
    : null;
  return { min: min <= 0 ? 0 : Math.max(1, Math.round(min)), first };
}

export type TonightSummary = {
  stronger: number;
  practised: number;
  jump: { word: string; from: number; to: number } | null; // days, not rounded (from 0 = a new word)
  exam: { name: string; words: number } | null;
  tomorrowMin: number | null;
};

export function tonightSummary(): TonightSummary | null {
  const practised = practisedTonight();
  if (practised === 0) return null;
  const rows = strongerTonight();
  const byId = new Map(allWords().map((w) => [w.id, w.word] as const));
  const best = rows.filter((r) => byId.has(r.word_id) && Math.round(r.after) > Math.round(r.before))
    .sort((a, b) => (b.after - b.before) - (a.after - a.before))[0];
  const week = thisWeek();
  return {
    stronger: rows.length,
    practised,
    jump: best ? { word: byId.get(best.word_id)!, from: best.before, to: best.after } : null,
    exam: week.exam && week.today.total >= 1 ? { name: week.exam.name, words: Math.round(week.today.total) } : null,
    tomorrowMin: tomorrowMinutes(),
  };
}
