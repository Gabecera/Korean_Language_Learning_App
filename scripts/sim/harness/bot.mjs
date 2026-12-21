// One bot's run, in its own process (started by scripts/sim/sim.mjs, bundled by harness/build.mjs).
// guards.mjs is imported first: localStorage, the fetch guard, the seeded Math.random and the fake
// clock exist before app code loads.
import { advanceTo, realSleep, setTimeZone } from './guards.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setAppState } from './shims/react-native.mjs';
import { supabase, signInBot } from './fakes/supabase.mjs';
import { hash, makeRng } from './rng.mjs';
import { ADJUST, PERSONAS, EVENTS, SCENARIOS, checkCatalog } from './personas.mjs';
import { makeMemory } from './memory.mjs';
import { makeCalendar, localAt, todayIso } from './calendar.mjs';
import * as screen from './screens.mjs';
import { db } from '../../../src/lib/db';
import { lateHomework, tonight, unitWords, upcomingHomework } from '../../../src/lib/homework';
import { catchupIds } from '../../../src/lib/catchup';
import { earlySpentSec } from '../../../src/lib/early';
import { homeworkPart, today } from '../../../src/lib/today';
import { getExam, dayStart, examHappenedAt, examMoment, examUnits, examWords, listExams } from '../../../src/lib/exams';
import { isKept } from '../../../src/data/words';
import { projection } from '../../../src/lib/exam-projection';
import { CRAM_BACK_DAYS, settleCrams } from '../../../src/lib/cram';
import { streak } from '../../../src/lib/streak';
import { activeTricky } from '../../../src/lib/tricky';
import { recallChance, replayEarned } from '../../../src/lib/scheduler';
import { getCourseSettings } from '../../../src/lib/course-settings';
import { getMaxStage, getNewPerDay, getReviewsPerDay } from '../../../src/lib/settings';
import { studyDay, studyDayEnd, studyDayStart } from '../../../src/lib/day';
import { reviewSecondsPerCard } from '../../../src/lib/timing';
import { blockSpentSec, closedWaves, homeworkMinutes } from '../../../src/lib/night';
import { examPrep, prepWindowDays, todaysPrep } from '../../../src/lib/prep';
import { todaysWaves } from '../../../src/lib/budget';
import { coursePlan } from '../../../src/lib/course-plan';
import { allWords, getGroups } from '../../../src/lib/groups';
import { loadSavedCards } from '../../../src/lib/db';
import { strongerTonight, tomorrowMinutes } from '../../../src/lib/tonight-summary';
import { rememberedCount, safeCount, STAGES } from '../../../src/lib/growth';
import { restoreCheck } from './restore-check.mjs';
import { courseState } from '../../../src/lib/course-state';
import { activePlans } from '../../../src/lib/extra-plan';
import { goalReviews } from '../../../src/lib/goal-review';
import { listUnits, listUserGroups, listWordLinks } from '../../../src/lib/user-words';

const BOT = process.env.SIM_BOT;
const DAYS = Number(process.env.SIM_DAYS || 1);
const SEED = Number(process.env.SIM_SEED || 1);
const OUT_DIR = process.env.SIM_OUT_DIR || process.env.SIM_RUN_DIR; // where this run's files go
const CHECK_ONLY = process.env.SIM_MODE === 'check-adds';
const KEEP_REMOTE = process.env.SIM_KEEP_REMOTE === '1';
const VARIANT = process.env.SIM_VARIANT || null; // 'rosa-skips-hospital-homework': she never does the hospital week's set; 'marcus-no-cram': no Cram sessions
const NO_CRAM = VARIANT === 'marcus-no-cram';
// Batch 4: Ava joins the class in week 4. Before that she has no app; on her first day she adds weeks 1–3 (heard
// for the first time then) and tonight's homework is the newest set, the older ones Catch-up
const JOIN = VARIANT === 'ava-joins-late' ? 'week 4' : null;
const built = JSON.parse(readFileSync(process.env.SIM_COURSE, 'utf8'));
const plan = JSON.parse(readFileSync(process.env.SIM_PLAN, 'utf8'));
// Variant runs (--marcus-no-cram, --rosa-skips-…) leave the Batch 6 scenarios out, so they stay paired with --all
// Study schedule Batch 5's variants keep the bot's scenario, so they compare with the main run day for day
const FIVE_MIN = VARIANT === 'ava-five-min'; // Ava taps Only 5 minutes every Wednesday
// One word in two units (Dec 17): Ava's book repeats words. The first set of units 3, 5 and 7 (in teaching order)
// lists 4 words of an earlier unit again; she types them in and taps "Add to <unit> too"
const REPEATS = VARIANT === 'ava-repeats';
// Plan extra study (Dec 18): Ava adds a plan 7 days before the midterm and the final, does every night of it to the
// end, except one night she skips before the midterm (the plan is worked out again); Undo is tried every night
const PLAN = VARIANT === 'ava-plan' ? { before: 7, skip: { midterm: 2 } } : null;
// --no-mock: every course has Course settings → Mock tests for → Midterm & final turned off (the comparison run)
const NO_MOCK = process.env.SIM_MOCK === 'off';
// --free-play (docs/plans/free-play.md Part 2): these bots play 20 minutes of Free play on Saturday and Sunday
// afternoons, and get the next class's word list early (up to 3 sets, each dated on its own class day, as the app
// does for a textbook course), so Free play can study ahead
const FREE_PLAY = (process.env.SIM_FREE_PLAY ?? '').split(',').includes(BOT);
const FREE_MIN = 20;
const freeLog = []; // { date, minutes, cards, right, rounds, ahead, kinds, payoffs, setsAhead }
const aheadSets = new Map(); // built set id → app word ids added early (their class introduces them, as before)
const APLUS = VARIANT === 'priya-aplus'; // Batch 6: Priya's course aims at A+ and she says Yes to the target question
const TRIP = VARIANT === 'rosa-trip' ? { week: 10, addOn: 'Mon', from: 'Fri', days: 3 } : null; // a trip planned in advance
// Batch 8: a one-week school break in week 6, put in the app on its Monday morning (--rosa-break)
const BREAK = VARIANT === 'rosa-break' ? { week: 6, from: 'Mon', days: 7 } : null;
// Batch 8: the answer on Home's course-end card after the final (--after-final light|stop); none = leave it
const AFTER_FINAL = process.env.SIM_AFTER_FINAL || null;
const scenario = VARIANT && !FIVE_MIN && !TRIP && !APLUS && !BREAK && !REPEATS && !PLAN ? null : SCENARIOS[BOT] ?? null;
const persona = { ...PERSONAS[BOT], ...(scenario?.makeup ? { makeup: scenario.makeup } : {}) };
const events = EVENTS[BOT] ?? [];
if (!persona) throw new Error(`No persona for ${BOT} in harness/personas.mjs`);
const rng = makeRng(hash(`${SEED}:${BOT}:habits`));
// Night-level habits (study tonight? how long? homework? optional pills?) draw from their own stream per day and
// purpose, so a session that uses more random numbers (a cram, a long review) doesn't change later nights' choices.
// That keeps runs paired: --marcus-no-cram is the same Marcus on the same nights, only without the Cram session.
const habitStreams = new Map();
let habitDay = '';
function habit(purpose) {
  const key = `${habitDay}:${purpose}`;
  if (!habitStreams.has(key)) habitStreams.set(key, makeRng(hash(`${SEED}:${BOT}:${key}`)));
  return habitStreams.get(key);
}
const memory = makeMemory(persona, makeRng(hash(`${SEED}:${BOT}:memory`)));
const cal = makeCalendar(built, process.env.SIM_START_DATE);
const joinDate = JOIN ? cal.dateOf(4, 'Mon') : null; // --ava-joins-late: her first day

const log = (s) => console.log(`[${BOT}] ${s}`);

// ---------- Errors (report card check 1): anything the app logs as an error, and stray promise failures ----------
const errors = { console: [], rejections: [] };
const consoleError = console.error.bind(console);
console.error = (...a) => {
  errors.console.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 300));
  consoleError(...a);
};
process.on('unhandledRejection', (e) => {
  errors.rejections.push(String(e instanceof Error ? e.message : e).slice(0, 300));
  consoleError(`[${BOT}] unhandled promise rejection:`, e);
});
const pct = (x) => `${Math.round(x * 100)}%`;
const event = (id) => events.find((e) => e.id === id);

// The backup tables sync.ts writes (children before parents, for deleting)
const REMOTE_TABLES = [
  'user_review_log', 'user_cards', 'user_homework_done', 'user_homework_sessions', 'user_app_settings',
  'user_tricky_words', 'user_mastery_checks', 'user_mastery_clips', 'user_writing', 'user_course_events',
  'user_exams', 'user_course_settings', 'word_edits', 'user_word_links', 'user_words', 'user_homework_sets', 'user_units', 'user_groups',
];

// ---------- Diary ----------
const diary = [];
let dayNo = 0;
let weekNo = 0;
function note(kind, text, report = false) {
  diary.push({ day: dayNo, week: weekNo, date: todayIso(), kind, note: text, ...(report ? { reported: true } : {}) });
  if (report) screen.fileReport(`[bot ${BOT}, day ${dayNo}] ${text}`); // the app's own problem report
}

// A new stage's moment just played on Home (homeFocus marks it shown)
function noteGrowth(g) {
  if (g.next && g.next.stage > 1) note('growth', `My ${g.companion} grew: stage ${g.next.stage} (${STAGES[g.next.stage - 1][g.companion][1]}).`);
}

// ---------- Course calendar: words, units, sets, exams ----------
let groupId = null;
const unitIds = new Map(); // unit key → app unit id
const appWordOf = new Map(); // built word id → app word id
const addedSets = new Set();
const refusals = [];
const movedHere = []; // "Already in <group>" → Move it here (Dec 13)
const linkedHere = []; // "Already in <group>" → Add to <unit> too (Dec 17)
const examIds = new Map(); // built exam id → app exam id
const results = new Map(); // app exam id → { score, missed (app ids) }
const examLog = [];
const builtSetOf = new Map(); // app homework set id → built set id
// Rosa's variant: the sets taught while she's in hospital, which she then never does as homework
function hospitalSetIds() {
  const h = event('hospital');
  if (!h) return new Set();
  const from = cal.dateOf(h.week, h.fromDay);
  const to = cal.addDays(from, h.days - 1);
  return new Set(cal.sets.filter((s) => s.date >= from && s.date <= to).map((s) => s.id));
}
const neverDo = VARIANT === 'rosa-skips-hospital-homework' ? hospitalSetIds() : new Set();
const skipsSet = (appSetId) => !!appSetId && neverDo.has(builtSetOf.get(appSetId));

function ensureGroup() {
  if (!groupId) {
    groupId = screen.newGroup(built.course?.program ?? BOT, built.level_band ?? '초급');
    if (APLUS) { screen.setGoalGrade(groupId, 'A+'); note('scenario', 'Course settings: target grade A+.'); }
  }
  return groupId;
}

