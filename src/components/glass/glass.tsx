import type { ReactNode } from 'react';
import { Pressable, View, useColorScheme, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';

import { useTheme } from '../../constants/colors';
import { useReduceTransparency } from './accessibility';

// A frosted-glass surface: cards, pills and round buttons (docs/plans/futuristic-glass-redesign.md).
// Layers: 1px light edge + inset top highlight + soft shadow (glassShadow), over a blurred background:
// iOS 26 Liquid Glass (GlassView) where the phone has it, else a BlurView with the glass fill.
// Reduce Transparency (or blur={false}) = the solid glass color, no blur.
// Rules: don't put a blurring Glass inside another one (pass blur={false} to the inner one), and use
// blur={false} for rows in long lists: blur is expensive.

const LIQUID = isLiquidGlassAvailable();

export function Glass({ children, style, radius = 30, blur = true, selected = false, onPress, onLongPress, accessibilityRole, accessibilityLabel, accessibilityHint, accessibilityState, hitSlop }: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  blur?: boolean;          // false = solid fill (list rows, glass inside glass)
  selected?: boolean;      // brighter fill: the selected pill / tab
  onPress?: () => void;    // makes it a button
  onLongPress?: () => void;
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean };
  hitSlop?: number;
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const solid = useReduceTransparency() || !blur;

  const shell: ViewStyle = {
    borderRadius: radius, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge,
    boxShadow: c.glassShadow,
  };
  const fill = (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius - 1, borderCurve: 'continuous', overflow: 'hidden' }}>
      {solid ? (
        <View style={{ flex: 1, backgroundColor: c.glassSolid }} />
      ) : LIQUID ? (
        <GlassView style={{ flex: 1 }} glassEffectStyle="regular" colorScheme={dark ? 'dark' : 'light'} />
      ) : (
        <>
          <BlurView style={{ flex: 1 }} intensity={40} tint={dark ? 'dark' : 'light'} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.glassFill }} />
        </>
      )}
      {selected && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.glassChip }} />}
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} onLongPress={onLongPress} hitSlop={hitSlop} accessibilityRole={accessibilityRole ?? 'button'}
        accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} accessibilityState={accessibilityState}
        style={({ pressed }) => [shell, style, { opacity: pressed ? 0.8 : 1 }]}>
        {fill}
        {children}
      </Pressable>
    );
  }
  return (
    <View style={[shell, style]} accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} accessibilityState={accessibilityState}>
      {fill}
      {children}
    </View>
  );
}
