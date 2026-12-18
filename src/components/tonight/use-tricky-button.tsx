import { useState } from 'react';
import { AccessibilityInfo, Alert, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import { practiceText, USE_TRICKY_MIN } from '../../lib/use-tricky';
import { Glass } from '../glass/glass';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Use your tricky words (lib/use-tricky.ts): on the Tonight screen, under the Tricky row (inCard) or in its own
// section on a night without tricky cards. Copies the night's
// words and a prompt to paste into Claude. Only the clipboard: works offline, nothing is sent anywhere.
export function UseTrickyButton({ words, inCard = true }: { words: Word[]; inCard?: boolean }) {
  const c = useTheme();
  const [copied, setCopied] = useState(false);
  const n = words.length;
  const label = n === 1
    ? t(`Use this word · about ${USE_TRICKY_MIN} min`, `이 단어 써 보기 · 약 ${USE_TRICKY_MIN}분`)
    : t(`Use these ${n} words · about ${USE_TRICKY_MIN} min`, `이 단어 ${n}개 써 보기 · 약 ${USE_TRICKY_MIN}분`);
  const done = t('Copied. Paste it into Claude.', '복사했어요. Claude에 붙여 넣으세요.');

  async function copy() {
    try {
      await Clipboard.setStringAsync(practiceText(words));
      setCopied(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility(done);
    } catch {
      Alert.alert(t('Couldn’t copy', '복사하지 못했어요'), t('Try again.', '다시 해 보세요.'));
    }
  }

  return (
    <View style={{ gap: 6, ...(inCard ? { paddingHorizontal: 14, paddingBottom: 10 } : {}) }}>
      <Glass radius={22} blur={false} onPress={() => void copy()} accessibilityLabel={label}
        accessibilityHint={t('Copies the words and a prompt to paste into Claude', '단어와 Claude에 붙여 넣을 글을 복사해요')}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, paddingVertical: 8 }}>
        <SymbolView name="doc.on.doc" size={14} tintColor={c.ink} />
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, flexShrink: 1, textAlign: 'center', color: c.ink }}>{label}</Text>
      </Glass>
      {copied && <Text style={{ ...textStyle.note, textAlign: 'center', color: c.goodText }}>{done}</Text>}
    </View>
  );
}
