import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../constants/colors';
import { runUndo, useUndo } from '../lib/undo';

// The bar at the bottom with "Deleted 사과 · Undo" (lib/undo.ts). Put it last in a screen.
// onUndo: refresh the screen after undoing. at: 'top' where the bottom has buttons (review).
// aboveTabBar: on a tab screen (Home, Groups, Progress), sits above the tab bar.
export const TAB_BAR_SPACE = 64; // the tab bar's height can't be measured; this clears it
export function UndoToast({ onUndo, hidden = false, at = 'bottom', aboveTabBar = false }: { onUndo?: () => void; hidden?: boolean; at?: 'top' | 'bottom'; aboveTabBar?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const offer = useUndo();
  if (!offer || hidden) return null;
  return (
    <View style={{
      position: 'absolute', left: 16, right: 16, ...(at === 'top' ? { top: insets.top + 56 } : { bottom: insets.bottom + 12 + (aboveTabBar ? TAB_BAR_SPACE : 0) }),
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14,
      borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.ink,
    }}>
      <Text style={{ flex: 1, fontSize: 15, color: c.onInk }} numberOfLines={2}>{offer.label}</Text>
      <Pressable onPress={() => { runUndo(); onUndo?.(); }} hitSlop={10} accessibilityLabel={`Undo: ${offer.label}`}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: c.onInk }}>Undo</Text>
      </Pressable>
    </View>
  );
}
