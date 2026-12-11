// krdict: looks things up in 한국어기초사전 (krdict.korean.go.kr) for the app, so the dictionary
// key never has to be in the app. Called by src/lib/krdict.ts with the signed-in user's token
// (anonymous sessions count). Returns the dictionary's XML unchanged; the app parses it.
// Runs on Supabase (Deno), not in the app.
//
// Only the requests the app makes are allowed (search / view, a few parameters, short queries).
// Limit: DAILY_LOOKUPS per user per day, counted in user_dict_usage (supabase/sql/20-dict-usage.sql;
// counts only, the words looked up aren't stored). The key is the Edge Function secret KRDICT_API_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';

const DAILY_LOOKUPS = 3000;
const TIMEOUT_MS = 7000;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SECRET_KEYS: Record<string, string> = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
const SECRET_KEY = Object.values(SECRET_KEYS)[0];
const KRDICT_API_KEY = Deno.env.get('KRDICT_API_KEY');

// What the app sends, and which values each parameter may have
const ALLOWED: Record<string, (v: string) => boolean> = {
  q: (v) => v.length > 0 && v.length <= 100,
  part: (v) => ['word', 'exam'].includes(v),
  advanced: (v) => v === 'y' || v === 'n',
  method: (v) => ['exact', 'include', 'start', 'end', 'target_code'].includes(v),
  num: (v) => /^\d{1,3}$/.test(v) && Number(v) >= 10 && Number(v) <= 100,
  start: (v) => /^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 1000,
  sort: (v) => ['dict', 'popular'].includes(v),
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!SECRET_KEY) return json({ error: 'Server is missing its Supabase secret key' }, 500);
  if (!KRDICT_API_KEY) return json({ error: 'The KRDICT_API_KEY secret is not set' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth?.user) return json({ error: 'Not signed in' }, 401);

  let body: { kind?: string; params?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const kind = body.kind;
  if (kind !== 'search' && kind !== 'view') return json({ error: 'Unknown lookup' }, 400);
  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(body.params ?? {})) {
    const ok = ALLOWED[name];
    if (!ok || typeof value !== 'string' || !ok(value)) return json({ error: `Not allowed: ${name}` }, 400);
    params[name] = value;
  }
  if (!params.q) return json({ error: 'Nothing to look up' }, 400);

  const counted = await db.rpc('count_dict_lookup', { p_user: auth.user.id, p_max: DAILY_LOOKUPS });
  if (counted.error) return json({ error: counted.error.message }, 500);
  if (counted.data !== true) return json({ error: 'limit', limit: DAILY_LOOKUPS }, 429);

  const qs = new URLSearchParams({ key: KRDICT_API_KEY, translated: 'y', trans_lang: '1', ...params });
  try {
    const res = await fetch(`https://krdict.korean.go.kr/api/${kind}?${qs}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const xml = await res.text();
    return new Response(xml, { status: res.ok ? 200 : 502, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
    console.error('krdict failed', e instanceof Error ? e.message : e);
    return json({ error: timedOut ? 'timeout' : 'The dictionary didn’t answer' }, timedOut ? 504 : 502);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
