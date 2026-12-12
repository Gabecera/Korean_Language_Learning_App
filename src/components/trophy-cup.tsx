import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import type { TrophyTier } from '../lib/trophy';

// The exam trophy (docs/plans/warrior-trophy.md): a cup in gold, silver or bronze with a star, or a
// blue finisher ribbon (rosette with two tails) below 70% ready. Drawn on a 100 × 120 box.
const METAL: Record<Exclude<TrophyTier, 'ribbon'>, { light: string; mid: string; dark: string }> = {
  gold: { light: '#FFE59A', mid: '#F2C14E', dark: '#B9861A' },
  silver: { light: '#F4F7FA', mid: '#C9D1D9', dark: '#8893A0' },
  bronze: { light: '#F2C49B', mid: '#D79A62', dark: '#9A5E32' },
};

export function TrophyCup({ tier, size = 120 }: { tier: TrophyTier; size?: number }) {
  const w = size * (100 / 120);
  if (tier === 'ribbon') {
    return (
      <Svg width={w} height={size} viewBox="0 0 100 120">
        {/* Two tails */}
        <Path d="M38 62 L24 112 L36 104 L44 116 L54 70 Z" fill="#2C6497" />
        <Path d="M62 62 L76 112 L64 104 L56 116 L46 70 Z" fill="#3E7DB8" />
        {/* Rosette: a ring of petals, then the center */}
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return <Circle key={i} cx={50 + Math.cos(a) * 26} cy={44 + Math.sin(a) * 26} r={11} fill={i % 2 ? '#5B9BD5' : '#7CC4F2'} />;
        })}
        <Circle cx={50} cy={44} r={24} fill="#F5F6FF" />
        <Circle cx={50} cy={44} r={18} fill="#2C6497" />
        <Path d="M41 44 l6 6 l12 -13" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    );
  }
  const m = METAL[tier];
  return (
    <Svg width={w} height={size} viewBox="0 0 100 120">
      <Defs>
        <LinearGradient id={`cup-${tier}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={m.dark} />
          <Stop offset="0.35" stopColor={m.light} />
          <Stop offset="0.6" stopColor={m.mid} />
          <Stop offset="1" stopColor={m.dark} />
        </LinearGradient>
      </Defs>
      {/* Handles */}
      <Path d="M22 22 C4 22 4 52 28 56" stroke={m.dark} strokeWidth={7} fill="none" strokeLinecap="round" />
      <Path d="M78 22 C96 22 96 52 72 56" stroke={m.dark} strokeWidth={7} fill="none" strokeLinecap="round" />
      {/* Bowl */}
      <Path d="M18 12 H82 V30 C82 54 68 68 50 70 C32 68 18 54 18 30 Z" fill={`url(#cup-${tier})`} />
      <Rect x={16} y={8} width={68} height={8} rx={4} fill={m.mid} />
      {/* Star */}
      <Path d="M50 24 l4.7 9.6 10.6 1.5 -7.7 7.5 1.8 10.5 -9.4 -5 -9.4 5 1.8 -10.5 -7.7 -7.5 10.6 -1.5 Z" fill={m.light} opacity={0.95} />
      {/* Stem and base */}
      <Path d="M44 70 H56 L58 86 H42 Z" fill={m.dark} />
      <Rect x={30} y={86} width={40} height={10} rx={3} fill={m.mid} />
      <Rect x={24} y={96} width={52} height={14} rx={4} fill={m.dark} />
      <Rect x={34} y={100} width={32} height={5} rx={2.5} fill={m.light} opacity={0.6} />
    </Svg>
  );
}
