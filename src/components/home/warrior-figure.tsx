import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Line, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';

import type { GrowthStep } from '../../lib/growth';

// The Warrior companion, drawn (instead of emoji): one Joseon-style warrior facing right (toward the
// training dummy), gaining gear with each stage (lib/growth.ts STAGES):
//   1 수련생 Trainee    cream clothes, red headband, wooden sword, and a belt by small step (`belt`, growth.ts STEPS)
//   2 검객 Swordsman   indigo jacket, red sash, steel sword
//   3 무사 Warrior     studded navy armor over red sleeves, dark trousers
//   4 장수 Commander   + iron helmet with red plume, shoulder guards, red cape
//   5 장군 General     gold armor and helmet, cape with gold edge, 將 banner, glowing sword, warm aura
// Drawn in a 100 × 140 box, feet on the bottom edge.

export const FIGURE = { w: 100, h: 140 };

const SKIN = '#F1C9A5';
const SKIN_SHADE = '#D9A982';
const HAIR = '#1D1A1C';

type Look = {
  top: string; sleeves: string; pants: string; shoes: string;
  armor?: { fill: string; studs: string; trim: string };
  band?: string; sash?: string; helmet?: { fill: string; rim: string }; cape?: { fill: string; edge?: string };
  sword: 'wood' | 'steel' | 'glow'; shoulders?: string; banner?: boolean; aura?: boolean;
};

const LOOKS: Look[] = [
  { top: '#EFE6D2', sleeves: '#EFE6D2', pants: '#E6DDC8', shoes: '#3B2E2A', band: '#C0392B', sword: 'wood' },
  { top: '#3F5A8A', sleeves: '#3F5A8A', pants: '#E6DDC8', shoes: '#2A2228', band: '#C0392B', sash: '#C0392B', sword: 'steel' },
  { top: '#8E2A2E', sleeves: '#8E2A2E', pants: '#34364A', shoes: '#1E1A20', band: '#C0392B', sword: 'steel',
    armor: { fill: '#2C3E66', studs: '#E2B850', trim: '#B8323A' } },
  { top: '#8E2A2E', sleeves: '#8E2A2E', pants: '#34364A', shoes: '#1E1A20', sword: 'steel',
    armor: { fill: '#2C3E66', studs: '#E2B850', trim: '#B8323A' }, helmet: { fill: '#5B6573', rim: '#3D4550' },
    cape: { fill: '#B3262E' }, shoulders: '#6B7684' },
  { top: '#9E1B25', sleeves: '#9E1B25', pants: '#2C2B3C', shoes: '#1E1A20', sword: 'glow',
    armor: { fill: '#C9A13B', studs: '#7A5A14', trim: '#9E1B25' }, helmet: { fill: '#C99A2E', rim: '#8A6A1E' },
    cape: { fill: '#9E1B25', edge: '#E8C25A' }, shoulders: '#D8B04A', banner: true, aura: true },
];

// The trainee's belt by step: white, yellow, green, blue (a darker edge so white shows on cream clothes)
const BELTS: Record<GrowthStep, { fill: string; edge: string }> = {
  0: { fill: '#FFFFFF', edge: '#8F7F66' },
  1: { fill: '#F5C52E', edge: '#8F6A0A' },
  2: { fill: '#3FA35F', edge: '#1F5E36' },
  3: { fill: '#2F73CC', edge: '#173F78' },
};

// Studs on the armor: a small grid inside the torso
const STUDS: [number, number][] = [];
for (let y = 60; y <= 84; y += 8) for (let x = 41; x <= 59; x += 6) STUDS.push([x, y]);