// --ava-repeats: the extra (repeated) built word ids a set lists, by set id
const repeatsOf = (() => {
  const out = new Map();
  if (!REPEATS) return out;
  const units = [...new Set(cal.sets.map((s) => s.unit))];
  for (const k of [2, 4, 6]) {
    const unit = units[k];
    const first = cal.sets.find((s) => s.unit === unit);
    const earlier = cal.sets.filter((s) => s.unit === units[k - 2]);
    if (first && earlier.length) out.set(first.id, earlier.flatMap((s) => s.word_ids).slice(0, 4));
  }
  return out;
})();

// Words taught up to today that aren't in the app yet go in now, in the week the course teaches them
async function addDueWords(date) {
  const byId = new Map(built.words.map((w) => [w.id, w]));
  for (const set of cal.sets) {
    // A class's words go in once the class has happened (a morning learner adds Tuesday's words on Wednesday)
    if (addedSets.has(set.id) && aheadSets.has(set.id) && set.date <= date && Date.now() >= localAt(set.date, cal.classTime)) {
      // A list given out early: the class still teaches it (a word already met in Free play keeps its memory)
      for (const id of aheadSets.get(set.id)) memory.introduce(id, localAt(set.date, cal.classTime));
      aheadSets.delete(set.id);
    }
    if (set.date > date || addedSets.has(set.id)) continue;
    if (set.date === date && Date.now() < localAt(set.date, cal.classTime)) continue;
    addedSets.add(set.id);
    ensureGroup();
    if (!unitIds.has(set.unit)) unitIds.set(set.unit, screen.newUnit(groupId, set.unit));
    const taught = joinDate && set.date < joinDate ? Date.now() : localAt(set.date, cal.classTime); // a late joiner never heard the early classes
    for (const id of [...set.word_ids, ...(repeatsOf.get(set.id) ?? [])]) {
      const w = byId.get(id);
      const r = await screen.addOneWord(groupId, unitIds.get(set.unit), w);
      if (r.here) continue; // already in this unit
      if (r.linked) {
        linkedHere.push({ word: w.word, unit: set.unit, where: r.linked, id: r.word.id });
        note('already-have', `${w.word} (${set.unit}) was already in ${r.linked}: Add to ${set.unit} too.`);
        continue; // the same word and card: nothing new to learn
      }
      if (r.refused) {
        refusals.push({ word: w.word, unit: set.unit, where: r.refused, day: dayNo });
        note('already-have', `The Add screen said ${w.word} (${set.unit}) is already in ${r.refused}.`);
        continue;
      }
      if (r.moved) {
        movedHere.push({ word: w.word, unit: set.unit, where: r.moved });
        note('already-have', `${w.word} (${set.unit}) was already in ${r.moved}: Move it here.`);
      }
      if (r.skipped) continue;
      appWordOf.set(id, r.word.id);
      if (r.word.setId) builtSetOf.set(r.word.setId, set.id);
      memory.introduce(r.word.id, Math.min(taught, Date.now()));
    }
  }
}

// --free-play: the next classes' lists, early. Up to 3 sets for later days wait at a time (textbook.ts AHEAD_SETS),
// each in a set dated on its own class day; their words are met for the first time in Free play
async function addSetsAhead(date) {
  const byId = new Map(built.words.map((w) => [w.id, w]));
  const waiting = cal.sets.filter((s) => s.date > date && addedSets.has(s.id)).length;
  const next = cal.sets.filter((s) => s.date > date && !addedSets.has(s.id)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, Math.max(0, 3 - waiting));
  for (const set of next) {
    addedSets.add(set.id);
    ensureGroup();
    if (!unitIds.has(set.unit)) unitIds.set(set.unit, screen.newUnit(groupId, set.unit));
    const appSet = screen.newSetFor(unitIds.get(set.unit), localAt(set.date, cal.classTime));
    builtSetOf.set(appSet, set.id);
    const ids = [];
    for (const id of [...set.word_ids, ...(repeatsOf.get(set.id) ?? [])]) {
      const w = byId.get(id);
      const r = await screen.addOneWord(groupId, unitIds.get(set.unit), w, appSet);
      if (r.here || r.linked || r.refused || r.skipped) continue;
      appWordOf.set(id, r.word.id);
      ids.push(r.word.id);
    }
    aheadSets.set(set.id, ids);
  }
  return next.length;
}

async function freePlayTime(date) {
  const setsAhead = await addSetsAhead(date);
  const secPerCard = habit('free-pace').between(...persona.secPerCard);
  const started = Date.now();
  const r = await screen.freePlay(FREE_MIN, memory, { secPerCard, spelling: persona.types ? persona.spelling : 1, rng: habit('free') });
  const minutes = (Date.now() - started) / 60_000;
  freeLog.push({ date, minutes, cards: r.cards, right: r.right, rounds: r.rounds.length, ahead: r.ahead, kinds: r.kinds, payoffs: r.rounds.map((x) => x.payoff), setsAhead });
  note('free-play', `Free play ${Math.round(minutes)} min: ${r.cards} cards (${r.ahead} ahead), ${r.right} right, ${r.rounds.length} rounds${r.rounds.length ? `: "${r.rounds.at(-1).payoff}"` : ''}.`);
}

// Quizzes and exams go into the app once all their units exist, before the exam day
const ENTERS_EXAM_TIME = new Set(['rosa', 'danny', 'ava', 'priya']);
// After a midterm / final / other exam the trophy screen asks for the real score: these bots type it in,
// Marcus and Tom tap Skip (bot findings Batch 4)
const ENTERS_SCORE = new Set(['rosa', 'ava', 'priya', 'danny']);
const forecast7 = new Map(); // app exam id → the forecast 7 days before the exam
function addDueExams(date) {
  for (const a of cal.exams) {
    if (examIds.has(a.id) || a.date < date) continue;
    if (!a.covers.every((k) => unitIds.has(k))) continue;
    // Rosa, Danny, Ava and Priya type in the class time; Marcus and Tom leave it blank (Home then asks at 4 AM the next day)
    const [hh, mm] = cal.classTime.split(':').map(Number);
    const time = ENTERS_EXAM_TIME.has(BOT) ? hh * 60 + mm : null;
    const input = { name: a.name, date: localAt(a.date, '00:00'), time, unitIds: a.covers.map((k) => unitIds.get(k)) };
    const id = a.type === 'quiz' ? screen.addQuiz(groupId, input) : screen.addBigExam(groupId, a.type, input);
    if (id) examIds.set(a.id, id);
  }
}

// Danny: the 1,800-word list, pasted on day 1 into its own group
async function importList() {
  const imp = built.import_on_day_1;
  const g = screen.newGroup('KIIP word list', imp.level_band?.split(/[–-]/)[0] ?? '중급');
  const { words, refused, moved } = await screen.pasteList(g, null, imp.words);
  for (const m of moved) movedHere.push({ word: m.word, unit: 'import', where: m.where });
  for (const w of words) memory.introduce(w.id); // heritage speaker: he knows them by ear
  for (const r of refused) {
    refusals.push({ word: r.word, unit: 'import', where: r.where, day: dayNo });
    note('already-have', `Paste a list skipped ${r.word}: already in ${r.where}.`);
  }
  note('import', `Pasted ${imp.words.length} words; ${words.length} added, ${refused.length} already there.`);
}

// ---------- Exams in class: the score is the bot's hidden recall on the exam's words ----------
function sitExams(date) {
  for (const a0 of cal.exams.filter((x) => x.date === date)) {
    // Dec 13: a quiz tests only words taught before it. The course files list a quiz's whole week / unit,
    // so a Tuesday quiz used to "test" Wednesday–Friday words the class hadn't had yet (counted as misses).
    const taughtOn = new Map(cal.sets.flatMap((st) => st.word_ids.map((id) => [id, st.date])));
    const a = { ...a0, word_ids: a0.word_ids.filter((id) => (taughtOn.get(id) ?? '') < a0.date), untaught: a0.word_ids.filter((id) => (taughtOn.get(id) ?? '') >= a0.date).length };
    const appId = examIds.get(a.id);
    const ids = a.word_ids.map((id) => appWordOf.get(id)).filter(Boolean);
    const notInApp = a.word_ids.length - ids.length;
    const t = memory.test(ids);
    const score = a.word_ids.length ? (ids.length - t.missed.length) / a.word_ids.length : 0;
    const e = appId ? getExam(appId) : null;
    const p = e ? projection(e, undefined, true) : null;
    const forecast = p ? p.score : null; // the expected score shown on exam day, corrected by earlier results (scoreBias)
    const forecastRaw = p ? p.rawScore : null; // before the correction (= the app's FSRS recall; the trophy's "Expected")
    const ready = p && p.words ? p.ready / p.words : null;
    if (appId) results.set(appId, { missed: t.missed });
    // The app's own FSRS recall right now for each of the exam's words (never studied / not in the app = 0)
    const now = Date.now();
    const recall = a.word_ids.map((id) => {
      const row = appWordOf.has(id) ? db.getFirstSync('SELECT fsrs FROM cards WHERE word_id = ?', [appWordOf.get(id)]) : null;
      return row ? recallChance(row.fsrs, now) : 0;
    });
    const avgRecall = recall.length ? recall.reduce((x, y) => x + y, 0) / recall.length : null;
    // The same, over the words the app's expected score counts: the app exam's Keep words in scope (check 6a)
    const kept = e ? examWords(e).filter(isKept) : [];
    const appRecall = kept.length ? kept.reduce((n, w) => {
      const row = db.getFirstSync('SELECT fsrs FROM cards WHERE word_id = ?', [w.id]);
      return n + (row ? recallChance(row.fsrs, now) : 0);
    }, 0) / kept.length : null;
    // Question 3 (Dec 13): the class's words for this exam vs the app's exam scope, and why any are outside it
    const scopeIds = new Set(e ? examWords(e).map((w) => w.id) : []);
    const examUnits = e ? (e.unitIds ?? []) : [];
    const unitName = (id) => (id ? db.getFirstSync('SELECT name FROM units WHERE id = ?', [id])?.name ?? id : 'No unit');
    const builtWord = new Map(built.words.map((w) => [w.id, w]));
    const setOfWord = new Map(cal.sets.flatMap((st) => st.word_ids.map((id) => [id, st])));
    const outside = [];
    const missing = [];
    for (const id of a.word_ids) {
      const bw = builtWord.get(id);
      const taughtSet = setOfWord.get(id);
      if (!appWordOf.has(id)) {
        missing.push({ word: bw?.word, unit: bw?.unit, taught: taughtSet?.date ?? null });
        continue;
      }
      const appId = appWordOf.get(id);
      if (scopeIds.has(appId)) continue;
      const u = db.getFirstSync('SELECT unit_id, set_id, track, created_at FROM user_words WHERE id = ?', [appId]);
      outside.push({
        word: bw?.word, classUnit: bw?.unit, taught: taughtSet?.date ?? null, appUnit: unitName(u?.unit_id),
        added: u ? todayIso(u.created_at) : null, track: u?.track ?? null, examUnits: examUnits.map(unitName),
      });
    }
    const scope = { untaught: a.untaught, taught: a.word_ids.length, inApp: ids.length, inScope: ids.filter((x) => scopeIds.has(x)).length, scopeSize: scopeIds.size, outside, missing };
    const row = {
      scope, pretend: pretendDays.has(date), // Priya's scenario: the pretend-short switch was on (forecast capped, not real)
      day: dayNo, date, exam: a.name, type: a.type, words: a.word_ids.length, notInApp, score, expected: t.expected, forecast, forecastRaw, bias: p?.bias ?? null, biasFrom: p?.biasFrom ?? 0, ready, avgRecall,
      appRecall, forecast7: appId ? forecast7.get(appId) ?? null : null, trophy: null, appExam: appId ?? null,
      // Check 18 (study schedule Batch 3): studied Keep words of the exam answered in its prep window
      prep: e ? (() => { const x = examPrep(e); return { window: prepWindowDays(e), studied: x.studied, shown: x.shown, moved: !!a0.moved }; })() : null,
      // Check 19 (Batch 4): words in the test's scope never studied on test day, and how many are from late sets
      unstudied: e ? (() => {
        const lateIds = new Set(lateHomework().flatMap((s) => unitWords(s.groupId, s.unitId).map((w) => w.id)));
        const saved = loadSavedCards();
        const never = examWords(e).filter((w) => isKept(w) && !saved.has(w.id));
        return { all: never.length, late: never.filter((w) => lateIds.has(w.id)).length };
      })() : null,
    };
    examLog.push(row);
    const vs = forecast == null ? 'the app had no forecast' : `the app forecast ${pct(forecast)}`;
    const bad = forecast != null && score < forecast - 0.25;
    note('exam', `${a.name}: scored ${pct(score)} (${a.word_ids.length} words${notInApp ? `, ${notInApp} never made it into the app` : ''}); ${vs}.`, bad);
  }
}

