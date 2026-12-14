// check-writing (Writing practice Part 2): checks a learner's Korean writing with Claude and
// returns structured feedback. Called by the app (lib/writing-ai.ts) with the signed-in user's
// token (anonymous sessions count). Runs on Supabase (Deno), not in the app.
//
// Limits (enforced here, not in the app): DAILY_CHECKS per user per 24 hours, DAILY_TOTAL for
// the whole project, MAX_CHARS of text. Every check is logged in user_writing_checks
// (supabase/sql/16-writing-checks.sql); that log is what the limits count.
// The Anthropic key is the Edge Function secret ANTHROPIC_API_KEY (never in the app).
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = 'claude-opus-5-5';
const DAILY_CHECKS = 10;
const DAILY_TOTAL = 200;
const MAX_CHARS = 2000;
const MAX_WORDS = 12;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const SECRET_KEY = Object.values(SECRET_KEYS)[0];
const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');

type Body = {
  entry_id?: string;
  text?: string;
  style?: 'haeyo' | 'handa';
  format?: 'paragraph' | 'sentences';
  level?: string; // course level: 초급 / 중급 / 고급
  words?: string[];
  lang?: 'en' | 'ko'; // the app's language: the explanations come back in it (older apps send none = English)
};

// The shape Claude must answer in (structured outputs)
const FEEDBACK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'words', 'corrections', 'natural', 'level', 'next_steps', 'new_words'],
  properties: {
    summary: { type: 'string', description: 'One or two encouraging sentences in the feedback language about the piece overall.' },
    words: {
      type: 'array',
      description: 'One entry per target word, in the order given.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'used', 'correct', 'note'],
        properties: {
          word: { type: 'string' },
          used: { type: 'boolean', description: 'The word appears in any conjugated or particle-attached form.' },
          correct: { type: 'boolean', description: 'Used with a natural meaning and correct grammar. false if not used.' },
          note: { type: 'string', description: 'Short note in the feedback language; empty string if used correctly.' },
        },
      },
    },
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['original', 'fixed', 'type', 'reason'],
        properties: {
          original: { type: 'string', description: 'Copied exactly from the learner text (a short span, not a whole paragraph).' },
          fixed: { type: 'string' },
          type: { type: 'string', enum: ['grammar', 'word choice', 'spacing', 'style', 'spelling'] },
          reason: { type: 'string', description: 'One short sentence in the feedback language.' },
        },
      },
    },
    natural: { type: 'string', description: 'The whole text rewritten to sound natural, same meaning, same style, using the target words.' },
    level: {
      type: 'object',
      additionalProperties: false,
      required: ['topik', 'sogang', 'comment'],
      properties: {
        topik: { type: 'string', description: 'e.g. "TOPIK 4"' },
        sogang: { type: 'string', description: 'e.g. "Sogang 4B"' },
        comment: { type: 'string', description: 'One sentence in the feedback language on why.' },
      },
    },
    next_steps: {
      type: 'array',
      description: '1 or 2 concrete upgrades one level up, in the feedback language: a grammar pattern or connector, with a short Korean example.',
      items: { type: 'string' },
    },
    new_words: {
      type: 'array',
      description: '0 to 2 words or expressions (not among the target words) that would have made this piece better and are worth learning at this level. Dictionary form.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'meaning', 'why', 'example'],
        properties: {
          word: { type: 'string', description: 'Korean, dictionary form (e.g. 결정하다, -는 반면에).' },
          meaning: { type: 'string', description: 'Short English meaning (always English, whatever the feedback language).' },
          why: { type: 'string', description: 'One short sentence in the feedback language: where it fits in this piece.' },
          example: { type: 'string', description: 'One natural Korean example sentence in 해요체 that uses it, ideally on the learner\'s topic. No romanization.' },
        },
      },
    },
  },
} as const;

