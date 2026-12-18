// Looks words up in 한국어기초사전 (Korean Learners' Dictionary).
// The app asks the krdict Edge Function (supabase/functions/krdict), which adds the dictionary key
// (a Supabase secret, never in the app) and sends back the dictionary's XML. Needs a sign-in
// (the anonymous one counts) and internet; 3,000 lookups per user per day.
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';
import { t } from './i18n';

// origin = 원어: hanja for Sino-Korean words (e.g. 學校), the source word for loanwords, '' for native words
// pos = 품사 (동사, 형용사, 명사…)
export type Sense = { code: string; word: string; pos: string; order: string; en: string; enDef: string; ko: string; pron: string; level: string; origin: string };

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
      pos: field(item, 'pos'),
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

// One dictionary entry in full. The last few are kept, so a word's examples and its 해요체 form are one lookup.
const views = new Map<string, Promise<string>>();
function viewEntry(code: string): Promise<string> {
  const saved = views.get(code);
  if (saved) return saved;
  const xml = call('view', { method: 'target_code', q: code });
  views.set(code, xml);
  xml.catch(() => views.delete(code)); // a failed lookup is asked again
  if (views.size > 20) views.delete(views.keys().next().value!);
  return xml;
}

// Every example of one dictionary entry, meaning by meaning, in the dictionary's order.
// type: 문장 (sentence), 대화 (one line of a dialogue; a dialogue's lines come one after another), 구 (phrase)…
export type EntryExample = { type: string; text: string };
export async function entryExamples(code: string): Promise<{ order: string; en: string; examples: EntryExample[] }[]> {
  const xml = await viewEntry(code);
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
  const xml = await viewEntry(sense.code);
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

// ---------- The 해요체 form of verbs and adjectives (듣다 → 들어요) ----------
// The dictionary's own form (활용) + 요. Tested by scripts/test-haeyo.mjs. One thing is worked out: the dictionary leaves
// the forms out of many compounds (퇴근하다, 시작되다, 교육시키다), and those always follow their last verb, so they get
// 하다 → 해요, 되다 → 돼요, 시키다 → 시켜요. Anything else without a form stays empty.

const squash = (s: string) => s.replace(/\s/g, '');
// A verb or adjective entry spelled exactly like the word (드시다 is listed under 들다: not its form)
const conjugates = (s: Sense, word: string) =>
  (s.pos === '동사' || s.pos === '형용사') && squash(s.word) === squash(word) && s.word !== '이다' && s.word !== '아니다';

// The dictionary doesn't label its forms (듣는, 들어, 들으니, 듣습니다), so the 아/어 form is known by its ending:
// no final consonant, one of the vowels an 아/어 form can end in (ㅏㅐㅑㅒㅓㅔㅕㅖㅘㅙㅝㅞ), and not -니다
// or the commands -너라 / -거라 (들어오너라, 데려가거라)
const AEO_VOWELS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 14, 15]);
function isAeo(form: string): boolean {
  const n = form.charCodeAt(form.length - 1) - 0xac00;
  return n >= 0 && n < 11172 && n % 28 === 0 && AEO_VOWELS.has(Math.floor(n / 28) % 21) && !/(니다|너라|거라)$/.test(form);
}

// The entry's 아/어 form (its short form, 준말, when it has one: 마시어 → 마셔) + 요. '' = none, or two that differ.
const COMPOUND: [string, string][] = [['하다', '해요'], ['되다', '돼요'], ['시키다', '시켜요']];
function haeyoFrom(view: string, word: string): string {
  const forms = new Set<string>();
  for (const c of blocks(view, 'conju_info')) {
    const full = field(c, 'conjugation');
    if (isAeo(full)) forms.add(field(c, 'abbreviation') || full);
  }
  if (!forms.size) {
    const w = squash(word);
    const last = COMPOUND.find(([verb]) => w.endsWith(verb));
    return last ? w.slice(0, -last[0].length) + last[1] : '';
  }
  return forms.size === 1 ? `${[...forms][0]}요` : '';
}

// The 해요체 form for the dictionary entry you picked. null = not a verb or adjective; '' = the dictionary
// doesn't give one. Throws when the dictionary can't be reached.
export async function haeyoFor(sense: Sense, word: string): Promise<string | null> {
  return conjugates(sense, word) ? haeyoFrom(await viewEntry(sense.code), word) : null;
}

const SMALL_WORDS = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'up', 'be', 'is', 'or', 'and', 'for', 'with', 'one', 'not', 'something', 'someone']);
const englishWords = (s: string) => new Set((s.toLowerCase().match(/[a-z]+/g) ?? []).filter((x) => !SMALL_WORDS.has(x)));

// The same when no entry was picked (words already in the app, a pasted list): the entry whose English matches
// the word's meaning. Several verbs can be spelled the same (걷다 → 걸어요 walk, 걷어요 roll up): when the meaning
// doesn't tell which one and their forms differ, form is '' and options has the forms to choose from.
export async function haeyoByMeaning(senses: Sense[], word: string, meaning: string): Promise<{ form: string | null; options: string[] }> {
  const mine = englishWords(meaning);
  const scores = new Map<string, number>(); // entry → how many of your words its best meaning has
  const first = new Map<string, Sense>();
  for (const s of senses) {
    if (!conjugates(s, word)) continue;
    if (!first.has(s.code)) first.set(s.code, s);
    const n = [...englishWords(s.en || s.enDef)].filter((x) => mine.has(x)).length;
    scores.set(s.code, Math.max(scores.get(s.code) ?? 0, n));
  }
  if (!first.size) return { form: null, options: [] };
  const best = Math.max(...scores.values());
  const forms: string[] = [];
  for (const [code, s] of first) if (scores.get(code) === best) forms.push((await haeyoFor(s, word)) ?? '');
  const different = [...new Set(forms)];
  return different.length === 1 ? { form: different[0], options: [] } : { form: '', options: different.filter(Boolean) };
}