// ---------- The bot taps ----------
function misspell(word) {
  const chars = [...word];
  const i = Math.floor(rng() * chars.length);
  const c = chars[i].codePointAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const k = c - 0xac00;
    const vowel = (Math.floor(k / 28) % 21 + 1 + Math.floor(rng() * 3)) % 21; // a nearby vowel
    chars[i] = String.fromCodePoint(0xac00 + Math.floor(k / 588) * 588 + vowel * 28 + (k % 28));
  }
  return chars.join('');
}
function decide(card) {
  const { choice } = memory.rate(card.id);
  let guess;
  if (persona.types) {
    guess = rng() < persona.spelling ? card.word : misspell(card.word);
    if (event('dialect') && rng() < event('dialect').dialect) guess = `${guess.replace(/요$/, '')}카노`; // 뭐라카노-style
  }
  return { choice, guess };
}

// ---------- Today's life ----------
// Daily goals table (Dec 13): solid words = graduated (FSRS Review), not tricky / improving now, and at least
// 85% recall a week from now (the Batch 6 plan's rule; prep's default target)
function solidCount() {
  const tricky = activeTricky();
  const at = Date.now() + 7 * DAY_MS;
  let n = 0;
  for (const r of db.getAllSync('SELECT word_id, fsrs FROM cards')) {
    if (tricky.has(r.word_id)) continue;
    let state = 0;
    try { state = JSON.parse(r.fsrs).state; } catch {}
    if (state === 2 && recallChance(r.fsrs, at) >= 0.85) n++;
  }
  return n;
}

// Batch 6 scenarios (personas.mjs SCENARIOS)
function scenarioDay(week, wd) {
  if (scenario?.skip?.some((x) => x.week === week && x.days.includes(wd))) return 'skip';
  if (scenario?.study?.some((x) => x.week === week && x.days.includes(wd))) return 'study';
  return null;
}
// Ava (study schedule Batch 3): the teacher moves a quiz 2 days earlier, the day after it's in the app.
// Today's prep set was built with the old date; it must be rebuilt the same day.
const examMoves = [];
function moveExamFor(date) {
  const m = scenario?.moveExam;
  if (!m) return;
  const a = cal.exams.find((x) => x.id === m.id);
  const appId = a && examIds.get(a.id);
  if (!a || a.moved || !appId) return;
  const to = cal.addDays(a.date, -m.earlier);
  if (to <= cal.addDays(date, 1)) return; // too late to move it: keep the date
  const before = todaysPrep().filter((i) => i.exam === appId).length;
  const from = a.date;
  a.date = to;
  a.moved = true;
  screen.moveExam(appId, localAt(to, '00:00'));
  const after = todaysPrep().filter((i) => i.exam === appId).length;
  // Today's saved set (prep_days) must now be the one built for the new date
  const row = db.getFirstSync('SELECT items FROM prep_days WHERE day = ?', [studyDay()]);
  const rebuilt = !!row && JSON.parse(row.items).exams.includes(`${appId}@${getExam(appId).date}`);
  examMoves.push({ date, exam: a.name, from, to, before, after, rebuilt });
  note('scenario', `${a.name} moved from ${from} to ${to}: tonight's set ${rebuilt ? 'rebuilt for the new date' : 'NOT rebuilt'} (${a.name} words ${before} → ${after}).`, !rebuilt);
}

// Priya: Developer tools → "Pretend exams are a little short", from N days before the exam until its day
let pretendOn = false;
const pretendDays = new Set();
function pretendShortFor(date) {
  const b = scenario?.boost;
  if (!b) return;
  const a = cal.exams.find((x) => x.type === b.examType);
  const on = !!a && date >= cal.addDays(a.date, -b.daysBefore) && date < a.date;
  if (on) pretendDays.add(date);
  if (on === pretendOn) return;
  pretendOn = on;
  screen.pretendShort(on);
  note('scenario', on ? `Developer tools: pretend exams are a little short (until ${a.name}).` : 'Developer tools: pretend short off.');
}

// The exam whose plan runs on this date (--ava-plan)
const planExamOn = (date) => (PLAN ? cal.exams.find((x) => ['midterm', 'final'].includes(x.type) && date >= cal.addDays(x.date, -PLAN.before) && date < x.date) : null);
const planLog = []; // one per plan: what the planner promised, each night's Undo test
function planFor(date, t) {
  const a = planExamOn(date);
  const e = a && examIds.has(a.id) ? getExam(examIds.get(a.id)) : null;
  if (!e) return;
  let p = planLog.find((x) => x.examId === e.id);
  if (p) return;
  const promise = screen.planExtra(e, t);
  if (!promise) return;
  p = { exam: e.name, examId: e.id, examDate: a.date, date, skipped: PLAN.skip[a.type] ? cal.addDays(a.date, -PLAN.skip[a.type]) : null, promise, undo: [] };
  planLog.push(p);
  note('plan', `Plan extra study: +${promise.minutes} min a night for ${e.name} (weak words ${promise.bars[0]} of ${promise.weakTotal}, past units ${promise.bars[1]} of ${promise.pastTotal}).`);
}
function undoFor(date, t) {
  const p = planLog.find((x) => x.examDate > date);
  if (p && activePlans().some((x) => x.exam.id === p.examId)) p.undo.push({ date, ...screen.tryUndo(getExam(p.examId), t) });
}
// At the end: was every promised word really answered on that many nights, from the day of the plan to the exam?
function planResults() {
  return planLog.map(({ promise: { weak, past, since, ...promise }, examId, ...p }) => {
    const end = examMoment(getExam(examId));
    const from = studyDay(since);
    const nights = (id) => new Set(db.getAllSync("SELECT reviewed_at AS t FROM review_log WHERE word_id = ? AND mode != 'quiz' AND reviewed_at < ?", [id, end]).map((r) => studyDay(r.t)).filter((d) => d >= from)).size;
    const missed = (ids, n) => ids.map((id) => ({ word: allWords().find((w) => w.id === id)?.word ?? id, nights: nights(id) })).filter((x) => x.nights < n);
    return { ...p, ...promise, over: Date.now() >= end, weakPromised: weak.length, pastPromised: past.length, weakMissed: missed(weak, promise.times), pastMissed: missed(past, 1) };
  });
}

function lifeToday(date, week, wd) {
  const out = { away: null, effort: 1, minutes: null, cram: null, cramFor: [], fiveMin: FIVE_MIN && wd === 'Wed' };
  if (TRIP && week === TRIP.week) {
    const from = cal.dateOf(TRIP.week, TRIP.from);
    if (date >= from && date < cal.addDays(from, TRIP.days)) out.away = 'trip';
  }
  const flu = event('flu');
  if (flu && week === flu.week) {
    const dayInWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wd);
    if (dayInWeek < flu.missDays) out.away = 'flu';
    else out.effort = flu.effort;
  }
  const tg = event('thanksgiving');
  if (tg && week === tg.week) out.away = 'Thanksgiving week';
  const burnout = event('burnout');
  if (burnout && week === burnout.week && cal.weekday(date) !== 'Sun') out.minutes = burnout.minutes;
  const gone = event('gone');
  if (gone?.weeks.includes(week)) out.away = 'away';
  const hospital = event('hospital');
  if (hospital && week === hospital.week) {
    const from = cal.dateOf(hospital.week, hospital.fromDay);
    if (date >= from && date < cal.addDays(from, hospital.days)) out.away = 'hospital';
  }
  const rec = event('recovering');
  if (rec && week === rec.week) out.effort = rec.effort;
  const flight = event('flight');
  if (flight && week === flight.week) {
    const from = cal.dateOf(flight.week, 'Mon');
    if (date >= from && date < cal.addDays(from, flight.missDays)) out.away = 'flying to Busan';
  }
  // Marcus: crams the night before a quiz or exam; an all-nighter before a midterm
  if (persona.cram) {
    const tomorrow = cal.exams.filter((a) => a.date === cal.addDays(date, 1));
    if (tomorrow.length) {
      const midterm = tomorrow.some((a) => a.type === 'midterm') && event('all-nighter');
      out.cram = midterm ? event('all-nighter').allNighter.minutes : persona.cram.minutes;
      out.cramFor = tomorrow.map((a) => a.id); // built exam ids (Batch 6: the Cram session is on these)
    }
  }
  return out;
}

