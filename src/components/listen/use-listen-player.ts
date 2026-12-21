import { useEffect, useRef, useState } from 'react';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';

import { cachedSource } from '../../lib/audio-cache';
import { audioModeReady } from '../../lib/audio-mode';
import { heardVoices, lastHeardGender, recordHeard } from '../../lib/db';
import type { ListenItem } from '../../lib/listen';
import { sayKorean } from '../../lib/phone-voice';
import { pickVariant } from '../../lib/voice-picker';
import { voicesFor } from '../third-miss/use-word-audio';

// The Listen screen's player (docs/plans/free-play.md Part 3). One word at a time:
// Korean word (a recorded voice, picked the way review does: not one of the word's last 2, gender switches)
// → 2 s pause → English meaning (iPhone voice) → the 해요체 sentence in the same voice → a short gap → next.
// Offline rule: a recording on the phone, else the iPhone's Korean voice, so it never goes silent or stuck.
// Pause stops the sound at once; play starts the current word again from its top. Slower = 0.75× Korean,
// a slower English voice and longer pauses (from the next sound on).

export type Step = 'word' | 'pause' | 'meaning' | 'sentence' | 'gap';

const PAUSE_MS = 2000;
const SLOW_PAUSE_MS = 3000;
const LOAD_WAIT_MS = 2500; // a recording not loaded by then = the iPhone voice says it
const MAX_CLIP_MS = 20000; // a sound that never reports its end can't hold the list up

const spokenMeaning = (m: string) => m.replace(/\s*[;/]\s*/g, ', ');

export function useListenPlayer(items: ListenItem[], slow: boolean, onWordHeard: () => void) {
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<Step>('word');
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const run = useRef<{ cancelled: boolean } | null>(null);
  const player = useRef<AudioPlayer | null>(null);
  const stopVoice = useRef<(() => void) | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const wake = useRef<(() => void) | null>(null); // ends the sound or pause being waited on
  const slowRef = useRef(slow);
  useEffect(() => { slowRef.current = slow; }, [slow]);

  function later(ms: number, f: () => void) {
    timers.current.push(setTimeout(f, ms));
  }

  // Stops whatever is sounding and lets the loop see it was cancelled
  function halt() {
    for (const id of timers.current) clearTimeout(id);
    timers.current = [];
    stopVoice.current?.();
    stopVoice.current = null;
    void Speech.stop();
    const p = player.current;
    player.current = null;
    if (p) {
      try { p.pause(); } catch {}
      try { p.release(); } catch {}
    }
    const w = wake.current;
    wake.current = null;
    w?.();
  }

  function waitFor(start: (done: () => void) => void): Promise<void> {
    return new Promise((resolve) => {
      let over = false;
      const done = () => {
        if (over) return;
        over = true;
        if (wake.current === done) wake.current = null;
        resolve();
      };
      wake.current = done;
      start(done);
    });
  }

  const pause = (ms: number) => waitFor((done) => later(ms, done));

  // A Korean word or sentence: the recording if there is one, else the iPhone voice
  function korean(src: number | string | null, text: string) {
    const s = slowRef.current;
    return waitFor((done) => {
      const phone = () => { stopVoice.current = sayKorean(text, { slow: s, onEnd: done }); };
      later(MAX_CLIP_MS, done);
      if (src === null) { phone(); return; }
      const p = createAudioPlayer(cachedSource(src));
      player.current = p;
      let started = false;
      const finish = () => {
        if (player.current === p) {
          player.current = null;
          try { p.release(); } catch {}
        }
        done();
      };
      const go = async () => {
        if (player.current !== p || started) return;
        started = true;
        p.setPlaybackRate(s ? 0.75 : 1);
        await p.seekTo(0);
        if (player.current === p) p.play();
      };
      p.addListener('playbackStatusUpdate', (st) => {
        if (player.current !== p) return;
        if (st.didJustFinish) finish();
        else if (st.isLoaded) void go();
      });
      later(LOAD_WAIT_MS, () => {
        if (player.current === p && !started) {
          player.current = null;
          try { p.release(); } catch {}
          phone();
        }
      });
      void audioModeReady().then(() => { if (p.isLoaded) void go(); });
    });
  }

  function english(text: string) {
    const s = slowRef.current;
    return waitFor((done) => {
      later(MAX_CLIP_MS, done);
      Speech.speak(text, { language: 'en-US', rate: s ? 0.8 : 1, onDone: done, onStopped: done, onError: done });
    });
  }

  async function runFrom(start: number) {
    if (run.current) run.current.cancelled = true;
    halt();
    const token = { cancelled: false };
    run.current = token;
    setFinished(false);
    setPlaying(true);
    for (let i = start; i < items.length; i++) {
      const w = items[i].word;
      setIndex(i);
      setStep('word');
      const v = pickVariant(voicesFor(w), heardVoices(w.id), lastHeardGender());
      if (v) recordHeard(w.id, v.id, v.gender);
      await korean(v ? v.word : null, w.word);
      if (token.cancelled) return;
      setStep('pause');
      await pause(slowRef.current ? SLOW_PAUSE_MS : PAUSE_MS);
      if (token.cancelled) return;
      setStep('meaning');
      await english(spokenMeaning(w.meaning));
      if (token.cancelled) return;
      if (w.sentenceKo) {
        await pause(600);
        if (token.cancelled) return;
        setStep('sentence');
        await korean(v ? v.sentence : null, w.sentenceKo);
        if (token.cancelled) return;
      }
      setStep('gap');
      onWordHeard();
      await pause(slowRef.current ? 2000 : 1400);
      if (token.cancelled) return;
    }
    run.current = null;
    setPlaying(false);
    setFinished(true);
  }

  function stop() {
    if (run.current) run.current.cancelled = true;
    run.current = null;
    halt();
    setPlaying(false);
  }

  useEffect(() => () => {
    if (run.current) run.current.cancelled = true;
    halt();
    // halt only reads refs; it must run once, when the screen goes
  }, []);

  return {
    index, step, playing, finished,
    play: () => { void runFrom(finished ? 0 : index); },
    pause: stop,
    // Skip: the next word (it plays at once when the list was playing)
    skip: () => {
      const next = index + 1;
      if (next >= items.length) { stop(); setFinished(true); return; }
      if (playing) { void runFrom(next); return; }
      setIndex(next);
      setStep('word');
    },
  };
}
