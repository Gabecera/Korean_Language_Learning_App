import { useEffect, useState } from 'react';
import { Animated, Easing, View, useColorScheme } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Path, RadialGradient, Stop } from 'react-native-svg';

import { useReduceMotion } from '../glass/accessibility';

// The last plant stage, 꽃나무 (Blossom tree), drawn instead of an emoji: reaching it takes 900 words
// remembered, so it should feel like a reward. A trunk with branches, a full pink canopy with small
// five-petal flowers, a warm glow behind it, fallen petals at its foot and a few petals drifting down
// (Reduce Motion: no drifting). Drawn in a 160 × 140 box; its foot stands in the pot's soil. The view is
// TOP px taller than that, above the box, so the top of the canopy and its glow aren't cut off.

const TOP = 20;
export const TREE = { w: 160, h: 140 + TOP };

// Canopy circles [x, y, r]: a darker back layer for depth, the main bloom, then light highlights
const BACK: [number, number, number][] = [[40, 62, 24], [120, 62, 24], [80, 74, 26], [58, 40, 22], [104, 40, 22]];
const BLOOM: [number, number, number][] = [
  [30, 52, 20], [130, 52, 20], [52, 26, 20], [80, 20, 22], [108, 26, 20],
  [66, 56, 24], [96, 56, 24], [80, 40, 24], [46, 74, 18], [114, 74, 18], [80, 82, 18],
];
const LIGHT: [number, number, number][] = [[60, 20, 9], [86, 14, 8], [40, 44, 7], [70, 42, 6], [106, 32, 7], [124, 50, 5]];
// Small flowers [x, y, size]
const FLOWERS: [number, number, number][] = [
  [36, 40, 4], [58, 18, 4.5], [82, 28, 5], [104, 18, 4], [126, 42, 4.5], [50, 60, 4],
  [74, 64, 4.5], [98, 46, 5], [116, 66, 4], [88, 80, 4], [24, 58, 3.5], [138, 60, 3.5],
];
// Fallen petals at the foot [x, y, rotation]
const FALLEN: [number, number, number][] = [[52, 137, 20], [62, 139, -30], [100, 138, 40], [110, 136, -10], [118, 139, 60]];
// Drifting petals: start point in the canopy, fall length, duration, delay
const DRIFT = [
  { x: 44, y: 78, fall: 62, ms: 5200, delay: 0 },
  { x: 108, y: 82, fall: 56, ms: 6000, delay: 1700 },
  { x: 76, y: 90, fall: 48, ms: 4800, delay: 3300 },
];

function Flower({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <G>
      {[0, 72, 144, 216, 288].map((a) => {
        const r = (a * Math.PI) / 180;
        return <Circle key={a} cx={x + Math.sin(r) * s * 0.62} cy={y - Math.cos(r) * s * 0.62} r={s * 0.5} fill="#FFF4F8" />;
      })}
      <Circle cx={x} cy={y} r={s * 0.3} fill="#F7C35C" />
    </G>
  );
}

function DriftingPetal({ x, y, fall, ms, delay }: (typeof DRIFT)[number]) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(t, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [t, ms, delay]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: x, top: y + TOP, width: 8, height: 5,
      borderTopLeftRadius: 5, borderBottomRightRadius: 5, borderTopRightRadius: 1.5, borderBottomLeftRadius: 1.5,
      backgroundColor: '#F7A8C4',
      opacity: t.interpolate({ inputRange: [0, 0.1, 0.8, 1], outputRange: [0, 1, 1, 0] }),
      transform: [
        { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, fall] }) },
        { translateX: t.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, 9, 0, -9, 0] }) },
        { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '320deg'] }) },
      ],
    }} />
  );
}

export function BlossomTree() {
  const dark = useColorScheme() === 'dark';
  const reduceMotion = useReduceMotion();
  return (
    <View style={{ width: TREE.w, height: TREE.h }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={TREE.w} height={TREE.h} viewBox={`0 ${-TOP} ${TREE.w} ${TREE.h}`}>
        <Defs>
          <RadialGradient id="treeGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={dark ? '#FFD9A0' : '#FFFFFF'} stopOpacity={dark ? 0.45 : 0.8} />
            <Stop offset="1" stopColor={dark ? '#FFD9A0' : '#FFFFFF'} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="bloom" cx="38%" cy="32%" r="70%">
            <Stop offset="0" stopColor="#FFDDEA" />
            <Stop offset="0.55" stopColor="#F9AFC9" />
            <Stop offset="1" stopColor="#EE8AB0" />
          </RadialGradient>
          <RadialGradient id="trunk" cx="35%" cy="40%" r="80%">
            <Stop offset="0" stopColor={dark ? '#9A6A4C' : '#8A5B3E'} />
            <Stop offset="1" stopColor={dark ? '#6B4630' : '#5C3B27'} />
          </RadialGradient>
        </Defs>

        {/* Warm glow behind the canopy */}
        <Ellipse cx={80} cy={50} rx={80} ry={62} fill="url(#treeGlow)" />

        {/* Trunk with three branches reaching into the canopy */}
        <Path
          d="M70 140 C73 122 72 108 70 97 C65 89 55 85 46 79 L50 74 C59 80 67 83 72 88 C72 80 74 71 77 64 L83 64 C85 73 86 81 88 88 C93 81 101 78 111 72 L115 77 C105 83 97 89 92 97 C90 108 89 122 92 140 Z"
          fill="url(#trunk)"
        />

        {/* Canopy: back layer, bloom, highlights */}
        {BACK.map(([x, y, r], i) => <Circle key={`b${i}`} cx={x} cy={y} r={r} fill="#E57AA2" />)}
        {BLOOM.map(([x, y, r], i) => <Circle key={`m${i}`} cx={x} cy={y} r={r} fill="url(#bloom)" />)}
        {LIGHT.map(([x, y, r], i) => <Circle key={`l${i}`} cx={x} cy={y} r={r} fill="#FFE8F0" opacity={0.75} />)}
        {FLOWERS.map(([x, y, s], i) => <Flower key={`f${i}`} x={x} y={y} s={s} />)}

        {/* Petals fallen at its foot */}
        {FALLEN.map(([x, y, rot], i) => (
          <Ellipse key={`p${i}`} cx={x} cy={y} rx={3.6} ry={2.2} fill="#F7A8C4" rotation={rot} origin={`${x}, ${y}`} />
        ))}
      </Svg>
      {!reduceMotion && DRIFT.map((p, i) => <DriftingPetal key={i} {...p} />)}
    </View>
  );
}