// ---------- One study session: Home → main button → review, until done or time's up ----------
const homeworkChoice = new Map(); // set id + day → does the bot do it today
const quizEarly = new Set();
let lastStreak = { days: 0, restUsed: false };
const boosted = new Set();
const day = { hwMin: 0, answers: 0, pile: 0, minutes: 0, studied: false, done: false, boostSeen: 0, reviewPlan: null };
const timings = []; // how long today() took on each Home visit (real ms)
const homeOffers = []; // what Home and the Tonight screen's homework lists offered at the first look of each session
// Calendar days the bot chose to go over the review limit for exam words (check 4): it took the
// "N exam words left · do them tonight?" bonus, or a "+5 min a night" was on (counts as yes)
const examYesDates = new Set();
// Study nights the bot tapped "Get ahead · 5 min" and answered something (Batch 5): also a choice to go over
const aheadDates = new Set();
// --split-homework (docs/plans/split-homework.md): the reviews waiting take longer than a usual night (the middle one
// of the last 14 studied nights) → half of the set tonight, at least 4 words. Not with a test within 2 days.
// Returns how many words to do tonight, or null = the whole set.
const splitLog = []; // { date, set, due, dueMin, usualMin, left, part }
let splitNight = null; // the study night a part was done: homework is over for tonight
function usualNightMin() {
  const rows = db.getAllSync('SELECT reviewed_at AS t FROM review_log WHERE reviewed_at < ? ORDER BY reviewed_at DESC LIMIT 6000', [studyDay()]);
  const nights = new Map();
  rows.forEach((r, i) => {
    const d = studyDay(r.t);
    const gap = i + 1 < rows.length ? r.t - rows[i + 1].t : Infinity;
    nights.set(d, (nights.get(d) ?? 0) + (gap > 120_000 ? 15_000 : gap));
  });
  const last = [...nights].slice(0, 14).map(([, ms]) => ms / 60_000).sort((a, b) => a - b);
  return last.length >= 3 ? last[Math.floor(last.length / 2)] : null;
}
function homeworkPartTonight() {
  const hw = tonight();
  const usual = usualNightMin();
  if (!process.env.SIM_SPLIT || !hw || usual === null) return null;
  const due = keepDueBefore(Date.now());
  const dueMin = (due * reviewSecondsPerCard()) / 60;
  if (dueMin <= usual && process.env.SIM_SPLIT !== 'always') return null;
  if (hw.examDate !== null && hw.examDate - dayStart(Date.now()) <= 2.5 * 86_400_000) return null;
  const part = Math.max(4, Math.ceil((hw.words + hw.doneCount) / 2));
  if (part >= hw.words) return null;
  splitLog.push({ date: todayIso(), set: hw.title, due, dueMin: Math.round(dueMin), usualMin: Math.round(usual), left: hw.words, part });
  note('split-homework', `${due} reviews waiting (about ${Math.round(dueMin)} min, a usual night is ${Math.round(usual)}): ${part} of ${hw.words} homework words tonight.`);
  return part;
}
async function reviewScreen(params, decideFn, o) {
  if (params?.mode === 'homework' && params.unit !== 'catchup') {
    const part = homeworkPartTonight();
    if (part) { o = { ...o, part }; splitNight = studyDay(); }
  }
  const night = todayIso(studyDay()); // check 4 counts by study night (4 AM to 4 AM)
  const t0 = Date.now();
  const r = await screen.review(params, decideFn, o);
  if (params?.mode === 'homework' && params.unit !== 'catchup') day.hwMin += (Date.now() - t0) / 60_000; // --free-play table
  if (r.examYes) examYesDates.add(night);
  if (params?.ahead === '1' && r.answers.length > 0) aheadDates.add(night);
  return r;
}

// The rule streak.ts describes, seen from the bot's side, per session: required waves done, a homework
// set finished, or nothing required at all (no wave has cards, no homework done or waiting; bot findings Batch 2).
// No words at all yet (Home's "Add your first words") doesn't count (study schedule Batch 1)
function sessionDone(t, started) {
  if (t.next.kind === 'start') return false;
  const hwFinished = db.getFirstSync(`SELECT COUNT(*) AS n FROM homework_sessions WHERE kind IN ('unit', 'tricky') AND finished_at >= ?`, [started]).n > 0;
  return (t.meter.length > 0 && t.meter.every((m) => m.done)) || hwFinished || (t.meter.length === 0 && !homeworkPart());
}

// Catch-up (Batch 4): tonight's time in its homework-style session
function catchupSpentMin() {
  const rows = db.getAllSync(`SELECT state FROM homework_sessions WHERE kind = 'catchup' AND started_at >= ?`, [studyDay()]);
  return rows.reduce((a, r) => a + (JSON.parse(r.state).activeMs ?? 0), 0) / 60_000;
}

