import { useState } from 'react';
import { Animated, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import { useReduceMotion } from './accessibility';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// The one primary button on a screen (docs/plans/futuristic-glass-redesign.md): a winter-blue capsule
// with a soft blue glow and a light top edge, optional leading SF Symbol. Pressed: shrinks to 0.97
// with a light haptic. Height 54 (size 'lg' = 56, like Flip on the listening card).

export function GlowButton({ label, onPress, icon, disabled = false, size = 'md', style, accessibilityHint }: {
  label: string;
  onPress: () => void;
  icon?: SFSymbol;
  disabled?: boolean;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const height = size === 'lg' ? 56 : 54;

  const to = (v: number) => {
    if (reduce) return;
    Animated.spring(scale, { toValue: v, useNativeDriver: true, damping: 18, stiffness: 400 }).start();
  };

  return (
    <Animated.View style={[{ transform: [{ scale }], opacity: disabled ? 0.45 : 1 }, style]}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        onPressIn={() => { to(0.97); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
        onPressOut={() => to(1)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled }}
        style={{
          height, borderRadius: height / 2, borderCurve: 'continuous', backgroundColor: c.primary,
          borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
          boxShadow: disabled ? undefined : `${c.glow}, inset 0 1px 0 rgba(255,255,255,0.25)`,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24,
        }}>
        {icon && <SymbolView name={icon} size={15} tintColor={c.onPrimary} />}
        <Text style={{ ...textStyle.button, color: c.onPrimary }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}