// The face grows more masculine with each stage: a boyish round face → a defined jaw and nose →
// thick, angled brows, narrower eyes and sideburns → a mustache → the general's full beard.
function Face({ stage }: { stage: number }) {
  const brow = [1.5, 2.1, 2.6, 2.8, 3][stage - 1] ?? 3;
  const stern = stage >= 3;
  return (
    <G>
      {/* jaw: squarer and stronger from stage 2 */}
      {stage >= 2 && <Path d={stage >= 3 ? 'M45 39 Q49 48.5 58 47 Q63.5 45.5 63.6 38' : 'M46 40 Q50 46.5 57.5 45.6 Q62.5 44.4 63 38.5'} fill={SKIN} />}
      {stage >= 3 && <Path d="M50 46.2 Q56 48.2 61.5 45" stroke={SKIN_SHADE} strokeWidth={1} fill="none" strokeLinecap="round" />}
      {/* nose */}
      <Path d={stage >= 2 ? 'M62.6 31.8 L66 36.4 L62.8 37.4 Z' : 'M63 33 L64.8 35.8 L63 36.4 Z'} fill={SKIN} />
      {/* sideburn */}
      {stage >= 3 && <Path d="M46.4 28.5 L49.4 28.5 L48.6 36.8 L47.2 37.4 Z" fill={HAIR} />}
      {/* brow (angled down toward the nose once stern) and eye */}
      <Path d={stern ? 'M55.4 30.4 L61.4 31.6' : 'M55.8 31 L61 30.4'} stroke={HAIR} strokeWidth={brow} strokeLinecap="round" />
      {stern
        ? <Ellipse cx={58.8} cy={34} rx={1.7} ry={1.05} fill={HAIR} />
        : <Circle cx={58.6} cy={33.8} r={1.5} fill={HAIR} />}
      {/* mustache (stage 4+) and the general's beard */}
      {stage >= 5 && <Path d="M48.5 41 Q50 49.5 57 50 Q63.5 49.5 64 41.5 L61.5 42.6 Q56.5 45.2 51.5 42.8 Z" fill={HAIR} />}
      {stage >= 4 && <Path d="M56.4 39.4 Q60 37.4 64 39.6 Q60.5 39.4 56.4 40.6 Z" fill={HAIR} stroke={HAIR} strokeWidth={1} strokeLinejoin="round" />}
      {/* mouth */}
      <Path d={stage >= 4 ? 'M58.2 41.6 L61.8 41.5' : 'M58 40.6 L61.6 40.2'} stroke="#A0574A" strokeWidth={1.4} strokeLinecap="round" />
    </G>
  );
}

