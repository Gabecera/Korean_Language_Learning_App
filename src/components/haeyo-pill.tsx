import { Pressable, StyleSheet } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../constants/colors';
import { exactSpans } from '../lib/korean-match';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// A verb's or adjective's 해요체 form under the card's main word (듣다 → 들어요): tap = hear it
export function HaeyoPill({ form, onPress }: { form: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={t(`${form}, 해요체 form, play`, `${form}, 해요체, 듣기`)}
      style={({ pressed }) => [styles.pill, { backgroundColor: c.goodBg, borderColor: c.goodEdge, opacity: pressed ? 0.6 : 1 }]}>
      <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.body, fontFamily: font.semibold, color: c.haeyoText, flexShrink: 1 }}>{form}</Text>
      <SymbolView name="speaker.wave.2.fill" size={14} tintColor={c.haeyoText} />
    </Pressable>
  );
}

// The example sentence, with that exact form in the pill's green
export function SentenceWithForm({ sentence, form }: { sentence: string; form?: string }) {
  const c = useTheme();
  const spans = form ? exactSpans(sentence, form) : [];
  return (
    <Text style={{ ...textStyle.sentence, color: c.ink }}>
      {spans.length === 0 ? sentence : (
        <>
          {spans.map(([a, b], i) => [
            sentence.slice(i ? spans[i - 1][1] : 0, a),
            <Text key={a} style={{ fontFamily: font.semibold, color: c.haeyoText }}>{sentence.slice(a, b)}</Text>,
          ])}
          {sentence.slice(spans[spans.length - 1][1])}
        </>
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, maxWidth: '100%', borderWidth: 1, borderRadius: 18, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 4 },
});
