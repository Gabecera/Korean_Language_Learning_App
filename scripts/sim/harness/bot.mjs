// One bot's run, in its own process (started by scripts/sim/sim.mjs, bundled by harness/build.mjs).
// guards.mjs is imported first: localStorage, the fetch guard, the seeded Math.random and the fake
// clock exist before app code loads.
import { advanceTo, realSleep, setTimeZone } from './guards.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setAppState } from './shims/react-native.mjs';
import { supabase, signInBot } from './fakes/supabase.mjs';
import { hash, makeRng } from './rng.mjs';
import { PERSONAS, EVENTS, checkCatalog } from './personas.mjs';
import { makeMemory } from './memory.mjs';
import { makeCalendar, localAt, todayIso } from './calendar.mjs';
import * as screen from './screens.mjs';
import { db } from '../../../src/lib/db';
import { tonight } from '../../../src/lib/homework';
import { getExam } from '../../../src/lib/exams';
import { projection } from '../../../src/lib/exam-projection';
import { streak } from '../../../src/lib/streak';

const BOT = process.env.SIM_BOT;
const DAYS = Number(process.env.SIM_DAYS || 1);
const SEED = Number(process.env.SIM_SEED || 1);
const RUN_DIR = process.env.SIM_RUN_DIR;
const CHECK_ONLY = process.env.SIM_MODE === 'check-adds';
const KEEP_REMOTE = process.env.SIM_KEEP_REMOTE === '1';
const built = JSON.parse(readFileSync(process.env.SIM_COURSE, 'utf8'));
const plan = JSON.parse(readFileSync(process.env.SIM_PLAN, 'utf8'));
const persona = PERSONAS[BOT];
const events = EVENTS[BOT] ?? [];
if (!persona) throw new Error(`No persona for ${BOT} in harness/personas.mjs`);
const rng = makeRng(hash(`${SEED}:${BOT}:habits`));
const memory = makeMemory(persona, makeRng(hash(`${SEED}:${BOT}:memory`)));
const cal = makeCalendar(built, process.env.SIM_START_DATE);

const log = (s) => console.log(`[${BOT}] ${s}`);
const pct = (x) => `${Math.round(x * 100)}%`;
const event = (id) => events.find((e) => e.id === id);

// The backup tables sync.ts writes (children before parents, for deleting)
const REMOTE_TABLES = [
  'user_review_log', 'user_cards', 'user_homework_done', 'user_homework_sessions', 'user_app_settings',
  'user_tricky_words', 'user_mastery_checks', 'user_mastery_clips', 'user_writing', 'user_course_events',
  'user_exams', 'user_course_settings', 'word_edits', 'user_words', 'user_homework_sets', 'user_units', 'user_groups',
];

// ---------- Diary ----------
const diary = [];
let dayNo = 0;
let weekNo = 0;
function note(kind, text, report = false) {
  diary.push({ day: dayNo, week: weekNo, date: todayIso(), kind, note: text, ...(report ? { reported: true } : {}) });
  if (report) screen.fileReport(`[bot ${BOT}, day ${dayNo}] ${text}`); // the app's own problem report
}

// ---------- Course calendar: words, units, sets, exams ----------
let groupId = null;
const unitIds = new Map(); // unit key → app unit id
const appWordOf = new Map(); // built word id → app word id
const addedSets = new Set();
const refusals = [];
const examIds = new Map(); // built exam id → app exam id
const results = new Map(); // app exam id → { score, missed (app ids) }
const examLog = [];

function ensureGroup() {
  if (!groupId) groupId = screen.newGroup(built.course?.program ?? BOT, built.level_band ?? '초급');
  return groupId;
}

