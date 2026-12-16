// Looks words up in 한국어기초사전 (Korean Learners' Dictionary).
// The app asks the krdict Edge Function (supabase/functions/krdict), which adds the dictionary key
// (a Supabase secret, never in the app) and sends back the dictionary's XML. Needs a sign-in
// (the anonymous one counts) and internet; 3,000 lookups per user per day.
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { t } from './i18n';

// origin = 원어: hanja for Sino-Korean words (e.g. 學校), the source word for loanwords, '' for native words
export type Sense = { code: string; word: string; order: string; en: string; enDef: string; ko: string; pron: string; level: string; origin: string };

// The English meaning to show for a sense. For endings and other affixes (-래요, -댁) the dictionary's
// short "translation" is only the romanization (-raeyo), so use the English definition instead.
export function senseMeaning(s: Pick<Sense, 'word' | 'en' | 'enDef'>): string {
  const affix = /^-|-$/.test(s.word) || /^-|-$/.test(s.en);
  return (affix && s.enDef) || s.en || s.enDef;
}

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
const blocks = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const field = (xml: string, tag: string) => { const b = blocks(xml, tag)[0]; return b === undefined ? '' : decode(b); };

async function call(kind: 'search' | 'view', params: Record<string, string>) {
  if (!supabase) throw new Error(t('The dictionary needs the backup service (Supabase keys missing in .env.local).', '사전을 쓰려면 백업 서비스가 필요해요 (.env.local에 Supabase 키가 없어요).'));
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) throw new Error(t('Not signed in yet. Try again in a moment.', '아직 로그인되지 않았어요. 잠시 후 다시 시도하세요.'));
  // Give up after 8 s, so a weak connection can't leave a screen waiting for a minute
  const { data, error } = await supabase.functions.invoke('krdict', { body: { kind, params }, timeout: 8000 });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      let reason = '';
      try {
        const body = await res.clone().json();
        reason = body.error === 'limit' ? `You’ve used today’s ${body.limit} dictionary lookups.`
          : body.error === 'timeout' ? 'The dictionary took too long to answer.'
          : String(body.error ?? '');
      } catch {
        try { reason = field(await res.text(), 'message'); } catch {}
      }
      throw new Error(reason.startsWith('You’ve') || reason.startsWith('The dictionary') ? reason : t(`Dictionary error: ${reason || res.status}`, `사전 오류: ${reason || res.status}`));
    }
    if (error instanceof FunctionsFetchError || error.name === 'AbortError' || /abort|timeout/i.test(error.message)) {
      throw new Error(/abort|timeout/i.test(error.message) ? t('The dictionary took too long to answer.', '사전 응답이 너무 오래 걸렸어요.') : t('No internet connection.', '인터넷에 연결되어 있지 않아요.'));
    }
    throw error;
  }
  const xml = typeof data === 'string' ? data : '';
  if (!xml.includes('<item>')) {
    const msg = field(xml, 'message');
    if (msg) throw new Error(t(`Dictionary error: ${msg}`, `사전 오류: ${msg}`));
  }
  return xml;
}

// Does the sentence actually use the word? (allows for verb endings, e.g. 촉구하다 → 촉구했어요)
export function containsWord(text: string, word: string): boolean {
  const t = text.replace(/\s/g, '');
  const w = word.replace(/\s/g, '');
  if (!w || t.includes(w)) return true;
  if (w.endsWith('다') && w.length >= 2) {
    const stem = w.slice(0, -1);
    if (t.includes(stem)) return true;
    if (stem.length >= 2 && t.includes(stem.slice(0, -1))) return true;
  }
  return false;
}

// Every meaning of a word, most common first
export async function searchWord(word: string): Promise<Sense[]> {
  const q = word.trim();
  const xml = await call('search', { q, part: 'word', advanced: 'y', method: 'exact', num: '10' });
  const all: Sense[] = blocks(xml, 'item').flatMap((item) =>
    blocks(item, 'sense').map((s) => ({
      code: field(item, 'target_code'),
      word: field(item, 'word'),
      order: field(s, 'sense_order'),
      en: field(s, 'trans_word'),
      enDef: field(s, 'trans_dfn'),
      ko: field(s, 'definition'),
      pron: field(item, 'pronunciation'),
      level: field(item, 'word_grade'),
      origin: field(item, 'origin'),
    })),
  );
  // Prefixes/suffixes (e.g. -댁) come back too; leave them out unless one was typed
  const affix = (w: string) => w.startsWith('-') || w.endsWith('-');
  const words = all.filter((s) => !affix(s.word));
  return affix(q) || !words.length ? all : words;
}

