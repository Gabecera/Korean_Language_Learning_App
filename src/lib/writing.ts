import { db } from './db';
import { getCourseSettings } from './course-settings';
import { getGroups } from './groups';
import { nowTricky } from './tricky';
import { getSet, isUserGroup } from './user-words';
import { queueChange } from './sync';
import { runChecks, type OfflineChecks, type WritingFormat, type WritingStyle } from './writing-check';

// Writing practice (Part 1, docs/plans/writing-practice.md): write with a few of your words.
// SQLite writing_entries, backed up to Supabase user_writing (outbox kind 'writing').
// One draft per scope (a homework set, unit, 'none' or 'tricky:…'); the word chips are fixed
// when the draft starts. Drafts are backed up when you leave the screen, finished pieces right away.
// ai_feedback (Part 2, lib/writing-ai.ts) is never sent from the phone; the check-writing function saves its own copy.

// The table writing_entries is made in db.ts (sync.ts reads it before this file may load).

export type WritingStatus = 'draft' | 'finished' | 'waiting' | 'checked';
export type ChipWord = { id: string; word: string };
export type WritingEntry = {
  id: string;
  groupId: string;
  unitId: string | null;
  setId: string | null;
  scope: string;
  format: WritingFormat;
  style: WritingStyle;
  prompt: string;
  words: ChipWord[];
  text: string;
  checks: OfflineChecks | null;
  status: WritingStatus;
  secondsSpent: number;
  againOf: string | null; // Write again: the piece this is another try of (phone only)
  createdAt: number;
  updatedAt: number;
};

type Row = {
  id: string; group_id: string; unit_id: string | null; set_id: string | null; scope: string; format: string;
  style: string; prompt: string; words: string; text: string; offline_checks: string | null; ai_feedback: string | null;
  status: string; seconds_spent: number; created_at: number; updated_at: number; again_of: string | null;
};

function parse<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

const toEntry = (r: Row): WritingEntry => ({
  id: r.id,
  groupId: r.group_id,
  unitId: r.unit_id,
  setId: r.set_id,
  scope: r.scope,
  format: r.format === 'sentences' ? 'sentences' : 'paragraph',
  style: r.style === 'handa' ? 'handa' : 'haeyo',
  prompt: r.prompt,
  words: parse<ChipWord[]>(r.words, []),
  text: r.text,
  checks: parse<OfflineChecks | null>(r.offline_checks, null),
  status: r.status as WritingStatus,
  secondsSpent: r.seconds_spent,
  againOf: r.again_of ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const newId = () => `wr${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function getEntry(id: string): WritingEntry | null {
  const r = db.getFirstSync<Row>('SELECT * FROM writing_entries WHERE id = ?', [id]);
  return r ? toEntry(r) : null;
}

export function draftFor(groupId: string, scope: string): WritingEntry | null {
  const r = db.getFirstSync<Row>(
    `SELECT * FROM writing_entries WHERE group_id = ? AND scope = ? AND status = 'draft' ORDER BY updated_at DESC LIMIT 1`,
    [groupId, scope],
  );
  return r ? toEntry(r) : null;
}

// Newest first. unitId narrows to one unit (its sets included).
export function listEntries(groupId: string, unitId?: string | null): WritingEntry[] {
  const rows = unitId === 'none'
    ? db.getAllSync<Row>(`SELECT * FROM writing_entries WHERE group_id = ? AND scope = 'none' ORDER BY created_at DESC`, [groupId])
    : unitId
    ? db.getAllSync<Row>('SELECT * FROM writing_entries WHERE group_id = ? AND unit_id = ? ORDER BY created_at DESC', [groupId, unitId])
    : db.getAllSync<Row>('SELECT * FROM writing_entries WHERE group_id = ? ORDER BY created_at DESC', [groupId]);
  return rows.map(toEntry);
}

export function writingCount(groupId: string): number {
  return db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM writing_entries WHERE group_id = ?', [groupId])?.n ?? 0;
}

// Word ids that were chips in earlier writing (any course)
function usedBefore(): Set<string> {
  const used = new Set<string>();
  for (const r of db.getAllSync<{ words: string }>('SELECT words FROM writing_entries')) {
    for (const w of parse<ChipWord[]>(r.words, [])) used.add(w.id);
  }
  return used;
}

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Words never written with come first, then the rest; random within each
export function pickChips(pool: ChipWord[], count: number): ChipWord[] {
  const used = usedBefore();
  const fresh = shuffle(pool.filter((w) => !used.has(w.id)));
  const old = shuffle(pool.filter((w) => used.has(w.id)));
  return [...fresh, ...old].slice(0, count);
}

export type WritingScope = { groupId: string; unitId: string | null; setId: string | null; scope: string };

// The scope's draft, or a new one with chips picked from the pool (course settings: style, format, chip count)
export function startOrResume(s: WritingScope, pool: ChipWord[], fixedWords = false): WritingEntry {
  const draft = draftFor(s.groupId, s.scope);
  if (draft) return draft;
  const cs = getCourseSettings(s.groupId);
  const words = fixedWords ? pool.slice(0, 12) : pickChips(pool, cs.writingChips);
  return create(s, words, cs.writingStyle, cs.writingFormat);
}

// Write again: a new draft with the same words (the old piece stays as it was)
export function writeAgain(id: string): WritingEntry | null {
  const old = getEntry(id);
  if (!old) return null;
  const draft = draftFor(old.groupId, old.scope);
  if (draft) return draft;
  const next = create(old, old.words, old.style, old.format);
  db.runSync('UPDATE writing_entries SET again_of = ? WHERE id = ?', [id, next.id]);
  return { ...next, againOf: id };
}

function create(s: WritingScope, words: ChipWord[], style: WritingStyle, format: WritingFormat): WritingEntry {
  const now = Date.now();
  const id = newId();
  db.runSync(
    `INSERT INTO writing_entries (id, group_id, unit_id, set_id, scope, format, style, words, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, s.groupId, s.unitId, s.setId, s.scope, format, style, JSON.stringify(words), now, now],
  );
  return getEntry(id)!;
}

