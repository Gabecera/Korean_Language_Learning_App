import { useRef, useState } from 'react';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { YouglishPlayer, type YouglishEvent, type YouglishHandle } from '../components/youglish-player';
import { nav } from '../lib/nav';
import { Text, TextInput } from '@/components/ui/text';

// TEMPORARY (mastery test Part 2, step 1): checks how the YouGlish widget behaves in the app
// before the real build. Settings → Developer tools → YouGlish test. Removed in step 4.

const SHOW = [
  { value: 64, label: 'Buttons (64)' },
  { value: 16, label: 'Speed (16)' },
  { value: 2048, label: 'Minimize (2048)' },
  { value: 8, label: 'Captions (8)' },
  { value: 255, label: 'Default (255)' },
];

export default function YouglishTest() {
  const c = useTheme();
  const player = useRef<YouglishHandle>(null);
  const [word, setWord] = useState('약속');
  const [components, setComponents] = useState(64);
  const [run, setRun] = useState(0); // +1 = load the player again
  const [autoPause, setAutoPause] = useState(true);
  const [playOnNext, setPlayOnNext] = useState(true);
  // Kept in localStorage so reloading the app doesn't lose it
  const [log, setLogState] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('ygtest.log') ?? '[]'); } catch { return []; }
  });
  const setLog = (f: string[] | ((l: string[]) => string[])) => setLogState((l) => {
    const next = typeof f === 'function' ? f(l) : f;
    localStorage.setItem('ygtest.log', JSON.stringify(next));
    return next;
  });
  const target = useRef<number | null>(null); // first caption of this video

  function onEvent(e: YouglishEvent) {
    const t = new Date().toLocaleTimeString(undefined, { hour12: false });
    setLog((l) => [`${t} ${JSON.stringify(e)}`, ...l].slice(0, 80));
    if (e.type === 'videoChange') {
      target.current = null;
      if (playOnNext) setTimeout(() => player.current?.play(), 300); // a new clip after Next can arrive paused
    }
    if (e.type === 'captionChange' && target.current === null) target.current = e.id;
    if (e.type === 'captionConsumed' && autoPause && e.id === target.current) {
      player.current?.pause();
      setLog((l) => [`${t} → paused after the first caption`, ...l]);
    }
  }

  const chip = (on: boolean) => ({ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1.5, borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' });
  const btn = { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: c.surface };
  const btnText = { fontSize: 14, fontWeight: '600', color: c.ink } as const;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 24, fontWeight: '700', color: c.ink }}>YouGlish test</Text>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={word} onChangeText={setWord} autoCapitalize="none" autoCorrect={false}
          style={{ flex: 1, borderWidth: 1.5, borderColor: c.border, borderRadius: 12, padding: 10, fontSize: 17, color: c.ink }} />
        <Pressable onPress={() => { setLog((l) => ['— new load —', ...l]); setRun((n) => n + 1); }} style={[btn, { backgroundColor: c.ink }]}>
          <Text style={[btnText, { color: c.onInk }]}>Load</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SHOW.map((s) => (
          <Pressable key={s.value} onPress={() => { setComponents(s.value); setLog((l) => [`— load with ${s.label} —`, ...l]); setRun((n) => n + 1); }} style={chip(components === s.value)}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: components === s.value ? c.onInk : c.ink }}>{s.label}</Text>
          </Pressable>
        ))}
      </View>

      <YouglishPlayer key={`${run}|${components}`} ref={player} query={word.trim() || '약속'} components={components} onEvent={onEvent} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pressable onPress={() => player.current?.replay()} style={btn}><Text style={btnText}>Replay</Text></Pressable>
        <Pressable onPress={() => player.current?.play()} style={btn}><Text style={btnText}>Play</Text></Pressable>
        <Pressable onPress={() => player.current?.pause()} style={btn}><Text style={btnText}>Pause</Text></Pressable>
        <Pressable onPress={() => player.current?.next()} style={btn}><Text style={btnText}>Next</Text></Pressable>
        <Pressable onPress={() => player.current?.setSpeed(0.75)} style={btn}><Text style={btnText}>0.75×</Text></Pressable>
        <Pressable onPress={() => player.current?.setSpeed(1)} style={btn}><Text style={btnText}>1×</Text></Pressable>
        <Pressable onPress={() => setAutoPause((a) => !a)} style={chip(autoPause)}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: autoPause ? c.onInk : c.ink }}>Stop after sentence</Text>
        </Pressable>
        <Pressable onPress={() => setPlayOnNext((a) => !a)} style={chip(playOnNext)}>
          <Text style={{ fontSize: 13, fontWeight: '600', color: playOnNext ? c.onInk : c.ink }}>Play after Next</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>EVENTS (NEWEST FIRST)</Text>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Pressable onPress={() => Share.share({ message: log.join('\n') })} hitSlop={8}><Text style={btnText}>Share / copy log</Text></Pressable>
          <Pressable onPress={() => setLog([])} hitSlop={8}><Text style={[btnText, { color: c.error }]}>Clear</Text></Pressable>
        </View>
      </View>
      {log.map((l, i) => (
        <Text key={i} selectable style={{ fontSize: 12, color: c.ink, fontFamily: 'Menlo' }}>{l}</Text>
      ))}
    </ScrollView>
  );
}
