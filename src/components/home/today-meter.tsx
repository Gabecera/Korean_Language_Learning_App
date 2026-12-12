import { Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { radius, useTheme } from '../../constants/colors';
import type { MeterPart } from '../../lib/today';

// Home's daily meter (Plant, screen 14): "Today", one water drop per required wave (filled =
// done), "1 of 3 waves". Each drop is sized by that wave's estimated minutes, so the hardest
// (usually Wave 1, Tricky) is the biggest. Resets each day; never shown as "behind".
const DROP = { min: 14, max: 30 };
const DROP_COLOR = '#7CC4F2';

export function TodayMeter({ parts, done }: { parts: MeterPart[]; done: number }) {
  const c = useTheme();
  const most = Math.max(1, ...parts.map((p) => p.minutes));
  const label = parts.length === 0 ? 'No reviews today' : `${done} of ${parts.length} ${parts.length === 1 ? 'wave' : 'waves'}`;
  return (
    <View accessibilityLabel={`Today: ${label}`} style={{
      flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 16,
      backgroundColor: c.surface, borderRadius: radius.button, borderCurve: 'continuous', borderWidth: 1, borderColor: c.border,
    }}>
      <Text style={{ fontSize: 15, fontWeight: '600', color: c.textSecondary }}>Today</Text>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        {parts.map((p) => (
          <SymbolView key={p.wave} name={p.done ? 'drop.fill' : 'drop'}
            size={DROP.min + (DROP.max - DROP.min) * (p.minutes / most)}
            tintColor={p.done ? DROP_COLOR : c.muted} />
        ))}
      </View>
      <Text style={{ fontSize: 15, color: c.textSecondary }}>{label}</Text>
    </View>
  );
}
