import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { useReduceMotion } from './accessibility';

// The glowing sphere (docs/design/glass/YourListening.dc.html): green → winter-blue radial gradient,
// a light edge, an outer green glow and a darker inner shade at the bottom. Used for the listening
// card's play button (and the home memory orb later). While `breathing` (audio playing), the glow
// slowly fades in and out over 3 s; never with Reduce Motion.

const GRADIENT = 'radial-gradient(circle at 34% 28%, #D6FFE8 0%, #7CE3A6 30%, #2C6497 74%, #0E1C3A 100%)';

export function Orb({ size = 112, icon, children, breathing = false, onPress, accessibilityLabel }: {
  size?: number;
  icon?: SFSymbol;           // e.g. 'speaker.wave.2.fill'
  children?: ReactNode;
  breathing?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const reduce = useReduceMotion();
  const [glow] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!breathing || reduce) {
      glow.stopAnimation();
      glow.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 1500, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 1500, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [breathing, reduce, glow]);

  const sphere = (
    <View style={{
      width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
      backgroundImage: GRADIENT,
      boxShadow: '0 0 50px rgba(124,227,166,0.45), inset 0 -14px 30px rgba(8,16,40,0.55)',
    }}>
      {icon ? <SymbolView name={icon} size={Math.round(size * 0.39)} tintColor="#FFFFFF" /> : children}
    </View>
  );

  return (
    <View style={{ width: size, height: size }}>
      {/* The breathing glow: an extra soft halo behind the sphere */}
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', top: 0, left: 0, width: size, height: size, borderRadius: size / 2,
        boxShadow: '0 0 70px 10px rgba(124,227,166,0.5)',
        opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
        transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }],
      }} />
      {onPress ? (
        <Pressable onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
          accessibilityRole="button" accessibilityLabel={accessibilityLabel}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
          {sphere}
        </Pressable>
      ) : sphere}
    </View>
  );
}
