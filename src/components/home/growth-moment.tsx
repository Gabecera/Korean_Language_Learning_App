import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../../constants/colors';
import { growthLine, markGrowthShown, withLook, type Growth } from '../../lib/growth';
import { useReduceMotion } from '../glass/accessibility';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The companion grew (a new stage, or a small step inside stage 1; lib/growth.ts): the new drawing springs in
// with the success haptic and one line says what happened ("Your seed cracked open", "Your plant is a sapling
// now"). Played once, by the first of these that is really on screen: the night's last screen
// (wave-moment.tsx, homework-moment.tsx), else Home. Until then every screen keeps the old drawing; it counts
// as shown only when it plays here, so leaving early or a screen that doesn't show it never uses it up.
// Reduce Motion: no spring.
export function useGrowthMoment(growth: Growth, ready: boolean, pop: Animated.Value, { delay = 0, save = true } = {}): {
  g: Growth;            // what to draw right now: the old look, then the new one
  line: string | null;  // what happened (null = nothing waiting)
  on: boolean;          // it has played: show the line
} {
  const reduce = useReduceMotion();
  const [playedFor, setPlayedFor] = useState<Growth | null>(null); // the growth() answer it played for
  const { next, companion } = growth;
  const on = next !== null && playedFor === growth;
  useEffect(() => {
    if (!ready || next === null || playedFor === growth) return;
    const timer = setTimeout(() => {
      if (save) markGrowthShown(next);
      if (!reduce) pop.setValue(0.6);
      setPlayedFor(growth);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(growthLine(companion, next));
      if (!reduce) Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 160 }).start();
    }, delay);
    return () => clearTimeout(timer);
  }, [growth, next, companion, ready, playedFor, pop, delay, save, reduce]);
  return { g: on ? withLook(growth, next) : growth, line: next && growthLine(companion, next), on };
}

// The line under the scene. Its place is kept from the start, so nothing jumps when it appears.
export function GrowthLine({ line, on }: { line: string | null; on: boolean }) {
  const c = useTheme();
  if (!line) return null;
  return (
    <Text accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'} lineBreakStrategyIOS="hangul-word"
      style={{ ...textStyle.body, fontFamily: font.semibold, color: c.goodText, textAlign: 'center', marginTop: 10, opacity: on ? 1 : 0 }}>
      {line}
    </Text>
  );
}
