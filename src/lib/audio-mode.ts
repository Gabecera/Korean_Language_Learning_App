import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

// Play even when the iPhone's silent switch is on. Set once for the whole app (at launch, from the root
// layout) instead of by each screen as it opens: switching the audio session while the first word starts
// held that word back by a moment. Screens wait for this before their first play.
let ready: Promise<void> | null = null;
export function audioModeReady(): Promise<void> {
  ready ??= setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  return ready;
}

// Keeps the phone's sound switched on while a study screen is open; returns the function that lets go.
// expo-audio turns the audio session off 0.1 s after any of its players pauses, ends or is released, and it doesn't
// know the iPhone voice (expo-speech) is talking in that same session: a new card that used the iPhone voice right
// after a recorded one came late or silent. An empty player with keepAudioSessionActive, "played" once, holds the
// session without making a sound (it mixes with your music, as before).
export function holdAudioSession(): () => void {
  let holder: AudioPlayer | null = null;
  let released = false;
  void audioModeReady().then(() => {
    if (released) return;
    try {
      holder = createAudioPlayer(null, { keepAudioSessionActive: true });
      holder.play();
    } catch { /* the sound still works, just without the hold */ }
  });
  return () => {
    released = true;
    try { holder?.release(); } catch {}
    holder = null;
  };
}