// Batch 6 records (checks 10–13)
const makeupLog = []; // { day (date), offered (date), how, filled (date) }
const goalFixLog = [];  // To reach your goal: { date, unit, quiz, real, target, words, missed, tricky, shaky, gain }
const courseEndLog = []; // Batch 8: Home's course-end card { date, course, answer }
const breakLog = [];     // Batch 8: school breaks added { from, to }
const goalLog = [];     // Batch 6: target questions seen { date, exam, text, canAdd, yes }
const planLines = [];   // Batch 6: Home's "Words come back a little sooner…" lines { date, text }
const knownLeftLog = []; // Batch 6: missed quiz words still "I know it" after marking (should be 0)
const mockLog = [];   // Mock test Part 3: tests taken { date, exam, retest, asked, correct, before, after, reasons }
const shortLog = [];  // Batch 5: Only 5 minutes sessions { date, kind, minutes, answers, ended, hwLeft, streak }
const tripLog = [];   // Batch 5: Rosa's planned trip { added, from, to, early: [{ date, words }], dueDuring, reviewedEarly, backPile }
const cramLog = [];   // { exam, date, minutes, before, after, counted: [before, after], answers }
const boostNights = []; // { date, exam, minutes, want, got, expected }
const weekLines = [];   // Progress → THIS WEEK at day end (Batch 6c): today's points by action, the goal, start → end
const examWordsSeen = new Map(); // exam id → word count at the last day end (a change = words added; check 13 skips that day)
// Check 14: once an exam is over and the app has settled it (settleCrams on Home focus), each word crammed
// for it must be due no later than 3 days after the exam, unless it already came back in a review since
const DAY_MS = 86_400_000;
function measureCram(c) {
  const limit = c.examAt + CRAM_BACK_DAYS * DAY_MS;
  const late = [];
  for (const id of c.words) {
    const cameUp = db.getFirstSync('SELECT COUNT(*) AS n FROM review_log WHERE word_id = ? AND reviewed_at > ?', [id, c.examAt]).n > 0;
    const due = db.getFirstSync('SELECT due FROM cards WHERE word_id = ?', [id])?.due ?? null;
    if (!cameUp && (due == null || due > limit)) late.push({ id, dueDays: due == null ? null : Math.round((due - c.examAt) / DAY_MS) });
  }
  c.measured = { at: todayIso(), late };
}
function trackCramDues() {
  for (const c of cramLog) {
    if (c.measured || c.examAt == null || Date.now() < c.examAt) continue;
    if (db.getFirstSync('SELECT 1 AS x FROM cram_settled WHERE exam_id = ?', [c.examId])) measureCram(c);
  }
}
// The run ended after an exam but before the next app open: settle as Home would (before the last backup,
// so the restore check sees the same cards), then measure
function settleAtEnd() {
  if (cramLog.some((c) => !c.measured && c.examAt != null && Date.now() >= c.examAt)) {
    settleCrams();
    trackCramDues();
  }
}
function cramFollowUp() {
  return cramLog.map((c) => ({
    exam: c.exam, date: c.date, examAt: c.examAt == null ? null : new Date(c.examAt).toISOString().slice(0, 10),
    words: c.words.length, measured: c.measured?.at ?? null, late: c.measured?.late ?? [],
  }));
}
async function cramSession(date, life, deadline, secPerCard) {
  if (!persona.cramSession || NO_CRAM || !life.cramFor.length) return [];
  const out = [];
  for (const builtId of life.cramFor) {
    const id = examIds.get(builtId);
    const e = id ? getExam(id) : null;
    if (!e || Date.now() >= deadline) continue;
    const p0 = projection(e, undefined, true);
    if (!p0) continue;
    const minutes = Math.round(habit('cram').between(...persona.cramSession));
    const counted0 = screen.reviewsCountedToday();
    const r = await reviewScreen(screen.cramStart(e.id, minutes), decide, { deadline, secPerCard });
    const p1 = projection(e, undefined, true);
    const counted1 = screen.reviewsCountedToday();
    // Batch 6b: the cram screen shows Earned so far (no more reviews assumed); the forecast is kept for comparison
    const words = [...new Set(r.answers.map((a) => a.id))];
    cramLog.push({ exam: e.name, examId: e.id, date, minutes, before: p0.earned, after: p1?.earned ?? p0.earned,
      forecastBefore: p0.score, forecastAfter: p1?.score ?? p0.score, counted: [counted0, counted1], answers: r.answers.length,
      words, examAt: examHappenedAt(e) });
    note('cram', `Crammed ${minutes} min for ${e.name}: earned so far ${pct(p0.earned)} → ${pct(p1?.earned ?? p0.earned)} (forecast ${pct(p0.score)} → ${pct(p1?.score ?? p0.score)}).`);
    out.push(...r.answers);
  }
  return out;
}
// A make-up the app just counted for the streak (settleMakeups on any Home look): note the night it counts for
function noteFilled(filled) {
  for (const f of filled) {
    const m = makeupLog.find((x) => x.dayMs === f && !x.filled);
    if (m) m.filled = todayIso(studyDay()); // the study night it counts for (past midnight = the night before)
    note('makeup', `${new Date(f).toLocaleDateString('en-US', { weekday: 'long' })} counts again (made up).`);
  }
}
async function session(minutes, date, life = { cramFor: [] }) {
  setAppState('active');
  const started = Date.now();
  const deadline = started + minutes * 60_000;
  const secPerCard = habit('pace').between(...persona.secPerCard);
  const opts = { deadline, secPerCard, takeBonus: () => habit('bonus')() < persona.optional.bonus };
  let firstLook = true;
  let leftRequired = 0;
  let outOfTime = false;
  let answers = [];
  // Marcus, the night before an exam: the Cram button first (Batch 6), then the usual Home flow
  answers.push(...await cramSession(date, life, deadline, secPerCard));
  for (let step = 0; step < 40 && Date.now() < deadline; step++) {
    const h = screen.homeFocus({ first: step === 0 });
    day.boostSeen = Math.max(day.boostSeen, activePlans().reduce((a, x) => a + x.b.minutes, 0)); // the planner's extra minutes
    noteFilled(h.filled);
    // The review minutes tonight asks for at the day's first look (against last night's "Tomorrow: about N min")
    if (step === 0 && day.reviewPlan == null) day.reviewPlan = h.t.night.blocks.filter((b) => b.wave !== null).reduce((a, b) => a + b.minutes, 0);
    if (step === 0 && PLAN) planFor(date, h.t);
    if (PLAN) undoFor(date, today());
    if (step === 0) for (const b of screen.boostNight(h.t)) boostNights.push({ date, ...b });
    // Batch 6: the target question under the Next card. Priya (A+ variant) says Yes; the others leave it
    if (h.t.goalAsk && step === 0) {
      goalLog.push({ date, exam: h.t.goalAsk.exam.name, text: h.t.goalAsk.text, canAdd: h.t.goalAsk.canAdd, yes: APLUS && h.t.goalAsk.canAdd });
      if (APLUS && h.t.goalAsk.canAdd) { screen.goalYes(h.t.goalAsk); note('goal', `Said yes: ${h.t.goalAsk.text}`); }
    }
    if (h.t.planLine && step === 0) planLines.push({ date, text: h.t.planLine });
    // To reach your goal (the Tonight screen, Dec 16): units offered after a quiz under the target, as Home appears
    if (step === 0) for (const f of goalReviews()) goalFixLog.push({ date, unit: f.unit.name, quiz: f.quiz.name, real: f.real, target: f.target.name, words: f.ids.length, missed: f.missed, tricky: f.tricky, shaky: f.shaky, gain: f.gain });
    // Batch 8: the course-end card. The bot taps --after-final's answer, else leaves it
    if (h.t.courseEnd && step === 0) {
      courseEndLog.push({ date, course: h.t.courseEnd.name, answer: AFTER_FINAL, at: Date.now() });
      if (AFTER_FINAL) { screen.answerCourseEnd(h.t.courseEnd.groupId, AFTER_FINAL); note('course-end', `Course over: chose ${AFTER_FINAL === 'light' ? 'Keep a light review' : 'Stop for now'}.`); }
    }
    if (h.t.restLine && step === 0 && !diary.some((x) => x.kind === 'rest' && x.date === todayIso())) note('rest', `Home said "${h.t.restLine}".`);
    // A lone missed day this week is spread over 3 nights by itself (study schedule Batch 5); Home shows one
    // line. Danny taps it: Make it up now. Everyone else leaves it spread.
    if (h.makeup && !makeupLog.some((x) => x.dayMs === h.makeup.day)) {
      const m = h.makeup;
      makeupLog.push({ dayMs: m.day, day: todayIso(m.day), offered: todayIso(studyDay()), how: 'spread', cards: m.left.length, perNight: m.perNight, filled: null });
      note('makeup', `Home spread ${m.name}'s ${m.left.length} cards over 3 nights (+${m.perNight} min a night).`);
    }
    if (h.makeup && persona.makeup === 'now' && !makeupLog.some((x) => x.dayMs === h.makeup.day && x.how === 'now')) {
      const m = h.makeup;
      const log = makeupLog.find((x) => x.dayMs === m.day);
      Object.assign(log, { how: 'now', offered: todayIso(studyDay()) });
      note('makeup', `Tapped the line: making up ${m.name} now (${m.left.length} cards).`);
      const r = await reviewScreen(screen.makeUpNow(m), decide, opts);
      answers.push(...r.answers);
      if (r.closed) break;
      continue;
    }
    timings.push({ date, first: step === 0, ms: h.todayMs });
    if (sessionDone(h.t, started)) day.done = true;
    if (h.welcome && !diary.some((x) => x.kind === 'welcome-back' && x.week === weekNo)) note('welcome-back', `Home said "Welcome back" (after ${h.welcome.name}).`);
    if (h.t.comeback && step === 0 && !diary.some((x) => x.kind === 'comeback' && x.date === todayIso())) note('comeback', `Home said "${h.t.comeback}".`);
    const examPill = h.t.optional.find((o) => / exam words? left$/.test(o.label));
    if (examPill && !diary.some((x) => x.kind === 'exam-extra' && x.date === todayIso())) note('exam-extra', `Home offered "${examPill.label} · ${examPill.question}" (past my review limit).`);
    homeOffers.push({ date, step, next: h.t.next.kind, tonight: tonight()?.unitId ?? null, upcoming: upcomingHomework(5).map((x) => x.unitId), late: lateHomework().map((x) => x.unitId), catchup: catchupIds().length });
    if (h.needsCompanion) {
      screen.chooseCompanion(persona.companion);
      continue;
    }
    noteGrowth(h.g);
    if (h.trophy) {
      const sat = examLog.find((x) => x.appExam === h.trophy.exam.id);
      const typed = ENTERS_SCORE.has(BOT) && sat ? Math.round(sat.score * 100) : null;
      const tr = screen.trophyScreen(h.trophy.exam.id, typed);
      if (tr) {
        if (sat) sat.trophy = { tier: tr.tier, basis: tr.basis, value: tr.value };
        note('trophy', `A ${tr.tier} trophy for ${tr.exam.name} (${tr.basis === 'score' ? `my score ${Math.round(tr.value * 100)}%` : `expected ${Math.round(tr.value * 100)}%, skipped the score`}).`);
      }
    }
    // Streak saved or lost
    if (lastStreak.days >= 3 && h.st.days === 0) note('streak', `Lost my ${lastStreak.days}-day streak.`);
    if (!lastStreak.restUsed && h.st.restUsed && h.st.days > 0) note('streak', `The rest day saved my ${h.st.days}-day streak.`);
    lastStreak = { days: h.st.days, restUsed: h.st.restUsed };
    const pile = h.t.meter.reduce((n, m) => n + m.left, 0);
    if (firstLook) {
      firstLook = false;
      day.pile = Math.max(day.pile, pile);
      if (pile >= 150) note('big-pile', `${pile} cards waiting today. That's a wall.`, true);
      else if (pile >= 60) note('big-pile', `${pile} cards waiting today.`);
    }
    leftRequired = pile;
    // Exam prep: "Add 5 min tonight" on the exam's page, once per exam
    if (!PLAN && persona.examPrep && h.ex?.short && h.ex.boost && !h.ex.boost.on && !boosted.has(h.ex.exam.id)) {
      boosted.add(h.ex.exam.id);
      const m = screen.boostIfOffered(h.ex.exam, scenario?.boost?.minutes);
      if (m) note('exam-prep', `Turned on +${m} min a night for ${h.ex.exam.name}.`);
    }
    const next = h.t.next;
    if (process.env.SIM_DEBUG) log(`day ${dayNo} step ${step}: next=${next.kind} meter=${JSON.stringify(h.t.meter.map((m) => [m.wave, m.left]))} min left=${Math.round((deadline - Date.now()) / 60000)}`);
    let params = null;
    // No words at all yet (starter words are off by default): nothing to study until class adds some
    if (next.kind === 'start') break;
    if (next.kind === 'done') {
      // The Done card: optional pills and "Go over today's again"
      const pill = h.t.optional.find((o) => o.label === 'Get ahead' || o.label === 'Weekend catch-up' || / exam words? left$/.test(o.label));
      if (pill && habit('bonus')() < persona.optional.bonus) params = screen.paramsOf(pill.href);
      else if (h.t.goOverAgain && habit('practice')() < persona.optional.practice) params = screen.paramsOf(h.t.goOverAgain);
      if (!params) break;
      const r = await reviewScreen(params, decide, { ...opts, takeBonus: () => false });
      answers.push(...r.answers);
      break;
    }
    if (next.kind === 'quiz') {
      const res = results.get(next.examId);
      if (res) {
        screen.go(next); // opens /quiz-misses
        const { added: n, knownLeft } = screen.markMisses(next.examId, res.missed);
        knownLeftLog.push({ date, exam: getExam(next.examId)?.name, knownLeft });
        note('quiz-misses', `Marked ${n} missed word${n === 1 ? '' : 's'} from ${getExam(next.examId)?.name}.`);
        if (n === 0) screen.skip(next); // nothing missed: "I didn't miss any"
        continue;
      }
      // The quiz hasn't happened yet (shouldn't happen since Batch 1: Home asks only once it's over): leave the card alone
      // and start tonight's homework, then the waves
      if (!quizEarly.has(next.examId)) {
        quizEarly.add(next.examId);
        note('confusing', `Home asked me to mark missed words for ${getExam(next.examId)?.name} before I'd taken it.`);
      }
      const tab = habit('homework')() < persona.homework && !skipsSet(tonight()?.unitId) ? screen.homeworkDirect() : null;
      params = tab ?? (h.t.meter.some((m) => !m.done) ? screen.orWaves() : null);
      if (!params) break;
      const r = await reviewScreen(params, decide, opts);
      answers.push(...r.answers);
      if (r.closed || !r.answers.length) break;
      continue;
    }
    if (next.kind === 'warmup') {
      if (habit('warmup')() < persona.optional.warmup) params = screen.go(next);
      else {
        screen.skip(next);
        continue;
      }
    } else if (next.kind === 'homework') {
      const hw = tonight();
      const key = `${hw?.unitId ?? 'none'}:${todayIso()}`; // decided each day
      if (!homeworkChoice.has(key)) homeworkChoice.set(key, habit('homework')() < persona.homework);
      if (splitNight === studyDay()) {
        if (!h.t.meter.some((m) => !m.done)) break; // tonight's part is done: only the reviews are left
        params = screen.orWaves();
      } else if (skipsSet(hw?.unitId)) {
        // The variant: she leaves the hospital week's set alone, every day
        if (!diary.some((x) => x.kind === 'missed-homework' && x.note.includes('never doing'))) note('missed-homework', `Never doing ${hw.title}: I missed that week.`);
        if (h.t.meter.some((m) => !m.done)) params = screen.orWaves();
        else break;
      } else if (homeworkChoice.get(key)) params = screen.go(next, life.fiveMin);
      else if (h.t.meter.some((m) => !m.done)) params = screen.orWaves(); // skips homework: Home's "Or:" line instead
      else {
        note('missed-homework', `Skipped the homework for ${hw?.title ?? 'a set'}.`);
        break;
      }
    } else if (next.kind === 'mock') {
      // Mock test Part 3: tonight's mock test or retest. Bots take it about as often as an exam-day warm-up;
      // otherwise Not tonight (on its last night that skips it, and the retest asks the weakest words instead)
      const name = getExam(next.examId)?.name;
      const r = habit('mock')() < persona.optional.warmup ? await screen.mockTest(next, decide) : null;
      if (r) {
        answers.push(...r.answers);
        mockLog.push({ date, exam: name, ...r, answers: undefined });
        note('mock', `${r.retest ? 'Retest' : 'Mock test'} for ${name}: ${r.correct} of ${r.asked} right; expected ${pct(r.before ?? 0)} → ${pct(r.after ?? 0)}.`);
      } else {
        screen.skip(next);
        note('mock', `Not tonight: the ${next.test === 'retest' ? 'retest' : 'mock test'} for ${name}.`);
      }
      continue;
    } else if (next.kind === 'wave' || next.kind === 'catchup' || next.kind === 'early' || next.kind === 'extra') params = screen.go(next, life.fiveMin);
    else if (next.kind === 'new') params = screen.go(next);
    else throw new Error(`Home offered "${next.kind}", which the simulator can't do yet`);
    if (!params) break;
    const shortAt = Date.now();
    const r = await reviewScreen(params, decide, opts);
    answers.push(...r.answers);
    // Only 5 minutes (Batch 5): she has 5 minutes tonight, so that's the night
    if (params.short) {
      shortLog.push({ date, kind: next.kind, minutes: (Date.now() - shortAt) / 60_000, answers: r.answers.length, ended: !!r.shortEnded, hwLeft: r.hwLeft, streak: streak().todayDone });
      if (r.shortEnded || streak().todayDone) day.done = true; // the app counts a short night for the streak
      note('five-min', `Only 5 minutes: ${r.answers.length} cards of ${next.kind}${r.hwLeft ? `, ${r.hwLeft} homework words left for tomorrow` : ''}.`);
      break;
    }
    for (const m of r.moments) {
      if (m.exam) note('exam-gain', `${m.exam.exam.name} ready went ${pct(m.exam.before)} → ${pct(m.exam.after)} tonight${m.exam.earned.length ? ` (${m.exam.earned.join(', ')})` : ''}.`);
    }
    if (r.closed) {
      outOfTime = true;
      break;
    }
  }
  if (Date.now() >= deadline) outOfTime = true;
  // The look at Home after the session settles make-ups too (a spread day finished tonight counts now)
  const afterLook = screen.homeFocus();
  noteFilled(afterLook.filled);
  noteGrowth(afterLook.g);
  const after = afterLook.t;
  leftRequired = after.meter.reduce((n, m) => n + m.left, 0);
  // Did this session finish what the app asks for (the rule streak.ts describes)? Judged per session,
  // so a session that runs past midnight still counts for the night it started.
  if (sessionDone(after, started)) day.done = true;
  if (outOfTime && leftRequired > 0) note('slow', `Ran out of time with ${leftRequired} required cards left.`);
  const repeats = answers.filter((a) => a.choice === 'repeat').length;
  if (answers.length >= 20 && repeats / answers.length > 0.4) note('confusing', `${repeats} of ${answers.length} answers were Repeat. Rough day.`);
  day.answers += answers.length;
  day.minutes += (Date.now() - started) / 60_000;
  day.studied = true;
  setAppState('background'); // closing the app: sync pushes on background
}

