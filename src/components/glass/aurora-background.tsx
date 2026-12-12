import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type AuroraBlob } from '../../constants/colors';

// The soft "aurora" behind every glass screen (docs/plans/futuristic-glass-redesign.md):
// the base color plus three big radial fades (dark: indigo top-left, teal right, winter blue at the
// bottom; light: faint white, mint and blue over the sage page). Static: nothing moves.
// variant 'session' shifts the blobs a little, like the reference files do per screen.

const SHIFT: Record<'home' | 'session', (b: AuroraBlob, i: number) => AuroraBlob> = {
  home: (b) => b,
  session: (b, i) => (i === 1 ? { ...b, y: b.y + 8 } : b),
};

export function AuroraBackground({ children, variant = 'home', style }: {
  children?: ReactNode; variant?: 'home' | 'session'; style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  return (
    <View style={[{ flex: 1, backgroundColor: c.auroraBase }, style]}>
      {c.aurora.map(SHIFT[variant]).map((b, i) => (
        <View key={i} pointerEvents="none" style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundImage: `radial-gradient(circle at ${b.x}% ${b.y}%, ${b.color}, transparent ${b.fade}%)`,
        }} />
      ))}
      {children}
    </View>
  );
}
