import { dataChanged } from './data-version';
import { db, resetWords } from './db';
import { forgetAudio } from './server-audio';
import { queueChange } from './sync';
import type { Group, Track, Word } from '../data/words';
import { newId } from './new-id';
import { t } from './i18n';

// Words and groups you add in the app live in the phone's database.
db.execSync(`
  CREATE TABLE IF NOT EXISTS user_groups (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_words (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    word TEXT NOT NULL,
    meaning TEXT NOT NULL,
    sentence_ko TEXT NOT NULL,
    sentence_en TEXT NOT NULL DEFAULT '',
    level TEXT,
    created_at INTEGER NOT NULL
  );
`);
// Automatic English translation from Supabase (step 2). Kept apart from sentence_en, which is
// only what you typed, so it's never uploaded as yours.
const wordColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(user_words)').map((c) => c.name);
if (!wordColumns.includes('sentence_en_auto')) db.execSync('ALTER TABLE user_words ADD COLUMN sentence_en_auto TEXT');
// Which unit of its group the word is in (null = "No unit")
if (!wordColumns.includes('unit_id')) db.execSync('ALTER TABLE user_words ADD COLUMN unit_id TEXT');
// Which homework set of that unit (Phase 4a). Every word in a unit is in one of its sets.
if (!wordColumns.includes('set_id')) db.execSync('ALTER TABLE user_words ADD COLUMN set_id TEXT');
// Phase 4: keep (Today's review) / quiz (homework + exams only) / known (exams only)
if (!wordColumns.includes('track')) db.execSync("ALTER TABLE user_words ADD COLUMN track TEXT NOT NULL DEFAULT 'keep'");
// The 해요체 form of a verb or adjective (듣다 → 들어요). null = not checked yet (Settings → Check 해요체 forms),
// '' = checked: not a verb or adjective, or no form
if (!wordColumns.includes('haeyo')) db.execSync('ALTER TABLE user_words ADD COLUMN haeyo TEXT');

// Units: a group split the way the textbook is (Group → Unit → words). Only groups made in the app.
db.execSync(`
  CREATE TABLE IF NOT EXISTS units (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    quiz_date INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_units_group ON units(group_id);
`);
// Phase 3: which book a unit belongs to, e.g. "4A" (null = no book)
const unitColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(units)').map((c) => c.name);
if (!unitColumns.includes('book')) db.execSync('ALTER TABLE units ADD COLUMN book TEXT');

// Homework sets (Phase 4a): a unit split into the vocab sets you get as daily homework
// (Group → Book → Unit → Set → words). Homework runs on a set; quizzes and exams cover units.
db.execSync(`
  CREATE TABLE IF NOT EXISTS homework_sets (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,     -- the set's day ("Today's set" = made today)
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sets_unit ON homework_sets(unit_id);
`);

// Exams (Phase 3): a quiz, midterm, final… covering some units of a group.
// unit_ids and books are JSON lists; both empty = every unit (and words with no unit).
// Books are stored by name, so a unit added to "4A" later is part of a "4A" midterm too.
// The functions are in exams.ts; the table is made here so deleting units and groups can clean it up.
db.execSync(`
  CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY NOT NULL,
    group_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,              -- quiz | midterm | final | other
    exam_date INTEGER,               -- local midnight of the exam day (ms), or null
    unit_ids TEXT NOT NULL DEFAULT '[]',
    books TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_exams_group ON exams(group_id);
`);
// Bot findings Batch 1: an exam's optional time of day (minutes after midnight); Home asks about missed words from then
const examColumns = db.getAllSync<{ name: string }>('PRAGMA table_info(exams)').map((c) => c.name);
if (!examColumns.includes('exam_time')) db.execSync('ALTER TABLE exams ADD COLUMN exam_time INTEGER');
// Bot findings Batch 4: the real score you entered after the exam (0–100), next to the expected score
// the app showed on exam day (0–1), so the forecast can be tuned later with real results
if (!examColumns.includes('score')) db.execSync('ALTER TABLE exams ADD COLUMN score INTEGER');
if (!examColumns.includes('score_expected')) db.execSync('ALTER TABLE exams ADD COLUMN score_expected REAL');
if (!examColumns.includes('score_at')) db.execSync('ALTER TABLE exams ADD COLUMN score_at INTEGER');

