import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { AuroraBackground } from '@/components/glass/aurora-background';
import { Glass } from '@/components/glass/glass';
import { GlowButton } from '@/components/glass/glow-button';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/constants/colors';
import { font, textStyle } from '@/constants/typography';
import { t } from '@/lib/i18n';
import type { NothingDue } from '@/lib/nothing-due';

// A session that opened with 0 cards: no "All done!", you haven't studied anything yet. One main button (the
// most useful thing left here), then quiet links. What it offers: lib/nothing-due.ts.
export function NothingDueScreen({ info, name, practiceCount, onClose, onReview, onNew, onEasy, onPractice }: {
  info: NothingDue;
  name: string; // the folder or unit
  practiceCount: number; // 0 = no practice link
  onClose: () => void;
  onReview: () => void;
  onNew: () => void;
  onEasy: () => void;
  onPractice: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { kind, reviews, easy, easyOnly } = info;
  const n = info.newIds.length;
  const words = (x: number) => (x === 1 ? 'word' : 'words');
  const reviewEasy = easyOnly
    ? t(`Review ${easy} easy ${words(easy)}`, `쉬운 단어 ${easy}개 복습하기`)
    : t(`Review ${easy} optional ${words(easy)}`, `선택 단어 ${easy}개 복습하기`);

  const title = kind === 'review' ? t(`${reviews} ${words(reviews)} to review`, `복습할 단어 ${reviews}개`)
    : kind === 'new' ? t(`${n} new ${words(n)} to learn`, `배울 새 단어 ${n}개`)
    : kind === 'easy' ? (easyOnly
      ? t(`${easy} easy ${words(easy)}, if you want`, `쉬운 단어 ${easy}개, 원하면 해요`)
      : t(`${easy} optional ${words(easy)}, if you want`, `선택 단어 ${easy}개, 원하면 해요`))
    : t('You’re caught up here', '여기는 밀린 게 없어요');
  const lines = kind === 'new'
    ? [`${info.limitLine ?? t('Nothing to review here today', '오늘 여기서 복습할 건 없어요')} · ${t(`about ${info.newMin} min`, `약 ${info.newMin}분`)}`]
    : kind === 'easy' ? [t(`About ${info.easyMin} min`, `약 ${info.easyMin}분`)]
    : info.lines;

  const link = (label: string, onPress: () => void, hint?: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, textAlign: 'center' }}>{label}</Text>
      {hint && <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{hint}</Text>}
    </Pressable>
  );

  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
          <Glass radius={20} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close', '닫기')} hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
          <Glass radius={16} style={{ flexShrink: 1, paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{name}</Text>
          </Glass>
          <View style={{ width: 40 }} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 16 }}>
          {kind === 'none' && <SymbolView name="checkmark.circle.fill" size={56} tintColor={c.good} />}
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.title, color: c.ink, textAlign: 'center' }}>{title}</Text>
          {lines.map((line) => <Text key={line} style={{ ...textStyle.body, color: c.textSecondary, textAlign: 'center' }}>{line}</Text>)}
        </ScrollView>
        <View style={{ gap: 6 }}>
          <GlowButton
            label={kind === 'review' ? t(`Review ${reviews} ${words(reviews)}`, `단어 ${reviews}개 복습하기`)
              : kind === 'new' ? t(`Learn ${n} new ${words(n)}`, `새 단어 ${n}개 배우기`)
              : kind === 'easy' ? reviewEasy : t('Done', '완료')}
            onPress={kind === 'review' ? onReview : kind === 'new' ? onNew : kind === 'easy' ? onEasy : onClose} />
          {kind === 'new' && easy > 0 && link(easyOnly
            ? t(`Or review ${easy} easy ${words(easy)}`, `또는 쉬운 단어 ${easy}개 복습하기`)
            : t(`Or review ${easy} optional ${words(easy)}`, `또는 선택 단어 ${easy}개 복습하기`), onEasy)}
          {practiceCount > 0 && link(
            practiceCount === 1 ? t('Practice this word', '이 단어 연습하기') : t(`Practice all ${practiceCount}`, `${practiceCount}개 모두 연습하기`),
            onPractice, t('Practice doesn’t change your reviews', '연습은 복습 일정을 바꾸지 않아요'))}
        </View>
      </View>
    </AuroraBackground>
  );
}
