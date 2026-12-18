// make-audio: makes the 6 Chirp 3 HD voices (word + sentence) and an English translation
// for words added in the app (user_words with audio_status = 'waiting').
// Called every minute by pg_cron (supabase/sql/03-audio-cron.sql) with the secret key.
// Runs on Supabase (Deno), not in the app.
//
// Dictionary voice (SQL 21): also saves 한국어기초사전's recording of the word (a real person) as
// dictionary-word.mp3 when the dictionary has one (user_words.dict_audio = 'yes' / 'none').
// Words finished before that get theirs looked up a few at a time (DICT_BACKFILL per run).
//
// 해요체 form (SQL 31): for verbs and adjectives with a saved form (듣다 → 들어요) it also makes 2 recordings,
// achernar-haeyo.mp3 and charon-haeyo.mp3. Done after the words, a few per run, on their own: a problem here
// never holds back a word's voices, and its other files are never made again for it.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// Same voices as scripts/generate-audio.mjs
const VOICES = ['Achernar', 'Zephyr', 'Pulcherrima', 'Charon', 'Orus', 'Puck'];
const KINDS = ['word', 'sentence'] as const;
const BUCKET = 'word-audio';

// Spending limits: 8 words = 96 Google requests per run (Google allows 200 a minute),
// and at most 200 finished words per 24 hours.
const WORDS_PER_RUN = 8;
const DAILY_WORD_CAP = 200;
const PARALLEL_REQUESTS = 4;
const DICT_BACKFILL = 5;
// 해요체 forms: one female and one male voice, 5 words (10 requests) per run, at most 300 forms per 24 hours
const HAEYO_VOICES = ['Achernar', 'Charon'];
const HAEYO_PER_RUN = 5;
const DAILY_HAEYO_CAP = 300;

