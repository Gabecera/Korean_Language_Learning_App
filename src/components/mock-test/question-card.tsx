import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import { capsule, glassCard, glassInput } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { t } from '../../lib/i18n';
import { writeIsRight, type Question } from '../../lib/mock-test';
import { Text, TextInput } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// One mock-test question (docs/plans/mock-test.md Part 1), one choice per screen.
// Listening: the word plays (the parent picks the voice and plays it on show), pick its meaning from 4.
// Writing: the English meaning, type the Korean. After the answer: right = a green line (the parent moves on by
// itself), wrong = the right answer + Next.

export type Feedback = { right: boolean; answer: string };

export function QuestionCard({ q, feedback, playing, onPlay, onAnswer, onNext, last }: {
  q: Question;
  feedback: Feedback | null;
  playing: boolean;
  onPlay: () => void;
  onAnswer: (right: boolean, answer: string) => void;
  onNext: () => void;
  last: boolean;
}) {
  const c = useTheme();
  const [typed, setTyped] = useState('');
  const answered = feedback !== null;
  const note = { ...textStyle.note, color: c.textSecondary } as const;

  const reveal = answered && (
    <View style={{ ...glassCard(c), borderColor: feedback.right ? c.goodEdge : c.missEdge, backgroundColor: feedback.right ? c.goodBg : c.missBg, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <SymbolView name={feedback.right ? 'checkmark.circle.fill' : 'xmark.circle.fill'} size={22} tintColor={feedback.right ? c.goodText : c.missText} />
        <Text style={{ ...textStyle.heading, color: c.ink, flex: 1 }} maxFontSizeMultiplier={1.3}>{q.word.word}</Text>
        <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={t('Play the word', '단어 듣기')} hitSlop={10}>
          <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
        </Pressable>
      </View>
      <Text style={{ ...textStyle.small, color: c.ink }}>{q.word.meaning}</Text>
      {!feedback.right && q.kind === 'write' && (
        <Text style={note}>{feedback.answer ? t(`You wrote: ${feedback.answer}`, `쓴 답: ${feedback.answer}`) : t('You didn’t know this one.', '모르는 단어였어요.')}</Text>
      )}
    </View>
  );

  const next = answered && !feedback.right && (
    <GlowButton label={last ? t('See results', '결과 보기') : t('Next', '다음')} icon={last ? 'flag.checkered' : 'arrow.right'} onPress={onNext} />
  );

  if (q.kind === 'listen') {
    const pickedWrong = answered && !feedback.right ? feedback.answer : null;
    return (
      <View style={{ gap: 16 }}>
        <Text style={{ ...textStyle.label, color: c.muted, textAlign: 'center' }}>{t('LISTEN · PICK THE MEANING', '듣고 뜻 고르기')}</Text>
        <View style={{ alignItems: 'center', paddingVertical: 4 }}>
          <PlayButton size={96} playing={playing} onPress={onPlay} accessibilityLabel={t('Play again', '다시 듣기')} />
        </View>
        <View style={{ gap: 10 }}>
          {q.choices.map((m) => {
            const isRight = m === q.word.meaning;
            const green = answered && isRight;
            const pink = pickedWrong === m;
            return (
              <Pressable key={m} disabled={answered} onPress={() => onAnswer(isRight, m)} accessibilityRole="button"
                accessibilityState={{ disabled: answered, selected: green || pink }}
                style={({ pressed }) => ({
                  minHeight: 56, borderRadius: 20, borderCurve: 'continuous', paddingHorizontal: 18, paddingVertical: 12, justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: green ? c.goodEdge : pink ? c.missEdge : c.glassEdge,
                  backgroundColor: green ? c.goodBg : pink ? c.missBg : c.glassChip,
                  opacity: pressed ? 0.6 : answered && !green && !pink ? 0.55 : 1,
                })}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: green ? c.goodText : pink ? c.missText : c.ink }} numberOfLines={3}>{m}</Text>
              </Pressable>
            );
          })}
        </View>
        {reveal}
        {next}
      </View>
    );
  }

  // Writing
  const check = () => {
    if (!typed.trim() || answered) return;
    onAnswer(writeIsRight(typed, q.word), typed.trim());
  };
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ ...textStyle.label, color: c.muted, textAlign: 'center' }}>{t('WRITE IT IN KOREAN', '한국어로 쓰기')}</Text>
      <View style={{ ...glassCard(c), alignItems: 'center', paddingVertical: 24 }}>
        <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }} maxFontSizeMultiplier={1.3}>{q.word.meaning}</Text>
      </View>
      {/* Not controlled (no value): the clock redraws this screen twice a second, and setting value again while the
          Korean keyboard is still building a syllable splits it into letters (ㅂ ㅏ ㅇ instead of 방) */}
      <TextInput onChangeText={setTyped} editable={!answered} autoFocus autoCorrect={false} autoCapitalize="none"
        spellCheck={false} returnKeyType="done" onSubmitEditing={check} placeholder={t('Type the Korean word', '한국어 단어를 입력하세요')}
        placeholderTextColor={c.muted} style={glassInput(c)} accessibilityLabel={t('Your answer', '내 답')} />
      {!answered && (
        <View style={{ gap: 10 }}>
          <GlowButton label={t('Check', '확인')} icon="checkmark" disabled={!typed.trim()} onPress={check} />
          <Pressable style={capsule(c)} onPress={() => onAnswer(false, '')} accessibilityRole="button">
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('I don’t know', '모르겠어요')}</Text>
          </Pressable>
        </View>
      )}
      {reveal}
      {next}
    </View>
  );
}
