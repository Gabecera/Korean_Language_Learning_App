import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../../constants/colors';
import { markStepShown, STEPS, type Growth, type GrowthStep } from '../../lib/growth';
import { useReduceMotion } from '../glass/accessibility';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// A small step reached inside stage 1 (lib/growth.ts STEPS): the new drawing springs in with the success
// haptic and one line says what happened ("Your seed cracked open"). Played once, by the first of these that
// is really on screen: the night's last screen (wave-moment.tsx, homework-moment.tsx), else Home.
// Until then every screen keeps the old drawing (`g.step`); the step counts as shown only when it plays here,
// so leaving early or a screen that doesn't show it never uses it up. Reduce Motion: no spring.
export function useStepMoment(g: Growth, ready: boolean, pop: Animated.Value, { delay = 0, save = true } = {}): {
  step: GrowthStep | null;  // the drawing to show right now
  line: string | null;      // the step's line (null = no step waiting)
  on: boolean;              // it has played: show the line
} {
  const reduce = useReduceMotion();
  const [playedFor, setPlayedFor] = useState<Growth | null>(null); // the growth() answer it played for
  const on = g.newStep !== null && playedFor === g;
  useEffect(() => {
    const step = g.newStep;
    if (!ready || step === null || playedFor === g) return;
    const timer = setTimeout(() => {
      if (save) markStepShown(step);
      if (!reduce) pop.setValue(0.6);
      setPlayedFor(g);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(STEPS[step].line[g.companion]);
      if (!reduce) Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 160 }).start();
    }, delay);
    return () => clearTimeout(timer);
  }, [g, ready, playedFor, pop, delay, save, reduce]);
  return { step: on ? g.newStep : g.step, line: g.newStep === null ? null : STEPS[g.newStep].line[g.companion], on };
}

// The line under the scene. Its place is kept from the start, so nothing jumps when it appears.
export function StepLine({ line, on }: { line: string | null; on: boolean }) {
  const c = useTheme();
  if (!line) return null;
  return (
    <Text accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'} lineBreakStrategyIOS="hangul-word"
      style={{ ...textStyle.body, fontFamily: font.semibold, color: c.goodText, textAlign: 'center', marginTop: 10, opacity: on ? 1 : 0 }}>
      {line}
    </Text>
  );
}