// Course settings for a group made in the app (Phase 2: the homework numbers).
// settings = JSON with only the values you changed; see course-settings.ts for the defaults.
db.execSync(`
  CREATE TABLE IF NOT EXISTS course_settings (
    group_id TEXT PRIMARY KEY NOT NULL,
    settings TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

// One word in two units (docs/plans/word-in-two-units.md): each extra place of a word you added.
// The word's home (group, unit, set in user_words) never changes when it's linked; a link only adds a place.
// unit_id null = the group's "No unit". One link per word per unit.
db.execSync(`
  CREATE TABLE IF NOT EXISTS word_links (
    id TEXT PRIMARY KEY NOT NULL,
    word_id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    unit_id TEXT,
    set_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_links_word ON word_links(word_id);
  CREATE INDEX IF NOT EXISTS idx_links_group ON word_links(group_id);
`);

export type WordLink = { id: string; wordId: string; groupId: string; unitId: string | null; setId: string | null; createdAt: number };
type LinkRow = { id: string; word_id: string; group_id: string; unit_id: string | null; set_id: string | null; created_at: number };

// Deletes the links that match (and queues their deletion for the backup, outbox kind 'link')
function dropLinks(where: string, params: (string | number | null)[]) {
  const ids = db.getAllSync<{ id: string }>(`SELECT id FROM word_links WHERE ${where}`, params).map((r) => r.id);
  for (const id of ids) {
    db.runSync('DELETE FROM word_links WHERE id = ?', [id]);
    queueChange('link', id, 'delete');
  }
}

// Every link, oldest first
export function listWordLinks(): WordLink[] {
  return db.getAllSync<LinkRow>('SELECT * FROM word_links ORDER BY created_at, id')
    .map((r) => ({ id: r.id, wordId: r.word_id, groupId: r.group_id, unitId: r.unit_id, setId: r.set_id, createdAt: r.created_at }));
}

// Puts a word you added in one more unit (set: default = the unit's set made today). Returns the link's
// id and an Undo, or null when the word is already there (its home or a link) or isn't yours.
// (Backup to Supabase comes in Part 3 of the plan.)
export function linkWord(wordId: string, groupId: string, unitId: string | null, setId?: string): { id: string; undo: () => void } | null {
  const home = db.getFirstSync<{ group_id: string; unit_id: string | null }>('SELECT group_id, unit_id FROM user_words WHERE id = ?', [wordId]);
  if (!home) return null;
  if (home.group_id === groupId && home.unit_id === unitId) return null;
  const there = db.getFirstSync('SELECT 1 FROM word_links WHERE word_id = ? AND group_id = ? AND unit_id IS ?', [wordId, groupId, unitId]);
  if (there) return null;
  const id = newId('wl');
  const set = unitId ? (setId ?? todaysSet(unitId).id) : null;
  db.runSync('INSERT INTO word_links (id, word_id, group_id, unit_id, set_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, wordId, groupId, unitId, set, Date.now()]);
  queueChange('link', id, 'upsert');
  return { id, undo: () => unlinkWord(id) };
}

// Every place of a word you added: its home first, then its links (empty for other words)
export type WordPlace = { groupId: string; unitId: string | null; setId: string | null; linkId?: string };
export function wordPlaces(wordId: string): WordPlace[] {
  const home = db.getFirstSync<{ group_id: string; unit_id: string | null; set_id: string | null }>(
    'SELECT group_id, unit_id, set_id FROM user_words WHERE id = ?', [wordId]);
  if (!home) return [];
  const links = db.getAllSync<LinkRow>('SELECT * FROM word_links WHERE word_id = ? ORDER BY created_at, id', [wordId]);
  return [
    { groupId: home.group_id, unitId: home.unit_id, setId: home.set_id },
    ...links.map((l) => ({ groupId: l.group_id, unitId: l.unit_id, setId: l.set_id, linkId: l.id })),
  ];
}

// Can the word also go into this group and unit? 'here' = it's already there (home or link);
// 'no' = not a word you added, or not a group you made. A group not made yet (null) = 'yes'.
export function linkCheck(wordId: string, target: { groupId: string; unitId: string | null } | null): 'yes' | 'here' | 'no' {
  const places = wordPlaces(wordId);
  if (!places.length) return 'no';
  if (!target) return 'yes';
  if (places.some((p) => p.groupId === target.groupId && p.unitId === target.unitId)) return 'here';
  return isUserGroup(target.groupId) ? 'yes' : 'no';
}

// Moves one linked place to another unit and set of the same group (default set: the unit's newest).
// Moving it onto another place of the same word just drops the link. Returns an Undo.
export function moveLink(linkId: string, unitId: string | null, setId?: string): () => void {
  const row = db.getFirstSync<LinkRow>('SELECT * FROM word_links WHERE id = ?', [linkId]);
  if (!row) return () => {};
  const set = unitId ? (setId ?? newestSet(unitId)?.id ?? addSet(unitId).id) : null;
  const taken = wordPlaces(row.word_id).some((p) => p.linkId !== linkId && p.groupId === row.group_id && p.unitId === unitId);
  if (taken) dropLinks('id = ?', [linkId]);
  else {
    db.runSync('UPDATE word_links SET unit_id = ?, set_id = ? WHERE id = ?', [unitId, set, linkId]);
    queueChange('link', linkId, 'upsert');
  }
  return () => putLinkBack(row);
}

// The links of these words now; the returned function puts back any of them that went missing since
// (moving a word's home onto one of its links drops that link: an Undo brings it back)
export function keepLinks(wordIds: string[]): () => void {
  const ids = new Set(wordIds);
  const rows = db.getAllSync<LinkRow>('SELECT * FROM word_links').filter((r) => ids.has(r.word_id));
  return () => {
    for (const r of rows) if (!db.getFirstSync('SELECT 1 FROM word_links WHERE id = ?', [r.id])) putLinkBack(r);
  };
}

function putLinkBack(row: LinkRow) {
  if (!db.getFirstSync('SELECT 1 FROM user_words WHERE id = ?', [row.word_id])) return; // the word is gone
  db.runSync('INSERT OR REPLACE INTO word_links (id, word_id, group_id, unit_id, set_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [row.id, row.word_id, row.group_id, row.unit_id, row.set_id, row.created_at]);
  queueChange('link', row.id, 'upsert');
}

// Takes a word out of one of its places, when it has another ("Remove from Unit 5"): a link just goes;
// its home (no linkId) is replaced by its oldest link, so the word, its card and its progress stay.
// Returns an Undo, or null when this is the word's only place.
export function removePlace(wordId: string, linkId?: string): (() => void) | null {
  const places = wordPlaces(wordId);
  if (places.length < 2) return null;
  if (linkId) {
    const row = db.getFirstSync<LinkRow>('SELECT * FROM word_links WHERE id = ?', [linkId]);
    if (!row) return null;
    unlinkWord(linkId);
    return () => putLinkBack(row);
  }
  const home = places[0];
  const next = db.getFirstSync<LinkRow>('SELECT * FROM word_links WHERE word_id = ? ORDER BY created_at, id LIMIT 1', [wordId])!;
  db.withTransactionSync(() => {
    db.runSync('UPDATE user_words SET group_id = ?, unit_id = ?, set_id = ? WHERE id = ?', [next.group_id, next.unit_id, next.set_id, wordId]);
    db.runSync('DELETE FROM word_links WHERE id = ?', [next.id]);
  });
  queueChange('link', next.id, 'delete');
  queueChange('word', wordId, 'upsert');
  return () => {
    db.withTransactionSync(() => {
      db.runSync('UPDATE user_words SET group_id = ?, unit_id = ?, set_id = ? WHERE id = ?', [home.groupId, home.unitId, home.setId, wordId]);
    });
    queueChange('word', wordId, 'upsert');
    putLinkBack(next);
  };
}

// Takes a word out of one linked place (the word itself and its home stay)
export function unlinkWord(linkId: string) {
  dropLinks('id = ?', [linkId]);
}

type Row = {
  id: string; group_id: string; word: string; meaning: string;
  sentence_ko: string; sentence_en: string; sentence_en_auto: string | null; unit_id: string | null; set_id: string | null; track: Track; haeyo: string | null;
};

// (A group waiting to be deleted, with Undo still possible, is left out)
export function listUserGroups(): { id: string; name: string }[] {
  return db.getAllSync('SELECT id, name FROM user_groups WHERE id NOT IN (SELECT group_id FROM pending_group_deletes) ORDER BY created_at');
}

export function listUserWords(): (Word & { groupId: string })[] {
  return db
    .getAllSync<Row>('SELECT id, group_id, word, meaning, sentence_ko, sentence_en, sentence_en_auto, unit_id, set_id, track, haeyo FROM user_words ORDER BY created_at')
    .map((r) => ({
      id: r.id, groupId: r.group_id, unitId: r.unit_id, setId: r.set_id, track: r.track, word: r.word, meaning: r.meaning, sentenceKo: r.sentence_ko,
      // Your own translation if you typed one, else the automatic one
      sentenceEn: r.sentence_en || r.sentence_en_auto || '',
      ...(r.haeyo ? { haeyo: r.haeyo } : {}),
    }));
}

export function addUserGroup(name: string): Group {
  const id = newId('ug');
  db.runSync('INSERT INTO user_groups (id, name, created_at) VALUES (?, ?, ?)', [id, name.trim(), Date.now()]);
  queueChange('group', id, 'upsert');
  return { id, name: name.trim(), words: [] };
}

// Adds a word to a group, and to a unit and one of its sets. Without a set it goes into
// the unit's set made today (a new set is started if there isn't one yet).
// haeyo: null or missing = not checked yet, '' = none.
export function addUserWord(
  groupId: string, w: Omit<Word, 'id' | 'haeyo'> & { level?: string; haeyo?: string | null }, unitId: string | null = null, setId?: string,
): Word {
  const id = newId('u');
  const set = unitId ? (setId ?? todaysSet(unitId).id) : null;
  const track = w.track ?? 'keep';
  db.runSync(
    'INSERT INTO user_words (id, group_id, unit_id, set_id, word, meaning, sentence_ko, sentence_en, level, track, haeyo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, groupId, unitId, set, w.word.trim(), w.meaning.trim(), w.sentenceKo.trim(), w.sentenceEn.trim(), w.level ?? null, track, w.haeyo?.trim() ?? null, Date.now()],
  );
  queueChange('word', id, 'upsert');
  return { id, unitId, setId: set, track, word: w.word, meaning: w.meaning, sentenceKo: w.sentenceKo, sentenceEn: w.sentenceEn, ...(w.haeyo?.trim() ? { haeyo: w.haeyo.trim() } : {}) };
}

// "Already in another group" on Add words (Dec 13): Move it here keeps the word and its progress.
// A word you added moves (group, unit, today's set like a new word). A built-in word can't change group,
// so it becomes a word of yours with the same text and its saved progress, and the built-in one is hidden
// (its voices are made again for the new word, like any word added in the app). Returns the word's id
// here and an undo.
export function moveWordHere(w: Word, groupId: string, unitId: string | null, setId?: string): { id: string; undo: () => void } {
  if (isUserWord(w.id)) {
    const old = db.getFirstSync<{ group_id: string; unit_id: string | null; set_id: string | null }>(
      'SELECT group_id, unit_id, set_id FROM user_words WHERE id = ?', [w.id]);
    const set = unitId ? (setId ?? todaysSet(unitId).id) : null;
    db.runSync('UPDATE user_words SET group_id = ?, unit_id = ?, set_id = ? WHERE id = ?', [groupId, unitId, set, w.id]);
    queueChange('word', w.id, 'upsert');
    return {
      id: w.id,
      undo: () => {
        if (!old) return;
        db.runSync('UPDATE user_words SET group_id = ?, unit_id = ?, set_id = ? WHERE id = ?', [old.group_id, old.unit_id, old.set_id, w.id]);
        queueChange('word', w.id, 'upsert');
      },
    };
  }
  const copy = addUserWord(groupId, { word: w.word, meaning: w.meaning, sentenceKo: w.sentenceKo, sentenceEn: w.sentenceEn, track: 'keep' }, unitId, setId);
  const card = db.getFirstSync<{ fsrs: string; due: number }>('SELECT fsrs, due FROM cards WHERE word_id = ?', [w.id]);
  if (card) db.runSync('INSERT OR REPLACE INTO cards (word_id, fsrs, due) VALUES (?, ?, ?)', [copy.id, card.fsrs, card.due]);
  const hadOverride = db.getFirstSync<{ deleted: number }>('SELECT deleted FROM word_overrides WHERE word_id = ?', [w.id]);
  db.runSync('INSERT INTO word_overrides (word_id, deleted) VALUES (?, 1) ON CONFLICT(word_id) DO UPDATE SET deleted = 1', [w.id]);
  queueChange('edit', w.id, 'upsert');
  return {
    id: copy.id,
    undo: () => {
      db.runSync('DELETE FROM cards WHERE word_id = ?', [copy.id]);
      db.runSync('DELETE FROM user_words WHERE id = ?', [copy.id]);
      queueChange('word', copy.id, 'delete');
      db.runSync('UPDATE word_overrides SET deleted = ? WHERE word_id = ?', [hadOverride?.deleted ?? 0, w.id]);
      queueChange('edit', w.id, 'upsert');
    },
  };
}

// ---------- Units ----------

// Phase 1 kept a quiz date on each unit; Phase 3 moved dates into exams (exams.ts).
// Here, once: each unit's quiz date becomes a quiz exam for that one unit.
const oldQuizzes = db.getAllSync<{ id: string; group_id: string; name: string; quiz_date: number }>(
  'SELECT id, group_id, name, quiz_date FROM units WHERE quiz_date IS NOT NULL',
);
for (const u of oldQuizzes) {
  const examId = newId('ex');
  const now = Date.now();
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO exams (id, group_id, name, kind, exam_date, unit_ids, books, created_at, updated_at)
       VALUES (?, ?, ?, 'quiz', ?, ?, '[]', ?, ?)`,
      [examId, u.group_id, `${u.name} quiz`, u.quiz_date, JSON.stringify([u.id]), now, now],
    );
    db.runSync('UPDATE units SET quiz_date = NULL, updated_at = ? WHERE id = ?', [now, u.id]);
  });
  queueChange('exam', examId, 'upsert');
  queueChange('unit', u.id, 'upsert');
}

