// Tests a textbook course (src/lib/textbook.ts) with the app's real code on a throwaway database. No network.
//
//   node scripts/test-textbook.mjs                     the rules, with an invented mini course
//   node scripts/test-textbook.mjs --db private/x.db   the real course on a copy of a phone's database
//                                                      (Developer tools → Share a copy of my database)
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

const ENTRY = ['db', 'user-words', 'groups', 'homework', 'scheduler', 'exams', 'events', 'textbook', 'today', 'catchup', 'restore', 'reminder-plan', 'course-pause', 'course-state', 'course-settings', 'waves', 'nothing-due']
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

await (COPY ? onCopy() : rules());
process.exit();
