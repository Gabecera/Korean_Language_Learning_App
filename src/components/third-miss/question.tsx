import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { loadPron } from '../../lib/hanja';
import { t } from '../../lib/i18n';
import type { Reason } from '../../lib/tricky';
import { reasonOrder } from '../../lib/third-miss';
import { prepareHook } from '../../lib/word-hook';
import { Glass } from '../glass/glass';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// "What's going on with this word?" (study schedule Batch 7): shown once right after the card of a word missed on
// 3 different study days. Big buttons; the answer given last time is at the bottom.
// The mock test's results (docs/plans/mock-test.md Part 2) ask it too: `heading` replaces "Missed on 3 different
// days", `first` moves a likely answer to the top (a mix-up), `hints` replaces a button's second line
export function ThirdMissQuestion({ word, onPick, heading, first, hints }: {
  word: Word;
  onPick: (r: Reason) => void;
  heading?: string;
  first?: Reason;
  hints?: Partial<Record<Reason, string>>;
}) {
  const c = useTheme();
  const base = reasonOrder(word.id);
  const order = first ? [...base.filter((r) => r.key === first), ...base.filter((r) => r.key !== first)] : base;
  // Gets the "Make it stick" hint and the "Hear it" pronunciation ready while you choose (asked once per word)
  useEffect(() => { void prepareHook(word); void loadPron(word); }, [word]);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 14, flexGrow: 1, justifyContent: 'center' }}>
      <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }} maxFontSizeMultiplier={1.3}>
        {heading ?? t('Missed on 3 different days', '3일 동안 틀린 단어예요')}
      </Text>
      <Text style={[typography.title, { color: c.ink, textAlign: 'center' }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">
        {word.word}
      </Text>
      <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center', marginBottom: 6 }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">
        {t("What's going on with this word?", '이 단어, 뭐가 어려워요?')}
      </Text>
      {order.map((r) => (
        <Glass key={r.key} radius={22} blur={false} onPress={() => onPick(r.key)} accessibilityRole="button" accessibilityLabel={r.label} accessibilityHint={hints?.[r.key] ?? r.activity}>
          <View style={{ paddingVertical: 16, paddingHorizontal: 18, minHeight: 64, justifyContent: 'center', gap: 3 }}>
            <Text style={{ ...textStyle.button, color: c.ink }} lineBreakStrategyIOS="hangul-word">{r.label}</Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>{hints?.[r.key] ?? r.activity}</Text>
          </View>
        </Glass>
      ))}
    </ScrollView>
  );
}
