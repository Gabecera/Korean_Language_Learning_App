import { db, type Report, type ReportStatus } from './db';
import { supabase } from './supabase';
import { t } from './i18n';

// Problem reports with a status (supabase/sql/23-problem-reports.sql). The phone sends each report once
// (Supabase table user_reports) and reads back the status and reply the developer set. The developer's
// account (lib/dev.ts) sees every user's reports in Developer tools → Problem reports.

type Client = NonNullable<typeof supabase>;

export const REPORT_KIND: Record<string, string> = {
  audio: t('Audio sounds wrong', '소리가 이상해요'),
  sentence: t('Example sentence is wrong', '예문이 틀렸어요'),
  meaning: t('Meaning is wrong', '뜻이 틀렸어요'),
  clip: t('Mastery clip is bad', '듣기 클립이 이상해요'),
  suggestion: t('Bad dictionary suggestion', '사전 추천이 이상해요'),
};

export const STATUS_LABEL: Record<ReportStatus, string> = {
  open: t('Sent', '보냄'), looking: t('Looking into it', '확인 중'), fixed: t('Fixed ✓', '해결됨 ✓'), wont_fix: t('Won’t fix', '수정 안 함'),
};

// A new report: send it with the next push
export function sendReportsSoon() {
  void import('./sync').then((m) => m.pushQueue());
}

let lastPull = 0;
const PULL_EVERY_MS = 10 * 60_000;

// Run by sync.ts after every push: sends reports not sent yet, then (every 10 min, or when forced)
// reads the status of sent ones that are still open or being looked at.
export async function syncReports(client: Client, userId: string, force = false) {
  const unsent = db.getAllSync<Report>('SELECT * FROM reports WHERE sent = 0 LIMIT 100');
  if (unsent.length) {
    const rows = unsent.map((r) => ({
      user_id: userId, id: r.rid, word_id: r.word_id, word: r.word, kind: r.kind, detail: r.detail,
      voice_id: r.voice_id, created_at: new Date(r.created_at).toISOString(),
    }));
    // Already there (a repeat) = fine: nothing is changed
    const { error } = await client.from('user_reports').upsert(rows, { onConflict: 'user_id,id', ignoreDuplicates: true });
    if (!error) {
      db.runSync(`UPDATE reports SET sent = 1 WHERE rid IN (${unsent.map(() => '?').join(',')})`, unsent.map((r) => r.rid));
    }
  }

  if (!force && Date.now() - lastPull < PULL_EVERY_MS) return;
  const ids = db.getAllSync<{ rid: string }>(
    `SELECT rid FROM reports WHERE sent = 1 AND status IN ('open', 'looking') ORDER BY id DESC LIMIT 200`,
  ).map((r) => r.rid);
  lastPull = Date.now();
  if (!ids.length) return;
  const { data, error } = await client.from('user_reports').select('id, status, reply, status_at').eq('user_id', userId).in('id', ids);
  if (error || !data) return;
  for (const r of data as { id: string; status: ReportStatus; reply: string | null; status_at: string | null }[]) {
    db.runSync('UPDATE reports SET status = ?, reply = ?, status_at = ? WHERE rid = ?', [
      r.status, r.reply, r.status_at ? Date.parse(r.status_at) : null, r.id,
    ]);
  }
}

// Settings asks for fresh statuses when it opens
export async function refreshReports(): Promise<void> {
  if (!supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (userId) await syncReports(supabase, userId, true);
  } catch {
    // offline: show what we have
  }
}

// Reports whose status changed since the user last looked (Settings shows "New" on them)
export const reportUpdates = (): number =>
  db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM reports WHERE hidden = 0 AND status != seen_status')?.n ?? 0;
export function markReportsSeen() {
  db.runSync('UPDATE reports SET seen_status = status WHERE status != seen_status');
}

// ---------- Developer only ----------

export type UserReport = {
  user_id: string; id: string; word_id: string | null; word: string | null; kind: string; detail: string | null;
  voice_id: string | null; created_at: string; status: ReportStatus; reply: string | null; status_at: string | null;
};

// Every user's reports, newest first (RLS lets only the developer's account read others')
export async function allReports(status: ReportStatus | 'all'): Promise<UserReport[] | string> {
  if (!supabase) return 'Supabase isn’t set up on this phone.';
  let q = supabase.from('user_reports').select('*').order('created_at', { ascending: false }).limit(200);
  if (status !== 'all') q = q.eq('status', status);
  const { data, error } = await q;
  return error ? error.message : (data as UserReport[]);
}

export async function setReportStatus(r: UserReport, status: ReportStatus, reply: string | null): Promise<string | null> {
  if (!supabase) return 'Supabase isn’t set up on this phone.';
  const { data, error } = await supabase.from('user_reports')
    .update({ status, reply: reply?.trim() ? reply.trim().slice(0, 500) : null })
    .eq('user_id', r.user_id).eq('id', r.id).select('id');
  if (error) return error.message;
  // RLS hides the row from a non-developer token: nothing changed
  if (!data?.length) return 'Nothing changed. Is this account marked as the developer (SQL 22)? Close and reopen the app, then try again.';
  // The developer's own report: show the new status here too
  db.runSync('UPDATE reports SET status = ?, reply = ? WHERE rid = ?', [status, reply?.trim() || null, r.id]);
  return null;
}
