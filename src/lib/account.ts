import { supabase } from './supabase';
import { t } from './i18n';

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
  if (!supabase) return { ok: false, message: t('Backups are off (Supabase keys missing).', '백업이 꺼져 있어요 (Supabase 키가 없어요).') };
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { ok: false, message: t('That doesn’t look like an email address.', '이메일 주소가 아닌 것 같아요.') };
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { ok: false, message: t('Not signed in yet. Connect to the internet, wait a moment and try again.', '아직 로그인되지 않았어요. 인터넷에 연결하고 잠시 후 다시 시도하세요.') };
  const { error } = await supabase.auth.updateUser({ email: address });
  return error ? { ok: false, message: explain(error) } : { ok: true };
}

// Step 2: the code from the email. On success the account is permanent.
export async function confirmCode(email: string, code: string): Promise<Result> {
  if (!supabase) return { ok: false, message: t('Backups are off (Supabase keys missing).', '백업이 꺼져 있어요 (Supabase 키가 없어요).') };
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return { ok: false, message: t('The code is the 6 numbers in the email.', '코드는 이메일에 있는 숫자 6자리예요.') };
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email_change' });
  if (error) return { ok: false, message: explain(error) };
  await supabase.auth.refreshSession(); // so the saved login shows the email
  return { ok: true };
}

function explain(error: { message: string; code?: string; name?: string; status?: number }): string {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return t('No internet connection. Try again when you’re online.', '인터넷에 연결되어 있지 않아요. 온라인일 때 다시 시도하세요.');
  switch (error.code) {
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return t('Too many emails for now. Try again in an hour.', '지금은 이메일을 너무 많이 보냈어요. 한 시간 뒤에 다시 시도하세요.');
    case 'otp_expired':
      return t('That code is wrong or has expired. Check the newest email, or send a new code.', '코드가 틀렸거나 만료됐어요. 가장 최근 이메일을 확인하거나 새 코드를 보내세요.');
    case 'email_exists':
      return t('That email already has an account. Restoring it on this phone comes in the next step.', '이 이메일은 이미 계정이 있어요. 이 휴대폰으로 복원하는 기능은 다음 단계에서 나와요.');
    case 'email_address_invalid':
      return t('That email address can’t be used. Check it for typos.', '이 이메일 주소는 쓸 수 없어요. 오타가 있는지 확인하세요.');
    case 'email_address_not_authorized':
      return t('Supabase’s free email sender only sends to your Supabase team’s email. Use that address.', 'Supabase 무료 이메일은 Supabase 팀 이메일로만 보낼 수 있어요. 그 주소를 쓰세요.');
  }
  return error.message;
}
