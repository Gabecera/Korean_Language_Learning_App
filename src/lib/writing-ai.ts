import type { SupabaseClient } from '@supabase/supabase-js';
import { FunctionsHttpError } from '@supabase/supabase-js';

import { getCourseSettings } from './course-settings';
import { db } from './db';
import { queueChange } from './sync';

// Writing practice Part 2: the AI check (docs/plans/writing-practice.md).
// "Check my writing" marks a piece `waiting`; sync sends waiting pieces to the check-writing
// Edge Function whenever it's online (after every push), so a check made offline happens later
// by itself. The feedback is saved on the phone (writing_entries.ai_feedback, status `checked`);
// the Edge Function keeps its own copy and enforces the daily limit.
// Problems are kept in writing_entries.check_error (shown on the piece); the piece stays waiting.

export type Correction = { original: string; fixed: string; type: 'grammar' | 'word choice' | 'spacing' | 'style' | 'spelling'; reason: string };
export type WordResult = { word: string; used: boolean; correct: boolean; note: string };
export type Feedback = {
  summary: string;
  words: WordResult[];
  corrections: Correction[];
  natural: string;
  level: { topik: string; sogang: string; comment: string };
  next_steps: string[];
};

export function feedbackFor(entryId: string): Feedback | null {
  const r = db.getFirstSync<{ ai_feedback: string | null }>('SELECT ai_feedback FROM writing_entries WHERE id = ?', [entryId]);
  if (!r?.ai_feedback) return null;
  try {
    return JSON.parse(r.ai_feedback) as Feedback;
  } catch {
    return null;
  }
}

export function checkError(entryId: string): string | null {
  return db.getFirstSync<{ check_error: string | null }>('SELECT check_error FROM writing_entries WHERE id = ?', [entryId])?.check_error ?? null;
}

// "Check my writing": the piece waits for its check (sent now if online, else later)
export function requestCheck(entryId: string) {
  db.runSync(`UPDATE writing_entries SET status = 'waiting', check_error = NULL, updated_at = ? WHERE id = ?`, [Date.now(), entryId]);
  queueChange('writing', entryId, 'upsert'); // the push that follows also runs the check
}

let running = false;

// Sends every waiting piece (oldest first). Called by sync after each push.
export async function checkWaiting(client: SupabaseClient) {
  if (running) return;
  running = true;
  try {
    const waiting = db.getAllSync<{ id: string; group_id: string; text: string; style: string; format: string; words: string }>(
      `SELECT id, group_id, text, style, format, words FROM writing_entries WHERE status = 'waiting' ORDER BY updated_at`,
    );
    for (const e of waiting) {
      const words = (() => {
        try { return (JSON.parse(e.words) as { word: string }[]).map((w) => w.word); } catch { return []; }
      })();
      const { data, error } = await client.functions.invoke('check-writing', {
        body: { entry_id: e.id, text: e.text, style: e.style, format: e.format, level: getCourseSettings(e.group_id).courseLevel, words },
      });
      if (!error && data?.feedback) {
        db.runSync(`UPDATE writing_entries SET status = 'checked', ai_feedback = ?, check_error = NULL, updated_at = ? WHERE id = ?`,
          [JSON.stringify(data.feedback), Date.now(), e.id]);
        queueChange('writing', e.id, 'upsert');
        continue;
      }
      const why = await reason(error);
      if (why.giveUp) {
        // Trying again won't help (declined, too long): back to finished, with the reason shown
        db.runSync(`UPDATE writing_entries SET status = 'finished', check_error = ?, updated_at = ? WHERE id = ?`, [why.message, Date.now(), e.id]);
        queueChange('writing', e.id, 'upsert');
        continue;
      }
      db.runSync('UPDATE writing_entries SET check_error = ? WHERE id = ?', [why.message, e.id]);
      if (why.stop) break; // daily limit or no connection: the rest wait too
    }
  } finally {
    running = false;
  }
}

// A plain-English reason; stop = don't try the other waiting pieces now; giveUp = retrying won't help
async function reason(error: unknown): Promise<{ message: string; stop: boolean; giveUp?: boolean }> {
  if (error instanceof FunctionsHttpError) {
    let body: { error?: string; resetAt?: number | null; limit?: number } = {};
    try { body = await error.context.json(); } catch {}
    const status = (error.context as Response).status;
    if (status === 429 || body.error === 'limit') {
      const when = body.resetAt ? new Date(body.resetAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'tomorrow';
      return { message: `Daily limit of ${body.limit ?? 10} checks reached. It’ll be checked after ${when}.`, stop: true };
    }
    if (body.error === 'declined') return { message: 'The AI couldn’t check this piece. Write again and try a different wording.', stop: false, giveUp: true };
    if (status === 413) return { message: 'Too long to check (2,000 characters at most).', stop: false, giveUp: true };
    if (status === 503) return { message: 'The checker is busy. It’ll try again later.', stop: true };
    return { message: body.error ? `Check failed: ${body.error}. It’ll try again later.` : 'Check failed. It’ll try again later.', stop: true };
  }
  return { message: 'Waiting for internet. It’ll be checked when you’re online.', stop: true };
}

// For highlighting: the text split into plain parts and corrected parts (first match of each, in order)
export function markCorrections(text: string, corrections: Correction[]): { text: string; fix: number | null }[] {
  const spans: { start: number; end: number; fix: number }[] = [];
  corrections.forEach((c, i) => {
    if (!c.original) return;
    let from = 0;
    while (true) {
      const at = text.indexOf(c.original, from);
      if (at < 0) return;
      const end = at + c.original.length;
      if (!spans.some((s) => at < s.end && end > s.start)) {
        spans.push({ start: at, end, fix: i });
        return;
      }
      from = at + 1;
    }
  });
  spans.sort((a, b) => a.start - b.start);
  const out: { text: string; fix: number | null }[] = [];
  let pos = 0;
  for (const s of spans) {
    if (s.start > pos) out.push({ text: text.slice(pos, s.start), fix: null });
    out.push({ text: text.slice(s.start, s.end), fix: s.fix });
    pos = s.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), fix: null });
  return out;
}
