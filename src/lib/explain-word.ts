import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';

// Add words: an English meaning + a 해요체 example from the explain-word Edge Function (Claude Haiku 5.5),
// for phrases and grammar patterns 한국어기초사전 doesn't have (경력을 쌓다, -(으)ㄹ 일이 없다).
// 30 lookups a day per user, counted on the server. Needs internet.

export type Explained = { meaning: string; example: string; note: string };

export async function explainWord(word: string, level: string): Promise<Explained | { error: string }> {
  if (!supabase) return { error: 'The AI needs the backup service, which isn’t set up.' };
  const { data, error } = await supabase.functions.invoke('explain-word', { body: { word, level } });
  if (!error && data?.meaning) return data as Explained;
  if (error instanceof FunctionsHttpError) {
    let body: { error?: string; limit?: number } = {};
    try { body = await error.context.json(); } catch {}
    if (body.error === 'limit') return { error: `You’ve used today’s ${body.limit ?? 30} AI lookups.` };
    if (body.error === 'not-korean') return { error: 'The AI didn’t recognise this as Korean.' };
    return { error: 'The AI lookup didn’t work.' };
  }
  return { error: 'No internet for the AI lookup.' };
}
