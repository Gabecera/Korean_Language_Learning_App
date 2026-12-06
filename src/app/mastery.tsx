import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import type { Word } from '../data/words';
import { clipFiles, clipsForWord, type Clip } from '../lib/clip-audio';
import { addReport } from '../lib/db';
import { getGroups } from '../lib/groups';
import { checkLater, currentClip, recordCheck, requestClip, skipClip, splitOnWord, type MasteryResult } from '../lib/mastery';
import { getMasteryReplays } from '../lib/settings';
import { nav } from '../lib/nav';
import { pushQueue } from '../lib/sync';

// Real-speech check, audio-only layout: /mastery?id=<word id> (one word, from 🎧) or
// /mastery?ids=a,b,c&from=queue (today's checks, one after another; these count toward Checks a day).
// from=review: started from a flashcard (only the check is saved; the card's rating moves the schedule).
// 1. Get a clip (ask Supabase for one if needed; downloaded by sync) 2. Listen (no Korean on
// screen), write the gist 3. See the text + translation 4. Got it / Partly / Missed.
// Skip this clip and Not now never change anything about the word.

const GAP_MS = 600; // pause between lines

type Phase = 'finding' | 'none' | 'offline' | 'waiting' | 'failed' | 'listen' | 'reveal';

type Done = MasteryResult | 'later';

export default function MasteryScreen() {
  const { id, ids, from } = useLocalSearchParams<{ id?: string; ids?: string; from?: string }>();
  const [list] = useState(() => (ids ? ids.split(',') : id ? [id] : []).filter(Boolean));
  const [results, setResults] = useState<Done[]>([]);
  const queue = from === 'queue';
  const i = results.length;
  if (queue && i >= list.length) return <Finished results={results} />;
  return (
    <WordCheck
      key={list[i] ?? 'none'}
      id={list[i]}
      fromCard={from === 'review'}
      queued={queue}
      step={queue && list.length > 1 ? `${i + 1} of ${list.length}` : null}
      onDone={(r) => (queue ? setResults((rs) => [...rs, r]) : nav.back())}
    />
  );
}

