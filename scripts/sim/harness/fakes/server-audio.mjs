// src/lib/server-audio.ts with the parts that use the network or phone files replaced.
// The rest (offline status, audioToDownload, wordsWaitingForVoices, dictionaryWordFor…) is the real file.
// eslint-disable-next-line import/no-unresolved -- 'sim-real:' is resolved by harness/build.mjs
import { variantsFor as realVariantsFor } from 'sim-real:server-audio';
import { VOICES } from '../../../../src/lib/voices';
// eslint-disable-next-line import/no-unresolved -- 'sim-real:' is resolved by harness/build.mjs
export * from 'sim-real:server-audio';

// Recordings "on the phone" for every word, so the real voice rotation runs (pickVariant + recordHeard)
export function variantsFor(wordId) {
  const real = realVariantsFor(wordId); // built-in words: their real recordings (numbers, like require())
  if (real.length) return real;
  return VOICES.map((v) => ({
    id: `${wordId}-${v.name.toLowerCase()}`,
    label: v.label,
    gender: v.gender,
    word: `file:///sim/${wordId}/${v.name.toLowerCase()}-word.mp3`,
    sentence: `file:///sim/${wordId}/${v.name.toLowerCase()}-sentence.mp3`,
    fake: true,
  }));
}
export async function pullAudio() {
  return { fake: true };
}
export async function pullHaeyoAudio() {
  return { fake: true };
}
export async function ensureAudio() {
  return { fake: true };
}
export function trimAudio() {}
export function holdAudio() {
  return () => {};
}
export function forgetAudio() {}
