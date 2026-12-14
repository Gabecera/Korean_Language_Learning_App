import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { t } from './i18n';

// Add words: an English meaning + a 해요체 example from the explain-word Edge Function (Claude Haiku 5.5),
// for phrases and grammar patterns 한국어기초사전 doesn't have (경력을 쌓다, -(으)ㄹ 일이 없다).
// 30 lookups a day per user, counted on the server. Needs internet.

export type Explained = { meaning: string; example: string; note: string };

export async function explainWord(word: string, level: string): Promise<Explained | { error: string }> {
  if (!supabase) return { error: t('The AI needs the backup service, which isn’t set up.', 'AI를 쓰려면 백업 서비스가 필요한데, 설정되어 있지 않아요.') };
  const { data, error } = await supabase.functions.invoke('explain-word', { body: { word, level } });
  if (!error && data?.meaning) return data as Explained;
  if (error instanceof FunctionsHttpError) {
    let body: { error?: string; limit?: number } = {};
    try { body = await error.context.json(); } catch {}
    if (body.error === 'limit') return { error: t(`You’ve used today’s ${body.limit ?? 30} AI lookups.`, `오늘의 AI 검색 ${body.limit ?? 30}회를 다 썼어요.`) };
    if (body.error === 'not-korean') return { error: t('The AI didn’t recognise this as Korean.', 'AI가 이것을 한국어로 인식하지 못했어요.') };
    return { error: t('The AI lookup didn’t work.', 'AI 검색이 되지 않았어요.') };
  }
  return { error: t('No internet for the AI lookup.', 'AI 검색에 필요한 인터넷 연결이 없어요.') };
}
