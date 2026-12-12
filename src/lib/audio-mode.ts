import { setAudioModeAsync } from 'expo-audio';

// Play even when the iPhone's silent switch is on. Set once for the whole app (at launch, from the root
// layout) instead of by each screen as it opens: switching the audio session while the first word starts
// held that word back by a moment. Screens wait for this before their first play.
let ready: Promise<void> | null = null;
export function audioModeReady(): Promise<void> {
  ready ??= setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  return ready;
}
