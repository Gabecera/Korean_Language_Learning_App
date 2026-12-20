import { File, Paths } from 'expo-file-system';
import type { Session } from '@supabase/supabase-js';

import { dataChanged } from './data-version';
import { db } from './db';
import { supabase } from './supabase';
import { pauseSync, resumeSync } from './sync';
import { getCaptchaToken } from './captcha';
import { viewing } from './viewer/state';
import { t as tr } from './i18n';

// Sign-in + progress backup Part 3: restore everything from your account's backup.
//
// 1. sendRestoreCode(email): a 6-digit code by email (only for an account that exists)
// 2. confirmRestoreCode(email, code): backups pause, the phone signs in to that account and
//    downloads the whole backup into memory → a summary to show
// 3. applyRestore(): saves a copy of the phone's data (before-restore.db), then replaces the
//    phone's copy in one transaction. Or cancelRestore(): back to the login the phone had.
// 4. undoRestore(): puts the saved copy back and backs it up to the account.
//
// Not in the backup (stays as it is on this phone, or refills by itself): voices, hanja cache,
// last voices heard, hidden voices, reports, Not now choices, prep marks, quiz misses, readiness
// history, mastery clips.

type Row = Record<string, unknown>;
export type Backup = {
  userId: string;
  sameAccount: boolean; // the account this phone was already using
  tables: Record<string, Row[]>;
  logDevice: string | null; // the phone whose answer numbering this phone takes over
  summary: { groups: number; words: number; studied: number; answers: number; exams: number; writing: number };
  phoneWords: number; // words on this phone now (they're replaced)
};

let pending: { backup: Backup; oldSession: Session | null } | null = null;

export type Result<T = true> = { ok: true; value: T } | { ok: false; message: string };
const fail = (message: string) => ({ ok: false as const, message });

export async function sendRestoreCode(email: string): Promise<Result> {
  if (!supabase) return fail(tr('Backups are off (Supabase keys missing).', '백업이 꺼져 있어요 (Supabase 키가 없어요).'));
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return fail(tr('That doesn’t look like an email address.', '이메일 주소가 아닌 것 같아요.'));
  const captchaToken = await getCaptchaToken();
  const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false, captchaToken } });
  if (error) {
    if (error.code === 'otp_disabled' || error.code === 'user_not_found' || /signups not allowed/i.test(error.message)) {
      return fail(tr('No account with that email. Add your email on the phone that has your words first.', '이 이메일로 된 계정이 없어요. 먼저 단어가 있는 휴대폰에서 이메일을 추가하세요.'));
    }
    return fail(explain(error));
  }
  return { ok: true, value: true };
}