// ---------- One row per day for the report card (days.csv) ----------
const days = [];
const byDate = new Map(); // study day (4 AM to 4 AM, phone's time zone at the time) → today's review new / review words, as countToday() counts them
let lastLogId = 0;
function keepDueBefore(t) {
  return db.getFirstSync(
    `SELECT COUNT(*) AS n FROM cards c LEFT JOIN user_words u ON u.id = c.word_id
     WHERE c.due < ? AND (u.id IS NULL OR u.track IS NULL OR u.track = 'keep')`, [t]).n;
}
function nextExam() {
  const from = dayStart(Date.now());
  return [...examIds.values()].map(getExam).filter((e) => e && e.date != null && e.date >= from).sort((a, b) => a.date - b.date)[0] ?? null;
}
function recordDay(date, life) {
  const rows = db.getAllSync('SELECT id, word_id, was_new, mode, reviewed_at FROM review_log WHERE id > ? ORDER BY id', [lastLogId]);
  if (rows.length) lastLogId = rows.at(-1).id;
  const newWords = new Set(rows.filter((r) => r.was_new).map((r) => r.word_id));
  const reviews = rows.filter((r) => !r.was_new && !newWords.has(r.word_id)).length;
  for (const r of rows.filter((x) => x.mode === 'review')) {
    const d = todayIso(studyDay(r.reviewed_at)); // after midnight = the night before, like the app's limits
    if (!byDate.has(d)) byDate.set(d, { date: d, tz: process.env.TZ, newWords: new Set(), reviewed: new Set() });
    (r.was_new ? byDate.get(d).newWords : byDate.get(d).reviewed).add(r.word_id);
  }
  const e = nextExam();
  const p = e ? projection(e) : null;
  // The forecast a week out, for each exam 7 days from now (the exams table: how much it moves by exam day)
  for (const a of cal.exams.filter((x) => x.date === cal.addDays(date, 7) && examIds.has(x.id))) {
    const ex = getExam(examIds.get(a.id));
    const pr = ex ? projection(ex) : null;
    if (pr) forecast7.set(ex.id, pr.score);
  }
  trackCramDues();
  // Progress → THIS WEEK (check 13): today's points by action should add up to the exam's Earned so far
  // at day end minus the day's start (unless words were added to the exam today)
  const wk = screen.progressScreen();
  if (wk.exam) {
    const pe = projection(wk.exam);
    const row = db.getFirstSync('SELECT start, goal FROM day_goal WHERE day = ? AND exam_id = ?', [studyDay(), wk.exam.id]);
    const words = pe?.words ?? null;
    const sameWords = examWordsSeen.has(wk.exam.id) && examWordsSeen.get(wk.exam.id) === words;
    examWordsSeen.set(wk.exam.id, words);
    // Check 15: the exam chart's rebuilt past days (replaying the answer log) against the live Earned so far
    const ids = examWords(wk.exam).filter(isKept).map((w) => w.id);
    const replay = pe ? replayEarned(ids, [Date.now()], examMoment(wk.exam), getCourseSettings(wk.exam.groupId).examChangesSchedule)[0] : null;
    weekLines.push({
      // The live number is corrected by earlier results (scoreBias); the replay is raw, so it gets the same correction
      replay: replay == null ? null : Math.max(0, Math.min(1, replay + pe.bias)),
      date, exam: wk.exam.name, examId: wk.exam.id, size: wk.size, goal: wk.goalToday, behindLine: wk.behindLine, studied: day.studied,
      actions: wk.today.actions, total: wk.today.total, net: wk.today.net,
      start: row ? row.start : null, end: pe ? pe.earned : null, sameWords, examDay: pe ? pe.days === 0 : false,
    });
  }
  // Study schedule Batch 2 (check 17): minutes per block tonight against its limit, and the longest
  // any due Tricky word has waited (its due date, in study days)
  let night = null;
  if (day.studied) {
    const w = todaysWaves(allWords());
    const spent = blockSpentSec();
    const saved = loadSavedCards();
    const today = studyDay();
    const waits = [...w.required, ...w.leftover].filter((c) => c.wave === 1)
      .map((c) => Math.round((today - studyDay(saved.get(c.word.id)?.due ?? Date.now())) / 86_400_000));
    night = {
      kind: w.limits?.kind ?? null, homeworkMin: homeworkMinutes(), nightMin: w.limits?.nightMin ?? null,
      boostMin: day.boostSeen, // the planner's extra words: their own block, on top of the limits
      limitMin: w.limits ? { ...w.limits.limitMin } : null, secPerCard: w.budget.secPerCard,
      spentMin: { exam: spent[0] / 60, tricky: spent[1] / 60, check: spent[2] / 60, fresh: spent[3] / 60, catchup: catchupSpentMin(), early: earlySpentSec() / 60 },
      closed: [...closedWaves()],
      asked: cramLog.some((c) => c.date === date) || examYesDates.has(date) || day.boostSeen > 0,
      trickyWait: waits.length ? Math.max(...waits) : 0,
      plan: (() => { const p = coursePlan(w.budget.groupId); return p ? { step: p.step, recall: p.recall, ahead: p.ahead } : null; })(), // Batch 6
      // Batch 7 (check 22): third-miss questions asked tonight and activities done
      thirdMiss: {
        // the study night = 4 AM to 4 AM (startOfToday() is midnight, which would also count last night's after-midnight question)
        asked: db.getFirstSync('SELECT COUNT(*) AS n FROM tricky_words WHERE asked_at >= ? AND asked_at < ?', [studyDayEnd() - DAY_MS, studyDayEnd()])?.n ?? 0,
        activities: db.getFirstSync('SELECT COUNT(*) AS n FROM tricky_activities WHERE day = ?', [studyDay()])?.n ?? 0,
        activitySec: db.getFirstSync('SELECT COALESCE(SUM(seconds), 0) AS s FROM tricky_activities WHERE day = ?', [studyDay()])?.s ?? 0,
      },
    };
  }
  const st = streak();
  const solid = solidCount();
  // Batch 8 (check 23): the course's state tonight and today's homework answers
  const gid = listUserGroups()[0]?.id;
  const course = gid ? {
    state: courseState(gid),
    homework: db.getFirstSync("SELECT COUNT(*) AS n FROM review_log WHERE mode = 'homework' AND reviewed_at >= ?", [studyDayStart()])?.n ?? 0,
    // answers this study night after the course-end card was answered (days.csv counts by calendar date, so a
    // session past midnight would show up the next day); marked quiz misses (mode quiz) aren't studying
    answers: db.getFirstSync("SELECT COUNT(*) AS n FROM review_log WHERE mode != 'quiz' AND reviewed_at >= ?", [Math.max(studyDayStart(), courseEndLog.find((x) => x.answer)?.at ?? 0)])?.n ?? 0,
  } : null;
  days.push({
    night,
    course,
    links: linkedHere.length ? linkStats(gid) : null, // check 24
    solid,
    date, tz: process.env.TZ, away: life.away, studied: day.studied, done: day.done,
    minutes: Math.round(day.minutes), new: newWords.size, reviews,
    dueLeft: keepDueBefore(Math.max(Date.now(), localAt(cal.addDays(date, 1), '00:00'))),
    streak: st.days, streakTodayDone: st.todayDone, appToday: todayIso(),
    nextExam: e?.name ?? null, forecast: p ? p.score : null,
    stage: getMaxStage(), remembered: rememberedCount(), safeWeek: safeCount(),
    stronger: day.studied ? strongerTonight().length : null, // What tonight did (tonight-summary.ts)
    reviewPlan: day.studied ? day.reviewPlan : null,
    hwMin: Math.round(day.hwMin * 10) / 10, // minutes in tonight's homework screen (--free-play table)
    tomorrowMin: day.studied ? tomorrowMinutes() : null,
  });
}

// Check 24 (one word in two units): tonight's waves and every exam hold each word once, a linked word is in every
// exam that covers one of its units, and no word was added a second time as a new word
function linkStats(gid) {
  const links = listWordLinks();
  const w = todaysWaves(allWords());
  const ids = [...w.required, ...w.leftover].map((c) => c.word.id);
  let dupExam = 0;
  let missingExam = 0;
  const units = gid ? listUnits(gid) : [];
  for (const e of gid ? listExams(gid) : []) {
    const inExam = examWords(e).map((x) => x.id);
    dupExam += inExam.length - new Set(inExam).size;
    const scope = new Set(examUnits(e, units).map((u) => u.id));
    const has = new Set(inExam);
    missingExam += links.filter((l) => l.groupId === e.groupId && l.unitId && scope.has(l.unitId) && !has.has(l.wordId)).length;
  }
  return {
    links: links.length,
    dupWaves: ids.length - new Set(ids).size,
    dupExam,
    missingExam,
    twice: db.getFirstSync('SELECT COUNT(*) AS n FROM (SELECT 1 FROM user_words GROUP BY group_id, word HAVING COUNT(*) > 1)')?.n ?? 0,
    cards: db.getFirstSync(`SELECT COUNT(*) AS n FROM cards WHERE word_id IN (${links.map(() => '?').join(', ') || "''"})`, links.map((l) => l.wordId))?.n ?? 0,
  };
}

