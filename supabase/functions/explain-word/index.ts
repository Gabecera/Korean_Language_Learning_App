// explain-word: an English meaning + a 해요체 example for a Korean phrase or grammar pattern that
// 한국어기초사전 doesn't have (경력을 쌓다, -(으)ㄹ 일이 없다). Called by Add words (lib/explain-word.ts)
// with the signed-in user's token (anonymous sessions count). Runs on Supabase (Deno), not in the app.
//
// Limits (enforced here): DAILY_LOOKUPS per user per 24 hours, DAILY_TOTAL for the project,
// MAX_CHARS of input. Each lookup is logged in user_word_lookups (supabase/sql/18-word-lookups.sql).
// The Anthropic key is the Edge Function secret ANTHROPIC_API_KEY (never in the app).
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-haiku-5-5';
const DAILY_LOOKUPS = 30;
const DAILY_TOTAL = 500;
const MAX_CHARS = 40;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const SECRET_KEY = Object.values(SECRET_KEYS)[0];
const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['korean', 'meaning', 'example', 'note'],
  properties: {
    korean: { type: 'boolean', description: 'false if the input is not Korean or not a real expression.' },
    meaning: { type: 'string', description: 'Short English meaning, like a dictionary gloss (under 60 characters). Use ~ for the slot a grammar pattern attaches to.' },
    example: { type: 'string', description: 'One natural everyday Korean sentence in 해요체 that uses it, about 15–35 characters.' },
    note: { type: 'string', description: 'One short English note on how it is used (formality, what it attaches to), or an empty string.' },
  },
} as const;

const SYSTEM = `You write flashcard entries for an intermediate Korean learner (around TOPIK 4).
Given a Korean word, phrase or grammar pattern, give its English meaning and one natural example sentence in 해요체.
For grammar patterns written with a leading hyphen (e.g. -(으)ㄹ 일이 없다), conjugate them correctly onto a verb in the example.
Keep the meaning short. Never use romanization.`;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!SECRET_KEY) return json({ error: 'Server is missing its Supabase secret key' }, 500);
  if (!ANTHROPIC_API_KEY) return json({ error: 'The ANTHROPIC_API_KEY secret is not set' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth?.user) return json({ error: 'Not signed in' }, 401);
  const userId = auth.user.id;

  let body: { word?: string; level?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const word = (body.word ?? '').trim();
  if (!word) return json({ error: 'Nothing to look up' }, 400);
  if (word.length > MAX_CHARS) return json({ error: 'Too long' }, 413);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const mine = await db.from('user_word_lookups').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since);
  if (mine.error) return json({ error: mine.error.message }, 500);
  if ((mine.count ?? 0) >= DAILY_LOOKUPS) return json({ error: 'limit', limit: DAILY_LOOKUPS }, 429);
  const all = await db.from('user_word_lookups').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((all.count ?? 0) >= DAILY_TOTAL) return json({ error: 'busy' }, 503);

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  let result: { korean: boolean; meaning: string; example: string; note: string };
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `Course level: ${body.level ?? '중급'}\n<word>${word}</word>` }],
    });
    if (response.stop_reason === 'refusal') return json({ error: 'declined' }, 422);
    const out = response.content.find((b) => b.type === 'text');
    if (!out || out.type !== 'text') return json({ error: 'No answer returned' }, 502);
    result = JSON.parse(out.text);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'busy' }, 503);
    if (e instanceof Anthropic.APIError) {
      console.error(`Anthropic error ${e.status}: ${e.message}`);
      return json({ error: 'The AI service had a problem, try again later' }, 502);
    }
    console.error('explain-word failed', e instanceof Error ? e.message : e);
    return json({ error: 'Lookup failed' }, 500);
  }

  const logged = await db.from('user_word_lookups').insert({ user_id: userId, word, model: MODEL });
  if (logged.error) console.error('Logging the lookup failed', logged.error.message);

  if (!result.korean) return json({ error: 'not-korean' }, 422);
  return json({ meaning: result.meaning, example: result.example, note: result.note });
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