export async function confirmRestoreCode(email: string, code: string): Promise<Result<Backup>> {
  if (!supabase) return fail(tr('Backups are off (Supabase keys missing).', '백업이 꺼져 있어요 (Supabase 키가 없어요).'));
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return fail(tr('The code is the 6 numbers in the email.', '코드는 이메일에 있는 숫자 6자리예요.'));

  const { data: before } = await supabase.auth.getSession();
  const oldSession = before.session;
  await pauseSync(); // nothing on this phone may go to the other account before it's replaced
  // If the app closes before Restore or Cancel, the next launch goes back to this login
  localStorage.setItem('restore.oldSession', oldSession
    ? JSON.stringify({ access_token: oldSession.access_token, refresh_token: oldSession.refresh_token })
    : 'none');
  const { data, error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
  if (error || !data.user) {
    localStorage.removeItem('restore.oldSession');
    resumeSync();
    return fail(error ? explain(error) : tr('Sign-in failed. Try again.', '로그인에 실패했어요. 다시 시도하세요.'));
  }
  try {
    const backup = await download(data.user.id, oldSession?.user.id === data.user.id);
    if (backup.sameAccount) localStorage.removeItem('restore.oldSession');
    pending = { backup, oldSession };
    return { ok: true, value: backup };
  } catch (e) {
    pending = { backup: emptyBackup(data.user.id), oldSession };
    await cancelRestore();
    return fail(tr(`Couldn’t download the backup: ${e instanceof Error ? e.message : String(e)}. Nothing was changed.`, `백업을 내려받지 못했어요: ${e instanceof Error ? e.message : String(e)}. 바뀐 것은 없어요.`));
  }
}

// Didn't restore: go back to the login this phone had (its data stays with its own account)
export async function cancelRestore() {
  const p = pending;
  pending = null;
  localStorage.removeItem('restore.oldSession');
  if (p && !p.backup.sameAccount && supabase) {
    if (p.oldSession) await supabase.auth.setSession({ access_token: p.oldSession.access_token, refresh_token: p.oldSession.refresh_token });
    else await supabase.auth.signOut({ scope: 'local' });
  }
  resumeSync();
}

// At launch, before sync starts: a restore that was interrupted (app closed on the summary)
// signed in to the other account without replacing the data. Go back to the phone's own login.
export async function recoverInterruptedRestore() {
  if (viewing()) return; // a bot's phone is open (lib/viewer)
  const saved = localStorage.getItem('restore.oldSession');
  if (!saved || !supabase) return;
  localStorage.removeItem('restore.oldSession');
  try {
    if (saved === 'none') await supabase.auth.signOut({ scope: 'local' });
    else await supabase.auth.setSession(JSON.parse(saved));
  } catch {}
}

// ---------- Downloading ----------

const PAGE = 1000; // Supabase returns at most 1000 rows per request

async function fetchAll(table: string, order: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase!.from(table).select('*');
    for (const col of order) q = q.order(col);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as Row[]));
    if (data.length < PAGE) return out;
  }
}

const REMOTE: [string, string[]][] = [
  ['user_groups', ['id']],
  ['user_units', ['id']],
  ['user_homework_sets', ['id']],
  ['user_words', ['id']],
  ['user_word_links', ['id']],
  ['word_edits', ['word_id']],
  ['user_course_settings', ['group_id']],
  ['user_exams', ['id']],
  ['user_course_events', ['id']],
  ['user_textbook_plans', ['group_id']],
  ['user_textbook_days', ['id']],
  ['user_tricky_words', ['word_id']],
  ['user_mastery_checks', ['id']],
  ['user_writing', ['id']],
  ['user_writing_checks', ['id']],
  ['user_cards', ['word_id']],
  ['user_review_log', ['device', 'local_id']],
  ['user_homework_sessions', ['id']],
  ['user_homework_done', ['word_id']],
  ['user_app_settings', ['key']],
];

function emptyBackup(userId: string): Backup {
  return { userId, sameAccount: false, tables: {}, logDevice: null, summary: { groups: 0, words: 0, studied: 0, answers: 0, exams: 0, writing: 0 }, phoneWords: 0 };
}

async function download(userId: string, sameAccount: boolean): Promise<Backup> {
  const tables: Record<string, Row[]> = {};
  for (const [table, order] of REMOTE) tables[table] = await fetchAll(table, order);

  // The phone with the most answers keeps its numbering (usually the only phone)
  const perDevice = new Map<string, number>();
  for (const r of tables.user_review_log) perDevice.set(String(r.device), (perDevice.get(String(r.device)) ?? 0) + 1);
  const logDevice = [...perDevice.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    userId,
    sameAccount,
    tables,
    logDevice,
    summary: {
      groups: tables.user_groups.length,
      words: tables.user_words.length,
      studied: tables.user_cards.length,
      answers: tables.user_review_log.length,
      exams: tables.user_exams.length,
      writing: tables.user_writing.length,
    },
    phoneWords: db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM user_words')?.n ?? 0,
  };
}

// ---------- Replacing the phone's data ----------