// After the last queued word
function Finished({ results }: { results: Done[] }) {
  const c = useTheme();
  const n = (r: Done) => results.filter((x) => x === r).length;
  const parts = [[n('got'), 'got it'], [n('partly'), 'partly'], [n('missed'), 'missed'], [n('later'), 'for later']] as const;
  return (
    <View style={{ flex: 1, backgroundColor: c.background, padding: 24, justifyContent: 'center', gap: 16 }}>
      <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Real-speech checks done ✓</Text>
      <Text style={{ fontSize: 17, color: c.textSecondary }}>
        {parts.filter(([k]) => k > 0).map(([k, t]) => `${k} ${t}`).join(' · ') || 'Nothing checked'}
      </Text>
      <Pressable onPress={() => nav.back()} style={{ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center' }}>
        <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Close</Text>
      </Pressable>
    </View>
  );
}

// One word's check
function WordCheck({ id, fromCard, queued, step, onDone }: {
  id: string | undefined;
  fromCard: boolean;
  queued: boolean;
  step: string | null; // "2 of 3" in a queue
  onDone: (r: Done) => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [word] = useState<Word | null>(() => getGroups().flatMap((g) => g.words).find((w) => w.id === id) ?? null);
  // The clip in progress for this word, if any; otherwise start by finding one
  const [start] = useState(() => {
    const have = word ? currentClip(word.id) : null;
    return { clip: have, phase: (have ? (clipFiles(have) ? 'listen' : 'waiting') : 'finding') as Phase };
  });
  const [clip, setClip] = useState<Clip | null>(start.clip);
  const [phase, setPhase] = useState<Phase>(start.phase);
  const [phoneVoice, setPhoneVoice] = useState(false); // the clip isn't here yet: read it with the iPhone voice
  const [plays] = useState(() => getMasteryReplays() + 1); // the first play + replays (Settings)
  const [playsLeft, setPlaysLeft] = useState(plays);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [gist, setGist] = useState('');

  // Finding: ask the dictionary for a new clip (needs internet)
  useEffect(() => {
    if (!word || phase !== 'finding') return;
    let alive = true;
    requestClip(word)
      .then((made) => {
        if (!alive) return;
        setClip(made);
        setPhase(made ? 'waiting' : 'none');
      })
      .catch(() => alive && setPhase('offline'));
    return () => { alive = false; };
  }, [word, phase]);

  // A clip that's still on its way when the screen opens: check on it now
  useEffect(() => {
    if (start.phase === 'waiting') void pushQueue();
  }, [start]);

  // While Supabase makes it: look every 2 s for the downloaded files (sync checks back every 20 s)
  useEffect(() => {
    if (phase !== 'waiting' || !clip || phoneVoice) return;
    const t = setInterval(() => {
      const latest = clipsForWord(clip.wordId).find((x) => x.id === clip.id);
      if (!latest) return;
      if (latest.status === 'failed') setPhase('failed');
      else if (clipFiles(latest)) {
        setClip(latest);
        setPhase('listen');
      }
    }, 2000);
    return () => clearInterval(t);
  }, [phase, clip, phoneVoice]);

  // ---------- Playing ----------
  const players = useRef<AudioPlayer[]>([]);
  const run = useRef(0); // each play gets a number; an older one stops when a newer starts
  const cancelPlay = () => { run.current++; };

  function stop() {
    run.current++;
    for (const p of players.current) p.pause();
    Speech.stop();
    setPlaying(false);
  }

  // New clip on screen: load its lines (recorded files, or nothing if the phone voice reads it)
  const files = clip && phase === 'listen' && !phoneVoice ? clipFiles(clip) : null;
  const filesKey = files?.join('|') ?? '';
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true });
    const ps = filesKey ? filesKey.split('|').map((uri) => createAudioPlayer({ uri })) : [];
    players.current = ps;
    return () => {
      cancelPlay();
      for (const p of ps) p.release();
    };
  }, [filesKey]);

  function play() {
    if (!clip || playsLeft <= 0) return;
    stop();
    const me = ++run.current;
    setPlaysLeft((n) => n - 1);
    setPlaying(true);
    const done = () => { if (run.current === me) setPlaying(false); };
    const next = (i: number) => {
      if (run.current !== me) return;
      if (i >= clip.lines.length) return done();
      const after = () => { setTimeout(() => next(i + 1), GAP_MS); };
      const p = players.current[i];
      if (!p) {
        // No recording: the iPhone's Korean voice reads the line (never silent)
        Speech.speak(clip.lines[i], { language: 'ko-KR', rate: slow ? 0.75 : 1, onDone: after, onError: after });
        return;
      }
      const go = async () => {
        const sub = p.addListener('playbackStatusUpdate', (s) => {
          if (s.didJustFinish) { sub.remove(); after(); }
        });
        p.setPlaybackRate(slow ? 0.75 : 1);
        await p.seekTo(0);
        if (run.current !== me) { sub.remove(); return; }
        p.play();
      };
      if (p.isLoaded) void go();
      else {
        const wait = p.addListener('playbackStatusUpdate', (s) => {
          if (s.isLoaded) { wait.remove(); void go(); }
        });
      }
    };
    next(0);
  }

  // Play once by itself when the clip is ready
  const autoKey = phase === 'listen' ? `${clip?.id}|${filesKey}|${phoneVoice}` : '';
  const autoPlayed = useRef('');
  useEffect(() => {
    if (!autoKey || autoPlayed.current === autoKey) return;
    autoPlayed.current = autoKey;
    const t = setTimeout(play, 400);
    return () => clearTimeout(t);
  });

  useEffect(() => () => { run.current++; Speech.stop(); }, []);

  // ---------- Buttons ----------
  function reveal() {
    stop();
    setPhase('reveal');
  }

  function grade(result: MasteryResult) {
    if (!word || !clip) return;
    recordCheck(word.id, clip, gist, result, fromCard, queued);
    onDone(result);
  }

  function skip() {
    if (!clip) return;
    stop();
    skipClip(clip);
    setPhoneVoice(false);
    setPlaysLeft(plays);
    setGist('');
    setClip(null);
    setPhase('finding');
  }

  function report() {
    if (!word || !clip) return;
    Alert.alert('Report this clip?', 'It will be skipped, and the report is saved in Settings.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report', style: 'destructive', onPress: () => {
          addReport({ wordId: word.id, word: word.word, kind: 'clip', detail: `${clip.lines.join(' / ')} (${clip.ref})` });
          skip();
        },
      },
    ]);
  }

  // No change to the word. A clip whose text you've already seen won't be played again.
  function notNow() {
    stop();
    if (word) checkLater(word.id); // back tomorrow
    if (clip && phase === 'reveal') skipClip(clip);
    onDone('later');
  }

  function usePhone() {
    setPhoneVoice(true);
    setPhase('listen');
  }

  // ---------- Screen ----------
  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 16, borderCurve: 'continuous', padding: 16, gap: 12 } as const;
  const primary = (on = true) => ({ backgroundColor: on ? c.ink : c.border, borderRadius: 14, paddingVertical: 16, alignItems: 'center' as const });
  const link = { color: c.textSecondary, fontSize: 15, fontWeight: '600' } as const;
  const translation = (clip?.textEn ?? '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const perLine = translation.length === clip?.lines.length;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 20, paddingTop: 20, gap: 16, paddingBottom: insets.bottom + 32 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Real-speech check{step ? ` · ${step}` : ''}</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            {phase === 'reveal' ? 'How did you do?' : 'Listen, then write what it was about'}
          </Text>
        </View>
        <Pressable onPress={() => { stop(); nav.back(); }} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      {!word && <Text style={{ fontSize: 16, color: c.ink }}>This word isn’t in your groups anymore.</Text>}

      {word && phase === 'finding' && (
        <View style={[card, { alignItems: 'center', paddingVertical: 32 }]}>
          <ActivityIndicator />
          <Text style={{ fontSize: 15, color: c.textSecondary }}>Finding a dialogue in the dictionary…</Text>
        </View>
      )}

      {word && phase === 'none' && (
        <View style={card}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>No new clip for this word</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            The dictionary has no other dialogue or sentence with this word that you haven’t heard already.
          </Text>
        </View>
      )}

      {word && phase === 'offline' && (
        <View style={card}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>Needs internet once</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            Making a clip needs the dictionary and Supabase. Once it’s on your phone, the test works offline.
          </Text>
          <Pressable onPress={() => setPhase('finding')} style={primary()}>
            <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Try again</Text>
          </Pressable>
        </View>
      )}

      {word && phase === 'waiting' && (
        <View style={card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator />
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: c.ink }}>Making your clip…</Text>
          </View>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            Usually 1–2 minutes. You can close this: it keeps going, and the clip stays on your phone for next time.
          </Text>
          <Pressable onPress={usePhone} style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Text style={link}>Use the iPhone voice now</Text>
          </Pressable>
        </View>
      )}

      {word && phase === 'failed' && (
        <View style={card}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>Couldn’t make this clip</Text>
          <Pressable onPress={skip} style={primary()}>
            <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Try another clip</Text>
          </Pressable>
          <Pressable onPress={usePhone} style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Text style={link}>Use the iPhone voice</Text>
          </Pressable>
        </View>
      )}

      {word && clip && phase === 'listen' && (
        <>
          <View style={[card, { alignItems: 'center', gap: 16, paddingVertical: 24 }]}>
            <Pressable onPress={play} disabled={playsLeft <= 0} accessibilityLabel="Play the clip"
              style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: playsLeft > 0 ? c.ink : c.border }}>
              <SymbolView name={playing ? 'speaker.wave.3.fill' : 'play.fill'} size={34} tintColor={c.onInk} />
            </Pressable>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>
              {playsLeft > 0 ? `Replay · ${playsLeft} left` : 'No replays left'}
              {clip.lines.length > 1 ? ` · ${clip.lines.length} lines, 2 speakers` : ''}
              {phoneVoice ? ' · iPhone voice' : ''}
            </Text>
            <Pressable onPress={() => setSlow((s) => !s)} accessibilityRole="switch" accessibilityState={{ checked: slow }}
              style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1.5, borderColor: slow ? c.ink : c.border, backgroundColor: slow ? c.ink : 'transparent' }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: slow ? c.onInk : c.ink }}>🐢 Slower</Text>
            </Pressable>
          </View>

          <Text style={label}>THE GIST</Text>
          <TextInput value={gist} onChangeText={setGist} multiline placeholder="What was it about? English or Korean, as short as you like"
            placeholderTextColor={c.textSecondary}
            style={{ minHeight: 90, borderWidth: 1.5, borderColor: c.border, borderRadius: 12, padding: 12, fontSize: 16, color: c.ink, textAlignVertical: 'top' }} />

          <Pressable onPress={reveal} disabled={!gist.trim()} style={primary(!!gist.trim())}>
            <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Check</Text>
          </Pressable>
          <Pressable onPress={() => { setGist(''); reveal(); }} style={{ alignItems: 'center', paddingVertical: 6 }}>
            <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Didn’t catch it</Text>
          </Pressable>
        </>
      )}

      {word && clip && phase === 'reveal' && (
        <>
          <View style={card}>
            <Text style={label}>WHAT THEY SAID</Text>
            {clip.lines.map((line, i) => (
              <View key={i} style={{ gap: 4 }}>
                <Text selectable style={{ fontSize: 19, lineHeight: 28, color: c.ink }}>
                  {clip.lines.length > 1 && <Text style={{ color: c.textSecondary }}>{i % 2 === 0 ? '가: ' : '나: '}</Text>}
                  {splitOnWord(line, word.word).map((p, j) => (
                    <Text key={j} style={p.hit ? { fontWeight: '800', textDecorationLine: 'underline' } : undefined}>{p.text}</Text>
                  ))}
                </Text>
                {perLine && <Text selectable style={{ fontSize: 15, color: c.textSecondary }}>{translation[i]}</Text>}
              </View>
            ))}
            {!perLine && translation.length > 0 && <Text selectable style={{ fontSize: 15, color: c.textSecondary }}>{translation.join(' ')}</Text>}
            {!translation.length && <Text style={{ fontSize: 14, color: c.textSecondary }}>The English translation comes with the recorded clip.</Text>}
            <Text style={{ fontSize: 15, color: c.ink }}>
              <Text style={{ fontWeight: '700' }}>{word.word}</Text> · {word.meaning}
            </Text>
          </View>

          <View style={card}>
            <Text style={label}>YOU WROTE</Text>
            <Text selectable style={{ fontSize: 16, color: gist.trim() ? c.ink : c.textSecondary }}>{gist.trim() || 'Didn’t catch it'}</Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['missed', 'Missed'], ['partly', 'Partly'], ['got', 'Got it']] as const).map(([r, text]) => (
              <Pressable key={r} onPress={() => grade(r)} accessibilityRole="button"
                style={{ flex: 1, borderRadius: 14, paddingVertical: 16, alignItems: 'center', backgroundColor: r === 'got' ? c.ink : c.surface }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: r === 'got' ? c.onInk : c.ink }}>{text}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {word && clip && (phase === 'listen' || phase === 'reveal') && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, flexWrap: 'wrap' }}>
          <Pressable onPress={skip} hitSlop={6}><Text style={link}>Skip this clip</Text></Pressable>
          <Pressable onPress={report} hitSlop={6}><Text style={link}>⚑ Report clip</Text></Pressable>
          <Pressable onPress={notNow} hitSlop={6}><Text style={link}>Not now</Text></Pressable>
        </View>
      )}

      {/* In today's checks: a word that can't be checked right now doesn't hold up the rest */}
      {queued && (!word || ['none', 'offline', 'waiting', 'failed'].includes(phase)) && (
        <Pressable onPress={notNow} style={{ alignItems: 'center', paddingVertical: 8 }}>
          <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>Next word</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
