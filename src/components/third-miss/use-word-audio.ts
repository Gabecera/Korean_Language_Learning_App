import { useEffect, useRef, useState } from 'react';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';

import type { Word } from '../../data/words';
import { cachedSource } from '../../lib/audio-cache';
import { audioModeReady } from '../../lib/audio-mode';
import { hiddenVoices } from '../../lib/db';
import { variantsFor } from '../../lib/server-audio';
import type { AudioVariant } from '../../lib/voice-picker';

// Audio for the third-miss activities (study schedule Batch 7). Offline rule: a recorded voice on the phone,
// else the iPhone's Korean voice, so an activity is never silent. One player at a time; a fresh player per
// play (CLAUDE.md audio rules: listener before loading, seek to 0 before play, release when done).

const LOAD_WAIT_MS = 2500;

// A word's recorded voices you haven't hidden, female and male taking turns
export function voicesFor(word: Word): AudioVariant[] {
  const hidden = hiddenVoices(word.id);
  const vs = variantsFor(word.id).filter((v) => !hidden.has(v.id));
  const f = vs.filter((v) => v.gender === 'F').sort(() => Math.random() - 0.5);
  const m = vs.filter((v) => v.gender === 'M').sort(() => Math.random() - 0.5);
  const out: AudioVariant[] = [];
  for (let i = 0; i < Math.max(f.length, m.length); i++) {
    if (f[i]) out.push(f[i]);
    if (m[i]) out.push(m[i]);
  }
  return out;
}

export function useWordAudio() {
  const [playing, setPlaying] = useState(false);
  const player = useRef<AudioPlayer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function stop() {
    Speech.stop();
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const p = player.current;
    player.current = null;
    if (p) {
      try { p.pause(); } catch {}
      try { p.release(); } catch {}
    }
    setPlaying(false);
  }
  useEffect(() => stop, []);

  // voice = which recorded voice (null/undefined = the first one there is); slow = 0.75×
  function play(word: Word, kind: 'word' | 'sentence', voice?: AudioVariant | null, slow = false) {
    stop();
    const v = voice ?? voicesFor(word)[0] ?? null;
    const text = kind === 'word' ? word.word : word.sentenceKo;
    const phoneVoice = () => {
      setPlaying(true);
      Speech.speak(text, { language: 'ko-KR', rate: slow ? 0.75 : 1, onDone: () => setPlaying(false), onStopped: () => setPlaying(false), onError: () => setPlaying(false) });
    };
    if (!v) {
      phoneVoice();
      return;
    }
    const p = createAudioPlayer(cachedSource(v[kind]));
    player.current = p;
    setPlaying(true);
    let started = false;
    const go = async () => {
      if (player.current !== p || started) return;
      started = true;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      p.setPlaybackRate(slow ? 0.75 : 1);
      await p.seekTo(0);
      p.play();
    };
    p.addListener('playbackStatusUpdate', (st) => {
      if (player.current !== p) return;
      if (st.didJustFinish) setPlaying(false);
      else if (st.isLoaded) void go();
    });
    // Not loaded in time: the iPhone voice says it, and the late file never plays over it
    timer.current = setTimeout(() => {
      timer.current = null;
      if (player.current === p && !p.isLoaded) {
        player.current = null;
        try { p.release(); } catch {}
        phoneVoice();
      }
    }, LOAD_WAIT_MS);
    void audioModeReady().then(() => { if (p.isLoaded) void go(); });
  }

  return { play, stop, playing };
}
