import type { Href } from 'expo-router';

import { db } from './db';
import { allWords } from './groups';
import { todaysWaves } from './budget';
import { newWordsSession, requiredReviewedToday, type RequiredWave, type Wave } from './waves';
import { BLOCK_NAMES, nightPlan, shortNightToday, type Block, type NightPlan } from './night';
import { catchupTonight, catchupWords, startCatchupHref } from './catchup';
import { AHEAD_MIN, aheadIds, earlyLeft, earlyTonight } from './early';
import { extraTonight } from './extra-plan';
import { mockName, mockNotTonight, type MockKind } from './mock-plan';
import { homeworkDoneToday, startSession, tonight, unitWords } from './homework';
import { daysUntil, examHappenedAt, examWords, getExam, listExams, scopeLabel, type Exam } from './exams';
import { forgetProjections, goalQuestion, projection, type GoalAsk } from './exam-projection';
import { planLine } from './course-plan';
import { pausedByHand } from './course-settings';
import { examStatus, examTitle, warmupWords, WARMUP_WORDS, windowExam } from './exam-status';
import { markStreakDay } from './streak';
import { markedMisses } from './quiz-misses';
import { masteryOffer } from './mastery';
import { listUnits, listUserGroups } from './user-words';
import { startOfToday } from './scheduler';
import { isDev } from './dev';
import { comebackToday } from './comeback';
import { advanceTextbooks } from './textbook';
import { courseStatus, courseToAsk, tonightWords } from './course-state';
import { isKo, shortDate, t } from './i18n';

// Home (docs/plans/simple-home-and-add.md, "Home tab"): the Today meter and the one Next thing.

export const WAVE_LABELS: Record<RequiredWave, { name: string; next: string }> = {
  0: { name: t('Exam words', '시험 단어'), next: t('exam words', '시험 단어') },
  1: { name: t('Tricky', '어려운 단어'), next: t('tricky words', '어려운 단어') },
  2: { name: t('Quick check', '빠른 확인'), next: t('quick check', '빠른 확인') },
  3: { name: t('Words to keep fresh', '기억 유지'), next: t('words to keep fresh', '기억 유지') },
};

const mins = (sec: number) => Math.max(1, Math.round(sec / 60));
// A new word is shown ~3 times; a review ~1.2 (same numbers as stats.ts)
const SHOWINGS_PER_REVIEW = 1.2;
const SHOWINGS_PER_NEW = 3;
// Minutes for n new words (sec = seconds per review card)
export const newWordsMinutes = (n: number, sec: number) => mins((n * SHOWINGS_PER_NEW * sec) / SHOWINGS_PER_REVIEW);

// ---------- Today meter ----------
// One segment per required block that has cards today (done today + still to do), in tonight's order
// (night.ts, study schedule Batch 2: exam words (wave 0) first when there are any). A block closed at its
// time limit counts as done.
// minutes = that wave's estimated effort, used to size its drop: hardest first, so Wave 1 is
// usually the biggest. Homework isn't in the meter, but it is in the scene (below).
// homework = tonight's homework as a scene part (a gold drop / gold health segment); its `wave` is 1 but unused.
export type MeterPart = { wave: RequiredWave; cards: number; left: number; minutes: number; done: boolean; homework?: boolean };

// Tonight's homework as a scene part: done once a homework session finished today (even if another
// set is waiting), else the suggested set still to do; null = no homework tonight
export function homeworkPart(): MeterPart | null {
  const doneToday = homeworkDoneToday();
  if (doneToday) return { wave: 1, homework: true, cards: doneToday.words, left: 0, minutes: Math.max(1, doneToday.minutes), done: true };
  const hw = tonight();
  if (hw) return { wave: 1, homework: true, cards: hw.words, left: hw.words, minutes: hw.minutes, done: false };
  return null;
}

