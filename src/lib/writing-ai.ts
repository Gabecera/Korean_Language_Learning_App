import type { SupabaseClient } from '@supabase/supabase-js';
import { FunctionsHttpError } from '@supabase/supabase-js';

import { getCourseSettings } from './course-settings';
import { db } from './db';
import { usesWord } from './korean-match';
import { queueChange } from './sync';
import { findWord } from './groups';
import { addUserWord, deleteWord, saveWordEdit } from './user-words';
import { noteAnswer } from './tricky';
import { isWordMistake, splitSentences } from './writing-check';
import { language, locale, t } from './i18n';

// Writing practice Part 2: the AI check (docs/plans/writing-practice.md).
// "Check my writing" marks a piece `waiting`; sync sends waiting pieces to the check-writing
// Edge Function whenever it's online (after every push), so a check made offline happens later
// by itself. The feedback is saved on the phone (writing_entries.ai_feedback, status `checked`);
// the Edge Function keeps its own copy and enforces the daily limit.
// Problems are kept in writing_entries.check_error (shown on the piece); the piece stays waiting.

export type Correction = { original: string; fixed: string; type: 'grammar' | 'word choice' | 'spacing' | 'style' | 'spelling'; reason: string };
export type WordResult = { word: string; used: boolean; correct: boolean; note: string };
export type SuggestedWord = { word: string; meaning: string; why: string; example?: string }; // example: checks from Dec 2026 on
export type Feedback = {
  summary: string;
  words: WordResult[];
  corrections: Correction[];
  natural: string;
  level: { topik: string; sogang: string; comment: string };
  next_steps: string[];
  new_words?: SuggestedWord[]; // Part 3; older checks don't have it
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
        body: { entry_id: e.id, text: e.text, style: e.style, format: e.format, level: getCourseSettings(e.group_id).courseLevel, words, lang: language() },
      });
      if (!error && data?.feedback) {
        db.runSync(`UPDATE writing_entries SET status = 'checked', ai_feedback = ?, check_error = NULL, updated_at = ? WHERE id = ?`,
          [JSON.stringify(data.feedback), Date.now(), e.id]);
        queueChange('writing', e.id, 'upsert');
        markWrongWordsTricky(e.id);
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
      const when = body.resetAt ? new Date(body.resetAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : t('tomorrow', '내일');
      return { message: t(`Daily limit of ${body.limit ?? 10} checks reached. It’ll be checked after ${when}.`, `하루 확인 횟수 ${body.limit ?? 10}회를 다 썼어요. ${when} 이후에 확인돼요.`), stop: true };
    }
    if (body.error === 'declined') return { message: t('The AI couldn’t check this piece. Write again and try a different wording.', 'AI가 이 글을 확인하지 못했어요. 다른 표현으로 다시 써 보세요.'), stop: false, giveUp: true };
    if (status === 413) return { message: t('Too long to check (2,000 characters at most).', '너무 길어서 확인할 수 없어요 (최대 2,000자).'), stop: false, giveUp: true };
    if (status === 503) return { message: t('The checker is busy. It’ll try again later.', '확인 서버가 바빠요. 나중에 다시 시도해요.'), stop: true };
    return { message: body.error ? t(`Check failed: ${body.error}. It’ll try again later.`, `확인 실패: ${body.error}. 나중에 다시 시도해요.`) : t('Check failed. It’ll try again later.', '확인에 실패했어요. 나중에 다시 시도해요.'), stop: true };
  }
  return { message: t('Waiting for internet. It’ll be checked when you’re online.', '인터넷을 기다리는 중이에요. 온라인이 되면 확인돼요.'), stop: true };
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

// ---------- Part 3: the learning loop ----------

// The chip words (id + word) of a piece and the AI's result for each
function wordResults(entryId: string): { id: string; word: string; result: WordResult | null }[] {
  const r = db.getFirstSync<{ words: string }>('SELECT words FROM writing_entries WHERE id = ?', [entryId]);
  let chips: { id: string; word: string }[] = [];
  try { chips = JSON.parse(r?.words ?? '[]'); } catch {}
  const f = feedbackFor(entryId);
  return chips.map((c, i) => ({ ...c, result: f?.words.find((w) => w.word === c.word) ?? f?.words[i] ?? null }));
}