const SYSTEM = `You are a Korean writing tutor for an intermediate learner (around TOPIK 4, aiming for TOPIK 5) who studies at a Korean language school.
The learner writes a short piece using a list of target words, in a required style:
- 해요체: polite spoken style; sentences end in -아요/-어요 etc. -(스)ㅂ니다 is acceptable but formal.
- 한다체: written essay style (TOPIK 53/54); no -요 or -(스)ㅂ니다, and no spoken endings like -거든요, -잖아요, -네요, -더라고요.
Give honest, specific feedback:
- Correct real errors only (grammar, word choice, spacing/띄어쓰기, style mismatches, spelling). Don't rewrite things that are already natural just to vary them.
- In "corrections", "original" must be copied character-for-character from the learner's text so it can be highlighted.
- For each target word, judge whether it's used, and used correctly and naturally.
- The natural version keeps the learner's meaning, the required style and the target words.
- Explanations (summary, word notes, reasons, level comment, next steps, why) are short and in the feedback language given with the text. In English, Korean examples are fine. In Korean, write plain, clear 해요체 an intermediate learner can read easily, using common grammar terms (조사, 어미, 띄어쓰기). New words' "meaning" is always English.
- "new_words": suggest at most 2, only if they'd clearly help; an empty list is fine.
- Be encouraging but don't inflate the level estimate.
Never use romanization.`;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!SECRET_KEY) return json({ error: 'Server is missing its Supabase secret key' }, 500);
  if (!ANTHROPIC_API_KEY) return json({ error: 'The ANTHROPIC_API_KEY secret is not set' }, 500);

  // Who's asking: the app sends the signed-in user's token
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth?.user) return json({ error: 'Not signed in' }, 401);
  const userId = auth.user.id;

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const text = (body.text ?? '').trim();
  const words = (body.words ?? []).filter((w) => typeof w === 'string' && w.trim()).slice(0, MAX_WORDS);
  if (!body.entry_id || !text) return json({ error: 'Nothing to check' }, 400);
  if (text.length > MAX_CHARS) return json({ error: `Too long: at most ${MAX_CHARS} characters` }, 413);
  const style = body.style === 'handa' ? 'handa' : 'haeyo';

  // Limits: this user, then the whole project, over the last 24 hours
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const mine = await db.from('user_writing_checks').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since);
  if (mine.error) return json({ error: mine.error.message }, 500);
  if ((mine.count ?? 0) >= DAILY_CHECKS) {
    const oldest = await db.from('user_writing_checks').select('created_at').eq('user_id', userId)
      .gte('created_at', since).order('created_at').limit(1).single();
    const resetAt = oldest.data ? new Date(oldest.data.created_at).getTime() + 24 * 60 * 60 * 1000 : null;
    return json({ error: 'limit', limit: DAILY_CHECKS, resetAt }, 429);
  }
  const all = await db.from('user_writing_checks').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((all.count ?? 0) >= DAILY_TOTAL) return json({ error: 'busy' }, 503);

  const prompt = [
    `Style: ${style === 'handa' ? '한다체' : '해요체'}`,
    `Format: ${body.format === 'sentences' ? 'one sentence per target word' : 'a short paragraph (3–5 sentences)'}`,
    `Course level: ${body.level ?? '중급'}`,
    `Target words: ${words.join(', ') || '(none)'}`,
    `Feedback language: ${body.lang === 'ko' ? 'Korean (한국어)' : 'English'}`,
    '',
    'Learner text:',
    '<text>',
    text,
    '</text>',
  ].join('\n');

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  let feedback: unknown;
  let usage: { input_tokens?: number; output_tokens?: number } = {};
  let servedBy = MODEL;
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // a declined request is answered by another Claude model
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: FEEDBACK_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'refusal') return json({ error: 'declined' }, 422);
    if (response.stop_reason === 'max_tokens') return json({ error: 'Feedback was cut off, try again' }, 502);
    const out = response.content.find((b) => b.type === 'text');
    if (!out || out.type !== 'text') return json({ error: 'No feedback returned' }, 502);
    feedback = JSON.parse(out.text);
    usage = response.usage ?? {};
    servedBy = response.model;
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'busy' }, 503);
    if (e instanceof Anthropic.AuthenticationError) {
      console.error('Anthropic key rejected');
      return json({ error: 'Server key problem' }, 500);
    }
    if (e instanceof Anthropic.APIError) {
      console.error(`Anthropic error ${e.status}: ${e.message}`);
      return json({ error: 'The AI service had a problem, try again later' }, 502);
    }
    console.error('check-writing failed', e instanceof Error ? e.message : e);
    return json({ error: 'Check failed' }, 500);
  }

  // Log the check (counts toward the limit) and keep the feedback with the piece
  const logged = await db.from('user_writing_checks').insert({
    user_id: userId, entry_id: body.entry_id, input_chars: text.length, model: servedBy,
    input_tokens: usage.input_tokens ?? null, output_tokens: usage.output_tokens ?? null, feedback,
  });
  if (logged.error) console.error('Logging the check failed', logged.error.message);
  await db.from('user_writing').update({ ai_feedback: feedback }).eq('user_id', userId).eq('id', body.entry_id);

  return json({ feedback, model: servedBy, used: (mine.count ?? 0) + 1, limit: DAILY_CHECKS });
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