export function WarriorFigure({ stage, belt, size = 1 }: { stage: number; belt?: GrowthStep | null; size?: number }) {
  stage = Math.min(LOOKS.length, Math.max(1, Math.round(stage)));
  const s = LOOKS[stage - 1];
  const tied = stage === 1 ? BELTS[belt ?? 0] : null;
  const blade = s.sword === 'wood' ? '#B98552' : '#DDE3EA';
  return (
    <View style={{ width: FIGURE.w * size, height: FIGURE.h * size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={FIGURE.w * size} height={FIGURE.h * size} viewBox={`0 0 ${FIGURE.w} ${FIGURE.h}`}>
        <Defs>
          <RadialGradient id="aura" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#FFD98A" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#FFD98A" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="swordGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#BFE8FF" stopOpacity={0.8} />
            <Stop offset="1" stopColor="#BFE8FF" stopOpacity={0} />
          </RadialGradient>
        </Defs>

        {s.aura && <Ellipse cx={52} cy={76} rx={50} ry={66} fill="url(#aura)" />}

        {/* General's banner behind: pole + red flag with 將 */}
        {s.banner && (
          <G>
            <Line x1={24} y1={2} x2={24} y2={134} stroke="#6B4A2E" strokeWidth={2.5} strokeLinecap="round" />
            <Circle cx={24} cy={3} r={2.5} fill="#E8C25A" />
            <Path d="M24 6 L4 8 L6 20 L4 32 L24 30 Z" fill="#B3262E" />
            <SvgText x={14} y={24} fontSize={11} fontWeight="700" fill="#F6D774" textAnchor="middle">將</SvgText>
          </G>
        )}

        {/* ground shadow */}
        <Ellipse cx={52} cy={136} rx={26} ry={3.5} fill="#000000" opacity={0.18} />

        {/* Cape, behind the body */}
        {s.cape && (
          <Path d="M41 52 C32 72 28 100 25 124 L46 120 L48 58 Z" fill={s.cape.fill}
            stroke={s.cape.edge} strokeWidth={s.cape.edge ? 1.6 : 0} />
        )}

        {/* Back arm (hanging) */}
        <Path d="M41 56 L36 72 L37 84" stroke={s.sleeves} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <Circle cx={37} cy={86} r={3.6} fill={SKIN_SHADE} />

        {/* Legs: wide trousers, front leg stepping forward */}
        <Path d="M39 88 L49 88 L47 128 L38 128 Z" fill={s.pants} />
        <Path d="M51 88 L62 88 L67 128 L57 128 Z" fill={s.pants} />
        <Rect x={35} y={126} width={13} height={6} rx={3} fill={s.shoes} />
        <Rect x={56} y={126} width={15} height={6} rx={3} fill={s.shoes} />

        {/* Torso: jacket, then armor over it */}
        <Path d="M37 52 Q50 46 63 52 L66 94 L34 94 Z" fill={s.top} />
        {!s.armor && <Path d="M46 49 L52 62 L57 50" stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={2} fill="none" strokeLinejoin="round" />}
        {s.armor && (
          <G>
            <Path d="M38 55 Q50 50 62 55 L64 90 L36 90 Z" fill={s.armor.fill} />
            {STUDS.map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={1.2} fill={s.armor!.studs} />)}
            <Rect x={35} y={88} width={30} height={5} rx={1.5} fill={s.armor.trim} />
          </G>
        )}
        {s.sash && (
          <G>
            <Rect x={35} y={80} width={30} height={5} rx={2} fill={s.sash} />
            <Path d="M38 84 L34 98 L39 97 L41 85 Z" fill={s.sash} />
          </G>
        )}

        {/* The trainee's belt: band, two hanging ends, knot */}
        {tied && (
          <G fill={tied.fill} stroke={tied.edge} strokeWidth={1.1} strokeLinejoin="round">
            <Path d="M53 84 L48 99 L53.5 100.5 L57 86 Z" />
            <Path d="M56 84 L60 98 L65 96 L60 84 Z" />
            <Path d="M35 79.5 Q50 82.5 65 79.5 L65.6 86.5 Q50 89.5 34.4 86.5 Z" />
            <Rect x={51.5} y={79.5} width={8.5} height={8.5} rx={2.4} />
          </G>
        )}

        {/* Neck and head, facing right */}
        <Rect x={47} y={42} width={8} height={10} rx={3} fill={SKIN_SHADE} />
        <Circle cx={52} cy={34} r={12} fill={SKIN} />
        <Circle cx={45.5} cy={35} r={2.4} fill={SKIN_SHADE} />

        {s.helmet ? (
          <G>
            {/* neck guard, dome, rim, spike and plume */}
            <Path d="M41 27 L38 46 L47 44 L46 29 Z" fill={s.helmet.rim} />
            <Path d="M39 28.5 C39 13 65 13 65 27.5 Z" fill={s.helmet.fill} />
            <Rect x={37} y={26} width={30} height={3.6} rx={1.8} fill={s.helmet.rim} />
            <Line x1={52} y1={16} x2={52} y2={11} stroke={s.helmet.rim} strokeWidth={2} />
            <Path d="M52 12 C46 10 44 4 48 2 C50 5 54 5 56 2 C58 6 57 10 52 12 Z" fill="#C0392B" />
          </G>
        ) : (
          <G>
            {/* hair and topknot */}
            <Path d="M40 36 C39 24 46 20 53 20 C60 20 65 25 64 30 C58 27 50 26 44 30 L43 40 Z" fill={HAIR} />
            <Circle cx={50} cy={18} r={4} fill={HAIR} />
            {s.band && (
              <G>
                <Path d="M40 28 Q52 24 64 27 L64 31 Q52 28 40 32 Z" fill={s.band} />
                <Path d="M41 30 L31 34 L33 37 L41 32 Z" fill={s.band} />
                <Path d="M41 31 L33 40 L36 41 L42 33 Z" fill={s.band} />
              </G>
            )}
          </G>
        )}

        <Face stage={stage} />

        {/* Shoulder guards */}
        {s.shoulders && <Ellipse cx={40} cy={55} rx={6} ry={4} fill={s.shoulders} />}

        {/* Sword (glow first), held forward and up */}
        {s.sword === 'glow' && <Ellipse cx={86} cy={48} rx={12} ry={24} fill="url(#swordGlow)" rotation={22} origin="86, 48" />}
        <Line x1={78} y1={68} x2={94} y2={28} stroke={blade} strokeWidth={s.sword === 'wood' ? 4.5 : 3.5} strokeLinecap="round" />
        {s.sword !== 'wood' && <Line x1={79} y1={64} x2={92} y2={31} stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={1} />}
        <Line x1={73} y1={65} x2={83} y2={71} stroke={s.sword === 'glow' ? '#E8C25A' : '#3A3330'} strokeWidth={3} strokeLinecap="round" />
        <Line x1={78} y1={68} x2={75.5} y2={76} stroke="#5A3A28" strokeWidth={4} strokeLinecap="round" />

        {/* Front arm holding the sword */}
        <Path d="M60 55 L68 71 L76 71" stroke={s.sleeves} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {s.shoulders && <Ellipse cx={61} cy={55} rx={7} ry={4.5} fill={s.shoulders} />}
        <Circle cx={77} cy={70.5} r={4} fill={SKIN} />
      </Svg>
    </View>
  );
}
