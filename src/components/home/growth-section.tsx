import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../../constants/colors';
import type { Growth } from '../../lib/growth';
import type { MeterPart } from '../../lib/today';
import { PlantWatering, WateringLabel } from './watering';

// Home's growth section (screen 14): the companion at its stage being watered by today's waves
// (watering.tsx), "묘목 Sapling", "312 words remembered" (+ "+3 today"), "1 of 3 waves watered".
// Art is a placeholder emoji until the Figma PNGs are in assets/growth/.
// During an exam window (3c-4): one bud per gear checkpoint, open when earned (`buds`).
export function GrowthSection({ g, meter, wavesDone, buds }: { g: Growth; meter: MeterPart[]; wavesDone: number; buds?: boolean[] | null }) {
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

  // Dark: a soft green glow behind the art. Light: a tinted panel behind the whole section
  // (mint for the plant, sand for the warrior), per the plan doc's Light mode.
  const panel = dark ? 'transparent' : g.companion === 'warrior' ? '#F6EBDD' : c.stage;
  return (
    <View style={{ alignItems: 'center', gap: 10, backgroundColor: panel, borderRadius: 24, borderCurve: 'continuous', paddingVertical: dark ? 0 : 16 }}>
      <View accessible accessibilityLabel={buds ? `${g.name[1]}, ${buds.filter(Boolean).length} of ${buds.length} buds open` : g.name[1]}>
        <PlantWatering parts={meter} done={wavesDone} art={g.art} pop={pop} buds={buds} />
      </View>

      {/* Just the stage's name: no "3 of 5" (Gabe: users don't need to know how many stages there are) */}
      <Text style={{ fontSize: 24, fontWeight: '700', color: c.ink }}>{g.name[0]} {g.name[1]}</Text>

      {/* No progress bar to the next stage on purpose: only what you've grown, and today's gain */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 15, color: c.textSecondary }}>{g.remembered} words remembered</Text>
        {g.today > 0 && (
          <View style={{ backgroundColor: dark ? c.chipBg : '#FFFFFF', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.chipText }}>+{g.today} today</Text>
          </View>
        )}
      </View>
      <WateringLabel parts={meter} done={wavesDone} />
    </View>
  );
}
