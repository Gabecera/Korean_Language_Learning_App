// make-clip: makes the audio-only mastery test clips (user_mastery_clips with status 'waiting').
// Each line of the dialogue (or the one sentence) becomes its own MP3, spoken by the voice of its
// speaker (line 1 → voices[0], line 2 → voices[1], line 3 → voices[0]…), plus an English
// translation of the whole clip. The app plays the lines in order.
// Called every minute by pg_cron (supabase/sql/11-clip-cron.sql) with the secret key.
// Runs on Supabase (Deno), not in the app.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

// Same voices as scripts/generate-audio.mjs, src/lib/voices.ts and make-audio
const VOICES = ['Achernar', 'Zephyr', 'Pulcherrima', 'Charon', 'Orus', 'Puck'];
const BUCKET = 'word-audio';

// Spending limits: 8 clips (at most 32 Google requests) per run, 50 finished clips per 24 hours
const CLIPS_PER_RUN = 8;
const DAILY_CLIP_CAP = 50;
const MAX_LINE_CHARS = 300;

type Row = {
  user_id: string;
  id: string;
  lines: unknown;
  voices: string[];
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
    console.error(`Unauthorized: apikey header ${sent ? `${sent.length} chars` : 'missing'}`);
    return json({ error: 'Unauthorized' }, 401);
  }
  if (!GOOGLE_API_KEY) return json({ error: 'The GOOGLE_API_KEY secret is not set' }, 500);

  // The secret key bypasses row level security, so every query below names the user and clip
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db
    .from('user_mastery_clips')
    .select('id', { count: 'exact', head: true })
    .gte('ready_at', since);
  if (countError) return json({ error: countError.message }, 500);
  const room = Math.min(CLIPS_PER_RUN, DAILY_CLIP_CAP - (count ?? 0));
  if (room <= 0) return json({ skipped: `daily cap of ${DAILY_CLIP_CAP} clips reached` });

  const { data: clips, error } = await db.rpc('claim_clip_jobs', { max_clips: room });
  if (error) return json({ error: error.message }, 500);

  const results = [];
  for (const c of (clips ?? []) as Row[]) results.push(await makeClip(db, c));
  return json({ processed: results });
});

async function makeClip(db: SupabaseClient, c: Row) {
  try {
    // The app wrote these, so check them before spending anything
    const lines = Array.isArray(c.lines) ? c.lines.filter((l): l is string => typeof l === 'string' && !!l.trim()) : [];
    if (!lines.length || lines.length !== (c.lines as unknown[]).length) throw new Error('The clip has no text, or a line is empty');
    if (lines.some((l) => l.length > MAX_LINE_CHARS)) throw new Error(`A line is longer than ${MAX_LINE_CHARS} characters`);
    if (!c.voices.length || c.voices.some((v) => !VOICES.includes(v))) throw new Error(`Unknown voice in ${c.voices.join(', ')}`);

    // One file per line: <user>/clips/<clip>/1.mp3, 2.mp3…
    await Promise.all(lines.map(async (text, i) => {
      const mp3 = await synth(text, c.voices[i % c.voices.length]);
      const path = `${c.user_id}/clips/${c.id}/${i + 1}.mp3`;
      const { error } = await db.storage.from(BUCKET).upload(path, mp3, { contentType: 'audio/mpeg', upsert: true });
      if (error) throw new Error(`Upload ${path}: ${error.message}`);
    }));

    const textEn = await translate(lines.join('\n'));

    const { error } = await db
      .from('user_mastery_clips')
      .update({ status: 'ready', ready_at: new Date().toISOString(), error: null, text_en: textEn })
      .eq('user_id', c.user_id)
      .eq('id', c.id);
    if (error) throw new Error(`Saving status: ${error.message}`);
    return { id: c.id, ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`make-clip ${c.id}: ${message}`);
    // After the 3rd try it's given up on, so the app can stop waiting and pick another clip
    const { data } = await db.from('user_mastery_clips').select('attempts').eq('user_id', c.user_id).eq('id', c.id).single();
    const failed = (data?.attempts ?? 0) >= 3;
    await db.from('user_mastery_clips')
      .update({ error: message.slice(0, 500), ...(failed ? { status: 'failed' } : {}) })
      .eq('user_id', c.user_id).eq('id', c.id);
    return { id: c.id, ok: false, error: message };
  }
}

// ---------- Google (same as make-audio) ----------
// The key goes in a header, not the URL, so it can't show up in error messages.

async function synth(text: string, voice: string): Promise<Uint8Array> {
  const body = await google('https://texttospeech.googleapis.com/v1/text:synthesize', {
    input: { text },
    voice: { languageCode: 'ko-KR', name: `ko-KR-Chirp3-HD-${voice}` },
    audioConfig: { audioEncoding: 'MP3' },
  });
  return Uint8Array.from(atob(body.audioContent), (ch) => ch.charCodeAt(0));
}

// The lines are translated together so the dialogue reads naturally; one line per line
async function translate(text: string): Promise<string> {
  const body = await google('https://translation.googleapis.com/language/translate/v2', {
    q: [text],
    source: 'ko',
    target: 'en',
    format: 'text',
  });
  return body.data.translations[0].translatedText;
}

// Retries "too many requests" and temporary Google errors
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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
