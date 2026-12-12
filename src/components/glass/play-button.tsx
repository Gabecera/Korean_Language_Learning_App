import { useEffect, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import { useReduceMotion } from './accessibility';

// The listening card's play button (replaces the gradient Orb, which Gabe found dated): a flat
// frosted-glass circle with a crisp SF Symbol. While audio plays, its edge turns green and two thin
// green rings ripple outward; with Reduce Motion, one still green ring instead.

export function PlayButton({ size = 104, icon = 'speaker.wave.2.fill', playing = false, onPress, accessibilityLabel, disabled = false }: {
  size?: number;
  icon?: SFSymbol;
  playing?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [a] = useState(() => new Animated.Value(0));
  const [b] = useState(() => new Animated.Value(0));

  useEffect(() => {
    a.setValue(0);
    b.setValue(0);
    if (!playing || reduce) return;
    const ripple = (v: Animated.Value, delay: number) => Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 1400, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    const loops = [ripple(a, 0), ripple(b, 700)];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [playing, reduce, a, b]);

  const ring = (v: Animated.Value) => (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', top: 0, left: 0, width: size, height: size, borderRadius: size / 2,
      borderWidth: 1.5, borderColor: c.good,
      opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.55, 0] }),
      transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
    }} />
  );

  return (
    <View style={{ width: size, height: size, opacity: disabled ? 0.4 : 1 }}>
      {ring(a)}
      {ring(b)}
      {playing && reduce && (
        <View pointerEvents="none" style={{
          position: 'absolute', top: -6, left: -6, width: size + 12, height: size + 12, borderRadius: (size + 12) / 2,
          borderWidth: 1.5, borderColor: c.goodEdge,
        }} />
      )}
      <Pressable disabled={disabled || !onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
        onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress?.(); }}
        style={({ pressed }) => ({
          width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: c.glassChip, borderWidth: 1, borderColor: playing ? c.goodEdge : c.glassEdge,
          boxShadow: c.glassShadow, transform: [{ scale: pressed ? 0.96 : 1 }],
        })}>
        <SymbolView name={icon} size={Math.round(size * 0.34)} tintColor={playing ? c.good : c.ink} />
      </Pressable>
    </View>
  );
}