export type Unit = { id: string; groupId: string; name: string; position: number; book: string | null };
type UnitRow = { id: string; group_id: string; name: string; position: number; book: string | null };
const toUnit = (r: UnitRow): Unit => ({ id: r.id, groupId: r.group_id, name: r.name, position: r.position, book: r.book });

// The unit made most recently in a group (Add words starts there), or null
// (a textbook course: the unit of its newest set, since all its units are made at the start)
export function latestUnitId(groupId: string): string | null {
  const on = db.getFirstSync<{ id: string }>(
    `SELECT d.unit_id AS id FROM textbook_days d JOIN units u ON u.id = d.unit_id WHERE d.group_id = ?
     ORDER BY d.set_id IS NULL, CASE WHEN d.set_id IS NULL THEN d.day ELSE -d.day END LIMIT 1`, [groupId]);
  if (on) return on.id;
  return db.getFirstSync<{ id: string }>('SELECT id FROM units WHERE group_id = ? ORDER BY created_at DESC LIMIT 1', [groupId])?.id ?? null;
}

// A group's units in order
export function listUnits(groupId: string): Unit[] {
  return db
    .getAllSync<UnitRow>('SELECT id, group_id, name, position, book FROM units WHERE group_id = ? ORDER BY position, created_at', [groupId])
    .map(toUnit);
}

