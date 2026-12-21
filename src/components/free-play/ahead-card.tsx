import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import type { Choice } from '../../lib/scheduler';
import { glassCard } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { SrsButton } from '../SrsButton';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Free play's Study ahead (docs/plans/free-play.md Part 1): a homework card of a set for a later day. Listening first:
// the word plays, Show turns it over (word, meaning, example), then Repeat / Hard / Okay / Easy as in homework.

export function AheadCard({ word, shown, playing, onPlayWord, onPlaySentence, onShow, onRate }: {
  word: Word;
  shown: boolean;
  playing: boolean;
  onPlayWord: () => void;
  onPlaySentence: () => void;
  onShow: () => void;
  onRate: (choice: Choice) => void;
}) {
  const c = useTheme();
  if (!shown) {
    return (
      <View style={{ gap: 20, alignItems: 'stretch' }}>
        <Text style={{ ...textStyle.label, color: c.muted, textAlign: 'center' }}>{t('LISTEN FIRST', '먼저 듣기')}</Text>
        <View style={{ alignItems: 'center', paddingVertical: 8 }}>
          <PlayButton size={104} playing={playing} onPress={onPlayWord} accessibilityLabel={t('Play again', '다시 듣기')} />
        </View>
        <GlowButton label={t('Show', '보기')} icon="eye" onPress={onShow} />
      </View>
    );
  }
  const buttons: { choice: Choice; label: string; amber?: boolean }[] = [
    { choice: 'repeat', label: t('Repeat', '다시'), amber: true },
    { choice: 'hard', label: t('Hard', '어려움'), amber: true },
    { choice: 'okay', label: t('Okay', '좋음') },
    { choice: 'easy', label: t('Easy', '쉬움') },
  ];
  return (
    <View style={{ gap: 16 }}>
      <View style={{ ...glassCard(c), alignItems: 'center', gap: 8, paddingVertical: 22 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ ...textStyle.word, color: c.ink, textAlign: 'center', flexShrink: 1 }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
          <Pressable onPress={onPlayWord} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Play the word', '단어 듣기')}>
            <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
          </Pressable>
        </View>
        <Text style={{ ...textStyle.body, color: c.ink, textAlign: 'center' }}>{word.meaning}</Text>
      </View>
      {!!word.sentenceKo.trim() && (
        <Pressable onPress={onPlaySentence} accessibilityRole="button" accessibilityHint={t('Plays the sentence', '문장을 들려줘요')}
          style={({ pressed }) => ({ ...glassCard(c), flexDirection: 'row', gap: 10, alignItems: 'flex-start', opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ ...textStyle.sentenceSmall, color: c.ink }}>{word.sentenceKo}</Text>
            {!!word.sentenceEn.trim() && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{word.sentenceEn}</Text>}
          </View>
          <SymbolView name="play.fill" size={15} tintColor={c.textSecondary} />
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {buttons.map((b) => <SrsButton key={b.choice} label={b.label} interval="" amber={b.amber} theme={c} onPress={() => onRate(b.choice)} />)}
      </View>
    </View>
  );
}
