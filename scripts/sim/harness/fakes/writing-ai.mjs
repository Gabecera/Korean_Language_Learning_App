// src/lib/writing-ai.ts with the AI check (the check-writing Edge Function) replaced; the rest is real.
// eslint-disable-next-line import/no-unresolved -- 'sim-real:' is resolved by harness/build.mjs
export * from 'sim-real:writing-ai';

export async function checkWaiting() {
  return { fake: true };
}
