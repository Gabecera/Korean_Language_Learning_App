// word-hook: one thing to picture for a Korean word whose meaning won't stick (the third miss, "Make it stick").
// Called by lib/word-hook.ts with the signed-in user's token (anonymous sessions count). Runs on Supabase
// (Deno), not in the app. Made like explain-word: same model and limits, and each call is logged in the same
// user_word_lookups table (supabase/sql/18-word-lookups.sql), so the two share the daily limit.
// It never says anything about a word's origin or hanja: those hints come from the dictionary (lib/hanja.ts).
// The Anthropic key is the Edge Function secret ANTHROPIC_API_KEY (never in the app).
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-haiku-5-5';
const DAILY_LOOKUPS = 30;
const DAILY_TOTAL = 500;
const MAX_CHARS = 40; // the word
const MAX_CONTEXT = 200; // its meaning and example, each

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const SECRET_KEY = Object.values(SECRET_KEYS)[0];
const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'picture', 'sure'],
  properties: {
    kind: { type: 'string', enum: ['feeling', 'thing', 'idea'], description: 'feeling = an emotion or inner state. thing = something one photo can clearly show (an object, plant, animal, food, place, visible action). idea = everything else.' },
    picture: { type: 'string', description: 'One short English line, under 110 characters. feeling: an everyday scene that causes it. thing: what to look for in a photo. idea: an empty string.' },
    sure: { type: 'boolean', description: 'true only if you are certain of the kind and that the picture fits this exact meaning.' },
  },
} as const;

const SYSTEM = `You help an intermediate Korean learner remember one word by giving them one thing to picture.
You get a Korean word, the English meaning they are learning, and an example sentence. Use that meaning only, even if the word has others.

Choose the kind:
- feeling: an emotion or inner state (쑥스럽다, 억울하다). The picture is a short everyday scene that makes a person feel it, written to "you", e.g. "Everyone claps for you and you don't know where to look."
- thing: a photo search for the word would clearly show it (무궁화, 다리미). The picture says what to look for, e.g. "A pink flower with five wide petals and a dark red center."
- idea: anything else: abstract nouns, relationships, grammar patterns, most verbs. The picture is an empty string.

Rules:
- Never explain or mention the word's origin, its parts, or its hanja. Never invent a memory trick from how the word sounds.
- The picture is plain English: no Korean, no romanization.
- If you are not certain, set sure to false.`;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!SECRET_KEY) return json({ error: 'Server is missing its Supabase secret key' }, 500);
  if (!ANTHROPIC_API_KEY) return json({ error: 'The ANTHROPIC_API_KEY secret is not set' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth?.user) return json({ error: 'Not signed in' }, 401);
  const userId = auth.user.id;

  let body: { word?: string; meaning?: string; example?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const word = String(body.word ?? '').trim();
  const meaning = String(body.meaning ?? '').trim().slice(0, MAX_CONTEXT);
  const example = String(body.example ?? '').trim().slice(0, MAX_CONTEXT);
  if (!word || !meaning) return json({ error: 'Nothing to look up' }, 400);
  if (word.length > MAX_CHARS) return json({ error: 'Too long' }, 413);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const mine = await db.from('user_word_lookups').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since);
  if (mine.error) return json({ error: mine.error.message }, 500);
  if ((mine.count ?? 0) >= DAILY_LOOKUPS) return json({ error: 'limit', limit: DAILY_LOOKUPS }, 429);
  const all = await db.from('user_word_lookups').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((all.count ?? 0) >= DAILY_TOTAL) return json({ error: 'busy' }, 503);

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  let result: { kind: 'feeling' | 'thing' | 'idea'; picture: string; sure: boolean };
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `<word>${word}</word>\n<meaning>${meaning}</meaning>\n<example>${example}</example>` }],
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
    console.error('word-hook failed', e instanceof Error ? e.message : e);
    return json({ error: 'Lookup failed' }, 500);
  }

  const logged = await db.from('user_word_lookups').insert({ user_id: userId, word, model: MODEL });
  if (logged.error) console.error('Logging the lookup failed', logged.error.message);

  // Not sure, or nothing to picture = "idea": the app shows the word parts or its usual screen
  const picture = result.picture.trim();
  const usable = result.sure && result.kind !== 'idea' && !!picture;
  return json({ kind: usable ? result.kind : 'idea', picture: usable ? picture : '', sure: result.sure });
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
