import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import { glassCard } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Free play's Real speech and Easy wins (docs/plans/free-play.md Part 1): listen (the sentence, or the word), pick
// the meaning from 4. Right = a green line and the screen moves on by itself; wrong = the right answer + Next.
// Nothing written shows before the answer (listening first).

export type PickFeedback = { right: boolean; answer: string };

export function PickCard({ word, choices, sentence, feedback, playing, onPlay, onAnswer, onNext }: {
  word: Word;
  choices: string[];
  sentence: boolean; // Real speech: the word is heard inside its example sentence
  feedback: PickFeedback | null;
  playing: boolean;
  onPlay: () => void;
  onAnswer: (right: boolean, answer: string) => void;
  onNext: () => void;
}) {
  const c = useTheme();
  const answered = feedback !== null;
  const pickedWrong = answered && !feedback.right ? feedback.answer : null;
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ ...textStyle.label, color: c.muted, textAlign: 'center' }}>
        {sentence ? t('LISTEN TO THE SENTENCE · WHAT DOES THE WORD MEAN?', '문장 듣기 · 이 단어의 뜻은?') : t('LISTEN · PICK THE MEANING', '듣고 뜻 고르기')}
      </Text>
      <View style={{ alignItems: 'center', paddingVertical: 4 }}>
        <PlayButton size={96} playing={playing} onPress={onPlay} accessibilityLabel={t('Play again', '다시 듣기')} />
      </View>
      <View style={{ gap: 10 }}>
        {choices.map((m) => {
          const isRight = m === word.meaning;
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
      {answered && (
        <View style={{ ...glassCard(c), borderColor: feedback.right ? c.goodEdge : c.missEdge, backgroundColor: feedback.right ? c.goodBg : c.missBg, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name={feedback.right ? 'checkmark.circle.fill' : 'xmark.circle.fill'} size={22} tintColor={feedback.right ? c.goodText : c.missText} />
            <Text style={{ ...textStyle.heading, color: c.ink, flex: 1 }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
            <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={sentence ? t('Play the sentence', '문장 듣기') : t('Play the word', '단어 듣기')} hitSlop={10}>
              <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
            </Pressable>
          </View>
          <Text style={{ ...textStyle.small, color: c.ink }}>{word.meaning}</Text>
          {sentence && <Text style={{ ...textStyle.sentenceSmall, color: c.textSecondary }}>{word.sentenceKo}</Text>}
        </View>
      )}
      {answered && !feedback.right && <GlowButton label={t('Next', '다음')} icon="arrow.right" onPress={onNext} />}
    </View>
  );
}
