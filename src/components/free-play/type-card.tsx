import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { typedRight } from '../../lib/free-play';
import { t } from '../../lib/i18n';
import { capsule, glassCard, glassInput } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import type { PickFeedback } from './pick-card';
import { Text, TextInput } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Free play's Type card (docs/plans/free-play.md Part 2): the word plays, you write what you heard. Nothing written
// shows before the answer (listening first). Right = a green line and the screen moves on by itself; wrong = the
// word + meaning + Next.

export function TypeCard({ word, feedback, playing, onPlay, onAnswer, onNext }: {
  word: Word;
  feedback: PickFeedback | null;
  playing: boolean;
  onPlay: () => void;
  onAnswer: (right: boolean, answer: string) => void;
  onNext: () => void;
}) {
  const c = useTheme();
  const [typed, setTyped] = useState('');
  const answered = feedback !== null;
  const check = () => {
    if (!typed.trim() || answered) return;
    onAnswer(typedRight(typed, word), typed.trim());
  };
  return (
    <View style={{ gap: 16 }}>
      <Text style={{ ...textStyle.label, color: c.muted, textAlign: 'center' }}>{t('LISTEN · WRITE WHAT YOU HEAR', '듣고 쓰기')}</Text>
      <View style={{ alignItems: 'center', paddingVertical: 4 }}>
        <PlayButton size={96} playing={playing} onPress={onPlay} accessibilityLabel={t('Play again', '다시 듣기')} />
      </View>
      {/* Not controlled (no value): setting value again while the Korean keyboard is still building a syllable
          splits it into letters (ㅂ ㅏ ㅇ instead of 방) */}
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
      {answered && (
        <View style={{ ...glassCard(c), borderColor: feedback.right ? c.goodEdge : c.missEdge, backgroundColor: feedback.right ? c.goodBg : c.missBg, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name={feedback.right ? 'checkmark.circle.fill' : 'xmark.circle.fill'} size={22} tintColor={feedback.right ? c.goodText : c.missText} />
            <Text style={{ ...textStyle.heading, color: c.ink, flex: 1 }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
            <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={t('Play the word', '단어 듣기')} hitSlop={10}>
              <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
            </Pressable>
          </View>
          <Text style={{ ...textStyle.small, color: c.ink }}>{word.meaning}</Text>
          {!feedback.right && !!feedback.answer && (
            <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`You wrote: ${feedback.answer}`, `쓴 답: ${feedback.answer}`)}</Text>
          )}
        </View>
      )}
      {answered && !feedback.right && <GlowButton label={t('Next', '다음')} icon="arrow.right" onPress={onNext} />}
    </View>
  );
}
