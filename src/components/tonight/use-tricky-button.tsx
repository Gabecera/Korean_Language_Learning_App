import { AccessibilityInfo, Alert, Pressable, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import { finishUse, markCopied, practiceText, USE_TRICKY_MIN, type UseStep } from '../../lib/use-tricky';
import { Glass } from '../glass/glass';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Use your tricky words (lib/use-tricky.ts): on the Tonight screen, under the Tricky row (inCard) or in its own
// section on a night without tricky cards. One button: first it copies the night's words and a prompt to paste
// into Claude (only the clipboard: works offline, nothing is sent anywhere), then it's Done (counts 5 minutes of
// Tricky time), then a ✓ line. onChange = the step changed, so the screen reads tonight again.
export function UseTrickyButton({ use, onChange, inCard = true }: { use: { words: Word[]; step: UseStep }; onChange: () => void; inCard?: boolean }) {
  const c = useTheme();
  const { words, step } = use;
  const n = words.length;
  const copiedLine = t('Copied. Paste it into Claude.', '복사했어요. Claude에 붙여 넣으세요.');
  const box = { gap: 6, ...(inCard ? { paddingHorizontal: 14, paddingBottom: 10 } : {}) };

  async function copy() {
    try {
      await Clipboard.setStringAsync(practiceText(words));
      markCopied();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(copiedLine);
      onChange();
    } catch {
      Alert.alert(t('Couldn’t copy', '복사하지 못했어요'), t('Try again.', '다시 해 보세요.'));
    }
  }

  function done() {
    if (!finishUse()) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onChange();
  }

  if (step === 'done') {
    return (
      <View style={box}>
        <Text style={{ ...textStyle.note, textAlign: 'center', color: c.goodText }}>
          {t(`Tricky words used ✓ · ${USE_TRICKY_MIN} min`, `어려운 단어 써 보기 완료 ✓ · ${USE_TRICKY_MIN}분`)}
        </Text>
      </View>
    );
  }

  const label = step === 'copied' ? t('Done', '완료')
    : n === 1 ? t(`Use this word · about ${USE_TRICKY_MIN} min`, `이 단어 써 보기 · 약 ${USE_TRICKY_MIN}분`)
    : t(`Use these ${n} words · about ${USE_TRICKY_MIN} min`, `이 단어 ${n}개 써 보기 · 약 ${USE_TRICKY_MIN}분`);
  return (
    <View style={box}>
      {/* Tapping the line copies again, in case something else was copied since */}
      {step === 'copied' && (
        <Pressable onPress={() => void copy()} disabled={!n} hitSlop={8} accessibilityRole="button" accessibilityHint={t('Copies the words again', '단어를 다시 복사해요')}>
          <Text style={{ ...textStyle.note, textAlign: 'center', color: c.goodText }}>{copiedLine}</Text>
        </Pressable>
      )}
      <Glass radius={22} blur={false} onPress={step === 'copied' ? done : () => void copy()} accessibilityLabel={label}
        accessibilityHint={step === 'copied' ? t(`Counts ${USE_TRICKY_MIN} minutes of Tricky time`, `어려운 단어 시간에 ${USE_TRICKY_MIN}분을 더해요`) : t('Copies the words and a prompt to paste into Claude', '단어와 Claude에 붙여 넣을 글을 복사해요')}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, paddingVertical: 8 }}>
        <SymbolView name={step === 'copied' ? 'checkmark' : 'doc.on.doc'} size={14} tintColor={c.ink} />
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, flexShrink: 1, textAlign: 'center', color: c.ink }}>{label}</Text>
      </Glass>
    </View>
  );
}
