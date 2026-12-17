import { View } from 'react-native';

import { useTheme } from '../constants/colors';
import { readinessLabel, type Readiness } from '../lib/prep';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// "Midterm readiness · 9 days · at-risk words 68 → 31" with a bar = words ready on exam day
// (lib/prep.ts readiness). Home shows it under the exam card; review shows it at the top.
export function ReadinessBar({ r, compact = false }: { r: Readiness; compact?: boolean }) {
  const c = useTheme();
  const pct = Math.round(Math.max(0, Math.min(1, r.share)) * 100);
  return (
    <View style={{ gap: compact ? 3 : 5 }} accessibilityLabel={`${readinessLabel(r)}. ${pct}% ready.`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, height: compact ? 4 : 6, borderRadius: 3, overflow: 'hidden', backgroundColor: c.chartGrid }}>
          <View style={{ height: '100%', width: `${pct}%`, borderRadius: 3, backgroundColor: c.good }} />
        </View>
        <Text style={{ ...(compact ? textStyle.caption : textStyle.label), fontFamily: font.semibold, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{pct}%</Text>
      </View>
      <Text style={{ ...(compact ? textStyle.caption : textStyle.note), color: c.textSecondary }} numberOfLines={compact ? 1 : 2}>{readinessLabel(r)}</Text>
    </View>
  );
}
