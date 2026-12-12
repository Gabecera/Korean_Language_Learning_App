import { groups as builtIn } from '../data/words';
import { dataChanged } from './data-version';
import { db, resetWords } from './db';

// Stress test (development builds only, from Settings → Developer tools): 50 groups × 40 words on this
// phone. Written straight to SQLite without queueChange, so nothing is uploaded to Supabase.
// They're dated 30 days ago, so the background hanja lookup leaves them alone.
// Ids start with "ugtest"/"utest" so they can all be removed again.
const GROUPS = 50;
const WORDS = 40;

export function addTestGroups() {
  const source = builtIn.flatMap((g) => g.words);
  const t = Date.now() - 30 * 24 * 60 * 60 * 1000;
  db.withTransactionSync(() => {
    for (let g = 0; g < GROUPS; g++) {
      const groupId = `ugtest${String(g).padStart(2, '0')}`;
      db.runSync('INSERT OR IGNORE INTO user_groups (id, name, created_at) VALUES (?, ?, ?)', [groupId, `Test group ${g + 1}`, t + g]);
      for (let i = 0; i < WORDS; i++) {
        const w = source[(g * WORDS + i) % source.length];
        db.runSync(
          `INSERT OR IGNORE INTO user_words (id, group_id, word, meaning, sentence_ko, sentence_en, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`utest${g}x${i}`, groupId, w.word, w.meaning, w.sentenceKo, w.sentenceEn, t + g],
        );
      }
    }
  });
  dataChanged();
}

export function testGroupCount(): number {
  return db.getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM user_groups WHERE id LIKE 'ugtest%'`)?.n ?? 0;
}

export function removeTestGroups() {
  const ids = db.getAllSync<{ id: string }>(`SELECT id FROM user_words WHERE id LIKE 'utest%'`).map((r) => r.id);
  db.withTransactionSync(() => {
    db.runSync(`DELETE FROM user_words WHERE id LIKE 'utest%'`);
    db.runSync(`DELETE FROM homework_sessions WHERE group_id LIKE 'ugtest%'`);
    db.runSync(`DELETE FROM homework_sets WHERE group_id LIKE 'ugtest%'`);
    db.runSync(`DELETE FROM units WHERE group_id LIKE 'ugtest%'`);
    db.runSync(`DELETE FROM user_groups WHERE id LIKE 'ugtest%'`);
    // In case one was edited or moved while testing: don't upload it
    db.runSync(`DELETE FROM sync_queue WHERE row_id LIKE 'utest%' OR row_id LIKE 'ugtest%'`);
  });
  resetWords(ids);
  dataChanged();
}
