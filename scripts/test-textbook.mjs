// Tests a textbook course (src/lib/textbook.ts) with the app's real code on a throwaway database. No network.
//
//   node scripts/test-textbook.mjs                     the rules, with an invented mini course
//   node scripts/test-textbook.mjs --db private/x.db   the real course on a copy of a phone's database
//                                                      (Developer tools → Share a copy of my database)
//   … --db private/x.db --pause                        pausing a course on that copy
//   … --db private/x.db --again [days]                 30 days paused, then Study again
// The copy is copied again first, so the file itself never changes. Prints counts and dates, never the words.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { makeSimPlugin } from './sim/harness/build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LIB = join(ROOT, 'src', 'lib');
const at = process.argv.indexOf('--db');
const COPY = at > 0 ? resolve(process.argv[at + 1] ?? '') : null;
if (COPY && !existsSync(COPY)) { console.error(`${process.argv[at + 1]} not found.`); process.exit(1); }

process.env.TZ ??= 'America/New_York';
// Inside the repo (runs/ is gitignored), so the bundle finds better-sqlite3 in node_modules
mkdirSync(join(ROOT, 'scripts', 'sim', 'runs'), { recursive: true });
const tmp = mkdtempSync(join(ROOT, 'scripts', 'sim', 'runs', '.textbook-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

class MemoryStorage {
  #m = new Map();
  get length() { return this.#m.size; }
  key(i) { return [...this.#m.keys()][i] ?? null; }
  getItem(k) { return this.#m.get(String(k)) ?? null; }
  setItem(k, v) { this.#m.set(String(k), String(v)); }
  removeItem(k) { this.#m.delete(String(k)); }
  clear() { this.#m.clear(); }
}
globalThis.fetch = () => { throw new Error('this test must not use the network'); };
for (const k of Object.keys(process.env)) if (k.startsWith('EXPO_PUBLIC_')) delete process.env[k]; // no Supabase client

// The clock the app sees; it ticks 1 ms a read, like time passing
const RealDate = Date;
let clock = RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(clock); }
  static now() { return clock++; }
};
const goTo = (day, time = '19:00') => { clock = new RealDate(`${day}T${time}:00`).getTime(); };

const ENTRY = ['db', 'user-words', 'groups', 'homework', 'scheduler', 'exams', 'events', 'textbook', 'today', 'catchup', 'restore', 'reminder-plan', 'course-pause', 'course-state', 'course-settings', 'waves', 'nothing-due',
  'makeup', 'mastery', 'goal-review', 'cram', 'exam-status', 'exam-projection', 'extra-plan', 'exam-boost', 'prep', 'early', 'budget', 'daily-goal', 'night', 'tonight-summary', 'tricky', 'progress', 'stats', 'new-course', 'free-play', 'listen', 'day']
  .map((f) => `export * as ${f.replace(/-(\w)/g, (_, c) => c.toUpperCase())} from '${LIB}/${f}';`).join('\n');
let bundled = null;
let copies = 0;
async function openApp(file) {
  globalThis.localStorage = new MemoryStorage();
  process.env.SIM_DB_DIR = mkdtempSync(join(tmp, 'db-'));
  if (file) copyFileSync(file, join(process.env.SIM_DB_DIR, 'flashcards.db'));
  bundled ??= build({
    stdin: { contents: ENTRY, resolveDir: ROOT, loader: 'ts' }, outfile: join(tmp, 'app.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22',
    external: ['better-sqlite3'], define: { __DEV__: 'false', 'process.env.EXPO_OS': '"ios"' }, logLevel: 'error', plugins: [makeSimPlugin({ fakes: false })],
    banner: { js: "import { createRequire as __c } from 'node:module'; const require = __c(import.meta.url);" },
  });
  await bundled;
  const name = join(tmp, `app-${++copies}.mjs`);
  copyFileSync(join(tmp, 'app.mjs'), name);
  const warn = console.warn;
  console.warn = () => {}; // "Supabase keys missing": on purpose
  const app = await import(pathToFileURL(name).href);
  console.warn = (...a) => { throw new Error(a.join(' ')); }; // a plan step that failed
  // The phone can't open a transaction inside another one; this database can, so check it here
  const { db } = app.db;
  const run = db.withTransactionSync.bind(db);
  let inside = false;
  db.withTransactionSync = (fn) => {
    if (inside) throw new Error('a transaction inside a transaction: the phone refuses this');
    inside = true;
    try { run(fn); } finally { inside = false; }
  };
  console.warn.restore = warn;
  return app;
}

// ---------- Doing things like the app does ----------

const all = (app, sql, p = []) => app.db.db.getAllSync(sql, p);
const one = (app, sql, p = []) => Object.values(app.db.db.getFirstSync(sql, p) ?? { v: null })[0];
const home = (app, day, time) => { goTo(day, time); return app.today.today(); };
// Learns a whole set: its homework session to the end
function doHomework(app, groupId, setId, words = app.homework.unitWords(groupId, setId)) {
  const id = app.homework.startSession(groupId, setId, words.map((w) => w.id));
  const cards = app.db.loadSavedCards();
  for (const w of words) {
    const isNew = !cards.has(w.id);
    let card = isNew ? app.scheduler.createEmptyCard?.() ?? null : null;
    if (card) for (let i = 0; i < 2; i++) { card = app.scheduler.applyRating(w.id, card, i === 0, 'okay', null, null, 'homework'); clock += 20_000; }
    else if (isNew) { app.db.saveCard(w.id, JSON.stringify(emptyCard()), clock + 86_400_000); app.db.logReview(w.id, 3, true, null, null, 'homework'); clock += 20_000; }
    app.homework.markHomeworkDone(w.id);
  }
  app.homework.saveSession(id, { words: words.map((w) => w.id), queue: [], streak: {}, seen: [], done: words.map((w) => w.id), misses: {}, activeMs: 60_000 });
}
const emptyCard = () => ({ due: new RealDate(clock + 86_400_000).toISOString(), stability: 3, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 2, lapses: 0, state: 2, last_review: new RealDate(clock).toISOString() });
const days = (app, g) => all(app, 'SELECT day, kind, set_id, on_date, finished_on, planned FROM textbook_days WHERE group_id = ? ORDER BY day', [g]);
const added = (app, g) => days(app, g).filter((d) => d.set_id);
const examDates = (app, g) => Object.fromEntries(app.exams.listExams(g).map((e) => [e.kind, app.textbook.dateKey(e.date)]));
const tables = ['user_groups', 'units', 'homework_sets', 'user_words', 'word_links', 'word_overrides', 'exams', 'course_events', 'course_settings', 'cards', 'review_log',
  'homework_done', 'homework_sessions', 'tricky_words', 'textbook_plans', 'textbook_days'];
const snapshot = (app) => Object.fromEntries(tables.map((t) => [t, JSON.stringify(all(app, `SELECT * FROM ${t}`).map((r) => JSON.stringify(r)).sort())]));
const changedTables = (a, b) => tables.filter((t) => a[t] !== b[t]);

// ---------- The rules, with an invented course ----------

// 2 units in 2 books; days 1–3 sets, 4 review, 5 midterm, 6–7 sets, 8 final
const W = (word, meaning) => ({ word, meaning, example: `${word} 있어요.`, exampleEn: `There is ${meaning}.`, haeyo: '' });
const MINI = {
  id: 'mini', name: 'Mini', level: '중급', defaultStart: '2026-12-21', daysOff: ['2026-12-24', '2026-12-25'], classWeekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  units: [{ name: 'One', book: 'A' }, { name: 'Two', book: 'B' }],
  exams: [{ kind: 'midterm', name: 'Midterm', day: 5, books: ['A'] }, { kind: 'final', name: 'Final', day: 8, books: ['A', 'B'] }],
  days: [
    { day: 1, kind: 'homework', unit: 'One', set: 1, words: [W('바나나', 'banana'), W('배', 'boat, ship')] },
    { day: 2, kind: 'homework', unit: 'One', set: 2, words: [W('포도', 'grape'), W('딸기', 'a strawberry')] },
    { day: 3, kind: 'homework', unit: 'One', set: 3, words: [W('수박', 'watermelon'), W('귤', 'tangerine')] },
    { day: 4, kind: 'review' }, { day: 5, kind: 'midterm' },
    { day: 6, kind: 'homework', unit: 'Two', set: 1, words: [W('참외', 'melon')] },
    { day: 7, kind: 'homework', unit: 'Two', set: 2, words: [W('자두', 'plum')] },
    { day: 8, kind: 'final' },
  ],
};

async function rules() {
  const tests = [];
  const test = (name, fn) => tests.push([name, fn]);
  const fresh = async (day = '2026-12-20') => { goTo(day, '12:00'); return openApp(null); };
  const finish = (app, g) => doHomework(app, g, added(app, g).at(-1).set_id);
  // Free play's next card inside a listen block (Study ahead comes first there)
  const listenNext = (app) => app.freePlay.nextItem({ ...app.freePlay.loadRound(), block: { kind: 'listen', left: 99 } }).item;

  test('starts with units, books and exam dates; no words before day 1; twice = one course', async () => {
    const app = await fresh();
    const a = app.textbook.startTextbook(MINI, '2026-12-21');
    const b = app.textbook.startTextbook(MINI, '2026-12-28');
    assert.equal(a.groupId, b.groupId);
    assert.equal(b.already, true);
    assert.equal(one(app, 'SELECT COUNT(*) FROM user_groups'), 1);
    assert.deepEqual(app.userWords.listUnits(a.groupId).map((u) => `${u.name} ${u.book}`), ['One A', 'Two B']);
    // Mon, Tue, Wed, (24–25 off, weekend) Mon review, Tue midterm, Wed, Thu, Fri final
    assert.deepEqual(examDates(app, a.groupId), { midterm: '2026-12-29', final: '2027-01-01' });
    home(app, '2026-12-20');
    assert.equal(one(app, 'SELECT COUNT(*) FROM user_words'), 0);
  });

  test('one set a class day, weekends and days off skipped, exams where they were', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    const got = {};
    for (const d of ['21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31']) {
      const n = added(app, g).length;
      home(app, `2026-12-${d}`); home(app, `2026-12-${d}`, '19:30');
      if (added(app, g).length > n) { got[d] = added(app, g).length - n; assert.equal(app.homework.tonight()?.unitId, added(app, g).at(-1).set_id); finish(app, g); home(app, `2026-12-${d}`, '22:00'); }
    }
    assert.deepEqual(got, { 21: 1, 22: 1, 23: 1, 30: 1, 31: 1 });
    assert.deepEqual(examDates(app, g), { midterm: '2026-12-29', final: '2027-01-01' });
    assert.equal(app.homework.lateHomework().length, 0);
    assert.equal(one(app, 'SELECT COUNT(*) FROM user_words'), 8);
  });

  test('a skipped night: the next set waits, exams move one class day, never two sets in a night', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); // skipped
    assert.deepEqual(examDates(app, g), { midterm: '2026-12-29', final: '2027-01-01' }); // tonight isn't over yet
    home(app, '2026-12-22');
    assert.equal(added(app, g).length, 1);
    assert.equal(app.textbook.textbookStatus(g).waiting, true);
    assert.deepEqual(examDates(app, g), { midterm: '2026-12-30', final: '2027-01-04' });
    finish(app, g); home(app, '2026-12-22', '23:00');
    assert.equal(added(app, g).length, 1, 'no second set the same night');
    home(app, '2026-12-23', '01:30');
    assert.equal(added(app, g).length, 1, 'still Tuesday night at 1:30 AM');
    home(app, '2026-12-23');
    assert.equal(added(app, g).length, 2);
    assert.deepEqual(examDates(app, g), { midterm: '2026-12-30', final: '2027-01-04' });
    assert.equal(app.homework.lateHomework().length, 0);
  });

  test('not opening the app for days adds one set, not several', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); finish(app, g);
    home(app, '2026-12-30');
    assert.equal(added(app, g).length, 2);
  });

  test('Friday’s set finished on Sunday moves nothing', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2027-01-07').groupId; // a Thursday
    home(app, '2027-01-07'); finish(app, g);
    home(app, '2027-01-08');
    const before = examDates(app, g);
    home(app, '2027-01-09'); assert.deepEqual(examDates(app, g), before);
    home(app, '2027-01-10'); finish(app, g); home(app, '2027-01-10', '21:00');
    home(app, '2027-01-11');
    assert.equal(added(app, g).length, 3);
    assert.deepEqual(examDates(app, g), before);
  });

  test('sick days are days off; a date you chose stays', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); finish(app, g);
    app.events.addEvent(g, { kind: 'away', name: 'Sick', date: app.textbook.keyDate('2026-12-22'), endDate: app.textbook.keyDate('2026-12-23') });
    home(app, '2026-12-22');
    assert.equal(added(app, g).length, 1);
    assert.deepEqual(examDates(app, g), { midterm: '2026-12-31', final: '2027-01-05' });
    const mid = app.exams.listExams(g).find((e) => e.kind === 'midterm');
    app.exams.updateExam(mid.id, { ...mid, date: app.textbook.keyDate('2027-01-08') });
    home(app, '2026-12-28'); // set 2, skipped
    home(app, '2026-12-29');
    assert.equal(examDates(app, g).midterm, '2027-01-08');
    assert.equal(examDates(app, g).final, '2027-01-06');
  });

  test('a word you had: linked when the meaning matches, else a new word; Remove keeps it and its progress', async () => {
    const app = await fresh();
    const mine = app.userWords.addUserGroup('Fruit');
    const word = (w, meaning) => app.userWords.addUserWord(mine.id, { word: w, meaning, sentenceKo: '', sentenceEn: '' }).id;
    const banana = word('바나나', 'a banana'); const pear = word('배', 'pear');
    app.db.saveCard(banana, JSON.stringify(emptyCard()), clock + 86_400_000);
    app.db.logReview(banana, 3, true, null, null);
    const before = snapshot(app);
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21');
    assert.deepEqual(all(app, 'SELECT word_id FROM word_links').map((r) => r.word_id), [banana]);
    assert.equal(one(app, "SELECT COUNT(*) FROM user_words WHERE word = '바나나'"), 1);
    assert.equal(one(app, "SELECT COUNT(*) FROM user_words WHERE word = '배'"), 2);
    assert.deepEqual(app.textbook.textbookWords(g), { added: 1, kept: 1 });
    const card = one(app, 'SELECT fsrs FROM cards WHERE word_id = ?', [banana]);
    assert.ok(card);
    app.userWords.deleteUserGroup(g);
    assert.deepEqual(changedTables(before, snapshot(app)), []);
    assert.ok(one(app, 'SELECT id FROM user_words WHERE id = ?', [pear]));
    const again = app.textbook.startTextbook(MINI, '2026-12-28');
    assert.equal(again.already, false);
  });

  test('a word moved into the course, and a deleted course started again', async () => {
    const app = await fresh();
    const mine = app.userWords.addUserGroup('Old list');
    const id = app.userWords.addUserWord(mine.id, { word: '감', meaning: 'persimmon', sentenceKo: '', sentenceEn: '' }).id;
    clock += 1000;
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21');
    const unit = app.userWords.latestUnitId(g);
    assert.equal(app.userWords.listUnits(g)[0].id, unit, 'Add words starts at the unit you are on');
    app.userWords.moveWordHere(app.groups.allWords().find((w) => w.id === id), g, unit);
    app.userWords.deleteGroupSoon(g);
    assert.equal(app.textbook.textbookGroup('mini'), null);
    const b = app.textbook.startTextbook(MINI, '2026-12-28');
    assert.equal(b.already, false);
    assert.equal(one(app, 'SELECT COUNT(*) FROM textbook_plans'), 1);
    assert.equal(one(app, 'SELECT COUNT(*) FROM user_words'), 1);
    assert.ok(one(app, 'SELECT id FROM user_words WHERE id = ?', [id]), 'the older word stays');
  });

  // Another course with a set never studied, one with homework half done, and a word due for review
  const otherLists = (app) => {
    const g = app.userWords.addUserGroup('Old course');
    const unit = app.userWords.addUnit(g.id, 'U1');
    const set = (name) => app.userWords.addSet(unit.id, name, clock);
    const word = (s, w) => app.userWords.addUserWord(g.id, { word: w, meaning: w, sentenceKo: '', sentenceEn: '' }, unit.id, s?.id).id;
    const a = set('Set 1');
    const half = word(a, '사과'); const unseen = word(a, '감자');
    const session = app.homework.startSession(g.id, a.id, [half, unseen]);
    app.db.saveCard(half, JSON.stringify({ ...emptyCard(), state: 1, due: new RealDate(clock + 600_000).toISOString() }), clock + 600_000);
    app.db.logReview(half, 3, true, null, null, 'homework');
    const loose = app.userWords.addUserGroup('Loose words');
    const add = (w) => app.userWords.addUserWord(loose.id, { word: w, meaning: w, sentenceKo: '', sentenceEn: '' }).id;
    const due = add('양파'); const fresh = add('당근');
    app.db.saveCard(due, JSON.stringify(emptyCard()), clock - 86_400_000);
    return { g, half, unseen, session, due, fresh, loose };
  };
  const newIds = (app) => app.waves.newWordsSession(app.courseState.tonightWords(app.groups.allWords())).map((w) => w.id);
  const dueIds = (app) => { const p = app.waves.buildWaves(app.courseState.tonightWords(app.groups.allWords())); return [...p.required, ...p.leftover, ...p.bonus].map((c) => c.word.id); };

  test('while it’s on: no new words, homework or catch-up from other lists; their reviews go on', async () => {
    const app = await fresh();
    const o = otherLists(app);
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-20'); // not started yet: everything as usual
    assert.equal(app.coursePause.pauseNews(), null);
    assert.ok(newIds(app).includes(o.fresh));
    assert.equal(app.homework.tonight()?.groupId, o.g.id);
    assert.ok(!dueIds(app).includes(o.half), 'waits in its homework');
    home(app, '2026-12-21');
    assert.equal(app.coursePause.pauseNews()?.groupId, g);
    app.coursePause.pauseTold(g);
    assert.equal(app.coursePause.pauseNews(), null, 'said once');
    const mine = new Set(app.homework.unitWords(g, added(app, g)[0].set_id).map((w) => w.id));
    assert.ok(newIds(app).every((id) => mine.has(id)));
    assert.equal(app.homework.tonight()?.groupId, g);
    assert.ok([...app.homework.upcomingHomework(), ...app.homework.lateHomework()].every((h) => h.groupId === g));
    assert.equal(app.catchup.catchupWords(), null);
    assert.ok(dueIds(app).includes(o.due) && dueIds(app).includes(o.half), 'due and half-learned words are reviewed');
    assert.ok(!dueIds(app).includes(o.unseen));
    assert.ok(app.homework.courseHomework(o.g.id), 'its own page still offers the homework');
    const idle = app.nothingDue.nothingDue(o.loose.id, app.groups.getGroups().find((x) => x.id === o.loose.id).words, { required: [], bonus: [], exam: new Set() });
    assert.deepEqual(idle.newIds, []);
    assert.ok(idle.lines[0].includes('wait until Mini ends'));
  });

  test('started on a Sunday: words come Monday, and only then do the other lists wait', async () => {
    const app = await fresh();
    const o = otherLists(app);
    const key = (start) => app.textbook.dateKey(app.textbook.firstSetDate(MINI, start));
    assert.deepEqual([key('2026-12-20'), key('2026-12-21'), key('2026-12-24'), key('2026-12-01')], ['2026-12-21', '2026-12-21', '2026-12-28', '2026-12-21']);
    const g = app.textbook.startTextbook(MINI, '2026-12-20').groupId;
    home(app, '2026-12-20');
    let s = app.textbook.textbookStatus(g);
    assert.deepEqual([s.added, s.nextWords, app.textbook.dateKey(s.next.date), s.laterUnits.size], [0, 2, '2026-12-21', 2]);
    assert.equal(app.coursePause.pausingCourse(), null);
    assert.ok(newIds(app).includes(o.fresh));
    home(app, '2026-12-21', '04:30');
    s = app.textbook.textbookStatus(g);
    assert.equal(s.added, 1);
    assert.equal(app.coursePause.pausingCourse()?.groupId, g);
    assert.ok(!newIds(app).includes(o.fresh));
  });

  test('the switch turns the pause off and on', async () => {
    const app = await fresh();
    const o = otherLists(app);
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21');
    assert.ok(!newIds(app).includes(o.fresh));
    app.courseSettings.setCourseSetting(g, 'pauseOthers', false);
    assert.ok(newIds(app).includes(o.fresh));
    assert.ok(!dueIds(app).includes(o.half));
    app.courseSettings.setCourseSetting(g, 'pauseOthers', true);
    assert.ok(!newIds(app).includes(o.fresh));
  });

  test('the other lists come back the day after the final, or when the course is removed', async () => {
    for (const remove of [false, true]) {
      const app = await fresh();
      const o = otherLists(app);
      const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
      for (const d of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) {
        const n = added(app, g).length;
        home(app, d);
        if (added(app, g).length > n) finish(app, g);
      }
      if (remove) app.userWords.deleteUserGroup(g);
      else {
        home(app, '2027-01-01'); // the final
        assert.ok(!newIds(app).includes(o.fresh));
        home(app, '2027-01-02');
      }
      assert.ok(newIds(app).includes(o.fresh));
      assert.equal(app.homework.tonight()?.sessionId, o.session, 'the half-done homework is where it was');
    }
  });

  // ---------- Pause course (course-state.ts pauseCourse) ----------

  // Two courses. A has everything a paused course could leak through; B is the one that goes on. `shared` lives in A and
  // is linked into B, and waits in an unfinished homework of A.
  const twoCourses = (app) => {
    const K = app.textbook.keyDate;
    const make = (name, spellings) => {
      const g = app.userWords.addUserGroup(name).id;
      const unit = app.userWords.addUnit(g, 'U1');
      const set = app.userWords.addSet(unit.id, 'Set 1', clock - 20 * 86_400_000);
      const ids = spellings.map((w, i) => app.userWords.addUserWord(g, { word: w, meaning: `${name} word ${i}`, sentenceKo: '', sentenceEn: '' }, unit.id, set.id).id); // English meanings: Free play needs them for its choices
      return { g, unit, set, ids };
    };
    const study = (id, o = {}) => {
      const last = clock - (o.ago ?? 10) * 86_400_000;
      const due = o.due ?? clock - 86_400_000;
      app.db.saveCard(id, JSON.stringify({ ...emptyCard(), stability: o.s ?? 3, state: o.state ?? 2, last_review: new RealDate(last).toISOString(), due: new RealDate(due).toISOString() }), due);
      for (let i = 0; i < 3; i++) app.db.db.runSync("INSERT INTO review_log (word_id, rating, was_new, reviewed_at, mode) VALUES (?, 3, ?, ?, 'review')", [id, i === 0 ? 1 : 0, last + i * 60_000]);
    };
    const a = make('Alpha', ['하나', '둘', '셋', '넷', '다섯', '여섯', '일곱']);
    const b = make('Beta', ['가지', '나무', '다리']);
    const [a1, a2, a3, a4, , , shared] = a.ids; // a5, a6 never studied
    study(a1); study(a2); study(a3, { s: 40, due: clock + 30 * 86_400_000 }); study(a4, { due: clock + 4 * 86_400_000 });
    study(shared, { state: 1 });
    study(b.ids[0]);
    app.userWords.linkWord(shared, b.g, b.unit.id, b.set.id);
    const session = app.homework.startSession(a.g, a.set.id, [a.ids[4], a.ids[5], shared]);
    const exam = (g, kind, name, day, unitIds = []) => app.exams.addExam(g, { name, kind, date: K(day), unitIds, books: [] });
    const ex = { mid: exam(a.g, 'midterm', 'Midterm', '2026-12-27'), quiz: exam(a.g, 'quiz', 'Quiz 2', '2026-12-21'), old: exam(a.g, 'quiz', 'Quiz 1', '2026-12-19', [a.unit.id]) };
    app.events.addEvent(a.g, { kind: 'presentation', name: 'Talk', date: K('2026-12-22') });
    return { a, b, shared, session, ex, study };
  };
  // Every word Free play would serve now, every card type (then forgotten again, so asking changes nothing)
  const freePlayIds = (app) => {
    const ids = [];
    let r = app.freePlay.loadRound();
    const next = () => { const n = app.freePlay.nextItem(r); r = n.round; return n.item; };
    for (let i = 0, it = next(); it && i < 50; i++, it = next()) {
      const got = it.kind === 'mixup' ? [it.word.id, it.other.id] : [it.word.id];
      ids.push(...got);
      app.freePlay.markServed(got);
    }
    localStorage.removeItem('freePlay.served');
    return ids;
  };
  // Everything the app would ask for, as one list of what comes from A
  const asked = (app, x) => {
    const td = app.today.today();
    const mine = new Set(x.a.ids.filter((id) => id !== x.shared));
    const has = (ids) => ids.some((id) => mine.has(id));
    const w = app.budget.todaysWaves(app.groups.allWords());
    const out = {
      reviews: has([...w.required, ...w.leftover, ...w.bonus].map((c) => c.word.id)),
      'new words': has(newIds(app)),
      homework: [app.homework.tonight(), ...app.homework.upcomingHomework(), ...app.homework.lateHomework()].some((h) => h?.groupId === x.a.g),
      'catch-up': app.catchup.catchupWords()?.groupId === x.a.g,
      'exam words': has(app.prep.todaysPrep().map((i) => i.id)),
      'exam line on Home': app.examStatus.windowExam()?.groupId === x.a.g || app.examStatus.examStatus()?.exam.groupId === x.a.g,
      'quiz tomorrow': td.note !== null,
      'last words night': app.night.testTomorrow(),
      'missed words card': td.next.kind === 'quiz',
      cram: app.cram.cramToday() !== null,
      'busy night': app.events.busyTonight() !== null,
      'extra study': app.extraPlan.activePlans().length > 0 || app.extraPlan.extraOn(app.textbook.keyDate('2026-12-21')).words > 0,
      'real-speech checks': has(app.mastery.masteryDue().map((d) => d.word.id)),
      'Exams tab': app.examProjection.allExams().upcoming.some((e) => e.groupId === x.a.g),
      'this week': app.dailyGoal.upcomingExams().some((e) => e.groupId === x.a.g),
      'tricky practice': has([...w.activities.keys()]),
      'free play': has(freePlayIds(app)),
      listen: has(app.listen.listenWords().map((i) => i.word.id)),
    };
    return Object.entries(out).filter(([, v]) => v).map(([k]) => k);
  };

  test('Pause course: nothing from it is asked anywhere, the shared word is, Undo puts everything back', async () => {
    const app = await fresh('2026-12-20');
    const x = twoCourses(app);
    app.extraPlan.savePlan(app.exams.getExam(x.ex.mid), 5, { weak: true, past: true, units: null });
    app.db.db.runSync("INSERT INTO tricky_words (word_id, status, source, miss_count, first_marked_at, last_missed_at, correct_days, last_seen_at, reason, activity_day) VALUES (?, 'tricky', 'review', 3, ?, ?, 0, ?, 'slow', ?)",
      [x.a.ids[1], clock, clock, clock, app.textbook.keyDate('2026-12-20')]);
    goTo('2026-12-20');
    const before = asked(app, x);
    console.log(`    asked for before: ${before.join(', ')}`);
    assert.deepEqual(['reviews', 'homework', 'exam words', 'exam line on Home', 'quiz tomorrow', 'last words night', 'missed words card', 'cram', 'busy night', 'extra study', 'real-speech checks', 'Exams tab', 'this week', 'tricky practice', 'free play', 'listen'].filter((k) => !before.includes(k)), [], 'the test must really ask for these first');
    const was = snapshot(app);
    const undo = app.courseState.pauseCourse(x.a.g);
    assert.equal(app.courseState.courseState(x.a.g), 'stop');
    assert.deepEqual(asked(app, x), []);
    assert.ok(dueIds(app).includes(x.shared), 'the word that is also in Beta keeps coming, though it waits in Alpha’s homework');
    assert.deepEqual(changedTables(was, snapshot(app)), ['course_settings'], 'only the setting changed');
    app.exams.addExam(x.a.g, { name: 'Final', kind: 'final', date: app.textbook.keyDate('2027-01-20'), unitIds: [], books: [] });
    assert.equal(app.courseState.courseState(x.a.g), 'stop', 'a new exam does not wake it up');
    undo();
    assert.deepEqual(asked(app, x), before);
    assert.equal(app.homework.courseHomework(x.a.g)?.sessionId, x.session, 'the half-done homework is where it was');
  });

  test('paused: make-ups, early words, catch-up picked tonight and reminders', async () => {
    const app = await fresh('2026-12-16'); // a Wednesday
    const x = twoCourses(app);
    const mine = new Set(x.a.ids.filter((id) => id !== x.shared));
    const K = app.textbook.keyDate;
    const due = (id, day) => x.study(id, { due: K(day) + 12 * 3_600_000, ago: 12 });
    due(x.a.ids[0], '2026-12-15'); due(x.b.ids[0], '2026-12-15');
    goTo('2026-12-16');
    app.events.addEvent(x.b.g, { kind: 'away', name: 'Trip', date: K('2026-12-18'), endDate: K('2026-12-21') });
    due(x.a.ids[3], '2026-12-19'); due(x.b.ids[1], '2026-12-19');
    app.early.earlyTonight(10);
    const early = () => app.early.earlyLeft().ids;
    assert.ok(early().length > 0);
    app.courseState.pauseCourse(x.a.g);
    assert.ok(early().every((id) => !mine.has(id)), 'early words already picked leave');
    localStorage.removeItem('early.tonight');
    app.early.earlyTonight(10);
    assert.deepEqual(early(), [x.b.ids[1]]);
    localStorage.setItem('catchup.tonight', JSON.stringify({ day: app.textbook.keyDate('2026-12-16'), groupId: x.a.g, ids: [x.a.ids[4]], session: null, limitMin: 5 }));
    assert.equal(app.catchup.startCatchupHref(), null);
    const undo = app.courseState.studyAgain(x.a.g);
    const frozen = app.makeup.makeupFor(K('2026-12-15'));
    const rest = frozen.left.filter((id) => !mine.has(id));
    assert.ok(rest.includes(x.b.ids[0]) && frozen.left.includes(x.a.ids[0]), 'Tuesday was missed: cards from both');
    undo();
    const left = app.makeup.makeupFor(K('2026-12-15'));
    assert.deepEqual([left.left, left.waiting], [rest, frozen.left.length - rest.length]);
    assert.ok(app.reminderPlan.plannedReminders().length > 0);
    app.courseState.pauseCourse(x.b.g);
    assert.equal(app.courseState.restNight()?.why, 'off');
    assert.deepEqual(app.reminderPlan.plannedReminders(), [], 'everything paused: no reminders');
  });

  test('Study again with a big pile: the night keeps its limit, weakest first, no number until it’s caught up', async () => {
    const app = await fresh('2026-12-01');
    const g = app.userWords.addUserGroup('Old').id;
    const unit = app.userWords.addUnit(g, 'Unit 1');
    const ids = Array.from({ length: 500 }, (_, i) => app.userWords.addUserWord(g, { word: `낱말${i}`, meaning: 'x', sentenceKo: `낱말${i} 있어요.`, sentenceEn: 'x' }, unit.id).id);
    ids.forEach((id, i) => {
      const due = clock + 86_400_000;
      app.db.saveCard(id, JSON.stringify({ ...emptyCard(), stability: 3 + (i * 7) % 40, state: 2, last_review: new RealDate(clock - 86_400_000).toISOString(), due: new RealDate(due).toISOString() }), due);
    });
    const library = () => app.stats.groupSummaries().find((x) => x.id === g);
    const before = snapshot(app);
    app.courseState.pauseCourse(g);
    assert.equal(library().paused, true);
    goTo('2026-12-31');
    const undo = app.courseState.studyAgain(g);
    assert.ok(!changedTables(before, snapshot(app)).includes('cards'), 'no schedule changed');
    assert.deepEqual([library().paused, library().due, app.courseState.comingBack().has(g)], [false, 0, true]);
    undo();
    assert.deepEqual([library().paused, app.courseState.comingBack().size], [true, 0]);
    app.courseState.studyAgain(g);
    let nights = 0;
    for (; nights < 20 && app.courseState.comingBack().has(g); nights++) {
      assert.equal(library().due, 0);
      const w = app.budget.todaysWaves(app.groups.allWords());
      const min = (w.required.length * w.budget.secPerCard) / 60;
      assert.ok(w.required.length > 0 && min <= w.budget.budgetMin + 1, `${min} min`);
      if (nights === 0) assert.ok(w.leftover.length > 0, 'more than one night');
      const r = (l) => l.filter((c) => c.wave === 3).map((c) => c.recall);
      if (r(w.leftover).length) assert.ok(Math.max(...r(w.required)) <= Math.min(...r(w.leftover)));
      for (const c of w.required) { clock += w.budget.secPerCard * 1000; app.scheduler.applyRating(c.word.id, app.scheduler.cardFor(c.word.id).card, false, 'okay', null, null, 'review', null, c.wave); }
      goTo(app.textbook.dateKey(app.textbook.keyDate('2027-01-01') + nights * 86_400_000 + 43_200_000));
    }
    console.log(`    500 words came back in ${nights} nights`);
    assert.ok(nights > 1 && nights < 20);
  });

  test('Pause your other courses?: asked once for a new course, courses only, Undo, Sogang-style start', async () => {
    const app = await fresh('2026-12-20');
    const x = twoCourses(app); // Alpha and Beta, courses since before this question existed
    const q = () => app.newCourse.newCourseQuestion();
    localStorage.removeItem('course.new');
    app.userWords.addUnit(x.a.g, 'Unit 9');
    assert.equal(q(), null, 'a course you already had is not asked about');
    const folder = app.userWords.addUserGroup('Folder').id;
    assert.equal(q(), null, 'a plain folder asks nothing');
    const c = app.userWords.addUserGroup('Gamma').id;
    const unit = app.userWords.addUnit(c, 'Unit 1');
    assert.deepEqual(q().ids.sort(), [x.a.g, x.b.g].sort(), 'courses only, not the folder');
    assert.ok(q().lines.some((l) => l.startsWith('Alpha · Quiz 2')), q().lines.join());
    assert.equal(app.newCourse.newCourseQuestion(x.a.g), null, 'not on another course’s page');
    const was = snapshot(app);
    const undo = app.newCourse.answerNewCourse(q(), true);
    const state = (g) => app.courseState.courseState(g);
    assert.deepEqual([x.a.g, x.b.g, c, folder].map(state), ['stop', 'stop', 'active', 'active']);
    assert.deepEqual(changedTables(was, snapshot(app)), ['course_settings']);
    undo();
    assert.deepEqual([x.a.g, x.b.g].map(state), ['active', 'active']);
    assert.equal(q(), null, 'asked once, also after Undo');
    app.userWords.deleteUnit(unit.id);
    app.userWords.addUnit(c, 'Unit 1');
    assert.equal(q(), null, 'never twice for the same course');
    // First exam instead of a unit; one already paused isn't listed; keep changes nothing
    app.courseState.pauseCourse(x.a.g);
    const d = app.userWords.addUserGroup('Delta').id;
    app.exams.addExam(d, { name: 'Quiz', kind: 'quiz', date: app.textbook.keyDate('2026-12-28'), unitIds: [], books: [] });
    assert.deepEqual(q().ids.sort(), [x.b.g, c].sort());
    const before = snapshot(app);
    assert.equal(app.newCourse.answerNewCourse(q(), false), null);
    assert.deepEqual([changedTables(before, snapshot(app)), q()], [[], null]);
    // A textbook course asks about the others, never about itself
    const { groupId } = app.textbook.startTextbook(MINI, '2026-12-21');
    assert.equal(q().groupId, groupId);
    assert.ok(!q().ids.includes(groupId) && q().body.includes('new words there wait'));
    app.newCourse.answerNewCourse(q(), false);
    goTo('2026-12-21'); app.today.today();
    assert.equal(app.coursePause.pauseNews(), null, 'Home doesn’t say it again');
  });

  test('your first course asks nothing, and is not asked about later', async () => {
    const app = await fresh('2026-12-20');
    const g = app.userWords.addUserGroup('First').id;
    app.userWords.addUnit(g, 'Unit 1');
    assert.equal(app.newCourse.newCourseQuestion(), null);
    assert.equal(app.userWords.courseAsk(), null);
  });

  test('a plain folder and a built-in list can be paused; words added later wait too', async () => {
    const app = await fresh();
    const loose = app.userWords.addUserGroup('Loose');
    const add = (w) => app.userWords.addUserWord(loose.id, { word: w, meaning: w, sentenceKo: '', sentenceEn: '' }).id;
    const one_ = add('양파');
    assert.ok(newIds(app).includes(one_));
    app.courseState.pauseCourse(loose.id);
    const two_ = add('당근');
    assert.ok(!newIds(app).includes(one_) && !newIds(app).includes(two_));
    app.db.db.runSync("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('starterWords', '1')");
    add('무');
    const starters = app.groups.getGroups().filter((g) => !app.userWords.isUserGroup(g.id));
    const from = (g) => newIds(app).some((id) => g.words.some((w) => w.id === id));
    assert.ok(starters.length > 0 && from(starters[0]), 'starter words are on');
    const undos = starters.map((g) => app.courseState.pauseCourse(g.id));
    assert.deepEqual(newIds(app), []);
    assert.equal(app.courseState.restNight()?.why, 'off');
    undos[0]();
    assert.ok(from(starters[0]));
  });

  test('a paused textbook course: no sets, other lists’ new words come back; after it, the plan goes on from that day', async () => {
    const app = await fresh();
    const o = otherLists(app);
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) { home(app, d); finish(app, g); home(app, d, '22:00'); }
    const exams = examDates(app, g);
    app.courseState.pauseCourse(g);
    assert.equal(app.coursePause.pausingCourse(), null);
    assert.ok(newIds(app).includes(o.fresh));
    home(app, '2027-01-22');
    assert.equal(added(app, g).length, 3);
    assert.deepEqual(examDates(app, g), exams, 'its exams stay where they were');
    app.courseState.studyAgain(g);
    home(app, '2027-01-22'); // a Friday: the review day; midterm Monday
    assert.equal(added(app, g).length, 3);
    assert.deepEqual(examDates(app, g), { midterm: '2027-01-25', final: '2027-01-28' });
    home(app, '2027-01-26');
    assert.equal(added(app, g).length, 4);
  });

  test('Free play studies ahead: the next sets come early on their own days, count on their nights, nothing moves', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); finish(app, g); home(app, '2026-12-21', '21:00');
    const before = examDates(app, g);
    let item = listenNext(app);
    assert.equal(item?.kind, 'ahead');
    assert.deepEqual(added(app, g).map((d) => d.on_date), ['2026-12-21', '2026-12-22'], 'set 2, dated on its own class day');
    assert.equal(app.homework.tonight(), null, 'a set for tomorrow is not tonight’s homework');
    assert.equal(app.homework.lateHomework().length, 0, 'and it doesn’t make set 1 late');
    for (let n = 0; item?.kind === 'ahead' && n < 30; n++) {
      app.freePlay.answerAhead(item, 'okay', null, clock);
      clock += 15_000;
      item = listenNext(app);
    }
    // Sets 2 and 3; day 4 is a review day, so study ahead stops there
    assert.deepEqual(added(app, g).map((d) => d.on_date), ['2026-12-21', '2026-12-22', '2026-12-23']);
    assert.deepEqual(examDates(app, g), before, 'exam dates stay');
    assert.equal(app.homework.homeworkDoneToday()?.words, 2, 'tonight’s homework done = set 1 only');
    const end = app.day.studyDayEnd();
    assert.equal(one(app, 'SELECT COUNT(*) FROM cards WHERE due < ?', [end]), 0, 'no card comes back tonight');
    assert.ok(one(app, "SELECT COUNT(*) FROM review_log WHERE mode = 'free'") >= 8);
    assert.equal(app.db.countToday(app.scheduler.startOfToday()).reviewCount, 0, 'outside the daily limits');
    // Its night comes: done already, no homework, no extra set
    home(app, '2026-12-22');
    assert.equal(app.homework.tonight(), null);
    assert.equal(added(app, g).length, 3);
    assert.equal(added(app, g)[1].finished_on, '2026-12-22');
    home(app, '2026-12-23');
    assert.equal(app.homework.tonight(), null);
    assert.deepEqual(examDates(app, g), before);
  });

  test('Add all words now: every set at once on its own class day, homework one a night, never new words, dates stay', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21');
    const before = examDates(app, g);
    assert.equal(app.textbook.addAllSets(g), 4, 'sets 2–3 of unit One and both sets of unit Two');
    assert.deepEqual(added(app, g).map((d) => d.on_date), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-30', '2026-12-31']);
    assert.equal(app.groups.getGroups().find((x) => x.id === g)?.words.length, 8, 'all 8 words are in');
    assert.deepEqual(examDates(app, g), before, 'exam dates stay');
    assert.equal(app.textbook.addAllSets(g), 0, 'twice adds nothing');
    const ids = (setId) => app.homework.unitWords(g, setId).map((w) => w.id);
    const later = added(app, g).slice(1).flatMap((d) => ids(d.set_id));
    assert.ok(!newIds(app).some((id) => later.includes(id)), 'later sets are never tonight’s new words');
    assert.equal(app.homework.tonight()?.unitId, added(app, g)[0].set_id, 'tonight’s homework = set 1');
    assert.equal(app.homework.lateHomework().length, 0);
    doHomework(app, g, added(app, g)[0].set_id);
    // Its night: set 2 is homework
    home(app, '2026-12-22');
    assert.equal(app.homework.tonight()?.unitId, added(app, g)[1].set_id);
    // Skip a night: set 2 turns late, set 3 is homework, nothing moves
    home(app, '2026-12-23');
    assert.equal(app.homework.tonight()?.unitId, added(app, g)[2].set_id);
    assert.deepEqual(app.homework.lateHomework().map((x) => x.unitId), [added(app, g)[1].set_id]);
    assert.deepEqual(examDates(app, g), before, 'falling behind moves no date');
    assert.equal(added(app, g).length, 5, 'no set added twice');
  });

  test('Free play: a set started ahead and left half done is that night’s homework, resumed', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); finish(app, g); home(app, '2026-12-21', '21:00');
    const item = listenNext(app);
    app.freePlay.answerAhead(item, 'okay', null, clock);
    assert.equal(app.homework.tonight(), null);
    assert.equal(listenNext(app)?.setId, item.setId, 'the same set goes on, no second one');
    assert.equal(added(app, g).length, 2);
    home(app, '2026-12-22');
    const hw = app.homework.tonight();
    assert.equal(hw?.unitId, item.setId);
    assert.equal(hw?.sessionId, item.sessionId, 'resumed, not started again');
  });

  test('Free play Part 2: card types turn every 3–4 cards, an easy win after 2 misses, the round’s finish line', async () => {
    const app = await fresh();
    const g = app.textbook.startTextbook(MINI, '2026-12-21').groupId;
    home(app, '2026-12-21'); finish(app, g);
    home(app, '2026-12-22'); finish(app, g); home(app, '2026-12-22', '21:00');
    // Set 1's words are learned, not due for a while and not answered today: Type and Easy wins can use them
    const far = Date.now() + 20 * 86_400_000;
    for (const r of app.db.db.getAllSync('SELECT word_id, fsrs FROM cards')) {
      const f = JSON.parse(r.fsrs);
      app.db.db.runSync('UPDATE cards SET fsrs = ?, due = ? WHERE word_id = ?', [JSON.stringify({ ...f, state: 2, stability: 30, due: new Date(far) }), far, r.word_id]);
    }
    let r = app.freePlay.loadRound();
    const kinds = [];
    for (let i = 0; i < 9; i++) { const n = app.freePlay.nextItem(r); r = n.round; kinds.push(n.item?.kind); }
    const firstType = kinds.indexOf('type');
    assert.ok(firstType === 3 || firstType === 4, `listen first for 3–4 cards, then type: ${kinds.join(' ')}`);
    assert.ok(kinds.slice(0, firstType).every((k) => k === 'ahead'), kinds.join(' '));
    const back = kinds.indexOf('ahead', firstType);
    assert.ok(back - firstType === 3 || back - firstType === 4, `type for 3–4 cards, no pairs, then listen again: ${kinds.join(' ')}`);
    // 2 misses in the last 5, the last one a miss: an easy win, which doesn't use up the card type
    const missed = { ...app.freePlay.loadRound(), recent: [true, false, true, true, false], block: { kind: 'type', left: 2 } };
    const easy = app.freePlay.nextItem(missed);
    assert.equal(easy.item?.kind, 'easy');
    assert.equal(easy.round.block.left, 2);
    assert.equal(app.freePlay.nextItem({ ...missed, recent: [false, true, true, false, true] }).item?.kind, 'type', 'a right answer after: back to the card type');
    // A round of study ahead: the finish line names the set done early, else its pile going down
    r = { ...app.freePlay.loadRound(), block: { kind: 'listen', left: 99 } };
    for (let i = 0; i < 10; i++) {
      const n = app.freePlay.nextItem(r);
      r = n.round;
      if (n.item?.kind !== 'ahead') break;
      app.freePlay.answerAhead(n.item, 'okay', null, clock);
      clock += 15_000;
      r = app.freePlay.afterCard(r, true, [n.item.word.id], 15_000);
    }
    const end = app.freePlay.finishRound(r);
    assert.equal(end.number, 1);
    assert.ok(end.minutes >= 1);
    assert.match(end.payoff, /done early ✓|homework: \d+ → \d+ words/, end.payoff);
    assert.equal(app.freePlay.finishRound(app.freePlay.loadRound()).number, 2, 'rounds count up through the day');
  });

  test('a reminder comes on a day with only a new set', async () => {
    const app = await fresh();
    app.textbook.startTextbook(MINI, '2026-12-21');
    goTo('2026-12-20');
    assert.deepEqual(app.reminderPlan.plannedReminders().map((r) => app.textbook.dateKey(r.at)), ['2026-12-21']);
  });

  test('meanings', async () => {
    const app = await fresh();
    const same = app.textbook.sameMeaning;
    for (const [a, b] of [['to be embarrassed', 'embarrassed'], ['meeting, conference', 'a meeting (formal)'], ['to get along well', 'get along']]) assert.ok(same(a, b), `${a} / ${b}`);
    for (const [a, b] of [['pear', 'boat, ship'], ['to write', 'to use'], ['eye', 'snow'], ['to take', 'to take a picture'], ['to be', 'to the']]) assert.ok(!same(a, b), `${a} / ${b}`);
  });

  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed++; console.log(`✗ ${name}\n    ${e.stack?.split('\n').slice(0, 12).join('\n    ')}`); }
    console.warn = console.warn.restore ?? console.warn;
  }
  console.log(failed ? `\n${failed} failed` : '\nAll passed');
  process.exitCode = failed ? 1 : 0;
}