type Row = {
  user_id: string;
  id: string;
  word: string;
  sentence_ko: string;
  sentence_en: string;
  meaning: string;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
// All of the project's secret keys (sb_secret_…), by name. The scheduled job may send any of them.
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const GOOGLE_API_KEY = Deno.env.get('GOOGLE_API_KEY');
const KRDICT_API_KEY = Deno.env.get('KRDICT_API_KEY');

Deno.serve(async (req) => {
  // Only the scheduled job (which sends the secret key) may run this
  const sent = (req.headers.get('apikey') ?? '').trim();
  const SECRET_KEY = Object.values(SECRET_KEYS).find((k) => k === sent);
  if (!SECRET_KEY) {
    // Says why, without showing any key
    console.error(
      `Unauthorized: apikey header ${sent ? `starts with "${sent.slice(0, 10)}", ${sent.length} chars` : 'missing'}; ` +
        `project secret keys: ${Object.keys(SECRET_KEYS).join(', ') || 'none'}`,
    );
    return json({ error: 'Unauthorized' }, 401);
  }
  if (!GOOGLE_API_KEY) return json({ error: 'The GOOGLE_API_KEY secret is not set' }, 500);

  // The secret key bypasses row level security, so every query below names the user and word
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db
    .from('user_words')
    .select('id', { count: 'exact', head: true })
    .gte('audio_ready_at', since);
  if (countError) return json({ error: countError.message }, 500);
  const room = Math.min(WORDS_PER_RUN, DAILY_WORD_CAP - (count ?? 0));

  // New voices (Google): only while under the daily cap
  const results = [];
  if (room > 0) {
    const { data: words, error } = await db.rpc('claim_audio_jobs', { max_words: room });
    if (error) return json({ error: error.message }, 500);
    for (const w of (words ?? []) as Row[]) results.push(await makeWord(db, w));
  }

  // Finished words whose dictionary recording hasn't been looked up yet
  const dict = [];
  const { data: older } = await db
    .from('user_words')
    .select('user_id, id, word, meaning, dict_tries')
    .eq('audio_status', 'ready')
    .is('dict_audio', null)
    .lt('dict_tries', 3)
    .limit(DICT_BACKFILL);
  for (const w of older ?? []) {
    try {
      const found = await saveDictionaryAudio(db, w);
      await db.from('user_words').update({ dict_audio: found ? 'yes' : 'none' })
        .eq('user_id', w.user_id).eq('id', w.id).eq('word', w.word);
      dict.push({ id: w.id, found });
    } catch (e) {
      console.error(`dictionary voice ${w.id}: ${e instanceof Error ? e.message : e}`);
      await db.from('user_words').update({ dict_tries: (w.dict_tries ?? 0) + 1 }).eq('user_id', w.user_id).eq('id', w.id);
      dict.push({ id: w.id, error: true });
    }
  }

  let haeyo: unknown[] = [];
  try {
    haeyo = await makeHaeyo(db, since);
  } catch (e) {
    console.error(`haeyo: ${e instanceof Error ? e.message : e}`); // e.g. SQL 31 not run yet: everything else still works
  }
  return json({ processed: results, dictionary: dict, haeyo, ...(room > 0 ? {} : { skipped: `daily cap of ${DAILY_WORD_CAP} words reached` }) });
});

async function makeWord(db: SupabaseClient, w: Row) {
  try {
    if (!w.word.trim() || !w.sentence_ko.trim()) throw new Error('The word or the Korean sentence is empty');

    const jobs = VOICES.flatMap((voice) =>
      KINDS.map((kind) => ({ voice, kind, text: kind === 'word' ? w.word : w.sentence_ko })),
    );
    await inParallel(jobs, PARALLEL_REQUESTS, async ({ voice, kind, text }) => {
      const mp3 = await synth(text, voice);
      const path = `${w.user_id}/${w.id}/${voice.toLowerCase()}-${kind}.mp3`;
      const { error } = await db.storage.from(BUCKET).upload(path, mp3, { contentType: 'audio/mpeg', upsert: true });
      if (error) throw new Error(`Upload ${path}: ${error.message}`);
    });

    // Translate only when you didn't type your own English sentence
    const auto = w.sentence_en.trim() ? null : await translate(w.sentence_ko);

    // The dictionary's recording of the word (optional: any problem just means no dictionary voice)
    let dictAudio: 'yes' | 'none' | null = null;
    try {
      dictAudio = (await saveDictionaryAudio(db, w)) ? 'yes' : 'none';
    } catch (e) {
      console.error(`dictionary voice ${w.id}: ${e instanceof Error ? e.message : e}`); // looked up again later
    }

    // Only mark it ready if the word and sentence weren't edited while we were working
    const { error } = await db
      .from('user_words')
      .update({ audio_status: 'ready', audio_ready_at: new Date().toISOString(), audio_error: null, sentence_en_auto: auto, dict_audio: dictAudio, dict_tries: 0 })
      .eq('user_id', w.user_id)
      .eq('id', w.id)
      .eq('word', w.word)
      .eq('sentence_ko', w.sentence_ko);
    if (error) throw new Error(`Saving status: ${error.message}`);
    return { id: w.id, ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`make-audio ${w.id}: ${message}`);
    await db.from('user_words').update({ audio_error: message.slice(0, 500) }).eq('user_id', w.user_id).eq('id', w.id);
    return { id: w.id, ok: false, error: message };
  }
}

// ---------- 해요체 form (들어요) ----------

async function makeHaeyo(db: SupabaseClient, since: string) {
  const { count, error: countError } = await db
    .from('user_words')
    .select('id', { count: 'exact', head: true })
    .gte('haeyo_audio_at', since);
  if (countError) throw new Error(countError.message);
  const room = Math.min(HAEYO_PER_RUN, DAILY_HAEYO_CAP - (count ?? 0));
  if (room <= 0) return [];
  const { data, error } = await db.rpc('claim_haeyo_jobs', { max_words: room });
  if (error) throw new Error(error.message);

  const out: { id: string; ok: boolean }[] = [];
  for (const w of (data ?? []) as { user_id: string; id: string; haeyo: string }[]) {
    try {
      // Both voices first, then both uploads: a Google problem leaves the files as they were
      const made = await Promise.all(HAEYO_VOICES.map(async (voice) => ({ voice, mp3: await synth(w.haeyo, voice) })));
      for (const { voice, mp3 } of made) {
        const path = `${w.user_id}/${w.id}/${voice.toLowerCase()}-haeyo.mp3`;
        const { error: upError } = await db.storage.from(BUCKET).upload(path, mp3, { contentType: 'audio/mpeg', upsert: true });
        if (upError) throw new Error(`Upload ${path}: ${upError.message}`);
      }
      // Only if the form wasn't fixed while we were working (then the next run makes the new one)
      const { error: saveError } = await db
        .from('user_words')
        .update({ haeyo_audio: w.haeyo, haeyo_audio_at: new Date().toISOString(), haeyo_tries: 0, haeyo_claimed_at: null })
        .eq('user_id', w.user_id).eq('id', w.id).eq('haeyo', w.haeyo);
      if (saveError) throw new Error(`Saving status: ${saveError.message}`);
      out.push({ id: w.id, ok: true });
    } catch (e) {
      console.error(`haeyo ${w.id}: ${e instanceof Error ? e.message : e}`); // tried again in 10 minutes
      out.push({ id: w.id, ok: false });
    }
  }
  return out;
}

// ---------- Google ----------
// The key goes in a header, not the URL, so it can't show up in error messages.

async function synth(text: string, voice: string): Promise<Uint8Array> {
  const body = await google('https://texttospeech.googleapis.com/v1/text:synthesize', {
    input: { text },
    voice: { languageCode: 'ko-KR', name: `ko-KR-Chirp3-HD-${voice}` },
    audioConfig: { audioEncoding: 'MP3' },
  });
  return Uint8Array.from(atob(body.audioContent), (c) => c.charCodeAt(0));
}

async function translate(text: string): Promise<string> {
  const body = await google('https://translation.googleapis.com/language/translate/v2', {
    q: [text],
    source: 'ko',
    target: 'en',
    format: 'text',
  });
  return body.data.translations[0].translatedText;
}

// Retries "too many requests" and temporary Google errors, like the Mac script
// deno-lint-ignore no-explicit-any
async function google(url: string, payload: unknown): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_API_KEY! },
      body: JSON.stringify(payload),
    });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    const name = url.includes('texttospeech') ? 'Text-to-Speech' : 'Translation';
    throw new Error(`Google ${name} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

// ---------- Dictionary voice (한국어기초사전) ----------

const KRDICT = 'https://krdict.korean.go.kr/api';
const MEDIA = 'https://krdicmedia.korean.go.kr';

// Saves the dictionary's recording of the word as dictionary-word.mp3. false = it has none
// (not a headword, like a phrase or grammar pattern, or no entry matches the meaning).
async function saveDictionaryAudio(db: SupabaseClient, w: { user_id: string; id: string; word: string; meaning: string }): Promise<boolean> {
  const path = `${w.user_id}/${w.id}/dictionary-word.mp3`;
  const mp3 = KRDICT_API_KEY ? await dictionaryRecording(w.word.trim(), w.meaning ?? '') : null;
  if (!KRDICT_API_KEY) throw new Error('The KRDICT_API_KEY secret is not set');
  if (!mp3) {
    await db.storage.from(BUCKET).remove([path]); // an older word's recording, if it was edited
    return false;
  }
  const { error } = await db.storage.from(BUCKET).upload(path, mp3, { contentType: 'audio/mpeg', upsert: true });
  if (error) throw new Error(`Upload ${path}: ${error.message}`);
  return true;
}

async function dictionaryRecording(word: string, meaning: string): Promise<Uint8Array | null> {
  if (!word || /\s/.test(word) || word.startsWith('-')) return null; // phrases and patterns aren't headwords
  const search = await krdict('search', { q: word, part: 'word', advanced: 'y', method: 'exact', num: '10' });
  const entries = blocks(search, 'item').map((item) => ({
    code: field(item, 'target_code'),
    english: blocks(item, 'sense').map((s) => `${field(s, 'trans_word')} ${field(s, 'trans_dfn')}`).join(' '),
  })).filter((e) => e.code);
  if (!entries.length) return null;

  // Several entries (사과 = apology / apple): pick the one whose English matches your meaning
  let pick = entries[0];
  if (entries.length > 1) {
    const scored = entries.map((e) => ({ e, score: overlap(meaning, e.english) })).sort((a, b) => b.score - a.score);
    if (scored[0].score === 0 || scored[0].score === scored[1].score) return null; // can't tell which one
    pick = scored[0].e;
  }

  const view = await krdict('view', { method: 'target_code', q: pick.code });
  const page = blocks(view, 'pronunciation_info').map((p) => field(p, 'link')).find((l) => l.startsWith(MEDIA));
  if (!page) return null;
  const html = await (await fetch(page, { signal: AbortSignal.timeout(8000) })).text();
  const file = html.match(/fnCmdPlaywer\('audio',\s*'([^']+\.mp3)'/)?.[1];
  if (!file) return null;
  const res = await fetch(`${MEDIA}${file}`, { signal: AbortSignal.timeout(8000) });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.includes('audio')) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.length > 1000 && bytes.length < 1_000_000 ? bytes : null;
}

async function krdict(kind: 'search' | 'view', params: Record<string, string>): Promise<string> {
  const qs = new URLSearchParams({ key: KRDICT_API_KEY!, translated: 'y', trans_lang: '1', ...params });
  const res = await fetch(`${KRDICT}/${kind}?${qs}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Dictionary ${kind} ${res.status}`);
  return res.text();
}

// How many meaningful English words two meanings share
function overlap(a: string, b: string): number {
  const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((x) => x.length > 2 && !STOP.has(x)));
  const mine = words(a);
  let n = 0;
  for (const x of words(b)) if (mine.has(x)) n++;
  return n;
}
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'something', 'someone', 'one', 'not', 'from', 'into', 'state', 'act', 'thing']);

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
const blocks = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const field = (xml: string, tag: string) => { const b = blocks(xml, tag)[0]; return b === undefined ? '' : decode(b); };

// ---------- Helpers ----------

async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await work(queue.shift()!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