// A group's books ("4A", "4B"), in the order their first unit appears
export function listBooks(groupId: string): string[] {
  return [...new Set(listUnits(groupId).map((u) => u.book).filter((b): b is string => !!b))];
}

// A folder becomes a course with its first unit or exam. That start is remembered until "Pause your other
// courses?" is answered (new-course.ts): the newest one only, each course once. Phone only: localStorage course.new
export function hasCourse(groupId: string): boolean {
  return !!db.getFirstSync('SELECT 1 AS x FROM units WHERE group_id = ? UNION ALL SELECT 1 FROM exams WHERE group_id = ? LIMIT 1', [groupId, groupId]);
}
type CourseStart = { ask: string | null; asked: string[] };
function courseStart(): CourseStart {
  try {
    return (JSON.parse(localStorage.getItem('course.new') ?? 'null') as CourseStart | null) ?? { ask: null, asked: [] };
  } catch {
    return { ask: null, asked: [] };
  }
}
export function noteCourseStart(groupId: string) { // call before adding the unit or exam
  const s = courseStart();
  if (!s.asked.includes(groupId) && !hasCourse(groupId)) localStorage.setItem('course.new', JSON.stringify({ ...s, ask: groupId }));
}
export const courseAsk = () => courseStart().ask;
export const courseAsked = (groupId: string) => localStorage.setItem('course.new', JSON.stringify({ ask: null, asked: [...courseStart().asked, groupId] }));

export function addUnit(groupId: string, name: string): Unit {
  noteCourseStart(groupId);
  const id = newId('un');
  const last = db.getFirstSync<{ p: number | null }>('SELECT MAX(position) AS p FROM units WHERE group_id = ?', [groupId])?.p;
  const position = (last ?? -1) + 1;
  const now = Date.now();
  db.runSync(
    'INSERT INTO units (id, group_id, name, position, quiz_date, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)',
    [id, groupId, name.trim(), position, now, now],
  );
  queueChange('unit', id, 'upsert');
  return { id, groupId, name: name.trim(), position, book: null };
}

function updateUnit(id: string, set: string, values: (string | number | null)[]) {
  db.runSync(`UPDATE units SET ${set}, updated_at = ? WHERE id = ?`, [...values, Date.now(), id]);
  queueChange('unit', id, 'upsert');
}

export function renameUnit(id: string, name: string) {
  if (name.trim()) updateUnit(id, 'name = ?', [name.trim()]);
}

// Puts a unit in a book ("4A"), or no book with null
export function setUnitBook(id: string, book: string | null) {
  updateUnit(id, 'book = ?', [book?.trim() || null]);
}

// Swaps places with the unit above or below it, then numbers the group's units 0, 1, 2…
export function moveUnit(id: string, direction: 'up' | 'down') {
  const unit = db.getFirstSync<{ group_id: string }>('SELECT group_id FROM units WHERE id = ?', [id]);
  if (!unit) return;
  const order = listUnits(unit.group_id);
  const i = order.findIndex((u) => u.id === id);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  db.withTransactionSync(() => {
    order.forEach((u, position) => {
      if (u.position !== position) updateUnit(u.id, 'position = ?', [position]);
    });
  });
}

// Exams that pick this unit by name (not through a book or "all units")
function examsWithUnit(unitId: string): { id: string; unitIds: string[]; books: string[] }[] {
  return db
    .getAllSync<{ id: string; unit_ids: string; books: string }>('SELECT id, unit_ids, books FROM exams WHERE unit_ids LIKE ?', [`%"${unitId}"%`])
    .map((r) => ({ id: r.id, unitIds: parseList(r.unit_ids), books: parseList(r.books) }))
    .filter((e) => e.unitIds.includes(unitId));
}