// ---------- The real course on a copy ----------

async function onCopy() {
  const course = JSON.parse(readFileSync(join(ROOT, 'private', 'courses', 'sogang-4.filled.json'), 'utf8'));
  goTo('2026-12-20', '12:00');
  const app = await openApp(COPY);
  app.db.db.runSync('DELETE FROM mastery_clips'); // real-speech clips: their sound files aren't in the copy
  const words = () => one(app, 'SELECT COUNT(*) FROM user_words');
  const offered = (g) => {
    const p = app.waves.buildWaves(app.courseState.tonightWords(app.groups.allWords()));
    const mine = new Set(app.groups.getGroups().find((x) => x.id === g)?.words.map((w) => w.id));
    const fresh = app.waves.newWordsSession(app.courseState.tonightWords(app.groups.allWords())).filter((w) => !app.db.loadSavedCards().has(w.id));
    return `new words offered: ${fresh.filter((w) => mine.has(w.id)).length} from the course, ${fresh.filter((w) => !mine.has(w.id)).length} from other lists · reviews from other lists: ${[...p.required, ...p.leftover, ...p.bonus].filter((c) => !mine.has(c.word.id)).length}`;
  };
  const before = snapshot(app);
  const had = words();
  console.log(`Your copy: ${had} words, ${one(app, 'SELECT COUNT(*) FROM cards')} with progress, ${app.userWords.listUserGroups().length} folders.\n`);
  const { groupId: g } = app.textbook.startTextbook(course, course.defaultStart);
  assert.equal(app.textbook.startTextbook(course, course.defaultStart).groupId, g);
  console.log(`Sunday Dec 20, before it starts  ${offered(g)}`);
  home(app, '2026-12-21', '18:00');
  console.log(`Monday Dec 21, course on         ${offered(g)} · Home says it: ${app.coursePause.pauseNews() ? 'yes' : 'no'}`);
  app.courseSettings.setCourseSetting(g, 'pauseOthers', false);
  console.log(`Same, switch off                 ${offered(g)}\n`);
  app.courseSettings.setCourseSetting(g, 'pauseOthers', true);
  const row = (label) => {
    const e = examDates(app, g);
    const s = app.textbook.textbookStatus(g);
    console.log(`${label.padEnd(34)} sets ${String(s.added).padStart(2)} · words +${String(words() - had).padStart(3)} · linked ${String(one(app, 'SELECT COUNT(*) FROM word_links WHERE group_id = ?', [g])).padStart(2)} · midterm ${e.midterm} · final ${e.final}`);
  };
  row('Started (twice: still one course)');
  for (const [d, study] of [['2026-12-21', true], ['2026-12-22', true], ['2026-12-23', false], ['2026-12-28', true], ['2026-12-29', true], ['2026-12-30', false], ['2026-12-31', true], ['2027-01-04', true], ['2027-01-05', true]]) {
    home(app, d);
    row(`${d} 7 PM${study ? '' : ', skipped tonight'}`);
    if (!study) continue;
    const set = added(app, g).at(-1);
    if (!set.finished_on) doHomework(app, g, set.set_id);
    home(app, d, '22:00');
  }
  app.userWords.deleteUserGroup(g);
  // Today's plan, streak and settings live elsewhere; studying a word you had keeps its new progress on purpose
  const after = snapshot(app);
  const left = changedTables(before, after);
  const kept = words();
  console.log(`\nRemoved: ${kept} words (${kept === had ? 'the same as before' : 'DIFFERENT'}), ${app.userWords.listUserGroups().length} folders.`);
  for (const t of left) {
    const [was, is] = [before, after].map((x) => new Set(JSON.parse(x[t])));
    console.log(`  ${t}: ${[...is].filter((r) => !was.has(r)).length} rows new, ${[...was].filter((r) => !is.has(r)).length} rows gone`);
  }
  console.log(left.length ? `Changed compared with the start: ${left.join(', ')} (only from studying words you already had).` : 'Every table is exactly as it was before the course.');
}

