// CAPTCHA (Cloudflare Turnstile, invisible): a fresh "you're a person" token for the sign-in
// calls Supabase protects (automatic anonymous sign-in, Send code for Restore).
// Turnstile only runs in a browser, so components/captcha-host.tsx keeps a hidden web view in the
// root layout; it loads the widget only while a token is wanted. Tokens are single-use and expire,
// so each call gets a new one right before it's used.
//
// The site key (public by design) is EXPO_PUBLIC_TURNSTILE_SITE_KEY in .env.local. Without it,
// getCaptchaToken() returns undefined and sign-ins are sent without a token (CAPTCHA off).
// The secret key lives only in Supabase (Authentication → Attack Protection).

import { viewing } from './viewer/state';

export const TURNSTILE_SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '';
// The page claims to be on this site (registered as the widget's hostname in Cloudflare)
export const CAPTCHA_ORIGIN = 'https://gabecera.github.io';
const TIMEOUT_MS = 15_000;

type Waiting = { resolve: (token: string | undefined) => void; timer: ReturnType<typeof setTimeout> };
let waiting: Waiting[] = [];
let listener: ((active: boolean) => void) | null = null;

// captcha-host.tsx: shows the web view while someone is waiting for a token
export function onCaptchaWanted(fn: (active: boolean) => void): () => void {
  listener = fn;
  if (waiting.length) fn(true);
  return () => { if (listener === fn) listener = null; };
}

// captcha-host.tsx: the widget answered (token, or undefined on an error)
export function captchaAnswered(token: string | undefined) {
  const all = waiting;
  waiting = [];
  for (const w of all) {
    clearTimeout(w.timer);
    w.resolve(token);
  }
  listener?.(false);
}

// A fresh token, or undefined (CAPTCHA not set up, offline, or the widget failed within 15 s).
// The sign-in then goes without one: fine while CAPTCHA is off, refused once it's on.
export function getCaptchaToken(): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY || viewing()) return Promise.resolve(undefined); // never while a bot's phone is open (lib/viewer)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting = waiting.filter((w) => w.resolve !== resolve);
      if (!waiting.length) listener?.(false);
      resolve(undefined);
    }, TIMEOUT_MS);
    waiting.push({ resolve, timer });
    listener?.(true);
  });
}

// The hidden page: renders the invisible widget and posts the token back to the app
export function captchaHtml(): string {
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=start&render=explicit" async defer></script>
</head><body><div id="w"></div><script>
function send(m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
function start() {
  turnstile.render('#w', {
    sitekey: ${JSON.stringify(TURNSTILE_SITE_KEY)},
    callback: function (t) { send({ token: t }); },
    'error-callback': function (e) { send({ error: String(e) }); return true; },
    'expired-callback': function () { send({ error: 'expired' }); },
  });
}
</script></body></html>`;
}

// Settings → Developer tools (dev only): gets a token and signs in once with a throwaway client, so
// Supabase checks it. Makes an empty anonymous account; the phone's own login isn't touched.
export async function testCaptcha(): Promise<string> {
  if (viewing()) return 'Not while viewing a bot’s phone (sync is off).';
  if (!TURNSTILE_SITE_KEY) return 'No site key: add EXPO_PUBLIC_TURNSTILE_SITE_KEY to .env.local and restart with --clear.';
  const started = Date.now();
  const token = await getCaptchaToken();
  if (!token) return 'No token from Turnstile (offline, or the hostname isn’t allowed on the widget). See the Expo log for "[captcha]".';
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return `Got a token in ${seconds} s (Supabase keys missing, so not checked).`;
  const { createClient } = await import('@supabase/supabase-js');
  const throwaway = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await throwaway.auth.signInAnonymously({ options: { captchaToken: token } });
  return error
    ? `Got a token in ${seconds} s, but Supabase refused it: ${error.message}`
    : `Got a token in ${seconds} s and Supabase accepted it ✓`;
}
