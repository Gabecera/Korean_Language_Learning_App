import { SymbolView } from 'expo-symbols';

import type { Theme } from '../../constants/colors';
import { Glass } from './glass';
import { t } from '../../lib/i18n';
import { font, textStyle } from '@/constants/typography';

// Shared glass pieces for form and list screens (glass Part 4c: course settings, exam, exam start,
// tricky words, quiz misses, events). Cards and rows use the glass fill without blur (cheap, safe to
// put several on one screen); the one blurred piece is a screen's floating bottom bar.

// A settings card / list row
export const glassCard = (c: Theme) => ({
  backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge,
  borderRadius: 22, borderCurve: 'continuous' as const, padding: 16, gap: 10,
});

// A choice chip: selected = brighter glass with a green edge
export const chipStyle = (c: Theme, on: boolean) => ({
  borderWidth: 1, borderColor: on ? c.goodEdge : c.glassEdge,
  backgroundColor: on ? c.glassChip : 'transparent', borderRadius: 999,
});
export const chipText = (c: Theme, on: boolean) => ({
  ...textStyle.small,
  fontFamily: font.semibold,
  color: on ? c.ink : c.textSecondary,
});

// A text field
export const glassInput = (c: Theme) => ({
  ...textStyle.body,
  borderWidth: 1,
  borderColor: c.glassEdge,
  backgroundColor: c.glassFill,
  borderRadius: 18,
  borderCurve: 'continuous' as const,
  paddingHorizontal: 16,
  paddingVertical: 13,
  color: c.ink,
});

// A quiet secondary button (glass capsule)
export const capsule = (c: Theme) => ({ pressed }: { pressed: boolean }) => ({
  alignItems: 'center' as const, justifyContent: 'center' as const, minHeight: 50, paddingHorizontal: 18, borderRadius: 25,
  borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1,
});

// The round glass ✕ at the top right of a modal
export function CloseButton({ c, onPress, label = t('Close', '닫기') }: { c: Theme; onPress: () => void; label?: string }) {
  return (
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name="xmark" size={15} weight="semibold" tintColor={c.ink} />
    </Glass>
  );
}
