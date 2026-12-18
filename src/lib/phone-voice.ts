import * as Speech from 'expo-speech';

// The iPhone's Korean voice, with the moment it's really heard. The first time after the app opens, iOS needs a
// moment (sometimes over a second) to load the voice, so anything that moves with the sound starts in onStart, not
// when speak() is called. If it never starts, it's asked once more.
const RETRY_MS = 3000;

export function sayKorean(text: string, o: { slow?: boolean; onStart?: () => void; onEnd?: () => void } = {}): () => void {
  let over = false; // stopped or finished
  let started = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const speak = (attempt: number) => {
    const end = () => {
      if (over || (attempt === 1 && retried)) return; // the first try, stopped for the second one
      over = true;
      clear();
      o.onEnd?.();
    };
    Speech.speak(text, {
      language: 'ko-KR', rate: o.slow ? 0.75 : 1,
      onStart: () => {
        if (over || started) return;
        started = true;
        clear();
        o.onStart?.();
      },
      onDone: end, onStopped: end, onError: end,
    });
  };
  let retried = false;
  timer = setTimeout(() => {
    timer = null;
    if (over || started) return;
    retried = true;
    void Speech.stop();
    speak(2);
  }, RETRY_MS);
  speak(1);
  return () => { over = true; clear(); void Speech.stop(); };
}

// About how long the voice takes to say a word (its length can't be read beforehand)
export const spokenMs = (text: string, slow = false) => (500 + 200 * text.replace(/\s/g, '').length) / (slow ? 0.75 : 1);