// Everything the report card needs from this run (sim.mjs writes days.csv and summary.md from it)
function reportData(left, sync) {
  const away = [];
  for (const d of days) {
    if (!d.away) continue;
    const last = away.at(-1);
    if (last && last.reason === d.away && last.to === cal.addDays(d.date, -1)) last.to = d.date;
    else away.push({ reason: d.away, from: d.date, to: d.date });
  }
  const limits = [...byDate.values()].map((x) => ({
    date: x.date, tz: x.tz, new: x.newWords.size, reviews: [...x.reviewed].filter((id) => !x.newWords.has(id)).length,
    examYes: examYesDates.has(x.date), aheadYes: aheadDates.has(x.date),
    newLimit: limitsOn.get(x.date)?.newPerDay ?? getNewPerDay(), reviewLimit: limitsOn.has(x.date) ? limitsOn.get(x.date).reviewsPerDay : getReviewsPerDay(),
  }));
  // Streak days are date keys (UTC midnight of the date, streak.ts dateKey()): the same in every time zone
  const keys = db.getAllSync('SELECT day FROM streak_days ORDER BY day').map((r) => {
    const ok = r.day % 86_400_000 === 0;
    return { key: r.day, ok, date: ok ? new Date(r.day).toISOString().slice(0, 10) : null };
  });
  const sets = cal.sets.map((x) => {
    const app = [...builtSetOf].filter(([, b]) => b === x.id).map(([a]) => a);
    const q = (sql) => app.reduce((n, id) => n + db.getFirstSync(sql, [id]).n, 0);
    return {
      id: x.id, date: x.date, unit: x.unit, app,
      words: q('SELECT COUNT(*) AS n FROM user_words WHERE set_id = ?'),
      homeworkDone: q('SELECT COUNT(*) AS n FROM homework_done h JOIN user_words u ON u.id = h.word_id WHERE u.set_id = ?'),
      finishedSessions: q(`SELECT COUNT(*) AS n FROM homework_sessions WHERE unit_id = ? AND kind = 'unit' AND finished_at IS NOT NULL`),
    };
  });
  // The app's away days (events of kind away), as dates in the phone's time zone at the end
  const awayDays = [];
  for (const r of db.getAllSync("SELECT event_date AS f, end_date AS t FROM course_events WHERE kind = 'away'")) {
    for (let d = todayIso(r.f); d <= todayIso(r.t ?? r.f); d = cal.addDays(d, 1)) awayDays.push(d);
  }
  return {
    bot: BOT, seed: SEED, variant: VARIANT, scenario, start: cal.start, finalTz: process.env.TZ, days, away, awayDays, exams: examLog,
    limits: { newPerDay: getNewPerDay(), reviewsPerDay: getReviewsPerDay(), byDate: limits, changes: adjustLog, splits: splitLog },
    streakKeys: keys, timings, homeOffers, sets, freePlay: FREE_PLAY ? freeLog : null,
    batch6: {
      plans: planResults(),
      examMoves, homeworkStarts: screen.homeworkStarts, makeups: makeupLog, shorts: shortLog, mocks: mockLog, goalAsks: goalLog, planLines, courseEnds: courseEndLog, breaks: breakLog, goalFixes: goalFixLog, knownLeft: knownLeftLog, trip: tripLog.map(({ dueIds, ...x }) => ({ ...x, dueDuring: dueIds.length })), crams: cramLog.map(({ words, measured, ...c }) => c), cramFollowUp: cramFollowUp(), boostNights, weekLines,
      madeUp: db.getAllSync('SELECT day FROM streak_days WHERE made_up = 1 ORDER BY day').map((r) => new Date(r.day).toISOString().slice(0, 10)),
    },
    errors, syncQueueLeft: left, sync,
    words: {
      inApp: appWordOf.size, imported: built.import_on_day_1?.words.length ?? 0,
      // Course words taught by the run's end vs course words added to the app; the rest were refused by the Add screen
      taught: [...addedSets].reduce((n, id) => n + (cal.sets.find((s) => s.id === id)?.word_ids.length ?? 0), 0),
      courseInApp: appWordOf.size,
      refused: refusals.filter((r) => r.unit !== 'import').map((r) => ({ word: r.word, unit: r.unit, where: r.where })),
      moved: movedHere.filter((r) => r.unit !== 'import'),
      linked: linkedHere,
    },
  };
}

// Same seed → same data: a hash of everything that doesn't depend on real time
// App ids end in random letters, and sync's network timing can change which random numbers an id
// gets, so ids are compared by the order they first appear (id #1, id #2…), not by their letters.
function fingerprint(r) {
  const stable = { ...r, timings: r.timings.map((t) => ({ date: t.date, first: t.first })), errors: null };
  const ids = new Map();
  const text = JSON.stringify({ stable, diary, weeks }).replace(/"(ug|un|hs|ex|u)[a-z0-9]{10,}"/g, (m) => {
    if (!ids.has(m)) ids.set(m, `"id#${ids.size + 1}"`);
    return ids.get(m);
  });
  return createHash('sha256').update(text).digest('hex');
}

// Check 2: every backed-up row is in the test project and nothing extra is there (ids compared)
const SYNC_PAIRS = [
  ['user_groups', 'id', 'user_groups', 'id'],
  ['units', 'id', 'user_units', 'id'],
  ['homework_sets', 'id', 'user_homework_sets', 'id'],
  ['user_words', 'id', 'user_words', 'id'],
  ['word_links', 'id', 'user_word_links', 'id'],
  ['exams', 'id', 'user_exams', 'id'],
  ['course_settings', 'group_id', 'user_course_settings', 'group_id'],
  ['tricky_words', 'word_id', 'user_tricky_words', 'word_id'],
  ['cards', 'word_id', 'user_cards', 'word_id'],
  ['review_log', 'id', 'user_review_log', 'local_id'],
  ['homework_sessions', 'id', 'user_homework_sessions', 'id'],
  ['homework_done', 'word_id', 'user_homework_done', 'word_id'],
  ['app_settings', 'key', 'user_app_settings', 'key'],
];
async function remoteIds(table, col) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(col).order(col).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data.map((r) => String(r[col])));
    if (data.length < 1000) return out;
  }
}
async function syncCompare() {
  const out = [];
  for (const [local, lcol, remote, rcol] of SYNC_PAIRS) {
    const mine = new Set(db.getAllSync(`SELECT ${lcol} AS k FROM ${local}`).map((r) => String(r.k)));
    const theirs = new Set(await remoteIds(remote, rcol));
    const missing = [...mine].filter((k) => !theirs.has(k));
    const extra = [...theirs].filter((k) => !mine.has(k));
    out.push({ local, remote, localRows: mine.size, remoteRows: theirs.size, missing: missing.slice(0, 5), missingCount: missing.length, extra: extra.slice(0, 5), extraCount: extra.length });
  }
  return out;
}

// ---------- Weeks ----------
const weeks = [];
let week = null;
function startWeek(n, date) {
  week = { week: n, from: date, days: 0, studyDays: 0, answers: 0, minutes: 0, added: appWordOf.size, maxPile: 0, homeworkDone: 0, exams: [], notes: 0, diaryAt: diary.length };
}
function endWeek(lastDate) {
  const from = localAt(week.from, '00:00');
  const to = localAt(cal.addDays(lastDate, 1), '00:00');
  week.homeworkDone = db.getFirstSync(`SELECT COUNT(*) AS n FROM homework_sessions WHERE kind = 'unit' AND finished_at >= ? AND finished_at < ?`, [from, to]).n;
  week.added = appWordOf.size - week.added;
  week.exams = examLog.filter((e) => e.date >= week.from && e.date <= lastDate);
  week.notes = diary.length - week.diaryAt;
  const st = streak();
  week.streak = st.days;
  week.to = lastDate;
  weeks.push(week);
  const ex = week.exams.map((e) => `${e.exam} ${pct(e.score)}${e.forecast != null ? ` (fc ${pct(e.forecast)})` : ''}`).join(', ');
  console.log(
    `[${BOT}] wk ${String(week.week).padStart(2)} ${week.from}: studied ${week.studyDays}/${week.days} days, ${week.answers} answers, ${Math.round(week.minutes)} min, `
    + `+${week.added} words, ${week.homeworkDone} homework done, pile max ${week.maxPile}, streak ${week.streak}${ex ? `, exams: ${ex}` : ''}${week.notes ? `, ${week.notes} diary notes` : ''}`,
  );
}

async function remoteCounts() {
  const out = {};
  for (const t of [...REMOTE_TABLES].reverse()) {
    const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
    out[t] = error ? `error: ${error.message}` : count;
  }
  return out;
}
async function drainSync() {
  for (let i = 0; i < 90; i++) {
    await screen.pushQueue();
    if (screen.backupState().waiting === 0) return 0;
    await realSleep(1000);
  }
  return screen.backupState().waiting;
}

// ---------- Check mode: only the Add screen's answers (no login, no studying) ----------
async function checkAdds() {
  if (built.import_on_day_1) await importList();
  for (const set of cal.sets) {
    ensureGroup();
    if (!unitIds.has(set.unit)) unitIds.set(set.unit, screen.newUnit(groupId, set.unit));
    for (const id of set.word_ids) {
      const w = built.words.find((x) => x.id === id);
      const r = await screen.addOneWord(groupId, unitIds.get(set.unit), w);
      if (r.refused) refusals.push({ word: w.word, unit: set.unit, where: r.refused });
    }
  }
  const total = built.words.length + (built.import_on_day_1?.words.length ?? 0);
  console.log(`[${BOT}] already-have refusals: ${refusals.length} of ${total} words${refusals.length ? `: ${refusals.map((r) => `${r.word} (${r.unit} → ${r.where})`).join(', ')}` : ''}`);
  process.exit(0);
}