function answeredByWave(): Map<number, number> {
  const rows = db.getAllSync<{ wave: number; n: number }>(
    `SELECT wave, COUNT(DISTINCT word_id) AS n FROM review_log
     WHERE mode = 'review' AND reviewed_at >= ? AND wave BETWEEN 0 AND 3 GROUP BY wave`,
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
// quiz = mark the words you missed (any exam kind); warmup = exam day's optional 10 shakiest words.
// Both have a quiet skip link (`skip`).
export type NextStep =
  | { kind: 'quiz' | 'warmup'; title: string; detail: string; button: string; href: Href; examId: string; skip: string }
  // The mock test or its retest (mock test Part 3): one of tonight's blocks, with a quiet Not tonight (`skip`)
  | { kind: 'mock'; title: string; detail: string; button: string; href: Href; examId: string; skip: string; test: MockKind; examDate: number }
  | { kind: 'homework' | 'wave' | 'catchup' | 'early' | 'extra' | 'new' | 'start'; title: string; detail: string; button: string; href: Href; also?: { label: string; short: string; href: Href } }
  | { kind: 'done' };

// question: shown after the minutes ("12 exam words left · 3 min · do them tonight?")
export type Optional = { label: string; minutes: number; href: Href; icon: 'bolt.fill' | 'headphones' | 'calendar' | 'graduationcap.fill'; question?: string };

// The one extra on Home's Done card: exam words left, else the real-speech check, else Weekend catch-up / Get ahead
export function homeOptional(list: Optional[]): Optional | null {
  return list.find((o) => o.icon === 'graduationcap.fill') ?? list.find((o) => o.icon === 'headphones') ?? list[0] ?? null;
}

// Continue, everywhere (Home, the Tonight screen, the homework done screen): where the next step goes. Makes
// the homework / catch-up / warm-up session, so call it on tap only. null = nothing to start.
// short = Only 5 minutes (study schedule Batch 5): the same session, stopped after 5 minutes
export function nextHref(next: NextStep, short = false): Href | null {
  if (next.kind === 'done') return null;
  const href: Href | null = next.kind === 'homework' ? startHomeworkHref()
    : next.kind === 'warmup' ? startWarmupHref(next.examId)
    : next.kind === 'catchup' ? startCatchupHref()
    : next.href;
  if (!href || !short) return href;
  return typeof href === 'object' && 'params' in href
    ? ({ ...href, params: { ...(href.params as Record<string, string>), short: '1' } } as Href) : null;
}

// The block Continue opens: homework when the next step is homework (another set can wait after one is done
// tonight), else the first review block not done. null = the next step isn't one of tonight's blocks.
export function nextBlock(next: NextStep, night: NightPlan): Block | null {
  const { kind } = next;
  if (kind === 'homework' || kind === 'catchup' || kind === 'early') return night.blocks.find((b) => b.kind === kind) ?? null;
  if (kind === 'extra') return night.blocks.find((b) => b.kind === 'extra' && !b.done) ?? null;
  if (kind === 'mock') return night.blocks.find((b) => b.kind === 'mock') ?? null;
  return kind === 'wave' ? (night.blocks.find((b) => !b.done && b.wave !== null) ?? null) : null;
}
// The button's text: "Continue: Tricky", or the step's own ("Add words", "Mark missed words")
export function nextLabel(next: Exclude<NextStep, { kind: 'done' }>, night: NightPlan): string {
  const block = nextBlock(next, night);
  if (!block && next.kind !== 'homework') return next.button;
  const name = block?.name ?? BLOCK_NAMES.homework;
  return t(`Continue: ${name}`, `계속하기: ${name}`);
}

export type Today = {
  meter: MeterPart[];
  wavesDone: number;
  scene: MeterPart[];        // Home's plant / warrior: tonight's homework (if any) first, then the waves
  sceneDone: number;         // parts of the scene done
  next: NextStep;
  optional: Optional[];      // at most two (Home's Done card: one, `homeOptional`; the Tonight screen: all, any time)
  goOverAgain: Href | null;  // done state: an extra on the Tonight screen
  finished: boolean;         // today's tasks done: every wave + homework (a session finished today counts,
                             // even if another set is waiting). Knocks the warrior's dummy / boss down.
  left: string | null;       // Home's line under the greeting once tonight's waves are done but something isn't: "Just 2 new words left."
  note: string | null;       // small line, e.g. "Quiz tomorrow · 3과–5과" (quizzes get no pill)
  comeback: string | null;   // after 2+ days off with no review limit: "Welcome back · catching up over a few nights"
  shortNight: string | null; // after Only 5 minutes (Batch 5): "Short night ✓ · the rest moves to the next 2 nights"
  planLine: string | null;   // Batch 6 (course-plan.ts): "Words come back a little sooner until your next test."
  goalAsk: GoalAsk | null;   // Batch 6: "You're on track for a B. Add 5 minutes a night to reach an A?"
  night: NightPlan;          // tonight's blocks with minutes (night.ts): Home's Next card and the Tonight screen
  reviewIds: string[];       // the words in tonight's reviews still to do (the planner never asks them twice)
  courseEnd: { groupId: string; name: string; examName: string } | null; // Batch 8: a course's last final is over: light review or stop?
  restLine: string | null;   // Batch 8: "School break until Jan 4 · review only (6 min)" / "Light review today · 5 min"
};

// Development only (Settings → Developer tools): show Home's Done state without finishing every review.
// Fills the meter, shows the Done card, and sample pills if there's nothing real to offer.
const PREVIEW_KEY = 'dev.homePreviewDone';
export function getPreviewDone(): boolean {
  return isDev() && localStorage.getItem(PREVIEW_KEY) === '1';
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
    { label: 'Get ahead', minutes: 5, icon: 'bolt.fill', href: review },
    { label: 'Real-speech check', minutes: 12, icon: 'headphones', href: review },
  ];
  const hw: MeterPart = { wave: 1, homework: true, cards: 12, left: 0, minutes: 8, done: true };
  return {
    ...t, meter, wavesDone: meter.length, scene: [hw, ...meter], sceneDone: meter.length + 1,
    next: { kind: 'done' }, left: null, optional, goOverAgain: t.goOverAgain ?? review, finished: true,
  };
}

// Skipping "Mark the words you missed" (nothing missed): remembered per exam
const quizSkipKey = (id: string) => `home.quizNoMisses.${id}`;
export function skipQuizMisses(examId: string) {
  localStorage.setItem(quizSkipKey(examId), '1');
  forgetProjections(); // "no misses" is a quiz result too
}
// The exam-day warm-up: gone once started or skipped
const warmupKey = (id: string) => `home.warmup.${id}`;
export function skipWarmup(examId: string) {
  // A preview (dev) never counts: it only turns the preview off, and clears a mark an earlier
  // preview may have left, so the real exam-day warm-up still shows
  if (getPreviewWarmup()) {
    localStorage.removeItem(warmupKey(examId));
    setPreviewWarmup(false);
    return;
  }
  localStorage.setItem(warmupKey(examId), '1');
}
// "Or: Tricky · 1 card · 1 min" under the homework button
function alsoWave(w: RequiredWave, left: number, minutes: number, href: Href) {
  return {
    label: t(`Or: ${WAVE_LABELS[w].name} · ${left} ${left === 1 ? 'card' : 'cards'} · ${minutes} min`,
      `또는: ${WAVE_LABELS[w].name} · 카드 ${left}장 · ${minutes}분`),
    short: t(`Or: ${WAVE_LABELS[w].name}`, `또는: ${WAVE_LABELS[w].name}`), // where the card already lists the minutes
    href,
  };
}
// Dev only (Settings → Developer tools): show "Or: Tricky · 1 card" under the homework button with no wave waiting
const PREVIEW_ALSO_KEY = 'dev.homePreviewAlso';
export const getPreviewAlso = () => isDev() && localStorage.getItem(PREVIEW_ALSO_KEY) === '1';
export function setPreviewAlso(on: boolean) {
  if (on) localStorage.setItem(PREVIEW_ALSO_KEY, '1');
  else localStorage.removeItem(PREVIEW_ALSO_KEY);
}
// Dev only (Settings → Developer tools): show the warm-up for the nearest upcoming exam as if it were today,
// even if it was skipped. Starting or skipping it turns the preview off.
const PREVIEW_WARMUP_KEY = 'dev.homePreviewWarmup';
export const getPreviewWarmup = () => isDev() && localStorage.getItem(PREVIEW_WARMUP_KEY) === '1';
export function setPreviewWarmup(on: boolean) {
  if (on) localStorage.setItem(PREVIEW_WARMUP_KEY, '1');
  else localStorage.removeItem(PREVIEW_WARMUP_KEY);
}
// The exam to warm up for: any kind (quiz, midterm, final, other) in any course, due today, not
// started or skipped, with studied words to warm up on. Preview: the nearest upcoming one.
function warmupExam(): Exam | null {
  const preview = getPreviewWarmup();
  let best: { e: Exam; d: number } | null = null;
  for (const g of listUserGroups()) {
    if (pausedByHand(g.id)) continue;
    for (const e of listExams(g.id)) {
      if (e.date === null) continue;
      const d = daysUntil(e.date);
      if (preview ? d < 0 : d !== 0) continue;
      if (!preview && localStorage.getItem(warmupKey(e.id))) continue;
      if (!preview && e.time !== null && Date.now() >= (examHappenedAt(e) ?? Infinity)) continue; // it's over: missed words next
      if (best && best.d <= d) continue;
      if (!warmupWords(e).length) continue;
      best = { e, d };
    }
  }
  return best?.e ?? null;
}
// Not tonight on the mock test or its retest: the next night, or not at all when that's too close to the exam
// (nothing turns red: the retest then asks your weakest words)
export function skipMock(next: NextStep) {
  if (next.kind === 'mock') mockNotTonight(next.examId, next.test, next.examDate);
}

// Start the warm-up: an exam review of the 10 shakiest words (made only when you tap)
export function startWarmupHref(examId: string): Href | null {
  const e = getExam(examId);
  if (!e) return null;
  const ids = warmupWords(e);
  if (!ids.length) return null;
  skipWarmup(examId);
  const session = startSession(e.groupId, e.id, ids, 'exam-shaky');
  return { pathname: '/review', params: { mode: 'exam', group: e.groupId, exam: e.id, session } };
}

// An exam whose misses haven't been marked yet (any kind): from when it's over (its time, or without a
// time 4 AM the next day: examHappenedAt) to the end of the 2nd day after it. Never before it happened.
function examToMark(): Exam | null {
  const now = Date.now();
  for (const g of listUserGroups()) {
    if (pausedByHand(g.id)) continue;
    for (const e of listExams(g.id)) {
      const at = examHappenedAt(e);
      if (e.date === null || at === null || now < at || daysUntil(e.date) < -2) continue;
      if (localStorage.getItem(quizSkipKey(e.id))) continue;
      if (markedMisses(e.id).size > 0) continue;
      return e;
    }
  }
  return null;
}

// "Quiz tomorrow · 3과–5과"
function quizTomorrow(): string | null {
  for (const g of listUserGroups()) {
    if (pausedByHand(g.id)) continue;
    for (const e of listExams(g.id)) {
      if (e.kind === 'quiz' && e.date !== null && daysUntil(e.date) === 1) {
        return t(`Quiz tomorrow · ${scopeLabel(e, listUnits(g.id))}`, `내일 퀴즈 · ${scopeLabel(e, listUnits(g.id))}`);
      }
    }
  }
  return null;
}

export function today(): Today {
  advanceTextbooks(); // a textbook course: tonight's new set, if one is due
  const all = allWords();
  const waves = todaysWaves(all); // with tonight's vocab time (lib/budget.ts)
  const sec = waves.budget.secPerCard;

  const left = new Map<Wave, number>();
  for (const card of waves.required) left.set(card.wave, (left.get(card.wave) ?? 0) + 1);
  const answered = answeredByWave();
  const hwPart0 = homeworkPart();
  // Late homework's few words tonight (Batch 4): sized by the Catch-up block's limit
  const cu = waves.limits ? catchupTonight(waves.limits.limitMin.catchup) : null;
  // The nights before a trip (Batch 5): words due while you're away, early
  const ea = waves.limits ? earlyTonight(waves.limits.limitMin.early) : null;
  // The planner's extra words (extra-plan.ts): one block per exam, never a word the reviews ask tonight
  const reviewIds = [...waves.required.map((w) => w.word.id), ...(ea ? earlyLeft().ids : [])];
  const extra = extraTonight(new Set(reviewIds));
  const short = shortNightToday(); // Only 5 minutes was used tonight (Batch 5)
  const night = nightPlan({
    limits: waves.limits, left, answered, secPerCard: sec,
    homework: hwPart0 ? { cards: hwPart0.cards, left: hwPart0.left, minutes: hwPart0.minutes, done: hwPart0.done } : null,
    catchup: cu,
    early: ea,
    extra: extra.map((x) => ({ ...x, exam: x.exam.id, name: t(`Extra for ${examTitle(x.exam)}`, `${examTitle(x.exam)} 추가`) })),
    mock: waves.mock ? { exam: waves.mock.exam.id, name: mockName(waves.mock.kind), questions: waves.mock.questions, minutes: waves.mock.minutes, done: waves.mock.done } : null,
  });
  const cuBlock = night.blocks.find((b) => b.kind === 'catchup') ?? null;
  const eaBlock = night.blocks.find((b) => b.kind === 'early') ?? null;
  const extraLeft = night.blocks.filter((b) => b.kind === 'extra').reduce((a, b) => a + b.left, 0);
  const mockBlock = night.blocks.find((b) => b.kind === 'mock') ?? null;
  const meter: MeterPart[] = night.blocks
    .filter((b) => b.wave !== null)
    .map((b) => ({ wave: b.wave as RequiredWave, cards: b.cards, left: b.left, minutes: b.minutes, done: b.done }));
  const wavesDone = meter.filter((m) => m.done).length;

  // The single next thing, in order: exam-day warm-up → missed words after an exam → tonight's blocks in
  // night.ts order (homework, exam words, catch-up, waves 1 → 2 → 3; the night before a test exam words
  // first) → new words → done
  let next: NextStep = { kind: 'done' };
  const status = examStatus();
  const warm = warmupExam();
  const quiz = examToMark();
  const hw = tonight();
  const wave = meter.find((m) => !m.done);
  const freshWords = newWordsSession(tonightWords(all));
  const fresh = freshWords.length; // Batch 8: no new words from a resting course
  const waveStep = (w: MeterPart): NextStep => {
    // "· 4 are midterm words" during the exam window
    let onExam = '';
    if (status && status.days > 0 && w.wave !== 0) {
      const examIds = new Set(examWords(status.exam).map((x) => x.id));
      const n = waves.required.filter((c) => c.wave === w.wave && examIds.has(c.word.id)).length;
      if (n > 0) onExam = t(` · ${n} ${n === 1 ? 'is a' : 'are'} ${examTitle(status.exam).toLowerCase()} ${n === 1 ? 'word' : 'words'}`, ` · ${examTitle(status.exam)} 단어 ${n}개`);
    }
    return {
      kind: 'wave', title: t(`Next: ${WAVE_LABELS[w.wave].next}`, WAVE_LABELS[w.wave].next),
      detail: (w.wave === 0
        ? t(`${w.left} ${w.left === 1 ? 'card' : 'cards'}`, `카드 ${w.left}장`)
        : t(`Wave ${w.wave} · ${w.left} ${w.left === 1 ? 'card' : 'cards'}`, `웨이브 ${w.wave} · 카드 ${w.left}장`))
        + (onExam || t(` · about ${mins(w.left * sec)} min`, ` · 약 ${mins(w.left * sec)}분`)),
      button: t('Continue', '계속하기'), href: { pathname: '/review', params: { group: 'all' } },
    };
  };
  const hwStep = (h: NonNullable<typeof hw>): NextStep => ({
    kind: 'homework', title: t('Next: homework', '숙제'),
    detail: t(`${h.title} · ${h.words} ${h.sessionId ? 'left' : 'words'} · about ${h.minutes} min`,
      `${h.title} · ${h.sessionId ? '남은 단어' : '단어'} ${h.words}개 · 약 ${h.minutes}분`),
    button: t('Continue', '계속하기'), href: '/', // replaced on tap by startHomeworkHref()
    // Homework stays first, but a waiting wave gets a quiet second choice, so the meter never counts a
    // wave Home gives no way into ("Or: Tricky · 1 card · 1 min")
    also: wave ? alsoWave(wave.wave, wave.left, mins(wave.left * sec), { pathname: '/review', params: { group: 'all' } })
      // Dev preview: a pretend 1-card wave that opens Test today's waves (nothing saved)
      : getPreviewAlso() ? alsoWave(1, 1, 1, { pathname: '/review', params: { group: 'all', mode: 'test-waves' } })
      : undefined,
  });
  // Tonight's blocks in order: the first one not done. Homework waiting is offered at its place even when
  // another set was finished today (a second course)
  const blockStep = (): NextStep | null => {
    // After Only 5 minutes: homework left stays (due tomorrow), the reviews moved to the next nights
    if (short) {
      return hw ? Object.assign(hwStep(hw), { detail: t(`${hw.minutes} min of homework left, due tomorrow`, `숙제 ${hw.minutes}분 남았어요. 내일까지예요.`) }) : null;
    }
    for (const b of night.blocks) {
      if (b.kind === 'homework') {
        if (hw) return hwStep(hw);
      } else if (b.kind === 'catchup') {
        if (!b.done && cu) {
          return {
            kind: 'catchup', title: t('Next: catch-up', '밀린 단어'),
            detail: t(`${b.left} ${b.left === 1 ? 'word' : 'words'} from late homework · about ${b.minutes} min`,
              `밀린 숙제 단어 ${b.left}개 · 약 ${b.minutes}분`),
            button: t('Continue', '계속하기'), href: '/', // replaced on tap by startCatchupHref()
          };
        }
      } else if (b.kind === 'early') {
        if (!b.done && ea) {
          return {
            kind: 'early', title: t('Next: early words', '미리 할 단어'),
            detail: t(`${b.left} ${b.left === 1 ? 'word' : 'words'} due while you're away · about ${b.minutes} min`,
              `자리 비울 때 나올 단어 ${b.left}개 · 약 ${b.minutes}분`),
            button: t('Continue', '계속하기'), href: { pathname: '/review', params: { group: 'all', mode: 'early' } },
          };
        }
      } else if (b.kind === 'mock') {
        const m = waves.mock;
        if (!b.done && m) {
          const name = examTitle(m.exam);
          return {
            kind: 'mock', examId: m.exam.id, test: m.kind, examDate: m.exam.date!,
            title: m.kind === 'first' ? t(`Next: ${name.toLowerCase()} mock test`, `${name} 모의시험`) : t(`Next: ${name.toLowerCase()} retest`, `${name} 재시험`),
            detail: t(`About ${m.questions} questions · ${m.minutes} min`, `약 ${m.questions}문제 · ${m.minutes}분`),
            button: t('Continue', '계속하기'),
            href: { pathname: '/mock-test', params: { exam: m.exam.id, kind: m.kind, min: String(m.minutes) } },
            skip: t('Not tonight', '오늘은 말고'),
          };
        }
      } else if (b.kind === 'extra') {
        if (!b.done) {
          return {
            kind: 'extra', title: b.name,
            detail: t(`${b.left} ${b.left === 1 ? 'word' : 'words'} · about ${b.minutes} min`, `단어 ${b.left}개 · 약 ${b.minutes}분`),
            button: t('Continue', '계속하기'), href: { pathname: '/review', params: { group: 'all', mode: 'extra', exam: b.exam! } },
          };
        }
      } else if (!b.done) {
        const m = meter.find((x) => x.wave === b.wave);
        if (m) return waveStep(m);
      }
    }
    return hw ? hwStep(hw) : null;
  };
  const block = blockStep();
  if (warm) {
    const n = Math.min(WARMUP_WORDS, warmupWords(warm).length);
    next = {
      kind: 'warmup', examId: warm.id,
      title: isKo() ? `${examTitle(warm)} 전 워밍업` : examTitle(warm) === warm.name ? `Warm-up before ${warm.name}` : `Warm-up before the ${examTitle(warm).toLowerCase()}`,
      detail: t(`Optional · your ${n} shakiest words · ${mins(n * sec * 1.5)} min`, `선택 · 가장 불안한 단어 ${n}개 · ${mins(n * sec * 1.5)}분`),
      button: t('Start warm-up', '워밍업 시작'), href: '/', skip: t('Skip warm-up', '워밍업 건너뛰기'), // href replaced on tap by startWarmupHref()
    };
  } else if (quiz) {
    const isQuiz = quiz.kind === 'quiz';
    next = {
      kind: 'quiz', examId: quiz.id,
      title: isQuiz ? t('Mark the words you missed', '틀린 단어 표시') : t('How did it go?', '시험 어땠어요?'),
      detail: isQuiz ? t(`${quiz.name} · about 1 min`, `${quiz.name} · 약 1분`)
        : t(`Mark the words you missed on the ${examTitle(quiz).toLowerCase()} · about 1 min`, `${examTitle(quiz)}에서 틀린 단어 표시 · 약 1분`),
      button: t('Mark missed words', '틀린 단어 표시'), href: { pathname: '/quiz-misses', params: { exam: quiz.id } }, skip: t('I didn’t miss any', '다 맞았어요'),
    };
  } else if (block) {
    next = block;
  } else if (fresh > 0 && !short) {
    next = {
      kind: 'new', title: t('Next: new words', '새 단어'),
      detail: t(`${fresh} ${fresh === 1 ? 'word' : 'words'} · about ${newWordsMinutes(fresh, sec)} min`,
        `단어 ${fresh}개 · 약 ${newWordsMinutes(fresh, sec)}분`),
      button: t('Continue', '계속하기'), href: { pathname: '/review', params: { group: 'all', mode: 'new' } },
    };
  } else if (all.length === 0) {
    // No words at all (a new student, starter words off): one step, adding words
    next = {
      kind: 'start', title: t('Add your first words', '첫 단어 추가하기'),
      detail: t('Words from your class or textbook. They come with voices.', '수업이나 교재의 단어를 넣어요. 음성도 같이 만들어져요.'),
      button: t('Add words', '단어 추가'), href: '/add-words',
    };
  }

  // Optional extras: Get ahead (easy words, then the next 2 days' words) and a real-speech check, if any. Home shows one on
  // the Done card; the Tonight screen lists them any time
  const optional: Optional[] = [];
  const bonus = waves.leftover.length + waves.bonus.length;
  {
    if (waves.examExtra > 0) {
      // Exam words past the review limit (bot findings Batch 3): your choice tonight, so going over is fine
      const n = waves.examExtra;
      optional.push({
        label: t(`${n} exam ${n === 1 ? 'word' : 'words'} left`, `남은 시험 단어 ${n}개`), question: t('do them tonight?', '오늘 밤에 할까요?'), minutes: mins(bonus * sec),
        icon: 'graduationcap.fill', href: { pathname: '/review', params: { group: 'all', start: 'bonus' } },
      });
    } else if (bonus > 0 && waves.budget.catchUp) {
      // Weekend after a busy week (lib/events.ts catchUpDay): the bonus wave, capped at the course's catch-up minutes
      const n = Math.min(bonus, Math.max(1, Math.floor((waves.budget.catchUpMin * 60) / Math.max(1, sec))));
      optional.push({ label: t('Weekend catch-up', '주말 따라잡기'), minutes: mins(n * sec), icon: 'calendar', href: { pathname: '/review', params: { group: 'all', start: 'bonus', catchup: '1' } } });
    } else {
      // Get ahead (Batch 5): the easy words, then words due in the next 2 days, up to 5 minutes
      const cap = Math.floor((AHEAD_MIN * 60) / Math.max(1, sec));
      const n = bonus >= cap ? cap : Math.min(bonus + aheadIds().length, cap); // (looked up only when needed: Home's first look stays fast)
      if (n > 0) optional.push({ label: t('Get ahead', '미리 하기'), minutes: mins(n * sec), icon: 'bolt.fill', href: { pathname: '/review', params: { group: 'all', start: 'bonus', ahead: '1' } } });
    }
    const m = masteryOffer();
    if (m) optional.push({ label: t('Real-speech check', '실제 말하기 듣기'), minutes: m.minutes, icon: 'headphones', href: { pathname: '/mastery', params: { ids: m.ids.join(','), from: 'queue' } } });
  }
  const again = next.kind === 'done' || getPreviewDone() ? requiredReviewedToday(all) : [];
  const goOverAgain: Href | null = again.length
    ? { pathname: '/review', params: { group: 'all', mode: 'practice', ids: again.join(',') } }
    : null;

  // The day counts for the streak once the required waves (or homework) are done. A study day with
  // nothing required (no wave has cards, no homework done or waiting) counts as soon as Home opens:
  // new words alone don't hold it back (bot findings Batch 2)
  const hwToday = !!homeworkDoneToday();
  const hwPart = hwPart0;
  // (no words at all = nothing to study yet: no streak day)
  if (all.length > 0 && ((meter.length > 0 && wavesDone === meter.length) || hwToday || short || (meter.length === 0 && !hwPart))) markStreakDay();

  // (homework by the scene's part, not by the Next card: an exam's missed words or warm-up can stand in front of it)
  const finished = wavesDone === meter.length && (!hwPart || hwPart.done) && !(cuBlock && !cuBlock.done) && !(eaBlock && !eaBlock.done) && extraLeft === 0
    && !(mockBlock && !mockBlock.done)
    && (meter.length > 0 || hwToday || next.kind === 'done');
  const toDo: Left[] = [];
  if (hw) toDo.push({ homework: true, another: hwToday });
  if (cuBlock && !cuBlock.done && !short) toDo.push({ n: cuBlock.left, en: 'catch-up', ko: '밀린 단어' });
  if (eaBlock && !eaBlock.done && !short) toDo.push({ n: eaBlock.left, en: 'early', ko: '미리 할 단어' });
  if (extraLeft > 0 && !short) toDo.push({ n: extraLeft, en: 'extra', ko: '추가 단어' });
  // Words of the homework or catch-up still waiting are new too until then: not counted twice
  const waiting = new Set(toDo.length ? [...(hw ? unitWords(hw.groupId, hw.unitId).map((w) => w.id) : []), ...(catchupWords()?.ids ?? [])] : []);
  const newLeft = short ? 0 : freshWords.filter((w) => !waiting.has(w.id)).length;
  if (newLeft > 0) toDo.push({ n: newLeft, en: 'new', ko: '새 단어' });
  const wavesOver = wavesDone === meter.length && (meter.length > 0 || hwToday);
  const leftText = wavesOver && next.kind !== 'done' && next.kind !== 'start' ? leftLine(warm ? 'warmup' : quiz ? 'quiz' : null, toDo) : null;
  const scene = hwPart ? [hwPart, ...meter] : meter;
  const sceneDone = wavesDone + (hwPart?.done ? 1 : 0);
  const comeback = comebackToday() ? t('Welcome back · catching up over a few nights', '다시 오셨네요 · 며칠에 걸쳐 따라잡아요') : null;
  const shortNight = short && next.kind === 'done' ? t('Short night ✓ · the rest moves to the next 2 nights', '짧게 끝낸 날 ✓ · 나머지는 이틀에 나눠서 해요') : null;
  const planNote = planLine(waves.budget.groupId);
  const we = windowExam();
  const wp = we ? projection(we) : null;
  const goalAsk = wp ? goalQuestion(wp, night.totalMin, night.baseMin) : null;
  const ask = courseToAsk();
  const courseEnd = ask ? { groupId: ask.groupId, name: ask.name, examName: ask.final.name } : null;
  const result: Today = { meter, wavesDone, scene, sceneDone, next, optional, goOverAgain, finished, left: leftText, note: quizTomorrow(), comeback, shortNight, planLine: planNote, goalAsk, night, reviewIds,
    courseEnd, restLine: restLine(waves.budget.rest) };
  return getPreviewDone() ? previewDone(result) : result;
}

// What's left once the waves are done (Home's greeting): "Just 2 new words left." / "Just homework and 2 new words
// left." first = what the Next card shows before all of it: an exam's missed words, or its warm-up.
type Left = { homework: true; another: boolean } | { homework?: undefined; n: number; en: string; ko: string };
function leftLine(first: 'quiz' | 'warmup' | null, items: Left[]): string | null {
  const names = items.map((x) => x.homework
    ? t(x.another ? 'another homework set' : items.length === 1 && !first ? 'your homework' : 'homework', x.another ? '다른 숙제' : '숙제')
    : t(`${x.n} ${x.en} ${x.n === 1 ? 'word' : 'words'}`, `${x.ko} ${x.n}개`));
  const list = isKo() || names.length < 2 ? names.join(', ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  if (first === 'quiz') {
    return list ? t(`Missed words to mark, then ${list}.`, `틀린 단어를 표시하고 ${list}만 하면 돼요.`)
      : t('Just your missed words left to mark.', '틀린 단어 표시만 남았어요.');
  }
  if (first === 'warmup') {
    return list ? t(`A warm-up if you like, then ${list}.`, `워밍업(선택) 하고 ${list}만 하면 돼요.`)
      : t('Just the optional warm-up left.', '워밍업(선택)만 남았어요.');
  }
  return list ? t(`Just ${list} left.`, `${list}만 남았어요.`) : null;
}

// Batch 8 (course-state.ts): one quiet line on a rest night
function restLine(rest: ReturnType<typeof todaysWaves>['budget']['rest']): string | null {
  if (!rest) return null;
  if (rest.why === 'break') {
    return rest.until !== null
      ? t(`School break until ${shortDate(rest.until)} · review only (${rest.min} min)`, `${shortDate(rest.until)}까지 방학 · 복습만 (${rest.min}분)`)
      : t(`School break · review only (${rest.min} min)`, `방학 · 복습만 (${rest.min}분)`);
  }
  if (rest.why === 'ask') return t(`Course finished · review only (${rest.min} min)`, `과정 끝 · 복습만 (${rest.min}분)`);
  if (rest.why === 'light') return t(`Light review today · ${rest.min} min`, `오늘은 가볍게 복습 · ${rest.min}분`);
  const light = listUserGroups().some((g) => courseStatus(g.id).state === 'light');
  return light ? t('Light review: Mon, Wed, Fri', '가볍게 복습: 월, 수, 금') : null;
}
