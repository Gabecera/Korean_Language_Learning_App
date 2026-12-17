import { useState } from 'react';
import { Alert, Pressable, View, useWindowDimensions } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../constants/colors';
import { closeBotPhone, phoneDay, viewerInfo } from '../lib/viewer';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// While a simulator bot's phone is open (Developer tools → Open bot's phone, lib/viewer), on every screen:
// an amber frame round the screen + a small "Rosa · Nov 15" pill in the home-indicator strip at the very
// bottom, left of the indicator, where no button sits (the status bar's clock covered it at the top). Tap it: "nothing is saved" + Close.
// FullWindowOverlay keeps both above modals too.
export function ViewerBanner() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [closing, setClosing] = useState(false);
  const v = viewerInfo();
  if (!v) return null;
  const day = phoneDay(v.date);
  const ask = () => Alert.alert(`Viewing ${v.name}'s phone`, `${day} · nothing is saved.`, [
    { text: 'Keep looking', style: 'cancel' },
    { text: `Close ${v.name}'s phone`, style: 'destructive', onPress: () => { setClosing(true); void closeBotPhone(); } },
  ]);
  const strip = Math.max(insets.bottom, 26);
  return (
    <FullWindowOverlay>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderWidth: 3, borderColor: c.amberLine, borderRadius: 54, opacity: 0.8 }} />
      <Pressable onPress={ask} disabled={closing} hitSlop={6} accessibilityRole="button"
        accessibilityLabel={`Viewing ${v.name}'s phone, ${day}, nothing is saved`} accessibilityHint="Shows the Close button"
        style={{
          position: 'absolute', left: 26, bottom: Math.max(2, (strip - 22) / 2), maxWidth: width / 2 - 92, height: 22,
          flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, borderRadius: 11,
          backgroundColor: c.amberBg, borderWidth: 1, borderColor: c.amberEdge,
        }}>
        <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.amberText }}>
          {closing ? 'Closing…' : `${v.name} · ${day}`}
        </Text>
      </Pressable>
    </FullWindowOverlay>
  );
}
