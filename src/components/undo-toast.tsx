import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../constants/colors';
import { Glass } from './glass/glass';
import { runUndo, useUndo } from '../lib/undo';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The bar at the bottom with "Deleted 사과 · Undo" (lib/undo.ts). Put it last in a screen.
// onUndo: refresh the screen after undoing. at: 'top' where the bottom has buttons (review).
// 'inline': takes its own space where you put it, so it covers nothing (New words' finish screen).
// aboveTabBar: on a tab screen. The tab bar (components/tab-bar.tsx) is in the layout, below the screen,
// so the screen's bottom edge is already above it and there's no home-indicator inset to clear.
export function UndoToast({ onUndo, hidden = false, at = 'bottom', aboveTabBar = false }: { onUndo?: () => void; hidden?: boolean; at?: 'top' | 'bottom' | 'inline'; aboveTabBar?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const offer = useUndo();
  if (!offer || hidden) return null;
  return (
    // A floating glass pill (glass Part 6a; was a dark ink bar): the label, and Undo in green
    <View style={at === 'inline' ? { marginHorizontal: 16, marginTop: 8 }
      : { position: 'absolute', left: 16, right: 16, ...(at === 'top' ? { top: insets.top + 56 } : { bottom: aboveTabBar ? 12 : insets.bottom + 12 }) }}>
      <Glass radius={24} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14 }}>
        <Text style={{ ...textStyle.small, flex: 1, color: c.ink }} numberOfLines={2}>{offer.label}</Text>
        <Pressable onPress={() => { runUndo(); onUndo?.(); }} hitSlop={10} accessibilityRole="button" accessibilityLabel={t(`Undo: ${offer.label}`, `실행 취소: ${offer.label}`)}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{t('Undo', '실행 취소')}</Text>
        </Pressable>
      </Glass>
    </View>
  );
}