// Words taught up to today that aren't in the app yet go in now, in the week the course teaches them
async function addDueWords(date) {
  const byId = new Map(built.words.map((w) => [w.id, w]));
  for (const set of cal.sets) {
    if (set.date > date || addedSets.has(set.id)) continue;
    addedSets.add(set.id);
    ensureGroup();
    if (!unitIds.has(set.unit)) unitIds.set(set.unit, screen.newUnit(groupId, set.unit));
    const taught = localAt(set.date, cal.classTime);
    for (const id of set.word_ids) {
      const w = byId.get(id);
      const r = await screen.addOneWord(groupId, unitIds.get(set.unit), w);
      if (r.refused) {
        refusals.push({ word: w.word, unit: set.unit, where: r.refused, day: dayNo });
        note('already-have', `The Add screen said ${w.word} (${set.unit}) is already in ${r.refused}.`);
        continue;
      }
      if (r.skipped) continue;
      appWordOf.set(id, r.word.id);
      memory.introduce(r.word.id, Math.min(taught, Date.now()));
    }
  }
}

// Quizzes and exams go into the app once all their units exist, before the exam day
function addDueExams(date) {
  for (const a of cal.exams) {
    if (examIds.has(a.id) || a.date < date) continue;
    if (!a.covers.every((k) => unitIds.has(k))) continue;
    const input = { name: a.name, date: localAt(a.date, '00:00'), unitIds: a.covers.map((k) => unitIds.get(k)) };
    const id = a.type === 'quiz' ? screen.addQuiz(groupId, input) : screen.addBigExam(groupId, a.type, input);
    if (id) examIds.set(a.id, id);
  }
}

// Danny: the 1,800-word list, pasted on day 1 into its own group
async function importList() {
  const imp = built.import_on_day_1;
  const g = screen.newGroup('KIIP word list', imp.level_band?.split(/[–-]/)[0] ?? '중급');
  const { words, refused } = await screen.pasteList(g, null, imp.words);
  for (const w of words) memory.introduce(w.id); // heritage speaker: he knows them by ear
  for (const r of refused) {
    refusals.push({ word: r.word, unit: 'import', where: r.where, day: dayNo });
    note('already-have', `Paste a list skipped ${r.word}: already in ${r.where}.`);
  }
  note('import', `Pasted ${imp.words.length} words; ${words.length} added, ${refused.length} already there.`);
}

// ---------- Exams in class: the score is the bot's hidden recall on the exam's words ----------
function sitExams(date) {
  for (const a of cal.exams.filter((x) => x.date === date)) {
    const appId = examIds.get(a.id);
    const ids = a.word_ids.map((id) => appWordOf.get(id)).filter(Boolean);
    const notInApp = a.word_ids.length - ids.length;
    const t = memory.test(ids);
    const score = a.word_ids.length ? (ids.length - t.missed.length) / a.word_ids.length : 0;
    const e = appId ? getExam(appId) : null;
    const p = e ? projection(e, undefined, true) : null;
    const forecast = p && p.total ? p.forecast / p.total : null;
    const ready = p && p.total ? p.ready / p.total : null;
    if (appId) results.set(appId, { missed: t.missed });
    const row = { day: dayNo, date, exam: a.name, type: a.type, words: a.word_ids.length, notInApp, score, expected: t.expected, forecast, ready, appExam: appId ?? null };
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
function lifeToday(date, week, wd) {
  const out = { away: null, effort: 1, minutes: null, cram: null };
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
    }
  }
  return out;
}

// ---------- One study session: Home → main button → review, until done or time's up ----------
const homeworkChoice = new Map(); // set id + day → does the bot do it today
const quizEarly = new Set();
let lastStreak = { days: 0, restUsed: false };
const boosted = new Set();
const day = { answers: 0, pile: 0, minutes: 0, studied: false };

