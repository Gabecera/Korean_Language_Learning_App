import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { t } from '../../lib/i18n';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, Capsule, Card, Highlighted } from './parts';
import { useWordAudio, voicesFor } from './use-word-audio';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "I can't catch it when I hear it" (study schedule Batch 7): 3 rounds, each a different voice saying the
// card's sentence (round 1 slower). Listen for the word, then see the sentence with it in green.
const ROUNDS = 3;

export function HearRounds({ word, onDone }: { word: Word; onDone: (result: { caught: number } | null) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  const [voices] = useState(() => voicesFor(word));
  const [round, setRound] = useState(0);
  const [shown, setShown] = useState(false);
  const [caught, setCaught] = useState(0);
  const voice = voices.length ? voices[round % voices.length] : null;
  const slow = round === 0;

  useEffect(() => {
    audio.play(word, 'sentence', voice, slow);
    // a new round plays by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  function next(gotIt: boolean) {
    const n = caught + (gotIt ? 1 : 0);
    setCaught(n);
    audio.stop();
    if (round + 1 >= ROUNDS) onDone({ caught: n });
    else {
      setShown(false);
      setRound(round + 1);
    }
  }

  return (
    <View style={{ gap: 18 }}>
      <ActivityHeader title={t('Hear it', '듣기')} step={t(`${round + 1} of ${ROUNDS}`, `${round + 1}/${ROUNDS}`)} onSkip={() => { audio.stop(); onDone(null); }} />
      <Text style={[typography.title, { color: c.ink, textAlign: 'center' }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
      <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }} lineBreakStrategyIOS="hangul-word">
        {slow ? t('Listen for it in the sentence. This one is slower.', '문장에서 이 단어를 들어 보세요. 이번에는 천천히 나와요.') : t('Listen for it in the sentence.', '문장에서 이 단어를 들어 보세요.')}
      </Text>
      <View style={{ alignItems: 'center' }}>
        <PlayButton size={96} playing={audio.playing} onPress={() => audio.play(word, 'sentence', voice, slow)} accessibilityLabel={t('Play the sentence again', '문장 다시 듣기')} />
        {voice && <Text style={{ ...textStyle.note, color: c.muted, marginTop: 8 }}>{voice.label}</Text>}
      </View>
      {shown ? (
        <>
          <Card>
            <Highlighted sentence={word.sentenceKo} word={word.word} />
          </Card>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink, textAlign: 'center' }}>{t('Did you catch it?', '들렸어요?')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Capsule label={t('Not yet', '아직이요')} onPress={() => next(false)} /></View>
            <View style={{ flex: 1 }}><GlowButton label={t('Yes ✓', '네 ✓')} onPress={() => next(true)} /></View>
          </View>
        </>
      ) : (
        <GlowButton label={t('Show the sentence', '문장 보기')} onPress={() => setShown(true)} />
      )}
    </View>
  );
}
