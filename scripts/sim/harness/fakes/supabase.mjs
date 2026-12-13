// Stands in for src/lib/supabase.ts: the TEST project, signed in as the bot with its password.
// Only the publishable key is used (passed in by sim.mjs); never the secret key.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { guardedFetch } from '../guards.mjs';

const url = process.env.SIM_SUPABASE_URL;
const key = process.env.SIM_SUPABASE_KEY;
if (!url || !key) throw new Error('SIM_SUPABASE_URL / SIM_SUPABASE_KEY not set (sim.mjs sets them)');

export const supabase = createClient(url, key, {
  auth: {
    storage: globalThis.localStorage, // in memory for this run, like the phone's localStorage
    autoRefreshToken: false, // the harness controls time; a token is refreshed when it's used
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: { fetch: guardedFetch },
});

export function botAccount() {
  const accounts = JSON.parse(readFileSync(process.env.SIM_ACCOUNTS, 'utf8'));
  const list = Array.isArray(accounts) ? accounts : (accounts.bots ?? []);
  const bot = list.find((b) => b.persona === process.env.SIM_BOT);
  if (!bot?.password) throw new Error(`No account with a password for ${process.env.SIM_BOT} in bot-accounts.local.json`);
  return bot;
}

// The restore check: the emailed 6-digit code is the one step faked. Code 000000 for the bot's own
// email signs in with its password (what verifyOtp would do with the real code); anything else goes
// to the real verifyOtp.
if (process.env.SIM_MODE === 'restore') {
  const realVerify = supabase.auth.verifyOtp.bind(supabase.auth);
  supabase.auth.verifyOtp = async (p) => {
    const bot = botAccount();
    if (p?.type === 'email' && p.token === '000000' && p.email === bot.email.trim().toLowerCase()) {
      return supabase.auth.signInWithPassword({ email: bot.email, password: bot.password });
    }
    return realVerify(p);
  };
}

// The bot logs in once at the start, so sync.ts finds a session and never signs up anonymously
export async function signInBot() {
  const bot = botAccount();
  const { data, error } = await supabase.auth.signInWithPassword({ email: bot.email, password: bot.password });
  if (error) throw new Error(`Sign-in failed for ${bot.email}: ${error.message}`);
  return data.user.id;
}