async function session(minutes) {
  setAppState('active');
  const started = Date.now();
  const deadline = started + minutes * 60_000;
  const secPerCard = rng.between(...persona.secPerCard);
  const opts = { deadline, secPerCard, takeBonus: () => rng() < persona.optional.bonus };
  let firstLook = true;
  let leftRequired = 0;
  let outOfTime = false;
  let answers = [];
  for (let step = 0; step < 40 && Date.now() < deadline; step++) {
    const h = screen.homeFocus();
    if (h.needsCompanion) {
      screen.chooseCompanion(persona.companion);
      continue;
    }
    if (h.g.stageUp) note('growth', `My ${h.g.companion} grew: stage ${h.g.stage} (${h.g.name[1]}).`);
    if (h.trophy) note('trophy', `A ${h.trophy.tier} trophy for ${h.trophy.exam.name}.`);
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
    if (persona.examPrep && h.ex?.short && h.ex.boost && !h.ex.boost.on && !boosted.has(h.ex.exam.id)) {
      boosted.add(h.ex.exam.id);
      const m = screen.boostIfOffered(h.ex.exam);
      if (m) note('exam-prep', `Turned on +${m} min a night for ${h.ex.exam.name}.`);
    }
    const next = h.t.next;
    if (process.env.SIM_DEBUG) log(`day ${dayNo} step ${step}: next=${next.kind} meter=${JSON.stringify(h.t.meter.map((m) => [m.wave, m.left]))} min left=${Math.round((deadline - Date.now()) / 60000)}`);
    let params = null;
    if (next.kind === 'done') {
      // The Done card: optional pills and "Go over today's again"
      const pill = h.t.optional.find((o) => o.label === 'Easy words' || o.label === 'Weekend catch-up');
      if (pill && rng() < persona.optional.bonus) params = screen.paramsOf(pill.href);
      else if (h.t.goOverAgain && rng() < persona.optional.practice) params = screen.paramsOf(h.t.goOverAgain);
      if (!params) break;
      const r = await screen.review(params, decide, { ...opts, takeBonus: () => false });
      answers.push(...r.answers);
      break;
    }
    if (next.kind === 'quiz') {
      const res = results.get(next.examId);
      if (res) {
        screen.go(next); // opens /quiz-misses
        const n = screen.markMisses(next.examId, res.missed);
        note('quiz-misses', `Marked ${n} missed word${n === 1 ? '' : 's'} from ${getExam(next.examId)?.name}.`);
        if (n === 0) screen.skip(next); // nothing missed: "I didn't miss any"
        continue;
      }
      // The quiz hasn't happened yet (Home asks from the morning of quiz day): leave the card alone
      // and use the Homework tab, then the Review tab
      if (!quizEarly.has(next.examId)) {
        quizEarly.add(next.examId);
        note('confusing', `Home asked me to mark missed words for ${getExam(next.examId)?.name} before I'd taken it.`);
      }
      params = (rng() < persona.homework ? screen.homeworkTab() : null) ?? (h.t.meter.some((m) => !m.done) ? screen.reviewTab() : null);
      if (!params) break;
      const r = await screen.review(params, decide, opts);
      answers.push(...r.answers);
      if (r.closed || !r.answers.length) break;
      continue;
    }
    if (next.kind === 'warmup') {
      if (rng() < persona.optional.warmup) params = screen.go(next);
      else {
        screen.skip(next);
        continue;
      }
    } else if (next.kind === 'homework') {
      const hw = tonight();
      const key = `${hw?.unitId ?? 'none'}:${todayIso()}`; // decided each day
      if (!homeworkChoice.has(key)) homeworkChoice.set(key, rng() < persona.homework);
      if (homeworkChoice.get(key)) params = screen.go(next);
      else if (h.t.meter.some((m) => !m.done)) params = screen.reviewTab(); // skips homework: Review tab instead
      else {
        note('missed-homework', `Skipped the homework for ${hw?.title ?? 'a set'}.`);
        break;
      }
    } else if (next.kind === 'wave' || next.kind === 'new') params = screen.go(next);
    else throw new Error(`Home offered "${next.kind}", which the simulator can't do yet`);
    if (!params) break;
    const r = await screen.review(params, decide, opts);
    answers.push(...r.answers);
    for (const m of r.moments) {
      if (m.stageUp) note('growth', `Stage ${m.stage} after a wave.`);
      if (m.exam) note('exam-gain', `${m.exam.exam.name} ready went ${pct(m.exam.before)} → ${pct(m.exam.after)} tonight${m.exam.earned.length ? ` (${m.exam.earned.join(', ')})` : ''}.`);
    }
    if (r.closed) {
      outOfTime = true;
      break;
    }
  }
  if (Date.now() >= deadline) outOfTime = true;
  const after = screen.homeFocus().t;
  leftRequired = after.meter.reduce((n, m) => n + m.left, 0);
  if (outOfTime && leftRequired > 0) note('slow', `Ran out of time with ${leftRequired} required cards left.`);
  const repeats = answers.filter((a) => a.choice === 'repeat').length;
  if (answers.length >= 20 && repeats / answers.length > 0.4) note('confusing', `${repeats} of ${answers.length} answers were Repeat. Rough day.`);
  day.answers += answers.length;
  day.minutes += (Date.now() - started) / 60_000;
  day.studied = true;
  setAppState('background'); // closing the app: sync pushes on background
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

// ---------- Main ----------
async function main() {
  const cat = checkCatalog(BOT, plan);
  if (cat.missing.length) throw new Error(`Life events in the course file with no simulation: ${cat.missing.join(' | ')}`);
  if (CHECK_ONLY) return checkAdds();

  const userId = await signInBot();
  log(`signed in to the test project; seed ${SEED}; starts ${cal.start} (${process.env.TZ}); ${DAYS} days`);
  if (!KEEP_REMOTE) {
    for (const t of REMOTE_TABLES) {
      const { error } = await supabase.from(t).delete().eq('user_id', userId);
      if (error) throw new Error(`Couldn't clear ${t} in the test project: ${error.message}`);
    }
  }
  screen.launch();
  if (persona.newPerDay) screen.setNewWordsADay(persona.newPerDay);

  for (let d = 1; d <= DAYS; d++) {
    dayNo = d;
    const date = cal.addDays(cal.start, d - 1);
    const wk = cal.weekOf(date);
    if (!week || wk !== week.week) {
      if (week) endWeek(cal.addDays(date, -1));
      startWeek(wk, date);
    }
    weekNo = wk;
    week.days++;
    Object.assign(day, { answers: 0, pile: 0, minutes: 0, studied: false });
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
    let study = !life.away && (life.cram != null || rng() < (['Sat', 'Sun'].includes(wd) ? persona.studyChance.weekend : persona.studyChance.weekday));
    if (d === 1) study = true;
    const minutes = life.cram ?? life.minutes ?? Math.round(rng.between(...persona.minutes) * life.effort);
    if (life.away && !diary.some((x) => x.kind === 'away' && x.note.includes(life.away) && x.week === wk)) note('away', `No study: ${life.away}.`);

    const steps = [{ at: testAt, what: 'test' }, { at: studyAt, what: 'study' }].sort((a, b) => a.at - b.at);
    for (const step of steps) {
      if (step.at > Date.now()) await advanceTo(step.at);
      if (step.what === 'test') sitExams(date);
      else if (study) {
        if (d === 1 && built.import_on_day_1) await importList();
        await addDueWords(date);
        addDueExams(date);
        await session(Math.max(5, minutes));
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
    // To the end of the day
    await advanceTo(localAt(cal.addDays(date, 1), '00:00') + (persona.time >= '23:00' ? 60 * 60_000 : 0));
  }
  endWeek(cal.addDays(cal.start, DAYS - 1));

  const left = await drainSync();
  const counts = await remoteCounts();
  const summary = {
    bot: BOT, seed: SEED, days: DAYS, start: cal.start,
    answers: weeks.reduce((n, w) => n + w.answers, 0),
    wordsInApp: appWordOf.size, refusals, exams: examLog, syncQueueLeft: left, remote: counts,
  };
  writeFileSync(join(RUN_DIR, `${BOT}-diary.json`), JSON.stringify({ bot: BOT, seed: SEED, entries: diary }, null, 2));
  writeFileSync(join(RUN_DIR, `${BOT}-weeks.json`), JSON.stringify(weeks, null, 2));
  writeFileSync(join(RUN_DIR, `${BOT}-summary.json`), JSON.stringify(summary, null, 2));
  log(`done: ${summary.answers} answers, ${appWordOf.size} words in the app, ${refusals.length} already-have, ${examLog.length} exams sat, ${diary.length} diary notes, sync queue left ${left}`);
  log(`test project rows: ${Object.entries(counts).filter(([, n]) => n).map(([t, n]) => `${t.replace(/^user_/, '')} ${n}`).join(', ')}`);
  process.exit(left === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(`\n[${BOT}] FAILED on day ${dayNo}: ${e instanceof Error ? e.stack : e}`);
  process.exit(1);
});
