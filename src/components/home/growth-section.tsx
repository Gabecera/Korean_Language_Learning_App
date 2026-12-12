import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../../constants/colors';
import type { Growth } from '../../lib/growth';

// Home's growth section (screen 14): the companion at its stage on a soft green glow,
// "묘목 Sapling  3 of 5", and a bar "312 words remembered · 138 to Tree".
// Art is a placeholder emoji until the Figma PNGs are in assets/growth/.
export function GrowthSection({ g, size = 220 }: { g: Growth; size?: number }) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const [pop] = useState(() => new Animated.Value(1));

  // Stage went up: one spring + success haptic (growth() reports it once)
  useEffect(() => {
    if (!g.stageUp) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      pop.setValue(0.6);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 160 }).start();
    });
  }, [g.stageUp, pop]);

  const glow = dark ? 'rgba(124,227,166,0.16)' : 'rgba(31,157,91,0.12)';
  return (
    <View style={{ alignItems: 'center', gap: 14 }}>
      <View style={{
        width: size, height: size, alignItems: 'center', justifyContent: 'center',
        backgroundImage: `radial-gradient(circle at center, ${glow} 0%, transparent 70%)`,
      }} accessibilityLabel={`${g.name[1]}, stage ${g.stage} of 5`}>
        <Animated.Text style={{ fontSize: size * 0.48, transform: [{ scale: pop }] }}>{g.art}</Animated.Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontSize: 24, fontWeight: '700', color: c.ink }}>{g.name[0]} {g.name[1]}</Text>
        <View style={{ backgroundColor: c.raised, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: c.textSecondary }}>{g.stage} of 5</Text>
        </View>
      </View>

      <View style={{ alignSelf: 'stretch', paddingHorizontal: 24, gap: 8 }}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round((g.next?.share ?? 1) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: c.accent }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>{g.remembered} words remembered</Text>
          {g.next && <Text style={{ fontSize: 13, color: c.muted }}>{g.next.left} to {g.next.name}</Text>}
        </View>
      </View>
    </View>
  );
}