// --pause with --db: pauses the biggest course with units on the copy, and shows what the app asks for (counts only)
async function pauseOnCopy() {
  goTo('2026-12-20', '19:00');
  const app = await openApp(COPY);
  app.db.db.runSync('DELETE FROM mastery_clips');
  const courses = app.userWords.listUserGroups().filter((g) => app.userWords.listUnits(g.id).length);
  const size = (g) => app.groups.getGroups().find((x) => x.id === g.id)?.words.length ?? 0;
  const g = courses.sort((a, b) => size(b) - size(a))[0].id;
  app.today.today();
  const show = (label) => {
    const words = app.groups.getGroups().find((x) => x.id === g).words;
    const mine = new Set(words.map((w) => w.id));
    const w = app.budget.todaysWaves(app.groups.allWords());
    const n = (ids) => `${ids.filter((id) => mine.has(id)).length} / ${ids.length}`;
    console.log(`${label.padEnd(16)} reviews ${n([...w.required, ...w.leftover, ...w.bonus].map((c) => c.word.id))} · new ${n(newIdsOf(app))} · exam words ${n(app.prep.todaysPrep().map((i) => i.id))} · real-speech ${n(app.mastery.masteryDue().map((d) => d.word.id))} · homework ${app.homework.tonight()?.groupId === g ? 'this course' : 'not this course'} · Exams tab ${app.examProjection.allExams().upcoming.filter((e) => e.groupId === g).length} of its exams · cards saved ${words.filter((x) => app.db.loadSavedCards().has(x.id)).length}`);
  };
  console.log(`Course with ${size({ id: g })} words (this course / everything)`);
  show('Before');
  const was = snapshot(app);
  const undo = app.courseState.pauseCourse(g);
  show('Paused');
  const lib = app.stats.groupSummaries();
  console.log(`Library: ${lib.filter((x) => x.paused).length} under Past courses, ${lib.filter((x) => !x.paused).length} under Studying now`);
  console.log(`Tables changed by pausing: ${changedTables(was, snapshot(app)).join(', ')}`);
  undo();
  show('After Undo');
}
// --again with --db: pauses that course for 30 days (the other words are studied every night), then Study again.
// Every review is answered Okay. Counts only
async function againOnCopy() {
  const DAY = 86_400_000;
  goTo('2026-12-20', '19:00');
  const app = await openApp(COPY);
  app.db.db.runSync('DELETE FROM mastery_clips');
  const all = () => app.groups.getGroups();
  const g = app.userWords.listUserGroups().filter((x) => app.userWords.listUnits(x.id).length)
    .sort((a, b) => all().find((y) => y.id === b.id).words.length - all().find((y) => y.id === a.id).words.length)[0].id;
  const ids = all().find((x) => x.id === g).words.map((w) => w.id);
  const mine = new Set(ids);
  const recall = (id) => app.scheduler.recallAt(app.scheduler.cardFor(id).card, Date.now());
  const avg = (l) => (l.length ? `${Math.floor((l.map(recall).reduce((a, b) => a + b, 0) / l.length) * 100)}%` : '-');
  const cards = () => ids.map((id) => app.scheduler.cardFor(id).card);
  const progress = (label) => console.log(`${label.padEnd(22)} studied ${ids.filter((id) => app.db.loadSavedCards().has(id)).length} · remembered ${cards().filter((c) => c.state === 2 && c.stability >= 21).length} · average chance to know a word ${avg(ids)}`);
  const library = () => app.stats.groupSummaries().find((x) => x.id === g);
  const dueNow = () => ids.filter((id) => app.scheduler.cardFor(id).card.due.getTime() <= Date.now());
  let day = Date.now();
  const night = () => {
    const w = app.budget.todaysWaves(app.groups.allWords());
    const left = [...w.leftover, ...w.bonus].map((c) => c.word.id).filter((id) => mine.has(id));
    const fresh = (l) => l.filter((c) => c.wave === 3).map((c) => c.recall);
    assert.ok(!fresh(w.required).length || !fresh(w.leftover).length || Math.max(...fresh(w.required)) <= Math.min(...fresh(w.leftover)), 'most likely forgotten first');
    const before = avg(w.required.map((c) => c.word.id).filter((id) => mine.has(id)));
    for (const c of w.required) { clock += w.budget.secPerCard * 1000; app.scheduler.applyRating(c.word.id, app.scheduler.cardFor(c.word.id).card, false, 'okay', null, null, 'review', null, c.wave); }
    return { total: w.required.length, mine: w.required.filter((c) => mine.has(c.word.id)).length, min: Math.round(w.required.length * w.budget.secPerCard / 60), limit: w.budget.budgetMin, before, waiting: avg(left) };
  };
  const nextDay = () => { day += DAY; clock = day; };
  progress('Before the pause');
  const saved = JSON.stringify(cards());
  app.courseState.pauseCourse(g);
  let asked = 0;
  const pausedDays = Number(process.argv[process.argv.indexOf('--again') + 1]) || 30;
  for (let i = 0; i < pausedDays; i++) { asked += night().mine; nextDay(); }
  progress(`After ${pausedDays} days paused`);
  console.log(`Asked while paused: ${asked}`);
  app.courseState.studyAgain(g);
  assert.equal(JSON.stringify(cards()), saved, 'Study again changes no schedule');
  console.log(`Schedules unchanged: yes · really due: ${dueNow().length} · Library shows: ${library().due || 'no number'}`);
  for (let n = 1; n <= 30 && app.courseState.comingBack().has(g); n++) {
    assert.equal(library().due, 0, 'no backlog number');
    const r = night();
    console.log(`Night ${String(n).padStart(2)}: ${r.mine} from it (chance to know ${r.before}; still waiting ${r.waiting}) · ${r.total} reviews · ${r.min} of ${r.limit} min`);
    nextDay();
  }
  assert.ok(!app.courseState.comingBack().has(g), 'caught up within 30 nights');
  console.log(`Library shows: ${library().due} due`);
  progress('Caught up');
}
const newIdsOf = (app) => app.waves.newWordsSession(app.courseState.tonightWords(app.groups.allWords())).map((w) => w.id);

await (COPY ? (process.argv.includes('--pause') ? pauseOnCopy() : process.argv.includes('--again') ? againOnCopy() : onCopy()) : rules());
process.exit();
