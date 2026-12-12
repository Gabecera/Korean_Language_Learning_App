import type { Href } from 'expo-router';

import { db } from './db';
import { getGroups } from './groups';
import { todaysWaves } from './budget';
import { newWordsSession, requiredReviewedToday, type Wave } from './waves';
import { startSession, tonight, unitWords } from './homework';
import { prepLeftToday } from './prep';
import { daysUntil, listExams, type Exam } from './exams';
import { markedMisses } from './quiz-misses';
import { masteryOffer } from './mastery';
import { listUserGroups } from './user-words';
import { startOfToday } from './scheduler';

// Home (docs/plans/simple-home-and-add.md, "Home tab"): the Today meter and the one Next thing.

export const WAVE_LABELS: Record<1 | 2 | 3, { name: string; next: string }> = {
  1: { name: 'Tricky', next: 'tricky words' },
  2: { name: 'Quick check', next: 'quick check' },
  3: { name: 'Keep fresh', next: 'keep fresh' },
};

const mins = (sec: number) => Math.max(1, Math.round(sec / 60));
// A new word is shown ~3 times; a review ~1.2 (same numbers as stats.ts)
const SHOWINGS_PER_REVIEW = 1.2;
const SHOWINGS_PER_NEW = 3;

// ---------- Today meter ----------
// One segment per required wave (1–3) that has cards today (done today + still to do).
// minutes = that wave's estimated effort, used to size its drop: hardest first, so Wave 1 is
// usually the biggest. Homework isn't in the meter.
export type MeterPart = { wave: 1 | 2 | 3; cards: number; left: number; minutes: number; done: boolean };

function answeredByWave(): Map<number, number> {
  const rows = db.getAllSync<{ wave: number; n: number }>(
    `SELECT wave, COUNT(DISTINCT word_id) AS n FROM review_log
     WHERE mode = 'review' AND reviewed_at >= ? AND wave BETWEEN 1 AND 3 GROUP BY wave`,
    [startOfToday()],
  );
  return new Map(rows.map((r) => [r.wave, r.n]));
}

// Tonight's homework: resume it, or start the set (made only when you tap, like Home did before)
export function startHomeworkHref(): Href | null {
  const hw = tonight();
  if (!hw) return null;
  const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
  return { pathname: '/review', params: { mode: 'homework', group: hw.groupId, unit: hw.unitId, session } };
}

// ---------- Next card ----------
export type NextStep =
  | { kind: 'quiz'; title: string; detail: string; button: string; href: Href; examId: string }
  | { kind: 'homework' | 'wave' | 'prep' | 'new'; title: string; detail: string; button: string; href: Href }
  | { kind: 'done' };

export type Optional = { label: string; minutes: number; href: Href; icon: 'bolt.fill' | 'headphones' };

export type Today = {
  meter: MeterPart[];
  wavesDone: number;
  next: NextStep;
  optional: Optional[];      // done state: at most two small pills
  goOverAgain: Href | null;  // done state: quiet link
};

// Development only (Settings → Testing): show Home's Done state without finishing every review.
// Fills the meter, shows the Done card, and sample pills if there's nothing real to offer.
const PREVIEW_KEY = 'dev.homePreviewDone';
export function getPreviewDone(): boolean {
  return __DEV__ && localStorage.getItem(PREVIEW_KEY) === '1';
}
export function setPreviewDone(on: boolean) {
  if (on) localStorage.setItem(PREVIEW_KEY, '1');
  else localStorage.removeItem(PREVIEW_KEY);
}

function previewDone(t: Today): Today {
  const meter: MeterPart[] = t.meter.length
    ? t.meter.map((m) => ({ ...m, left: 0, done: true }))
    : [{ wave: 1, cards: 14, left: 0, minutes: 4, done: true }, { wave: 2, cards: 9, left: 0, minutes: 3, done: true }, { wave: 3, cards: 6, left: 0, minutes: 2, done: true }];
  const review: Href = { pathname: '/review', params: { group: 'all', start: 'bonus' } };
  const optional: Optional[] = t.optional.length ? t.optional : [
    { label: 'Easy words', minutes: 1, icon: 'bolt.fill', href: review },
    { label: 'Real-speech check', minutes: 12, icon: 'headphones', href: review },
  ];
  return { meter, wavesDone: meter.length, next: { kind: 'done' }, optional, goOverAgain: t.goOverAgain ?? review };
}

// Skipping "Mark the words you missed" (nothing missed): remembered per quiz
const quizSkipKey = (id: string) => `home.quizNoMisses.${id}`;
export function skipQuizMisses(examId: string) {
  localStorage.setItem(quizSkipKey(examId), '1');
}

