import { Pressable } from 'react-native';
import type { Theme } from '../constants/colors';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

type Props = {
  label: string;
  interval: string;
  onPress: () => void;
  theme: Theme;
  amber?: boolean;   // Repeat and Hard
};

// Repeat / Hard / Okay / Easy as glass capsules (glass redesign Part 3): the name, the interval under it.
// No filled colors; Repeat and Hard in amber text, Okay and Easy in ink. Solid glass (no blur): four in a row.
export function SrsButton({ label, interval, onPress, theme: c, amber = false }: Props) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={interval ? `${label}, ${interval}` : label}
      style={({ pressed }) => ({
        flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 22, borderCurve: 'continuous',
        backgroundColor: pressed ? c.glassChip : c.glassFill, borderWidth: 1, borderColor: c.glassEdge, boxShadow: c.glassShadow,
      })}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: amber ? c.amberText : c.ink }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3} style={{ ...textStyle.caption, marginTop: 2, color: c.textSecondary }}>{interval}</Text>
    </Pressable>
  );
}
