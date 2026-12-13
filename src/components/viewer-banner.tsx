import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../constants/colors';
import { closeBotPhone, phoneDay, viewerInfo } from '../lib/viewer';

// "Viewing Rosa · Nov 15 · nothing is saved" + Close, on every screen while a simulator bot's phone is
// open (Developer tools → Open bot's phone, lib/viewer). FullWindowOverlay keeps it above modals too.
// Tap the text to move it to the bottom (and back) if it covers a button.
export function ViewerBanner() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [atBottom, setAtBottom] = useState(false);
  const [closing, setClosing] = useState(false);
  const v = viewerInfo();
  if (!v) return null;
  const label = `Viewing ${v.name} · ${phoneDay(v.date)} · nothing is saved`;
  return (
    <FullWindowOverlay>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, alignItems: 'center', ...(atBottom ? { bottom: insets.bottom + 4 } : { top: insets.top + 2 }) }}>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6, minHeight: 32, borderRadius: 16,
          backgroundColor: c.glassSolid, borderWidth: 1, borderColor: c.amberEdge,
          shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
        }}>
          <Pressable onPress={() => setAtBottom((b) => !b)} accessibilityRole="button" accessibilityLabel={label}
            accessibilityHint={atBottom ? 'Moves this bar to the top' : 'Moves this bar to the bottom'}>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: c.amberText }}>{label}</Text>
          </Pressable>
          <Pressable disabled={closing} onPress={() => { setClosing(true); void closeBotPhone(); }} hitSlop={8} accessibilityRole="button"
            accessibilityLabel={`Close ${v.name}'s phone`} accessibilityHint="Goes back to your own phone"
            style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: c.amberBg }}>
            <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 13, fontWeight: '700', color: c.amberText }}>{closing ? '…' : 'Close'}</Text>
          </Pressable>
        </View>
      </View>
    </FullWindowOverlay>
  );
}
