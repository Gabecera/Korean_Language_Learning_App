import { View } from 'react-native';
import Svg, { Ellipse, G, Path } from 'react-native-svg';

import type { GrowthStep } from '../../lib/growth';

// The plant's first stage, 씨앗 (Seed), drawn instead of the 🌰 emoji, in 4 small steps (lib/growth.ts STEPS):
//   0 the seed · 1 it cracks open · 2 a pale shoot · 3 the first green leaf
// Drawn in a 64 × 72 box, its foot on the bottom edge: in the pot it stands on the soil (watering.tsx).

export const SEEDLING = { w: 64, h: 72 };

const SHELL = '#A9683B';
const SHELL_EDGE = '#7A4524';
const SHELL_LIGHT = '#DDA671';
const INSIDE = '#F7E8BC';

const WHOLE = 'M32 26 C44 32 50 46 48 56 C46 66 39 70 32 70 C25 70 18 66 16 56 C14 46 20 32 32 26 Z';
// The same seed in two halves, along a jagged crack
const LEFT = 'M32 26 C20 32 14 46 16 56 C18 66 25 70 32 70 L30 60 L34 50 L29 41 L33 33 Z';
const RIGHT = 'M32 26 C44 32 50 46 48 56 C46 66 39 70 32 70 L30 60 L34 50 L29 41 L33 33 Z';

const shine = <Path d="M21.5 54 C20.5 46 23.5 38.5 28 34.5" stroke={SHELL_LIGHT} strokeWidth={3} strokeLinecap="round" fill="none" />;

// Both halves leaning apart by `open` degrees, with the pale inside between them
function Shell({ open, scale = 1 }: { open: number; scale?: number }) {
  return (
    <G transform={`translate(${32 * (1 - scale)}, ${70 * (1 - scale)}) scale(${scale})`}>
      <Ellipse cx={32} cy={54} rx={12} ry={15.5} fill={INSIDE} />
      <G transform={`rotate(${-open}, 32, 70)`}>
        <Path d={LEFT} fill={SHELL} stroke={SHELL_EDGE} strokeWidth={1.4} strokeLinejoin="round" />
        {shine}
      </G>
      <G transform={`rotate(${open}, 32, 70)`}>
        <Path d={RIGHT} fill={SHELL} stroke={SHELL_EDGE} strokeWidth={1.4} strokeLinejoin="round" />
      </G>
    </G>
  );
}

export function Seedling({ step, size = 1 }: { step: GrowthStep; size?: number }) {
  return (
    <View style={{ width: SEEDLING.w * size, height: SEEDLING.h * size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={SEEDLING.w * size} height={SEEDLING.h * size} viewBox={`0 0 ${SEEDLING.w} ${SEEDLING.h}`}>
        {step === 0 && (
          <G>
            <Path d={WHOLE} fill={SHELL} stroke={SHELL_EDGE} strokeWidth={1.4} />
            {shine}
          </G>
        )}

        {step === 1 && <Shell open={9} />}

        {/* A pale shoot, still bent over at the tip */}
        {step === 2 && (
          <G>
            <Shell open={17} scale={0.72} />
            <Path d="M32 62 C29 48 35 36 31 24 C29 14 37 9 42 15" stroke="#A9BC6A" strokeWidth={7} strokeLinecap="round" fill="none" />
            <Path d="M32 62 C29 48 35 36 31 24 C29 14 37 9 42 15" stroke="#E6EFB4" strokeWidth={4.6} strokeLinecap="round" fill="none" />
            <Ellipse cx={42.5} cy={18} rx={4.6} ry={6.4} fill="#E6EFB4" stroke="#A9BC6A" strokeWidth={1.3} transform="rotate(-24, 42.5, 18)" />
          </G>
        )}

        {/* The shoot stands up and opens its first green leaf */}
        {step === 3 && (
          <G>
            <Shell open={20} scale={0.66} />
            <Path d="M32 62 C30 50 33 40 31 24" stroke="#4E9A55" strokeWidth={5} strokeLinecap="round" fill="none" />
            <Path d="M31 25 C29 10 41 3 53 5 C54 18 46 28 31 25 Z" fill="#5DBB63" stroke="#3B8347" strokeWidth={1.4} strokeLinejoin="round" />
            <Path d="M33 23 C38 17 43 12.5 48.5 9" stroke="#C4EDB4" strokeWidth={1.6} strokeLinecap="round" fill="none" />
          </G>
        )}
      </Svg>
    </View>
  );
}
