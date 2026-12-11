import { supabase } from './supabase';

// Sign-in + progress backup Part 2: keeping your account with your email.
// On first launch the app signs in anonymously (sync.ts). Adding an email turns that same
// account into a permanent one (Supabase "email change" with a 6-digit code), so nothing has
// to be uploaded again and the backups stay where they are.

export type Account =
  | { kind: 'none' }                   // no Supabase keys (the app runs without backups)
  | { kind: 'anonymous' }              // backed up to this phone's login only
  | { kind: 'email'; email: string };  // permanent

// From the saved login, so it works offline
export async function getAccount(): Promise<Account> {
  if (!supabase) return { kind: 'none' };
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  return email ? { kind: 'email', email } : { kind: 'anonymous' };
}

export type Result = { ok: true } | { ok: false; message: string };

// Step 1: email a 6-digit code to this address
export async function sendCode(email: string): Promise<Result> {
  if (!supabase) return { ok: false, message: 'Backups are off (Supabase keys missing).' };
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { ok: false, message: 'That doesn’t look like an email address.' };
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ok: false, message: 'Not signed in yet. Connect to the internet, wait a moment and try again.' };
  const { error } = await supabase.auth.updateUser({ email: address });
  return error ? { ok: false, message: explain(error) } : { ok: true };
}

// Step 2: the code from the email. On success the account is permanent.
export async function confirmCode(email: string, code: string): Promise<Result> {
  if (!supabase) return { ok: false, message: 'Backups are off (Supabase keys missing).' };
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return { ok: false, message: 'The code is the 6 numbers in the email.' };
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email_change' });
  if (error) return { ok: false, message: explain(error) };
  await supabase.auth.refreshSession(); // so the saved login shows the email
  return { ok: true };
}

function explain(error: { message: string; code?: string; name?: string; status?: number }): string {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return 'No internet connection. Try again when you’re online.';
  switch (error.code) {
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many emails for now. Try again in an hour.';
    case 'otp_expired':
      return 'That code is wrong or has expired. Check the newest email, or send a new code.';
    case 'email_exists':
      return 'That email already has an account. Restoring it on this phone comes in the next step.';
    case 'email_address_invalid':
      return 'That email address can’t be used. Check it for typos.';
    case 'email_address_not_authorized':
      return 'Supabase’s free email sender only sends to your Supabase team’s email. Use that address.';
  }
  return error.message;
}
