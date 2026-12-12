import { useState } from 'react';
import { Animated, View } from 'react-native';

import { useTheme } from '../constants/colors';

// The listening card's sound wave (docs/design/glass/YourListening.dc.html): about 28 bars with a fixed
// shape per word (from its id), lighting up green left to right as `progress` goes 0 → 1 while the word
// plays (review.tsx sweeps it over the recording's real length).

const BARS = 28;
const BAR_W = 4;
const GAP = 4;
const HEIGHT = 70;

function shape(seed: string): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out: number[] = [];
  for (let i = 0; i < BARS; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const noise = ((h >>> 0) % 1000) / 1000;            // 0–1
    const hill = Math.sin((Math.PI * (i + 0.5)) / BARS); // louder in the middle
    out.push(Math.round(8 + (HEIGHT - 8) * (0.35 * hill + 0.65 * hill * noise)));
  }
  return out;
}

export function SoundWave({ seed, progress }: { seed: string; progress: Animated.Value }) {
  const c = useTheme();
  const [bars] = useState(() => new Map<string, number[]>());
  if (!bars.has(seed)) bars.set(seed, shape(seed));
  const heights = bars.get(seed)!;
  const width = BARS * BAR_W + (BARS - 1) * GAP;
  const row = (color: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: GAP, height: HEIGHT, width }}>
      {heights.map((h, i) => <View key={i} style={{ width: BAR_W, height: h, borderRadius: 2, backgroundColor: color }} />)}
    </View>
  );
  return (
    <View style={{ width, height: HEIGHT }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {row(c.waveIdle)}
      <Animated.View style={{
        position: 'absolute', left: 0, top: 0, height: HEIGHT, overflow: 'hidden',
        width: progress.interpolate({ inputRange: [0, 1], outputRange: [0, width], extrapolate: 'clamp' }),
      }}>
        {row(c.good)}
      </Animated.View>
    </View>
  );
}
