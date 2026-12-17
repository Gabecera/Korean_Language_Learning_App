// Report card check 3: a fresh phone (empty database, nothing in localStorage) restores the bot's
// backup with the app's own restore code, then every card's FSRS data is compared with the phone
// the run left behind. Only the email step is faked: the 6-digit code ('000000') signs in with the
// bot's password instead (fakes/supabase.mjs). Download and restore are restore.ts as it is.
import Database from 'better-sqlite3';
import { join } from 'node:path';
import { botAccount } from './fakes/supabase.mjs';
import { applyRestore, confirmRestoreCode } from '../../../src/lib/restore';
import { db } from '../../../src/lib/db';

const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const canon = (json) => {
  try {
    return JSON.stringify(sortKeys(JSON.parse(json)));
  } catch {
    return String(json);
  }
};
const COUNT_TABLES = ['user_groups', 'units', 'homework_sets', 'user_words', 'word_links', 'exams', 'tricky_words', 'review_log', 'homework_sessions', 'homework_done'];

export async function restoreCheck() {
  const orig = new Database(join(process.env.SIM_ORIG_DB_DIR, 'flashcards.db'), { readonly: true });
  const original = orig.prepare('SELECT word_id, fsrs, due FROM cards').all();
  const out = { cards: { original: original.length, restored: 0, matched: 0, mismatched: [], missing: [] }, tables: [], before: 0 };
  out.before = db.getFirstSync('SELECT COUNT(*) AS n FROM cards').n; // a wiped phone: 0
  const code = await confirmRestoreCode(botAccount().email, '000000');
  if (!code.ok) return { ...out, error: `confirmRestoreCode: ${code.message}` };
  out.summary = code.value.summary;
  const applied = await applyRestore();
  if (!applied.ok) return { ...out, error: `applyRestore: ${applied.message}` };

  const restored = new Map(db.getAllSync('SELECT word_id, fsrs, due FROM cards').map((r) => [r.word_id, r]));
  out.cards.restored = restored.size;
  for (const c of original) {
    const r = restored.get(c.word_id);
    if (!r) out.cards.missing.push(c.word_id);
    else if (canon(r.fsrs) !== canon(c.fsrs) || Number(r.due) !== Number(c.due)) {
      out.cards.mismatched.push({ word: c.word_id, before: { fsrs: canon(c.fsrs), due: c.due }, after: { fsrs: canon(r.fsrs), due: r.due } });
    } else out.cards.matched++;
  }
  out.cards.mismatched = out.cards.mismatched.slice(0, 5);
  out.cards.mismatchCount = original.length - out.cards.matched - out.cards.missing.length;
  out.cards.missing = out.cards.missing.slice(0, 5);
  for (const t of COUNT_TABLES) {
    out.tables.push({ table: t, before: orig.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, after: db.getFirstSync(`SELECT COUNT(*) AS n FROM ${t}`).n });
  }
  orig.close();
  return out;
}