// Exams that only cover this unit (a unit's quiz): deleting the unit deletes them too
export function examsOnlyFor(unitId: string): string[] {
  return examsWithUnit(unitId).filter((e) => e.unitIds.length === 1 && e.books.length === 0).map((e) => e.id);
}

// Deletes a unit; its words move to "No unit" (words are never deleted here).
// Exams lose the unit; an exam that covered only this unit is deleted.
export function deleteUnit(id: string) {
  const wordIds = db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE unit_id = ?', [id]).map((r) => r.id);
  moveWordsToUnit(wordIds, null);
  const onlyThis = new Set(examsOnlyFor(id));
  for (const e of examsWithUnit(id)) {
    if (onlyThis.has(e.id)) {
      db.runSync('DELETE FROM exams WHERE id = ?', [e.id]);
      db.runSync('DELETE FROM homework_sessions WHERE unit_id = ?', [e.id]); // its exam review sessions
      queueChange('exam', e.id, 'delete');
    } else {
      db.runSync('UPDATE exams SET unit_ids = ?, updated_at = ? WHERE id = ?', [
        JSON.stringify(e.unitIds.filter((u) => u !== id)), Date.now(), e.id,
      ]);
      queueChange('exam', e.id, 'upsert');
    }
  }
  for (const set of listSets(id)) {
    db.runSync('DELETE FROM homework_sets WHERE id = ?', [set.id]);
    db.runSync('DELETE FROM homework_sessions WHERE unit_id = ?', [set.id]);
    queueChange('set', set.id, 'delete');
  }
  dropLinks('unit_id = ?', [id]); // linked words stay at home
  db.runSync('DELETE FROM units WHERE id = ?', [id]);
  db.runSync('DELETE FROM homework_sessions WHERE unit_id = ?', [id]);
  queueChange('unit', id, 'delete');
  dataChanged();
}

