// make-audio: makes the 6 Chirp 3 HD voices (word + sentence) and an English translation
// for words added in the app (user_words with audio_status = 'waiting').
// Called every minute by pg_cron (supabase/sql/03-audio-cron.sql) with the secret key.
// Runs on Supabase (Deno), not in the app.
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

type Row = {
  user_id: string;
  id: string;
  word: string;
  sentence_ko: string;
  sentence_en: string;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
// All of the project's secret keys (sb_secret_…), by name. The scheduled job may send any of them.
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const GOOGLE_API_KEY = Deno.env.get('GOOGLE_API_KEY');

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
  if (room <= 0) return json({ skipped: `daily cap of ${DAILY_WORD_CAP} words reached` });

  const { data: words, error } = await db.rpc('claim_audio_jobs', { max_words: room });
  if (error) return json({ error: error.message }, 500);

  const results = [];
  for (const w of (words ?? []) as Row[]) results.push(await makeWord(db, w));
  return json({ processed: results });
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

    // Only mark it ready if the word and sentence weren't edited while we were working
    const { error } = await db
      .from('user_words')
      .update({ audio_status: 'ready', audio_ready_at: new Date().toISOString(), audio_error: null, sentence_en_auto: auto })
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
