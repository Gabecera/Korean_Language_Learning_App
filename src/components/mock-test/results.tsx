import { Pressable, ScrollView, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { glassCard } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { pct } from '../../lib/exam-projection';
import { letterOf } from '../../lib/grades';
import { t } from '../../lib/i18n';
import type { Question } from '../../lib/mock-test';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The mock test's results (Part 1): "24 of 30", the expected grade before → after, the missed words.
// The reasons for each miss come in Part 2.

export type Answered = { q: Question; right: boolean; answer: string; ms: number };

const grade = (x: number) => `${letterOf(x)} · ${pct(x)}`;

export function MockResults({ examName, answered, notReached, timeUp, before, after, onPlay, onDone }: {
  examName: string;          // "Midterm"
  answered: Answered[];
  notReached: number;        // questions not asked (time ran out, or you ended it)
  timeUp: boolean;
  before: number | null;     // expected score (0–1) when it started; null = no date
  after: number | null;
  onPlay: (a: Answered) => void;
  onDone: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const right = answered.filter((a) => a.right).length;
  const missed = answered.filter((a) => !a.right);
  const label = { ...typography.label, color: c.muted } as const;
  const note = { ...textStyle.note, color: c.textSecondary } as const;

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 32, gap: 14 }}>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ ...typography.title, color: c.ink }}>{t('Mock test done', '모의시험 끝')}</Text>

      <View style={{ ...glassCard(c), alignItems: 'center', gap: 2 }}>
        <Text style={{ ...textStyle.number, color: c.ink }} maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit>
          {t(`${right} of ${answered.length}`, `${answered.length}개 중 ${right}개`)}
        </Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('right', '정답')}</Text>
        {notReached > 0 && (
          <Text style={[note, { textAlign: 'center', marginTop: 6 }]}>
            {timeUp
              ? t(`Time ran out · ${notReached} question${notReached === 1 ? '' : 's'} not reached`, `시간 종료 · ${notReached}문제는 못 풀었어요`)
              : t(`Ended early · ${notReached} question${notReached === 1 ? '' : 's'} not asked`, `일찍 끝냄 · ${notReached}문제는 안 풀었어요`)}
          </Text>
        )}
      </View>

      {before !== null && after !== null && (
        <View style={{ ...glassCard(c), gap: 4 }}>
          <Text style={label}>{t(`EXPECTED ${examName.toUpperCase()} GRADE`, `${examName} 예상 성적`)}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink }} maxFontSizeMultiplier={1.3}>
            {grade(before)}  →  {grade(after)}
          </Text>
          <Text style={note}>{t('Your answers counted as reviews, so the forecast moved with them.', '답이 복습으로 기록돼서 예상 성적도 함께 바뀌었어요.')}</Text>
        </View>
      )}

      {missed.length > 0 && (
        <>
          <Text style={label}>{t(`MISSED · ${missed.length}`, `틀린 단어 · ${missed.length}`)}</Text>
          <View style={{ ...glassCard(c), gap: 0, paddingVertical: 6 }}>
            {missed.map((a, i) => (
              <View key={a.q.word.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.hairline }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{a.q.word.word}</Text>
                  <Text style={{ ...textStyle.small, color: c.ink }} numberOfLines={2}>{a.q.word.meaning}</Text>
                  <Text style={note} numberOfLines={2}>
                    {!a.answer
                      ? t('You didn’t know it', '몰랐어요')
                      : a.q.kind === 'write'
                        ? t(`You wrote: ${a.answer}`, `쓴 답: ${a.answer}`)
                        : t(`You picked: ${a.answer}`, `고른 답: ${a.answer}`)}
                  </Text>
                </View>
                <Pressable onPress={() => onPlay(a)} accessibilityRole="button" accessibilityLabel={t(`Play ${a.q.word.word}`, `${a.q.word.word} 듣기`)} hitSlop={10}>
                  <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
                </Pressable>
              </View>
            ))}
          </View>
        </>
      )}
      {answered.length > 0 && missed.length === 0 && (
        <Text style={[note, { textAlign: 'center' }]}>{t('No misses. Nice work!', '하나도 안 틀렸어요. 잘했어요!')}</Text>
      )}

      <GlowButton label={t('Done', '완료')} onPress={onDone} />
    </ScrollView>
  );
}