export function parseList(text: string): string[] {
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

// Moves words to a unit, or to "No unit" with null. Their voices stay: only the unit changes.
// They go into the given set of that unit, or else its newest set (one is made if it has none).
export function moveWordsToUnit(wordIds: string[], unitId: string | null, setId?: string) {
  const set = unitId ? (setId ?? newestSet(unitId)?.id ?? addSet(unitId).id) : null;
  db.withTransactionSync(() => {
    for (const wordId of wordIds) {
      db.runSync('UPDATE user_words SET unit_id = ?, set_id = ? WHERE id = ?', [unitId, set, wordId]);
      // Moved onto one of its linked places: that link isn't needed any more
      dropLinks('word_id = ? AND unit_id IS ? AND group_id = (SELECT group_id FROM user_words WHERE id = ?)', [wordId, unitId, wordId]);
      queueChange('word', wordId, 'upsert');
    }
  });
}

// Changes the track of words you added (built-in words are always Keep)
export function setTrack(wordIds: string[], track: Track) {
  db.withTransactionSync(() => {
    for (const wordId of wordIds) {
      const r = db.runSync('UPDATE user_words SET track = ? WHERE id = ? AND track != ?', [track, wordId, track]);
      if (r.changes) queueChange('word', wordId, 'upsert');
    }
  });
}

// ---------- 해요체 forms ----------

// Once (Dec 18): the first version missed 하다 / 되다 / 시키다 compounds (퇴근하다) and verbs like 들어오다, 데려가다, and
// saved them as "no form". Those are asked again.
if (!localStorage.getItem('haeyo.again')) {
  db.runSync(`UPDATE user_words SET haeyo = NULL WHERE haeyo = '' AND (word LIKE '%하다' OR word LIKE '%되다' OR word LIKE '%시키다' OR word LIKE '%오다' OR word LIKE '%가다')`);
  localStorage.setItem('haeyo.again', '1');
}

// Verbs and adjectives whose 해요체 form was never checked, newest first (Settings → Check 해요체 forms).
// Phrases and grammar patterns are left out: the dictionary has no forms for them.
export function uncheckedHaeyo(): { id: string; word: string; meaning: string }[] {
  return db.getAllSync(
    `SELECT id, word, meaning FROM user_words
     WHERE haeyo IS NULL AND word LIKE '%다' AND word NOT LIKE '% %' AND word NOT LIKE '-%' AND word NOT IN ('이다', '아니다')
       AND id NOT LIKE 'utest%' AND id NOT IN (SELECT word_id FROM pending_deletes)
       AND group_id NOT IN (SELECT group_id FROM pending_group_deletes)
     ORDER BY created_at DESC, id DESC`,
  );
}

export function haeyoChecked(id: string): boolean {
  return !!db.getFirstSync('SELECT 1 FROM user_words WHERE id = ? AND haeyo IS NOT NULL', [id]);
}

// Saves checked forms ('' = none, so it isn't asked again)
export function saveHaeyo(forms: { id: string; haeyo: string }[]) {
  db.withTransactionSync(() => {
    for (const f of forms) {
      const r = db.runSync('UPDATE user_words SET haeyo = ? WHERE id = ? AND haeyo IS NOT ?', [f.haeyo.trim(), f.id, f.haeyo.trim()]);
      if (r.changes) queueChange('word', f.id, 'upsert');
    }
  });
}

// ---------- Homework sets ----------

export type HomeworkSet = { id: string; groupId: string; unitId: string; name: string; position: number; day: number };
type SetRow = { id: string; group_id: string; unit_id: string; name: string; position: number; created_at: number };
const toSet = (r: SetRow): HomeworkSet => ({
  id: r.id, groupId: r.group_id, unitId: r.unit_id, name: r.name, position: r.position, day: localMidnight(r.created_at),
});

function localMidnight(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// A unit's sets in order
export function listSets(unitId: string): HomeworkSet[] {
  return db
    .getAllSync<SetRow>('SELECT * FROM homework_sets WHERE unit_id = ? ORDER BY position, created_at', [unitId])
    .map(toSet);
}

// Every set of a group, in order within each unit
export function listGroupSets(groupId: string): HomeworkSet[] {
  return db
    .getAllSync<SetRow>('SELECT * FROM homework_sets WHERE group_id = ? ORDER BY position, created_at', [groupId])
    .map(toSet);
}

export function getSet(id: string): HomeworkSet | null {
  const r = db.getFirstSync<SetRow>('SELECT * FROM homework_sets WHERE id = ?', [id]);
  return r ? toSet(r) : null;
}

function newestSet(unitId: string): HomeworkSet | null {
  const sets = listSets(unitId);
  return sets.length ? sets[sets.length - 1] : null;
}

// Starts the next set of a unit ("Set 3"). `at` = the set's day (now, unless sorting old words).
export function addSet(unitId: string, name?: string, at = Date.now()): HomeworkSet {
  const unit = db.getFirstSync<{ group_id: string }>('SELECT group_id FROM units WHERE id = ?', [unitId]);
  const id = newId('hs');
  const last = db.getFirstSync<{ p: number | null; n: number }>(
    'SELECT MAX(position) AS p, COUNT(*) AS n FROM homework_sets WHERE unit_id = ?', [unitId],
  );
  const position = (last?.p ?? -1) + 1;
  const setName = name?.trim() || t(`Set ${(last?.n ?? 0) + 1}`, `세트 ${(last?.n ?? 0) + 1}`);
  db.runSync(
    'INSERT INTO homework_sets (id, group_id, unit_id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, unit?.group_id ?? '', unitId, setName, position, at, Date.now()],
  );
  queueChange('set', id, 'upsert');
  return { id, groupId: unit?.group_id ?? '', unitId, name: setName, position, day: localMidnight(at) };
}

// The unit's set made today, or a new one
export function todaysSet(unitId: string): HomeworkSet {
  const today = localMidnight(Date.now());
  const sets = listSets(unitId);
  return sets.find((s) => s.day === today) ?? addSet(unitId);
}

function updateSet(id: string, set: string, values: (string | number | null)[]) {
  db.runSync(`UPDATE homework_sets SET ${set}, updated_at = ? WHERE id = ?`, [...values, Date.now(), id]);
  queueChange('set', id, 'upsert');
}

export function renameSet(id: string, name: string) {
  if (name.trim()) updateSet(id, 'name = ?', [name.trim()]);
}

// Swaps places with the set above or below it in its unit
export function moveSet(id: string, direction: 'up' | 'down') {
  const set = getSet(id);
  if (!set) return;
  const order = listSets(set.unitId);
  const i = order.findIndex((s) => s.id === id);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  db.withTransactionSync(() => {
    order.forEach((s, position) => {
      if (s.position !== position) updateSet(s.id, 'position = ?', [position]);
    });
  });
}

// Deletes a set; its words join the set before it (or after it, for the first set).
// A unit's only set can't be deleted (delete the unit instead).
// Returns a function that puts it back as it was (Undo), or null if it wasn't deleted.
export function deleteSet(id: string): (() => void) | null {
  const row = db.getFirstSync<SetRow & { updated_at: number }>('SELECT * FROM homework_sets WHERE id = ?', [id]);
  if (!row) return null;
  const order = listSets(row.unit_id);
  const i = order.findIndex((s) => s.id === id);
  const into = order[i - 1] ?? order[i + 1];
  if (!into) return null;
  const wordIds = db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE set_id = ?', [id]).map((r) => r.id);
  const sessions = db.getAllSync<Record<string, string | number | null>>('SELECT * FROM homework_sessions WHERE unit_id = ?', [id]);
  moveWordsToUnit(wordIds, row.unit_id, into.id);
  for (const { id: lid } of db.getAllSync<{ id: string }>('SELECT id FROM word_links WHERE set_id = ?', [id])) { // linked words join it too
    db.runSync('UPDATE word_links SET set_id = ? WHERE id = ?', [into.id, lid]);
    queueChange('link', lid, 'upsert');
  }
  db.runSync('DELETE FROM homework_sets WHERE id = ?', [id]);
  db.runSync('DELETE FROM homework_sessions WHERE unit_id = ?', [id]);
  queueChange('set', id, 'delete');
  return () => {
    if (!db.getFirstSync('SELECT 1 FROM units WHERE id = ?', [row.unit_id])) return; // its unit is gone
    db.runSync(
      'INSERT OR REPLACE INTO homework_sets (id, group_id, unit_id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.group_id, row.unit_id, row.name, row.position, row.created_at, Date.now()],
    );
    queueChange('set', id, 'upsert');
    const still = db.getAllSync<{ id: string }>(
      `SELECT id FROM user_words WHERE unit_id = ? AND id IN (${wordIds.map(() => '?').join(', ') || "''"})`, [row.unit_id, ...wordIds],
    ).map((r) => r.id); // words moved elsewhere or deleted since then stay where they are
    moveWordsToUnit(still, row.unit_id, id);
    for (const sRow of sessions) {
      const cols = Object.keys(sRow);
      db.runSync(
        `INSERT OR REPLACE INTO homework_sessions (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map((c) => sRow[c]),
      );
    }
  };
}

// Every word in a unit belongs to a set. Words without one (all words in units, the first time
// this runs) are sorted into sets by the day they were added: Set 1 = the first day, and so on.
function sortWordsIntoSets() {
  const loose = db.getAllSync<{ id: string; unit_id: string; created_at: number }>(
    `SELECT w.id, w.unit_id, w.created_at FROM user_words w JOIN units u ON u.id = w.unit_id
     WHERE w.set_id IS NULL ORDER BY w.created_at`,
  );
  if (!loose.length) return;
  db.withTransactionSync(() => {
    for (const w of loose) {
      const day = localMidnight(w.created_at);
      const set = listSets(w.unit_id).find((s) => s.day === day) ?? addSet(w.unit_id, undefined, w.created_at);
      db.runSync('UPDATE user_words SET set_id = ? WHERE id = ?', [set.id, w.id]);
      queueChange('word', w.id, 'upsert');
    }
  });
}
sortWordsIntoSets();

// ---------- Editing and deleting ----------
// Built-in words (from words.json) can't be changed inside the app bundle, so edits and
// deletions of those are saved here as "overrides". Words you added in the app are edited directly.
db.execSync(`
  CREATE TABLE IF NOT EXISTS word_overrides (
    word_id TEXT PRIMARY KEY NOT NULL,
    word TEXT,
    meaning TEXT,
    sentence_ko TEXT,
    sentence_en TEXT,
    deleted INTEGER NOT NULL DEFAULT 0
  );
`);

// haeyo: missing = leave it as it is (a changed word is then checked again), null = not checked, '' = none
export type WordEdit = { word: string; meaning: string; sentenceKo: string; sentenceEn: string; haeyo?: string | null };
type OverrideRow = { word_id: string; word: string | null; meaning: string | null; sentence_ko: string | null; sentence_en: string | null; deleted: number };

export function listOverrides(): Map<string, OverrideRow> {
  return new Map(db.getAllSync<OverrideRow>('SELECT * FROM word_overrides').map((r) => [r.word_id, r]));
}

export function isUserWord(id: string): boolean {
  return !!db.getFirstSync('SELECT 1 FROM user_words WHERE id = ?', [id]);
}

export function isUserGroup(id: string): boolean {
  return !!db.getFirstSync('SELECT 1 FROM user_groups WHERE id = ?', [id]);
}

export function saveWordEdit(id: string, e: WordEdit) {
  const v = [e.word.trim(), e.meaning.trim(), e.sentenceKo.trim(), e.sentenceEn.trim()];
  const old = db.getFirstSync<Row>('SELECT * FROM user_words WHERE id = ?', [id]);
  if (old) {
    const sentenceChanged = v[2] !== old.sentence_ko;
    // The edit screen shows the automatic translation; saving it unchanged doesn't make it yours
    if (!old.sentence_en && old.sentence_en_auto && v[3] === old.sentence_en_auto.trim()) v[3] = '';
    const haeyo = e.haeyo !== undefined ? (e.haeyo?.trim() ?? null) : v[0] === old.word ? old.haeyo : null;
    db.runSync(
      `UPDATE user_words SET word = ?, meaning = ?, sentence_ko = ?, sentence_en = ?, haeyo = ?,
         sentence_en_auto = CASE WHEN ? THEN NULL ELSE sentence_en_auto END WHERE id = ?`,
      [...v, haeyo, sentenceChanged ? 1 : 0, id],
    );
    // New text: the recordings no longer match (phone voice until Supabase makes new ones)
    if (sentenceChanged || v[0] !== old.word) forgetAudio(id);
    queueChange('word', id, 'upsert');
  } else {
    db.runSync(
      `INSERT INTO word_overrides (word_id, word, meaning, sentence_ko, sentence_en, deleted) VALUES (?, ?, ?, ?, ?, 0)
       ON CONFLICT(word_id) DO UPDATE SET word = excluded.word, meaning = excluded.meaning,
         sentence_ko = excluded.sentence_ko, sentence_en = excluded.sentence_en, deleted = 0`,
      [id, ...v],
    );
    queueChange('edit', id, 'upsert');
  }
}

// ---------- Deleting with Undo ----------
// deleteWordSoon hides a word straight away but only really deletes it (with its progress,
// voices and tricky history) after the Undo time. Until then undoDeleteWord brings it back untouched.
// Waiting deletes are kept in SQLite, so a word deleted just before the app closed is deleted at the next launch.
db.execSync(`
  CREATE TABLE IF NOT EXISTS pending_deletes (
    word_id TEXT PRIMARY KEY NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_group_deletes (
    group_id TEXT PRIMARY KEY NOT NULL,
    at INTEGER NOT NULL
  );
`);
const DELETE_AFTER_MS = 10_000; // a little longer than the Undo bar shows

export function pendingDeletes(): Set<string> {
  return new Set(db.getAllSync<{ word_id: string }>('SELECT word_id FROM pending_deletes').map((r) => r.word_id));
}

export function deleteWordSoon(id: string) {
  db.runSync('INSERT OR REPLACE INTO pending_deletes (word_id, at) VALUES (?, ?)', [id, Date.now()]);
  dataChanged(); // getGroups() leaves it out from now on
  setTimeout(finishDeletes, DELETE_AFTER_MS + 100);
}

export function undoDeleteWord(id: string) {
  db.runSync('DELETE FROM pending_deletes WHERE word_id = ?', [id]);
  dataChanged();
}

// Groups work the same way: deleteGroupSoon hides the group (listUserGroups / getGroups leave it
// out), undoDeleteGroup brings it back, and it's really deleted (deleteUserGroup) after the Undo time.
export function deleteGroupSoon(id: string) {
  db.runSync('INSERT OR REPLACE INTO pending_group_deletes (group_id, at) VALUES (?, ?)', [id, Date.now()]);
  dataChanged();
  setTimeout(finishDeletes, DELETE_AFTER_MS + 100);
}

export function undoDeleteGroup(id: string) {
  db.runSync('DELETE FROM pending_group_deletes WHERE group_id = ?', [id]);
  dataChanged();
}

// Really deletes the words and groups whose Undo time has passed
function finishDeletes(all = false) {
  const groupsDue = db.getAllSync<{ group_id: string }>(
    'SELECT group_id FROM pending_group_deletes WHERE at <= ?', [all ? Number.MAX_SAFE_INTEGER : Date.now() - DELETE_AFTER_MS],
  );
  for (const { group_id } of groupsDue) {
    db.runSync('DELETE FROM pending_group_deletes WHERE group_id = ?', [group_id]);
    deleteUserGroup(group_id);
  }
  const due = db.getAllSync<{ word_id: string }>(
    'SELECT word_id FROM pending_deletes WHERE at <= ?', [all ? Number.MAX_SAFE_INTEGER : Date.now() - DELETE_AFTER_MS],
  );
  for (const { word_id } of due) {
    db.runSync('DELETE FROM pending_deletes WHERE word_id = ?', [word_id]);
    deleteWord(word_id);
  }
}

// Removes the word and its progress
export function deleteWord(id: string) {
  if (isUserWord(id)) {
    db.runSync('DELETE FROM user_words WHERE id = ?', [id]);
    dropLinks('word_id = ?', [id]); // every place goes with it
    forgetAudio(id);
    queueChange('word', id, 'delete');
  } else {
    db.runSync('INSERT INTO word_overrides (word_id, deleted) VALUES (?, 1) ON CONFLICT(word_id) DO UPDATE SET deleted = 1', [id]);
    queueChange('edit', id, 'upsert');
  }
  resetWords([id]);
  queueChange('tricky', id, 'delete'); // resetWords removed its tricky history
}

// Removes a group you created in the app, its words, and their progress
export function deleteUserGroup(id: string) {
  // One word in two units: a word of this course that's also in another course moves its home there
  // (its oldest link out of here), so the word, its card and its progress stay
  const moved = new Set<string>();
  for (const l of db.getAllSync<LinkRow>(
    'SELECT * FROM word_links WHERE group_id != ? AND word_id IN (SELECT id FROM user_words WHERE group_id = ?) ORDER BY created_at, id', [id, id],
  )) {
    if (moved.has(l.word_id)) continue;
    moved.add(l.word_id);
    db.runSync('UPDATE user_words SET group_id = ?, unit_id = ?, set_id = ? WHERE id = ?', [l.group_id, l.unit_id, l.set_id, l.word_id]);
    db.runSync('DELETE FROM word_links WHERE id = ?', [l.id]);
    queueChange('link', l.id, 'delete');
    queueChange('word', l.word_id, 'upsert');
  }
  removeTextbookPlan(id); // keeps the words you had before a textbook course started
  const ids = db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE group_id = ?', [id]).map((r) => r.id);
  const unitIds = db.getAllSync<{ id: string }>('SELECT id FROM units WHERE group_id = ?', [id]).map((r) => r.id);
  const examIds = db.getAllSync<{ id: string }>('SELECT id FROM exams WHERE group_id = ?', [id]).map((r) => r.id);
  const setIds = db.getAllSync<{ id: string }>('SELECT id FROM homework_sets WHERE group_id = ?', [id]).map((r) => r.id);
  const eventIds = db.getAllSync<{ id: string }>('SELECT id FROM course_events WHERE group_id = ?', [id]).map((r) => r.id);
  db.runSync('DELETE FROM user_words WHERE group_id = ?', [id]);
  // Links into this group, and the links of its deleted words
  dropLinks('group_id = ? OR word_id NOT IN (SELECT id FROM user_words)', [id]);
  db.runSync('DELETE FROM homework_sets WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM units WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM exams WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM course_events WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM homework_sessions WHERE group_id = ?', [id]);
  const hadSettings = !!db.getFirstSync('SELECT 1 FROM course_settings WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM course_settings WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM user_groups WHERE id = ?', [id]);
  for (const wordId of ids) {
    forgetAudio(wordId);
    queueChange('word', wordId, 'delete');
    queueChange('tricky', wordId, 'delete');
  }
  for (const examId of examIds) queueChange('exam', examId, 'delete');
  for (const eventId of eventIds) queueChange('event', eventId, 'delete');
  for (const setId of setIds) queueChange('set', setId, 'delete');
  for (const unitId of unitIds) queueChange('unit', unitId, 'delete');
  if (hadSettings) queueChange('course', id, 'delete');
  queueChange('group', id, 'delete');
  resetWords(ids);
}

// A textbook course (lib/textbook.ts) is being deleted: its plan goes, and what you had before it stays.
// (Words only linked into it aren't touched at all: their home is elsewhere.)
function removeTextbookPlan(groupId: string) {
  const plan = db.getFirstSync<{ created_at: number }>('SELECT created_at FROM textbook_plans WHERE group_id = ?', [groupId]);
  if (!plan) return;
  const days = db.getAllSync<{ id: string; moved: string | null }>('SELECT id, moved FROM textbook_days WHERE group_id = ?', [groupId]);
  // Starter words it took over: the built-in word is back, with the progress made since
  for (const d of days) {
    for (const [copy, original] of Object.entries(JSON.parse(d.moved ?? '{}') as Record<string, string>)) {
      if (!isUserWord(copy)) continue; // you deleted it yourself
      const card = db.getFirstSync<{ fsrs: string; due: number }>('SELECT fsrs, due FROM cards WHERE word_id = ?', [copy]);
      if (card) db.runSync('INSERT INTO cards (word_id, fsrs, due) VALUES (?, ?, ?) ON CONFLICT(word_id) DO UPDATE SET fsrs = excluded.fsrs, due = excluded.due', [original, card.fsrs, card.due]);
      db.runSync('UPDATE word_overrides SET deleted = 0 WHERE word_id = ?', [original]);
      queueChange('edit', original, 'upsert');
    }
  }
  // Older words that live in it now (moved here from another course): a folder of their own
  const older = db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE group_id = ? AND created_at < ?', [groupId, plan.created_at]).map((r) => r.id);
  if (older.length) {
    const name = db.getFirstSync<{ name: string }>('SELECT name FROM user_groups WHERE id = ?', [groupId])?.name ?? '';
    const folder = addUserGroup(t(`Kept from ${name}`, `${name}에서 남긴 단어`)).id;
    for (const wordId of older) {
      db.runSync('UPDATE user_words SET group_id = ?, unit_id = NULL, set_id = NULL WHERE id = ?', [folder, wordId]);
      queueChange('word', wordId, 'upsert');
    }
  }
  db.runSync('DELETE FROM textbook_days WHERE group_id = ?', [groupId]);
  db.runSync('DELETE FROM textbook_plans WHERE group_id = ?', [groupId]);
  for (const d of days) queueChange('textday', d.id, 'delete');
  queueChange('textbook', groupId, 'delete');
}

// Deletes that were waiting when the app closed
finishDeletes(true);
