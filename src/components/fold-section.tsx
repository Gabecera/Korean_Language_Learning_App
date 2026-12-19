import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { t as tr } from '../lib/i18n';
import { glassCard } from './glass/form';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// A glass card that opens and closes when you tap its title. tag = something inside needs a look
export function Section({ title, open, onToggle, tag, children }: { title: string; open: boolean; onToggle: () => void; tag?: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[glassCard(c), { gap: 8, paddingHorizontal: 14, paddingVertical: 2 }]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={tag ? `${title}, ${tag}` : title}
        accessibilityHint={open ? tr('Open. Tap to close', '열림. 눌러서 닫기') : tr('Closed. Tap to open', '닫힘. 눌러서 열기')}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flex: 1, gap: 1, paddingVertical: 6 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{title}</Text>
          {tag && <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.amberText }}>{tag}</Text>}
        </View>
        <SymbolView name={open ? 'chevron.up' : 'chevron.down'} size={12} tintColor={c.muted} />
      </Pressable>
      {open && <View style={{ gap: 8, paddingBottom: 12 }}>{children}</View>}
    </View>
  );
}
