// Stands in for src/lib/captcha.ts. Bots sign in with a password before anything runs; if the app
// ever asks for a CAPTCHA token, it's about to make a new anonymous account, so the run stops.
export const TURNSTILE_SITE_KEY = '';
export const CAPTCHA_ORIGIN = 'https://gabecera.github.io';
export const onCaptchaWanted = () => () => {};
export function captchaAnswered() {}
export async function getCaptchaToken() {
  throw new Error('bots must already be signed in');
}
export const captchaHtml = () => '';
export async function testCaptcha() {
  throw new Error('bots must already be signed in');
}