// ---------- --save-phone ----------
// A copy of this bot's phone at the end of a study day (after class and study, before midnight), for the app's
// Developer tools → Open bot's phone. The .json keeps the date, time zone, the clock and the bot's localStorage,
// minus its login to the test project (sb-… keys, anything with "token").
const SAVE_PHONES = (process.env.SIM_SAVE_PHONES ?? '').split(',').filter(Boolean);
function savePhone(date) {
  const dir = join(process.env.SIM_RUN_DIR, 'phones');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${BOT}-${date}.db`);
  rmSync(file, { force: true }); // VACUUM INTO won't overwrite
  db.execSync(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const store = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k == null || k.startsWith('sb-') || /token/i.test(k)) continue;
    store[k] = localStorage.getItem(k);
  }
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const wallClock = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  writeFileSync(join(dir, `${BOT}-${date}.json`), JSON.stringify({
    bot: BOT, name: BOT[0].toUpperCase() + BOT.slice(1), date, tz: process.env.TZ, savedAt: Date.now(), wallClock,
    run: basename(process.env.SIM_RUN_DIR), seed: SEED, localStorage: store,
  }, null, 2));
  log(`saved phone: phones/${BOT}-${date}.db (${wallClock} ${process.env.TZ})`);
}

// ---------- --adjust: the bot changes its settings before a session (personas.mjs ADJUST) ----------
const adjustLog = [];
const limitsOn = new Map(); // study day → the limits in force (checks 4 and 7)
function adjustSettings(date) {
  const want = process.env.SIM_ADJUST === '1' ? ADJUST[BOT] : null;
  const gone = event('gone');
  if (want && groupId) {
    const big = cal.exams.filter((e) => ['midterm', 'final'].includes(e.type) && e.date >= date).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const daysTo = big ? Math.round((Date.parse(big.date) - Date.parse(date)) / 86_400_000) : null;
    const afterBreak = !!gone && cal.weekOf(date) > Math.max(...gone.weeks);
    const change = want({
      week: cal.weekOf(date), due: keepDueBefore(Date.now()), back: afterBreak && !adjustLog.some((x) => x.back),
      bigExamIn: daysTo, newPerDay: getNewPerDay(), reviewsPerDay: getReviewsPerDay(),
    });
    const now = { vocabBudget: getCourseSettings(groupId).vocabBudget, newPerDay: getNewPerDay(), reviewsPerDay: getReviewsPerDay() };
    for (const [k, v] of Object.entries(change)) {
      if (now[k] === v) continue;
      if (k === 'vocabBudget') screen.setVocabTime(groupId, v);
      else if (k === 'newPerDay') screen.setNewWordsADay(v);
      else screen.setReviewLimit(v);
      adjustLog.push({ date, key: k, from: now[k], to: v, due: keepDueBefore(Date.now()), back: afterBreak });
      note('settings', `Changed ${k}: ${now[k] ?? 'no limit'} → ${v ?? 'no limit'}.`);
    }
  }
  limitsOn.set(date, { newPerDay: getNewPerDay(), reviewsPerDay: getReviewsPerDay() });
}

// ---------- Main ----------
async function main() {
  const cat = checkCatalog(BOT, plan);
  if (cat.missing.length) throw new Error(`Life events in the course file with no simulation: ${cat.missing.join(' | ')}`);
  if (CHECK_ONLY) return checkAdds();
  if (process.env.SIM_MODE === 'restore') {
    const r = await restoreCheck();
    writeFileSync(join(OUT_DIR, `${BOT}-restore.json`), JSON.stringify({ ...r, errors }, null, 2));
    log(`restore check: ${r.cards.matched} of ${r.cards.original} cards match${r.error ? `; ${r.error}` : ''}`);
    process.exit(0);
  }

  const userId = await signInBot();
  log(`signed in to the test project; seed ${SEED}; starts ${cal.start} (${process.env.TZ}); ${DAYS} days`);
  if (!KEEP_REMOTE) {
    for (const t of REMOTE_TABLES) {
      const { error } = await supabase.from(t).delete().eq('user_id', userId);
      if (error) throw new Error(`Couldn't clear ${t} in the test project: ${error.message}`);
    }
  }
  screen.launch();
  if (process.env.SIM_PARTS) localStorage.setItem('dev.schedParts', process.env.SIM_PARTS === 'none' ? '' : process.env.SIM_PARTS); // --parts (Batch 6)
  if (persona.newPerDay) screen.setNewWordsADay(persona.newPerDay);
  if (persona.reviewsPerDay) screen.setReviewLimit(persona.reviewsPerDay);

  for (let d = 1; d <= DAYS; d++) {
    dayNo = d;
    const date = cal.addDays(cal.start, d - 1);
    habitDay = date;
    habitStreams.clear();
    const wk = cal.weekOf(date);
    if (!week || wk !== week.week) {
      if (week) endWeek(cal.addDays(date, -1));
      startWeek(wk, date);
    }
    weekNo = wk;
    week.days++;
    Object.assign(day, { hwMin: 0, answers: 0, pile: 0, minutes: 0, studied: false, done: false, boostSeen: 0, reviewPlan: null });
    const wd = cal.weekday(date);
    const life = lifeToday(date, wk, wd);
    const flight = event('flight');
    if (flight && life.away === 'flying to Busan' && process.env.TZ !== flight.to) {
      setTimeZone(flight.to);
      note('travel', `Flew to Busan. Phone is on Korea time now (${flight.to}).`);
    }
    // When things happen today: tests in class, then (or before) the study session
    const testAt = localAt(date, cal.classTime);
    const studyAt = localAt(date, persona.time);
    let study = !life.away && (life.cram != null || habit('study')() < (['Sat', 'Sun'].includes(wd) ? persona.studyChance.weekend : persona.studyChance.weekday));
    if (d === 1) study = true;
    const sc = scenarioDay(wk, wd);
    if (sc === 'skip' && !life.away) { study = false; note('scenario', `Skipped ${wd} on purpose (not away): Batch 6 make-up scenario.`); }
    if (sc === 'study' && !life.away) study = true;
    const planned = planExamOn(date);
    if (planned && !life.away) study = date !== cal.addDays(planned.date, -(PLAN.skip[planned.type] ?? 99));
    pretendShortFor(date);
    moveExamFor(date);
    const beforeJoin = !!joinDate && date < joinDate;
    if (beforeJoin) study = false;
    if (joinDate && date === joinDate) {
      study = true;
      note('scenario', 'Joined the class in week 4: adding weeks 1–3 tonight.');
    }
    const minutes = life.cram ?? life.minutes ?? (planned ? 120 : null) ?? // a plan's nights are done to the end
      Math.round(habit('minutes').between(...persona.minutes) * life.effort);
    if (life.away && !diary.some((x) => x.kind === 'away' && x.note.includes(life.away) && x.week === wk)) note('away', `No study: ${life.away}.`);
    // Rosa puts her hospital stay in the app as away days (Sick) on its first morning; Tom just disappears
    const hospital = event('hospital');
    if (hospital && date === cal.dateOf(hospital.week, hospital.fromDay)) {
      const last = cal.addDays(date, hospital.days - 1);
      screen.addAwayEvent(ensureGroup(), { name: 'Sick', from: localAt(date, '00:00'), to: localAt(last, '00:00') });
      note('away', `Added away days in the app: Sick, ${date} to ${last}.`);
    }

    // Rosa's school break (Batch 8 variant): put in the app on its first morning
    if (BREAK && date === cal.dateOf(BREAK.week, BREAK.from)) {
      const last = cal.addDays(date, BREAK.days - 1);
      screen.addBreakEvent(ensureGroup(), { name: 'School break', from: localAt(date, '00:00'), to: localAt(last, '00:00') });
      breakLog.push({ from: date, to: last });
      note('break', `Added a school break in the app: ${date} to ${last}.`);
    }

    // Rosa's trip (Batch 5 variant): put in the app on the Monday before, so the nights before it get Early words
    if (TRIP && date === cal.dateOf(TRIP.week, TRIP.addOn)) {
      const from = cal.dateOf(TRIP.week, TRIP.from);
      const last = cal.addDays(from, TRIP.days - 1);
      screen.addAwayEvent(ensureGroup(), { name: 'Trip', from: localAt(from, '00:00'), to: localAt(last, '00:00') });
      const end = localAt(cal.addDays(last, 2), '00:00');
      const due = db.getAllSync(`SELECT c.word_id AS id FROM cards c LEFT JOIN user_words u ON u.id = c.word_id
        WHERE c.due >= ? AND c.due < ? AND (u.id IS NULL OR u.track IS NULL OR u.track = 'keep')`, [localAt(from, '00:00'), end]).map((r) => r.id);
      tripLog.push({ added: date, from, to: last, dueIds: due, early: [], backPile: null });
      note('away', `Added a trip in the app: ${from} to ${last} (${due.length} words come due then).`);
    }

    const steps = [{ at: testAt, what: 'test' }, { at: studyAt, what: 'study' }];
    if (FREE_PLAY && ['Sat', 'Sun'].includes(wd) && !life.away && !beforeJoin) steps.push({ at: localAt(date, '15:00'), what: 'free' });
    steps.sort((a, b) => a.at - b.at);
    for (const step of steps) {
      if (step.at > Date.now()) await advanceTo(step.at);
      if (step.what === 'test') { if (!beforeJoin) sitExams(date); }
      else if (step.what === 'free') await freePlayTime(date);
      else if (study) {
        if (d === 1 && built.import_on_day_1) await importList();
        await addDueWords(date);
        addDueExams(date);
        adjustSettings(date);
        if (NO_MOCK) for (const g of listUserGroups()) if (getCourseSettings(g.id).mockBig) screen.setMockTests(g.id, false);
        await session(Math.max(5, minutes), date, life);
      }
    }
    // A homework set waiting on a day off
    if (!day.studied) {
      const hw = tonight();
      if (hw && !diary.some((x) => x.kind === 'missed-homework' && x.note.includes(hw.title))) note('missed-homework', `Didn't get to ${hw.title}.`);
    }
    if (day.studied) week.studyDays++;
    week.answers += day.answers;
    week.minutes += day.minutes;
    week.maxPile = Math.max(week.maxPile, day.pile);
    recordDay(date, life);
    // The trip (Batch 5 variant): Early words each night before it, and the pile on the first night back
    const trip = tripLog[0];
    if (trip && date >= trip.added && date < trip.from) {
      const rows = db.getAllSync(`SELECT word_id FROM review_log WHERE mode = 'early' AND reviewed_at >= ?`, [studyDayStart()]);
      const night = days.at(-1)?.night;
      trip.early.push({ date, studied: day.studied, words: new Set(rows.map((r) => r.word_id)).size, spentMin: night?.spentMin.early ?? 0, limitMin: night?.limitMin?.early ?? 0 });
    }
    if (trip && date > trip.to && day.studied && trip.backPile === null) {
      trip.backPile = day.pile;
      trip.backDate = date;
      const ids = trip.dueIds;
      const early = ids.length ? db.getAllSync(`SELECT DISTINCT word_id FROM review_log WHERE word_id IN (${ids.map(() => '?').join(',')}) AND reviewed_at >= ? AND reviewed_at < ?`,
        [...ids, localAt(trip.added, '00:00'), localAt(trip.from, '04:00')]).length : 0;
      trip.reviewedEarly = early;
    }
    if (SAVE_PHONES.includes(date)) savePhone(date);
    // To the end of the day
    await advanceTo(localAt(cal.addDays(date, 1), '00:00') + (persona.time >= '23:00' ? 60 * 60_000 : 0));
  }
  endWeek(cal.addDays(cal.start, DAYS - 1));
  const unsaved = SAVE_PHONES.filter((d) => !existsSync(join(process.env.SIM_RUN_DIR, 'phones', `${BOT}-${d}.db`)));
  if (unsaved.length) throw new Error(`--save-phone: no phone saved for ${unsaved.join(', ')}`);

  settleAtEnd();
  const left = await drainSync();
  const counts = await remoteCounts();
  const sync = await syncCompare();
  const report = reportData(left, sync);
  report.fingerprint = fingerprint(report);
  writeFileSync(join(OUT_DIR, `${BOT}-report.json`), JSON.stringify(report, null, 2));
  const summary = {
    bot: BOT, seed: SEED, days: DAYS, start: cal.start,
    answers: weeks.reduce((n, w) => n + w.answers, 0),
    wordsInApp: appWordOf.size, refusals, exams: examLog, syncQueueLeft: left, remote: counts,
  };
  writeFileSync(join(OUT_DIR, `${BOT}-diary.json`), JSON.stringify({ bot: BOT, seed: SEED, entries: diary }, null, 2));
  writeFileSync(join(OUT_DIR, `${BOT}-weeks.json`), JSON.stringify(weeks, null, 2));
  writeFileSync(join(OUT_DIR, `${BOT}-summary.json`), JSON.stringify(summary, null, 2));
  log(`done: ${summary.answers} answers, ${appWordOf.size} words in the app, ${refusals.length} already-have, ${examLog.length} exams sat, ${diary.length} diary notes, sync queue left ${left}`);
  log(`test project rows: ${Object.entries(counts).filter(([, n]) => n).map(([t, n]) => `${t.replace(/^user_/, '')} ${n}`).join(', ')}`);
  process.exit(left === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`\n[${BOT}] FAILED on day ${dayNo}: ${e instanceof Error ? e.stack : e}`);
  process.exit(1);
});
