import { ScrollView, Text, View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import type { Reason } from '../../lib/tricky';
import { reasonOrder } from '../../lib/third-miss';
import { Glass } from '../glass/glass';

// "What's going on with this word?" (study schedule Batch 7): shown once right after the card of a word missed on
// 3 different study days. Big buttons; the answer given last time is at the bottom.
export function ThirdMissQuestion({ word, onPick }: { word: Word; onPick: (r: Reason) => void }) {
  const c = useTheme();
  const order = reasonOrder(word.id);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 14, flexGrow: 1, justifyContent: 'center' }}>
      <Text style={{ color: c.textSecondary, fontSize: 15, textAlign: 'center' }} maxFontSizeMultiplier={1.3}>
        {t('Missed on 3 different days', '3일 동안 틀린 단어예요')}
      </Text>
      <Text style={[typography.title, { color: c.ink, textAlign: 'center' }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">
        {word.word}
      </Text>
      <Text style={{ color: c.ink, fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 6 }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">
        {t("What's going on with this word?", '이 단어, 뭐가 어려워요?')}
      </Text>
      {order.map((r) => (
        <Glass key={r.key} radius={22} blur={false} onPress={() => onPick(r.key)} accessibilityRole="button" accessibilityLabel={r.label} accessibilityHint={r.activity}>
          <View style={{ paddingVertical: 16, paddingHorizontal: 18, minHeight: 64, justifyContent: 'center', gap: 3 }}>
            <Text style={{ color: c.ink, fontSize: 17, fontWeight: '700' }} lineBreakStrategyIOS="hangul-word">{r.label}</Text>
            <Text style={{ color: c.textSecondary, fontSize: 14 }}>{r.activity}</Text>
          </View>
        </Glass>
      ))}
    </ScrollView>
  );
}