// Words the check says were used wrongly join tricky words (source 'writing'), once per piece,
// if the course setting is on (not for style, spacing or a bare dictionary form: isWordMistake).
// FSRS isn't touched: it's not a listening miss.
export function markWrongWordsTricky(entryId: string) {
  const r = db.getFirstSync<{ group_id: string; text: string; tricky_done: string | null }>('SELECT group_id, text, tricky_done FROM writing_entries WHERE id = ?', [entryId]);
  if (!r || r.tricky_done !== null) return;
  const fixes = feedbackFor(entryId)?.corrections ?? [];
  const wrong = getCourseSettings(r.group_id).writingTricky
    ? wordResults(entryId).filter((w) => w.result?.used && !w.result.correct && isWordMistake(r.text, w.word, fixes))
    : [];
  for (const w of wrong) noteAnswer(w.id, 'repeat', 'writing');
  db.runSync('UPDATE writing_entries SET tricky_done = ? WHERE id = ?', [JSON.stringify(wrong.map((w) => w.id)), entryId]);
}

// The words this piece added to tricky words (for the feedback line)
export function trickyFromCheck(entryId: string): string[] {
  const r = db.getFirstSync<{ tricky_done: string | null }>('SELECT tricky_done FROM writing_entries WHERE id = ?', [entryId]);
  let ids: string[] = [];
  try { ids = JSON.parse(r?.tricky_done ?? '[]'); } catch {}
  return wordResults(entryId).filter((w) => ids.includes(w.id)).map((w) => w.word);
}

// The learner's text with every correction applied
export function correctedText(text: string, corrections: Correction[]): string {
  return markCorrections(text, corrections).map((p) => (p.fix === null ? p.text : corrections[p.fix].fixed)).join('');
}

// The (corrected) sentence of the piece that uses this word, for "Use as this word's example"
export function sentenceWith(text: string, corrections: Correction[], word: string): string | null {
  return splitSentences(correctedText(text, corrections)).map((s) => s.trim()).find((s) => usesWord(s, word)) ?? null;
}

// The level, or null when the check couldn't really judge one ("Not assessable", "TOPIK 2 (sample too short to judge)")
const NO_LEVEL = /assess|judge|too short|not enough|insufficient|not applicable|n\/a|unable|cannot|can['’]t|어려|없|부족|짧|불가/i;
export function realLevel(f: Feedback): { topik: string; sogang: string | null; comment: string } | null {
  const { topik = '', sogang = '', comment = '' } = f.level ?? {};
  if (!/TOPIK\D*[1-6]/i.test(topik) || NO_LEVEL.test(topik)) return null;
  return { topik, sogang: /\d/.test(sogang) && !NO_LEVEL.test(sogang) ? sogang : null, comment };
}

export type TryStats = { corrections: number; right: number; total: number; topik: string | null };
function tryStats(f: Feedback, total: number): TryStats {
  return { corrections: f.corrections.length, right: f.words.filter((w) => w.used && w.correct).length, total, topik: realLevel(f)?.topik ?? null };
}

// Write again: this try next to the one before it (both checked), else null
export function compareWithLast(entryId: string): { before: TryStats; after: TryStats } | null {
  const r = db.getFirstSync<{ again_of: string | null }>('SELECT again_of FROM writing_entries WHERE id = ?', [entryId]);
  if (!r?.again_of) return null;
  const now = feedbackFor(entryId);
  const last = feedbackFor(r.again_of);
  if (!now || !last) return null;
  const total = wordResults(entryId).length;
  return { before: tryStats(last, total), after: tryStats(now, total) };
}

// "Use as this word’s example": the sentence replaces the example of a word added in the app
// (saveWordEdit: Supabase makes new voices and a new translation). Returns an undo.
export function exampleFromWriting(wordId: string, sentence: string): (() => void) | null {
  const old = db.getFirstSync<{ word: string; meaning: string; sentence_ko: string; sentence_en: string | null }>(
    'SELECT word, meaning, sentence_ko, sentence_en FROM user_words WHERE id = ?', [wordId],
  );
  if (!old) return null;
  saveWordEdit(wordId, { word: old.word, meaning: old.meaning, sentenceKo: sentence, sentenceEn: '' });
  return () => saveWordEdit(wordId, { word: old.word, meaning: old.meaning, sentenceKo: old.sentence_ko, sentenceEn: old.sentence_en ?? '' });
}

// WORDS TO ADD → one tap: the suggestion (with the AI's meaning and example) joins the piece's
// course and unit (today's set), with the course's default track. Supabase makes its voices and
// translation. Returns an undo, or null when the suggestion has no example (older checks).
export function addSuggestedWord(groupId: string, unitId: string | null, w: SuggestedWord): (() => void) | null {
  if (!w.example?.trim()) return null;
  const added = addUserWord(groupId, {
    word: w.word, meaning: w.meaning, sentenceKo: w.example, sentenceEn: '', track: getCourseSettings(groupId).defaultTrack,
  }, unitId);
  return () => deleteWord(added.id);
}

// Where a suggested word already is (a group name), or null
export const alreadyHave = (word: string) => findWord(word);