// A quiz in the last 2 days (or today) whose misses haven't been marked yet
function quizToMark(): Exam | null {
  for (const g of listUserGroups()) {
    for (const e of listExams(g.id)) {
      if (e.kind !== 'quiz' || e.date === null) continue;
      const d = daysUntil(e.date);
      if (d > 0 || d < -2) continue;
      if (localStorage.getItem(quizSkipKey(e.id))) continue;
      if (markedMisses(e.id).size > 0) continue;
      return e;
    }
  }
  return null;
}

export function today(): Today {
  const all = getGroups().flatMap((g) => g.words);
  const waves = todaysWaves(all); // with tonight's vocab time (lib/budget.ts)
  const sec = waves.budget.secPerCard;

  const left = new Map<Wave, number>();
  for (const card of waves.required) left.set(card.wave, (left.get(card.wave) ?? 0) + 1);
  const answered = answeredByWave();
  const meter: MeterPart[] = [];
  for (const w of [1, 2, 3] as const) {
    const l = left.get(w) ?? 0;
    const cards = l + (answered.get(w) ?? 0);
    if (cards > 0) meter.push({ wave: w, cards, left: l, minutes: mins(cards * sec), done: l === 0 });
  }
  const wavesDone = meter.filter((m) => m.done).length;

  // The single next thing, in order: quiz misses → homework → wave 1 → 2 → 3 → prep → new words → done
  let next: NextStep = { kind: 'done' };
  const quiz = quizToMark();
  const hw = tonight();
  const wave = meter.find((m) => !m.done);
  const prep = prepLeftToday().length;
  const fresh = newWordsSession(all).length;
  if (quiz) {
    next = {
      kind: 'quiz', examId: quiz.id, title: 'Mark the words you missed', detail: `${quiz.name} · about 1 min`,
      button: 'Mark missed words', href: { pathname: '/quiz-misses', params: { exam: quiz.id } },
    };
  } else if (hw) {
    next = {
      kind: 'homework', title: 'Next: homework',
      detail: `${hw.title} · ${hw.words} ${hw.sessionId ? 'left' : 'words'} · about ${hw.minutes} min`,
      button: 'Continue', href: '/homework', // replaced on tap by startHomeworkHref()
    };
  } else if (wave) {
    next = {
      kind: 'wave', title: `Next: ${WAVE_LABELS[wave.wave].next}`,
      detail: `Wave ${wave.wave} · ${wave.left} ${wave.left === 1 ? 'card' : 'cards'} · about ${mins(wave.left * sec)} min`,
      button: 'Continue', href: { pathname: '/review', params: { group: 'all' } },
    };
  } else if (prep > 0) {
    next = {
      kind: 'prep', title: 'Next: exam prep', detail: `${prep} words · about ${mins(prep * sec)} min`,
      button: 'Continue', href: { pathname: '/review', params: { mode: 'prep', group: 'all' } },
    };
  } else if (fresh > 0) {
    next = {
      kind: 'new', title: 'Next: new words',
      detail: `${fresh} ${fresh === 1 ? 'word' : 'words'} · about ${mins((fresh * SHOWINGS_PER_NEW * sec) / SHOWINGS_PER_REVIEW)} min`,
      button: 'Continue', href: { pathname: '/review', params: { group: 'all', mode: 'new' } },
    };
  }

  // Done state extras: easy words (the bonus wave) and a real-speech check, if any
  const optional: Optional[] = [];
  const bonus = waves.leftover.length + waves.bonus.length;
  if (next.kind === 'done' || getPreviewDone()) {
    if (bonus > 0) {
      const n = Math.min(bonus, Math.max(3, Math.round(60 / Math.max(1, sec)))); // about a minute's worth to start
      optional.push({ label: 'Easy words', minutes: mins(n * sec), icon: 'bolt.fill', href: { pathname: '/review', params: { group: 'all', start: 'bonus' } } });
    }
    const m = masteryOffer();
    if (m) optional.push({ label: 'Real-speech check', minutes: m.minutes, icon: 'headphones', href: { pathname: '/mastery', params: { ids: m.ids.join(','), from: 'queue' } } });
  }
  const again = next.kind === 'done' || getPreviewDone() ? requiredReviewedToday(all) : [];
  const goOverAgain: Href | null = again.length
    ? { pathname: '/review', params: { group: 'all', mode: 'practice', ids: again.join(',') } }
    : null;

  const result: Today = { meter, wavesDone, next, optional, goOverAgain };
  return getPreviewDone() ? previewDone(result) : result;
}