// Every table the backup fills (also what Undo puts back)
const LOCAL_TABLES = [
  'user_groups', 'units', 'homework_sets', 'user_words', 'word_links', 'word_overrides', 'course_settings', 'exams', 'course_events', 'textbook_plans', 'textbook_days',
  'tricky_words', 'mastery_checks', 'writing_entries', 'cards', 'review_log', 'homework_sessions', 'homework_done', 'app_settings',
] as const;
// Phone-only tables that point at the replaced data: emptied (rebuilt or no longer meaningful)
const CLEAR_ALWAYS = ['pending_deletes', 'pending_group_deletes', 'prep_days', 'tonight_words'];
const CLEAR_OTHER_ACCOUNT = ['mastery_later', 'prep_known', 'quiz_misses', 'exam_readiness', 'heard', 'tricky_activities'];

const ms = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === 'number' ? v : Date.parse(String(v)));
const json = (v: unknown, empty = '{}'): string => (v === null || v === undefined ? empty : JSON.stringify(v));
const text = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

const copyFile = () => new File(Paths.document, 'before-restore.db');
const fsPath = (f: File) => decodeURIComponent(f.uri.replace(/^file:\/\//, ''));
const tableExists = (name: string) => !!db.getFirstSync(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]);

export function canUndoRestore(): boolean {
  return !viewing() && copyFile().exists && Number(localStorage.getItem('restore.undoUntil')) > Date.now();
}

export async function applyRestore(): Promise<Result> {
  if (viewing()) return fail(tr('Not while viewing a bot’s phone.', '봇 휴대폰을 보는 중에는 안 돼요.'));
  if (!pending) return fail(tr('Nothing to restore. Start again.', '복원할 것이 없어요. 처음부터 다시 하세요.'));
  const { backup } = pending;
  try {
    // A copy of the phone's data as it is now, for Undo restore
    const copy = copyFile();
    if (copy.exists) copy.delete();
    db.execSync(`VACUUM INTO '${fsPath(copy).replace(/'/g, "''")}'`);
    localStorage.setItem('restore.undoUntil', String(Date.now() + 7 * 86_400_000));

    db.withTransactionSync(() => {
      for (const t of LOCAL_TABLES) db.runSync(`DELETE FROM ${t}`);
      for (const t of [...CLEAR_ALWAYS, ...(backup.sameAccount ? [] : CLEAR_OTHER_ACCOUNT)]) {
        if (tableExists(t)) db.runSync(`DELETE FROM ${t}`);
      }
      if (!backup.sameAccount && tableExists('mastery_clips')) db.runSync('DELETE FROM mastery_clips');
      insertAll(backup);
      // Supabase already has all of this: don't send it back (the triggers queued every row)
      db.runSync('DELETE FROM sync_queue');
    });

    const user = backup.userId;
    localStorage.setItem('sync.uploadedFor', user);
    localStorage.setItem('sync.progressFor', user);
    localStorage.setItem('sync.lastBackupAt', String(Date.now()));
    localStorage.removeItem(`audio.checkedUntil.${user}`); // check every word's voices again
    localStorage.removeItem(`audio.haeyoUntil.${user}`);
    if (backup.logDevice) localStorage.setItem('sync.device', backup.logDevice);
    await removeOtherDevices(backup);
    dataChanged();
    pending = null;
    localStorage.removeItem('restore.oldSession');
    resumeSync();
    return { ok: true, value: true };
  } catch (e) {
    // The transaction rolled back, so the phone's data is unchanged
    await cancelRestore();
    return fail(tr(`Restore failed: ${e instanceof Error ? e.message : String(e)}. Nothing was changed.`, `복원에 실패했어요: ${e instanceof Error ? e.message : String(e)}. 바뀐 것은 없어요.`));
  }
}

function insertAll(b: Backup) {
  const t = b.tables;
  const run = (sql: string, rows: Row[], values: (r: Row) => (string | number | null)[]) => {
    const stmt = db.prepareSync(sql);
    try {
      for (const r of rows) stmt.executeSync(values(r));
    } finally {
      stmt.finalizeSync();
    }
  };
  const now = Date.now();

  run('INSERT INTO user_groups (id, name, created_at) VALUES (?, ?, ?)', t.user_groups, (r) => [text(r.id), text(r.name), ms(r.created_at)]);
  run('INSERT INTO units (id, group_id, name, position, quiz_date, book, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', t.user_units,
    (r) => [text(r.id), text(r.group_id), text(r.name), Number(r.position ?? 0), ms(r.quiz_date), text(r.book), ms(r.created_at), ms(r.updated_at) ?? now]);
  run('INSERT INTO homework_sets (id, group_id, unit_id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', t.user_homework_sets,
    (r) => [text(r.id), text(r.group_id), text(r.unit_id), text(r.name), Number(r.position ?? 0), ms(r.created_at), ms(r.updated_at) ?? now]);
  run(`INSERT INTO user_words (id, group_id, unit_id, set_id, track, word, meaning, sentence_ko, sentence_en, sentence_en_auto, level, haeyo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.user_words,
    (r) => [text(r.id), text(r.group_id), text(r.unit_id), text(r.set_id), text(r.track) ?? 'keep', text(r.word), text(r.meaning) ?? '',
      text(r.sentence_ko) ?? '', text(r.sentence_en) ?? '', text(r.sentence_en_auto), text(r.level), text(r.haeyo), ms(r.created_at)]);
  run('INSERT INTO word_links (id, word_id, group_id, unit_id, set_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', t.user_word_links,
    (r) => [text(r.id), text(r.word_id), text(r.group_id), text(r.unit_id), text(r.set_id), ms(r.created_at) ?? now]);
  run('INSERT INTO word_overrides (word_id, word, meaning, sentence_ko, sentence_en, deleted) VALUES (?, ?, ?, ?, ?, ?)', t.word_edits,
    (r) => [text(r.word_id), text(r.word), text(r.meaning), text(r.sentence_ko), text(r.sentence_en), r.deleted ? 1 : 0]);
  run('INSERT INTO course_settings (group_id, settings, updated_at) VALUES (?, ?, ?)', t.user_course_settings,
    (r) => [text(r.group_id), json(r.settings), ms(r.updated_at) ?? now]);
  run('INSERT INTO exams (id, group_id, name, kind, exam_date, exam_time, unit_ids, books, created_at, updated_at, score, score_expected, score_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', t.user_exams,
    (r) => [text(r.id), text(r.group_id), text(r.name), text(r.kind), ms(r.exam_date), r.exam_time == null ? null : Number(r.exam_time), json(r.unit_ids, '[]'), json(r.books, '[]'), ms(r.created_at), ms(r.updated_at) ?? now,
      r.score == null ? null : Number(r.score), r.score_expected == null ? null : Number(r.score_expected), ms(r.score_at)]);
  run('INSERT INTO course_events (id, group_id, kind, name, event_date, end_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', t.user_course_events,
    (r) => [text(r.id), text(r.group_id), text(r.kind), text(r.name), ms(r.event_date), ms(r.end_date), ms(r.created_at), ms(r.updated_at) ?? now]);
  run('INSERT INTO textbook_plans (group_id, plan_id, start_date, weekdays, days_off, created_at) VALUES (?, ?, ?, ?, ?, ?)', t.user_textbook_plans,
    (r) => [text(r.group_id), text(r.plan_id), text(r.start_date), json(r.weekdays, '[]'), json(r.days_off, '[]'), ms(r.created_at) ?? now]);
  run(`INSERT INTO textbook_days (id, group_id, day, kind, unit_id, name, words, set_id, on_date, finished_on, exam_id, planned, moved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.user_textbook_days,
    (r) => [text(r.id), text(r.group_id), Number(r.day), text(r.kind), text(r.unit_id), text(r.name) ?? '', json(r.words, '[]'), text(r.set_id),
      text(r.on_date), text(r.finished_on), text(r.exam_id), text(r.planned), r.moved == null ? null : json(r.moved)]);
  run(`INSERT INTO tricky_words (word_id, status, source, miss_count, first_marked_at, last_missed_at, correct_days, last_correct_at, last_seen_at,
         misses_since_ask, reason, asked_at, activity_day, confused_with)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.user_tricky_words,
    (r) => [text(r.word_id), text(r.status), text(r.source), Number(r.miss_count ?? 0), ms(r.first_marked_at), ms(r.last_missed_at),
      Number(r.correct_days ?? 0), ms(r.last_correct_at), ms(r.last_seen_at),
      Number(r.misses_since_ask ?? 0), text(r.reason), ms(r.asked_at), ms(r.activity_day), text(r.confused_with)]);
  run('INSERT INTO mastery_checks (id, word_id, at, layout, clip_ref, gist, result) VALUES (?, ?, ?, ?, ?, ?, ?)', t.user_mastery_checks,
    (r) => [text(r.id), text(r.word_id), ms(r.at), text(r.layout), text(r.clip_ref) ?? '', text(r.gist) ?? '', text(r.result)]);

  // Writing: the AI feedback isn't in user_writing (the phone never sends it), but each check's
  // result is saved in user_writing_checks: the newest one per piece
  const feedback = new Map<string, unknown>();
  for (const c of t.user_writing_checks) if (c.feedback) feedback.set(String(c.entry_id), c.feedback); // ordered by id = oldest first
  run(`INSERT INTO writing_entries (id, group_id, unit_id, set_id, scope, format, style, prompt, words, text, offline_checks, ai_feedback,
         status, seconds_spent, created_at, updated_at, tricky_done)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.user_writing,
    (r) => {
      const fb = feedback.get(String(r.id));
      return [text(r.id), text(r.group_id), text(r.unit_id), text(r.set_id), text(r.scope), text(r.format), text(r.style), text(r.prompt) ?? '',
        json(r.words, '[]'), text(r.text) ?? '', r.offline_checks == null ? null : json(r.offline_checks), fb ? JSON.stringify(fb) : null,
        text(r.status) ?? 'draft', Number(r.seconds_spent ?? 0), ms(r.created_at), ms(r.updated_at),
        fb ? '[]' : null]; // tricky words from a check are already in the restored tricky history
    });

  run('INSERT INTO cards (word_id, fsrs, due) VALUES (?, ?, ?)', t.user_cards, (r) => [text(r.word_id), json(r.fsrs), ms(r.due)]);

  // Answers: this phone takes over the numbering of the phone with the most answers, so later
  // changes line up with the backup. Other phones' answers get new numbers (re-sent below).
  const logSql = `INSERT INTO review_log (id, word_id, rating, was_new, voice_id, guess_off, reviewed_at, mode, exam_id, wave)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const own = t.user_review_log.filter((r) => String(r.device) === b.logDevice);
  const others = t.user_review_log.filter((r) => String(r.device) !== b.logDevice);
  const logValues = (id: number | null) => (r: Row) => [id, text(r.word_id), Number(r.rating), r.was_new ? 1 : 0, text(r.voice_id),
    r.guess_off == null ? null : Number(r.guess_off), ms(r.reviewed_at), text(r.mode) ?? 'review', text(r.exam_id), r.wave == null ? null : Number(r.wave)];
  run(logSql, own, (r) => logValues(Number(r.local_id))(r));
  run(logSql, others, logValues(null));

  run('INSERT INTO homework_sessions (id, group_id, unit_id, kind, state, started_at, updated_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    t.user_homework_sessions,
    (r) => [text(r.id), text(r.group_id), text(r.unit_id), text(r.kind), json(r.state), ms(r.started_at), ms(r.updated_at), ms(r.finished_at)]);
  run('INSERT INTO homework_done (word_id, finished_at) VALUES (?, ?)', t.user_homework_done, (r) => [text(r.word_id), ms(r.finished_at)]);
  run('INSERT INTO app_settings (key, value) VALUES (?, ?)', t.user_app_settings, (r) => [text(r.key), text(r.value) ?? '']);
}

// Answers from other phones now live under this phone's numbering: send them again and remove
// the old copies, so Supabase doesn't keep them twice
async function removeOtherDevices(b: Backup) {
  const others = [...new Set(b.tables.user_review_log.map((r) => String(r.device)))].filter((d) => d !== b.logDevice);
  if (!others.length || !supabase) return;
  const { error } = await supabase.from('user_review_log').delete().eq('user_id', b.userId).in('device', others);
  if (error) return; // harmless: they'd just be there twice
  db.runSync(`INSERT OR IGNORE INTO sync_queue SELECT 'log', id, 'upsert', ? FROM review_log
              WHERE id > ?`, [Date.now(), Math.max(0, ...b.tables.user_review_log.filter((r) => String(r.device) === b.logDevice).map((r) => Number(r.local_id)))]);
}

// ---------- Undo ----------

// Puts the phone's data back as it was before the restore, then backs it all up to the account
export function undoRestore(): Result {
  if (viewing()) return fail(tr('Not while viewing a bot’s phone.', '봇 휴대폰을 보는 중에는 안 돼요.'));
  const copy = copyFile();
  if (!copy.exists) return fail(tr('The copy from before the restore is gone.', '복원 전 사본이 없어졌어요.'));
  const path = fsPath(copy).replace(/'/g, "''");
  db.execSync(`ATTACH DATABASE '${path}' AS old`);
  try {
    db.withTransactionSync(() => {
      for (const t of [...LOCAL_TABLES, ...CLEAR_ALWAYS, ...CLEAR_OTHER_ACCOUNT, 'mastery_clips']) {
        if (!tableExists(t) || !db.getFirstSync(`SELECT 1 FROM old.sqlite_master WHERE type = 'table' AND name = ?`, [t])) continue;
        // Only columns both copies have (in case the app added one since)
        const cols = db.getAllSync<{ name: string }>(`PRAGMA old.table_info(${t})`).map((c) => c.name);
        const here = new Set(db.getAllSync<{ name: string }>(`PRAGMA main.table_info(${t})`).map((c) => c.name));
        const list = cols.filter((c) => here.has(c)).map((c) => `"${c}"`).join(', ');
        db.runSync(`DELETE FROM main.${t}`);
        db.runSync(`INSERT INTO main.${t} (${list}) SELECT ${list} FROM old.${t}`);
      }
      db.runSync('DELETE FROM sync_queue');
    });
  } finally {
    db.execSync('DETACH DATABASE old');
  }
  // Send everything on the phone to the account again (upserts)
  localStorage.removeItem('sync.uploadedFor');
  localStorage.removeItem('sync.progressFor');
  localStorage.removeItem('restore.undoUntil');
  try { copy.delete(); } catch {}
  dataChanged();
  resumeSync();
  return { ok: true, value: true };
}

function explain(error: { message: string; code?: string; name?: string; status?: number }): string {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return tr('No internet connection. Try again when you’re online.', '인터넷에 연결되어 있지 않아요. 온라인일 때 다시 시도하세요.');
  switch (error.code) {
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return tr('Too many emails for now. Try again in an hour.', '지금은 이메일을 너무 많이 보냈어요. 한 시간 뒤에 다시 시도하세요.');
    case 'otp_expired':
      return tr('That code is wrong or has expired. Check the newest email, or send a new code.', '코드가 틀렸거나 만료됐어요. 가장 최근 이메일을 확인하거나 새 코드를 보내세요.');
    case 'email_address_not_authorized':
      return tr('Supabase’s free email sender only sends to your Supabase team’s email. Use that address.', 'Supabase 무료 이메일은 Supabase 팀 이메일로만 보낼 수 있어요. 그 주소를 쓰세요.');
  }
  return error.message;
}
