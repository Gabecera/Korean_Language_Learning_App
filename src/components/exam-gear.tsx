import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../constants/colors';
import { CHECKPOINTS, type GearKey } from '../lib/exam-projection';
import { t } from '../lib/i18n';
import { gradeColor } from '../lib/grades';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Exam checkpoints (Part 3c-4, docs/design/glass/YourExam.dc.html) at 70% · 85% · 95% of Ready now.
// Warrior: gear (Shield, Helmet, Sword). Plant: plant care (Fertilizer, Pruning, Trellis). Earned = filled
// green circle with a glow, not yet = dashed outline. Drawn here (SF Symbols has none of them). Placeholder art.

const GEAR: Record<GearKey, string> = {
  shield: 'M12 3c3 2 6 3 8.5 3-.5 7-3.5 12-8.5 15C7 18 4 13 3.5 6 6 6 9 5 12 3z',
  helmet: 'M12 4a9 9 0 0 1 6 16H6a9 9 0 0 1 6-16zM20 10h-9l2 5h7',
  sword: 'M20 4v5l-9 7-4 4-3-3 4-4 7-9zM6.5 11.5l6 6',
  // A war banner on a pole (A+, the general's banner)
  banner: 'M6 21V3M6 4h12l-3 4 3 4H6',
};
// Plant companion: what a plant needs to grow healthy and strong (fed, pruned, held up)
const CARE_NAMES: Record<GearKey, string> = { shield: t('Fertilizer', '비료'), helmet: t('Pruning', '가지치기'), sword: t('Trellis', '지지대'), banner: t('Sunlight', '햇빛') };
const CARE: Record<GearKey, string> = {
  // A tied sack with a sprout on it
  shield: 'M8 7 6.5 4h11L16 7M7 7h10l2 13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1L7 7zM12 18v-4M12 15.5c-2 0-3-1-3-3 2 0 3 1 3 3zM12 14.5c2 0 3-1 3-3-2 0-3 1-3 3z',
  // Pruning shears: two blades from a pivot, two handles
  helmet: 'M11 12 18 3c1.5 1.5 1 3-6 10M11 12l9.5-4c.3 2-1.5 3.5-8.5 6M11 12c-3 2-5 5-6.5 9M12 14c-2 2-3 4.5-3.5 7',
  // A trellis with a vine climbing it
  sword: 'M5 21V5M19 21V5M5 9h14M5 15h14M12 21c-2.5-2 2.5-4 0-6s2.5-4 0-6-1-4 0-5M12 12c1.5-.5 2.5 0 3 1M12 18c-1.5-.5-2.5 0-3 1',
  // The sun (A+: full sunlight)
  banner: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
};

// "Shield" / "Fertilizer": the checkpoint's name for this companion
export const gearLabel = (key: GearKey, plant = false) => (plant ? CARE_NAMES[key] : CHECKPOINTS.find((cp) => cp.key === key)!.label);

// Earned = filled in its grade's color (Dec 15; default green), expected = light fill + colored ring, else dashed
export function GearIcon({ gear, earned, size = 44, plant = false, color, expected = false }: {
  gear: GearKey; earned: boolean; size?: number; plant?: boolean; color?: string; expected?: boolean;
}) {
  const c = useTheme();
  const col = color ?? c.good;
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
      ...(earned
        ? { backgroundColor: col, boxShadow: `0 0 20px ${col}66` }
        : expected ? { backgroundColor: `${col}40`, borderWidth: 1.5, borderColor: col }
        : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.muted }),
    }}>
      <Svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none">
        <Path d={(plant ? CARE : GEAR)[gear]} stroke={earned ? (color ? c.onGrade : c.onGood) : expected ? col : c.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

// The row: one circle per letter grade (Dec 15: C Shield / Fertilizer 70% · B Helmet / Pruning 80% ·
// A Sword / Trellis 90% · A+ Banner / Sunlight 95%), in the grade's color; `expected` = the forecast share
export function GearRow({ share, plant = false, expected }: { share: number; plant?: boolean; expected?: number }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
      {CHECKPOINTS.map((cp) => {
        const earned = share >= cp.at - 1e-9;
        const soon = !earned && expected !== undefined && expected >= cp.at - 1e-9;
        const name = gearLabel(cp.key, plant);
        const col = gradeColor(cp.grade, c);
        return (
          <View key={cp.key} style={{ alignItems: 'center', gap: 3, minWidth: 64 }} accessible
            accessibilityLabel={t(`${cp.grade}, ${name} at ${Math.round(cp.at * 100)}%, ${earned ? 'earned' : soon ? 'expected' : 'not yet earned'}`, `${cp.grade}, ${Math.round(cp.at * 100)}%에 ${name}, ${earned ? '획득' : soon ? '예상' : '아직 획득 안 함'}`)}>
            <GearIcon gear={cp.key} earned={earned} expected={soon} plant={plant} color={col} />
            <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: earned || soon ? col : c.muted, marginTop: 2 }}>{cp.grade}</Text>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ ...textStyle.caption, fontFamily: earned ? font.semibold : font.regular, color: earned ? c.ink : c.muted }}>{name}</Text>
            <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, color: c.muted, fontVariant: ['tabular-nums'] }}>{Math.round(cp.at * 100)}%</Text>
          </View>
        );
      })}
    </View>
  );
}

// "Helmet at 85%" / "Pruning at 85%" (the next one), or "All gear earned ✓" / "All plant care earned ✓"
export function nextGearLine(share: number, plant = false): string {
  const next = CHECKPOINTS.find((cp) => share < cp.at);
  return next ? t(`${gearLabel(next.key, plant)} at ${Math.round(next.at * 100)}%`, `${Math.round(next.at * 100)}%에 ${gearLabel(next.key, plant)}`)
    : plant ? t('All plant care earned ✓', '식물 돌보기 모두 완료 ✓') : t('All gear earned ✓', '장비 모두 획득 ✓');
}
