import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { t } from '../lib/i18n';
import { chipStyle, chipText } from './glass/form';
import { Text, TextInput } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// "In 해요체: 들어요": a verb's or adjective's 해요체 form, filled in from the dictionary. Tap to fix it; it can stay empty.
// options = the forms to choose from when several verbs are spelled the same (걷다 → 걸어요 / 걷어요).
export function HaeyoField({ value, onChange, options = [] }: { value: string; onChange: (v: string) => void; options?: string[] }) {
  const c = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, minHeight: 44 }}>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('In 해요체:', '해요체:')}</Text>
        <TextInput value={value} onChangeText={onChange} autoCorrect={false} autoCapitalize="none" returnKeyType="done"
          placeholder={t('none yet (optional)', '아직 없음 (선택)')} placeholderTextColor={c.muted}
          accessibilityLabel={t('해요체 form', '해요체 형태')}
          style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText, flex: 1, paddingVertical: 10 }} />
        <SymbolView name="pencil" size={13} tintColor={c.muted} />
      </View>
      {options.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('Which one?', '어느 쪽이에요?')}</Text>
          {options.map((o) => (
            <Pressable key={o} onPress={() => onChange(o)} accessibilityRole="button" accessibilityState={{ selected: o === value }}
              style={({ pressed }) => [chipStyle(c, o === value), { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}>
              <Text style={chipText(c, o === value)}>{o}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
