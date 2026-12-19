import { View } from 'react-native';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../constants/colors';
import { AuroraBackground } from '../glass/aurora-background';
import { GlowButton } from '../glass/glow-button';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// The end of "Fix your weak words" (the exam page, /review?mode=goal&exam=): how many were right on the first try
// and how many weak words the exam still has. No points, no promises.
export function WeakWordsDone({ right, rated, left, onDone }: { right: number; rated: number; left: number; onDone: () => void }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...textStyle.title, color: c.ink, textAlign: 'center' }}>
            {rated ? t(`${right} of ${rated} right`, `${rated}개 중 ${right}개 맞힘`) : t('No words answered', '답한 단어가 없어요')}
          </Text>
          <Text style={{ ...textStyle.body, color: c.ink, textAlign: 'center' }}>
            {left ? t(`${left} weak ${left === 1 ? 'word' : 'words'} left`, `약한 단어 ${left}개 남음`) : t('No weak words left ✓', '약한 단어가 없어요 ✓')}
          </Text>
          {left > 0 && (
            <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
              {t('A word leaves the list after you get it right on a few different days.', '서로 다른 날에 몇 번 맞히면 목록에서 빠져요.')}
            </Text>
          )}
        </View>
        <GlowButton label={t('Done', '완료')} onPress={onDone} />
      </View>
    </AuroraBackground>
  );
}
