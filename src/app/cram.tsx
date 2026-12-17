import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { chipStyle, chipText } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { CRAM_BELOW, CRAM_DEFAULT_MIN, CRAM_MINUTES, cramBelow } from '../lib/cram';
import { examTitle } from '../lib/exam-status';
import { getExam } from '../lib/exams';
import { nav } from '../lib/nav';
import { isKo, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Cram sheet (Batch 6, docs/plans/progress-minutes-cram.md §4): "How long?" 10 / 20 / 30 min, then the
// cram session (/review?mode=cram). Opened from the exam page's Cram button and Home's Cram chip.
export default function CramSheet() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam: examId } = useLocalSearchParams<{ exam: string }>();
  const [exam] = useState(() => getExam(examId));
  const [below] = useState(() => (exam ? cramBelow(exam) : 0));
  const [min, setMin] = useState<number>(CRAM_DEFAULT_MIN);
  const name = exam ? (isKo() ? examTitle(exam) : examTitle(exam).toLowerCase()) : t('exam', '시험');

  return (
    <AuroraBackground variant="session" style={{ flex: 1 }}>
      <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 24, paddingBottom: Math.max(insets.bottom, 16), gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32 }}>
          <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityRole="button" style={{ width: 70 }}>
            <Text style={{ ...textStyle.body, color: c.textSecondary }}>{t('Cancel', '취소')}</Text>
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, textAlign: 'center', color: c.ink }}>
            {t('Cram', '벼락치기')}{exam ? ` · ${exam.name}` : ''}
          </Text>
          <View style={{ width: 70 }} />
        </View>
        {!exam ? (
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('This exam was deleted.', '삭제된 시험이에요.')}</Text>
        ) : (
          <>
            <Text style={{ ...textStyle.heading, color: c.ink }}>{t('How long?', '얼마나 할까요?')}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {CRAM_MINUTES.map((m) => (
                <Pressable key={m} onPress={() => setMin(m)} accessibilityRole="button" accessibilityState={{ selected: m === min }}
                  style={[chipStyle(c, m === min), { flex: 1, alignItems: 'center' }]}>
                  <Text style={chipText(c, m === min)}>{t(`${m} min`, `${m}분`)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {below > 0
                ? t(`${below} ${name} ${below === 1 ? 'word' : 'words'} below ${Math.round(CRAM_BELOW * 100)}% first. `, `${Math.round(CRAM_BELOW * 100)}% 미만인 ${name} 단어 ${below}개부터 해요. `)
                : t('Your shakiest words first. ', '가장 불안한 단어부터 해요. ')}
              {t('Missed words come back until you get them. Doesn’t use your daily limit.', '틀린 단어는 맞힐 때까지 다시 나와요. 하루 한도에는 포함되지 않아요.')}
            </Text>
            <View style={{ flex: 1 }} />
            <GlowButton label={t(`Start · ${min} min`, `시작 · ${min}분`)} icon="bolt.fill"
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'cram', exam: exam.id, min: String(min) } })} />
          </>
        )}
      </View>
    </AuroraBackground>
  );
}
