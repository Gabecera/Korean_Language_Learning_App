import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../constants/colors';
import { CHECKPOINTS, type GearKey } from '../lib/exam-projection';

// Gear checkpoints (Part 3c-4, docs/design/glass/YourExam.dc.html): Shield 70% · Helmet 85% · Sword 95%
// of Ready now. Earned = filled green circle with a glow; not yet = dashed outline.
// Drawings from the design file (SF Symbols has no helmet or sword). Placeholder art.

const ICONS: Record<GearKey, string> = {
  shield: 'M12 3c3 2 6 3 8.5 3-.5 7-3.5 12-8.5 15C7 18 4 13 3.5 6 6 6 9 5 12 3z',
  helmet: 'M12 4a9 9 0 0 1 6 16H6a9 9 0 0 1 6-16zM20 10h-9l2 5h7',
  sword: 'M20 4v5l-9 7-4 4-3-3 4-4 7-9zM6.5 11.5l6 6',
};

export function GearIcon({ gear, earned, size = 44 }: { gear: GearKey; earned: boolean; size?: number }) {
  const c = useTheme();
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
      ...(earned
        ? { backgroundColor: c.good, boxShadow: `0 0 20px ${c.goodEdge}` }
        : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.muted }),
    }}>
      <Svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none">
        <Path d={ICONS[gear]} stroke={earned ? c.onGood : c.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

// The details page's row: three circles with "Shield 70%" under each
export function GearRow({ share }: { share: number }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
      {CHECKPOINTS.map((cp) => {
        const earned = share >= cp.at;
        return (
          <View key={cp.key} style={{ alignItems: 'center', gap: 5 }} accessible
            accessibilityLabel={`${cp.label} at ${Math.round(cp.at * 100)}%, ${earned ? 'earned' : 'not yet earned'}`}>
            <GearIcon gear={cp.key} earned={earned} />
            <Text style={{ fontSize: 11, fontWeight: earned ? '600' : '400', color: earned ? c.ink : c.muted }}>
              {cp.label} {Math.round(cp.at * 100)}%
            </Text>
          </View>
        );
      })}
    </View>
  );
}

// "Helmet at 85%" (the next one) or "All gear earned ✓"
export function nextGearLine(share: number): string {
  const next = CHECKPOINTS.find((cp) => share < cp.at);
  return next ? `${next.label} at ${Math.round(next.at * 100)}%` : 'All gear earned ✓';
}