// Dictionary example sentences (from any entry) that contain the word or phrase.
// Works for phrases and idioms that aren't headwords, e.g. 전자레인지에 돌리다 or 양다리(를 걸치다).
// For -다 words, also tries the stem so other endings match (돌리다 → 돌 finds 돌려 봐).
export async function sentencesWith(text: string): Promise<string[]> {
  const q = text.trim().replace(/^-|-$/g, '');
  if (!q) return [];
  const tries = [q];
  if (q.endsWith('다') && q.length >= 2) tries.push(q.slice(0, -1));
  if (q.endsWith('다') && q.length >= 4) tries.push(q.slice(0, -2));
  for (const t of tries) {
    const xml = await call('search', { q: t, part: 'exam', num: '20', sort: 'dict' });
    const found = blocks(xml, 'example')
      .map((e) => decode(e).replace(/^[가나]\s*:\s*/, ''))
      // Whole sentences only: skip short fragments like "양다리 사이."
      .filter((s) => /[.?!]$/.test(s) && s.split(/\s+/).length >= 3);
    if (found.length) {
      const unique = [...new Set(found)];
      const haeyo = unique.filter((s) => /요[.?!]?$/.test(s));
      return [...haeyo, ...unique.filter((s) => !haeyo.includes(s))];
    }
  }
  return [];
}

// Every example of one dictionary entry, meaning by meaning, in the dictionary's order.
// type: 문장 (sentence), 대화 (one line of a dialogue; a dialogue's lines come one after another), 구 (phrase)…
export type EntryExample = { type: string; text: string };
export async function entryExamples(code: string): Promise<{ order: string; en: string; examples: EntryExample[] }[]> {
  const xml = await call('view', { method: 'target_code', q: code });
  return blocks(xml, 'sense_info').map((s) => ({
    order: field(s, 'sense_order'),
    en: field(s, 'trans_word'),
    examples: blocks(s, 'example_info').map((e) => ({ type: field(e, 'type'), text: field(e, 'example').replace(/^[가나]\s*:\s*/, '') })),
  }));
}

// Example lines from any entry that contain the text, with the entry they come from
export async function examplesWith(text: string): Promise<{ code: string; text: string }[]> {
  const xml = await call('search', { q: text, part: 'exam', num: '50', sort: 'dict' });
  return blocks(xml, 'item').map((item) => ({ code: field(item, 'target_code'), text: field(item, 'example').replace(/^[가나]\s*:\s*/, '') }));
}

// Example sentences for one meaning, 해요체 ones first
// matchWord: the word the sentence must contain (defaults to the dictionary headword)
export async function examplesFor(sense: Sense, matchWord = sense.word): Promise<string[]> {
  const xml = await call('view', { method: 'target_code', q: sense.code });
  const infos = blocks(xml, 'sense_info');
  const info =
    infos.find((s) => sense.order && field(s, 'sense_order') === sense.order) ??
    infos.find((s) => sense.en && field(s, 'trans_word') === sense.en) ??
    infos[0] ?? '';
  const ex = blocks(info, 'example_info').map((e) => ({ type: field(e, 'type'), text: field(e, 'example').replace(/^[가나]\s*:\s*/, '') }));
  // Only sentences that really contain the word (one line of a dialogue sometimes doesn't)
  const sentences = ex
    .filter((e) => e.type === '문장' || e.type === '대화')
    .map((e) => e.text)
    .filter((t) => containsWord(t, matchWord.replace(/^-|-$/g, '')));
  const haeyo = sentences.filter((t) => /요[.?!]?$/.test(t));
  return [...haeyo, ...sentences.filter((t) => !haeyo.includes(t))];
}
