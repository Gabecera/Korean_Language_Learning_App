// src/lib/clip-audio.ts with the download (network + files) replaced; the rest is the real file.
// eslint-disable-next-line import/no-unresolved -- 'sim-real:' is resolved by harness/build.mjs
export * from 'sim-real:clip-audio';

export async function pullClips() {
  return { fake: true };
}
// A clip's lines as fake file addresses (the real one checks files on the phone)
export function clipFiles(c) {
  return c.lines.map((_, n) => `file:///sim/clips/${c.id}/${n}.mp3`);
}