// Autosave (phone only; the backup happens on leaveDraft / finishEntry)
export function saveDraft(id: string, change: { text?: string; style?: WritingStyle; seconds?: number }) {
  const e = getEntry(id);
  if (!e) return;
  const text = change.text ?? e.text;
  const style = change.style ?? e.style;
  const checks = runChecks(text, style, e.format, e.words.length);
  db.runSync(
    'UPDATE writing_entries SET text = ?, style = ?, offline_checks = ?, seconds_spent = ?, updated_at = ? WHERE id = ?',
    [text, style, JSON.stringify(checks), change.seconds ?? e.secondsSpent, Date.now(), id],
  );
}

// Leaving the writing screen: back up the draft, or drop it if nothing was written
export function leaveDraft(id: string) {
  const e = getEntry(id);
  if (!e || e.status !== 'draft') return;
  if (!e.text.trim()) {
    db.runSync('DELETE FROM writing_entries WHERE id = ?', [id]);
    queueChange('writing', id, 'delete');
    return;
  }
  queueChange('writing', id, 'upsert');
}

export function finishEntry(id: string) {
  db.runSync(`UPDATE writing_entries SET status = 'finished', updated_at = ? WHERE id = ?`, [Date.now(), id]);
  queueChange('writing', id, 'upsert');
}

// Deletes a piece; returns a function that puts it back (for Undo)
export function deleteEntry(id: string): () => void {
  const row = db.getFirstSync<Row>('SELECT * FROM writing_entries WHERE id = ?', [id]);
  db.runSync('DELETE FROM writing_entries WHERE id = ?', [id]);
  queueChange('writing', id, 'delete');
  return () => {
    if (!row) return;
    const cols = Object.keys(row) as (keyof Row)[];
    db.runSync(
      `INSERT OR REPLACE INTO writing_entries (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => row[c]),
    );
    queueChange('writing', id, 'upsert');
  };
}

// Where a Write button goes for a homework pile (a set id, unit id or 'none'), following the
// course's "Words come from" setting: the set, its whole unit, or the course's tricky words.
export function writeHref(groupId: string, key: string): string | null {
  const group = getGroups().find((g) => g.id === groupId);
  if (!group || !isUserGroup(groupId)) return null;
  const set = getSet(key);
  const unitId = set ? set.unitId : key;
  const from = getCourseSettings(groupId).writingWords;
  if (from === 'tricky') {
    const tricky = nowTricky();
    const ids = group.words.filter((w) => tricky.has(w.id)).map((w) => w.id);
    if (ids.length >= 3) return `/write?group=${groupId}&scope=tricky:course&ids=${ids.join(',')}`;
  }
  if (set && from === 'set' && group.words.some((w) => w.setId === set.id)) return `/write?group=${groupId}&set=${set.id}`;
  if (group.words.some((w) => (unitId === 'none' ? !w.unitId : w.unitId === unitId))) return `/write?group=${groupId}&unit=${unitId}`;
  return null;
}

// A course's newest Write: the pile you did homework on last, else its newest set
export function courseWriteHref(groupId: string): string | null {
  const sessions = db.getAllSync<{ unit_id: string }>(
    `SELECT unit_id FROM homework_sessions WHERE group_id = ? AND kind = 'unit' ORDER BY updated_at DESC LIMIT 20`, [groupId],
  );
  for (const s of sessions) {
    const href = writeHref(groupId, s.unit_id);
    if (href) return href;
  }
  const g = getGroups().find((x) => x.id === groupId);
  const w = g && [...g.words].reverse().find((x) => x.setId);
  return w?.setId ? writeHref(groupId, w.setId) : g?.words.length ? writeHref(groupId, 'none') : null;
}

// The course Home's Writing tile opens: the last one you wrote in or did homework for
export function latestWritingGroup(): string | null {
  const ids = new Set(getGroups().filter((g) => isUserGroup(g.id)).map((g) => g.id));
  const recent = db.getAllSync<{ group_id: string }>(
    `SELECT group_id FROM (
       SELECT group_id, updated_at AS t FROM writing_entries
       UNION ALL SELECT group_id, updated_at AS t FROM homework_sessions WHERE kind = 'unit'
     ) ORDER BY t DESC LIMIT 50`,
  );
  return recent.find((r) => ids.has(r.group_id))?.group_id ?? [...ids].pop() ?? null;
}
