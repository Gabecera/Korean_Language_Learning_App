import { db, resetWords } from './db';
import { queueChange } from './sync';
import type { Group, Word } from '../data/words';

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

type Row = { id: string; group_id: string; word: string; meaning: string; sentence_ko: string; sentence_en: string };

export function listUserGroups(): { id: string; name: string }[] {
  return db.getAllSync('SELECT id, name FROM user_groups ORDER BY created_at');
}

export function listUserWords(): (Word & { groupId: string })[] {
  return db
    .getAllSync<Row>('SELECT id, group_id, word, meaning, sentence_ko, sentence_en FROM user_words ORDER BY created_at')
    .map((r) => ({ id: r.id, groupId: r.group_id, word: r.word, meaning: r.meaning, sentenceKo: r.sentence_ko, sentenceEn: r.sentence_en }));
}

// Timestamp plus a few random characters, so words added in the same millisecond
// (pasting a list) still get different ids
function newId(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function addUserGroup(name: string): Group {
  const id = newId('ug');
  db.runSync('INSERT INTO user_groups (id, name, created_at) VALUES (?, ?, ?)', [id, name.trim(), Date.now()]);
  queueChange('group', id, 'upsert');
  return { id, name: name.trim(), words: [] };
}

export function addUserWord(groupId: string, w: Omit<Word, 'id'> & { level?: string }): Word {
  const id = newId('u');
  db.runSync(
    'INSERT INTO user_words (id, group_id, word, meaning, sentence_ko, sentence_en, level, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, groupId, w.word.trim(), w.meaning.trim(), w.sentenceKo.trim(), w.sentenceEn.trim(), w.level ?? null, Date.now()],
  );
  queueChange('word', id, 'upsert');
  return { id, word: w.word, meaning: w.meaning, sentenceKo: w.sentenceKo, sentenceEn: w.sentenceEn };
}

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

export type WordEdit = { word: string; meaning: string; sentenceKo: string; sentenceEn: string };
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
  if (isUserWord(id)) {
    db.runSync('UPDATE user_words SET word = ?, meaning = ?, sentence_ko = ?, sentence_en = ? WHERE id = ?', [...v, id]);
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

// Removes the word and its progress
export function deleteWord(id: string) {
  if (isUserWord(id)) {
    db.runSync('DELETE FROM user_words WHERE id = ?', [id]);
    queueChange('word', id, 'delete');
  } else {
    db.runSync('INSERT INTO word_overrides (word_id, deleted) VALUES (?, 1) ON CONFLICT(word_id) DO UPDATE SET deleted = 1', [id]);
    queueChange('edit', id, 'upsert');
  }
  resetWords([id]);
}

// Removes a group you created in the app, its words, and their progress
export function deleteUserGroup(id: string) {
  const ids = db.getAllSync<{ id: string }>('SELECT id FROM user_words WHERE group_id = ?', [id]).map((r) => r.id);
  db.runSync('DELETE FROM user_words WHERE group_id = ?', [id]);
  db.runSync('DELETE FROM user_groups WHERE id = ?', [id]);
  for (const wordId of ids) queueChange('word', wordId, 'delete');
  queueChange('group', id, 'delete');
  resetWords(ids);
}
