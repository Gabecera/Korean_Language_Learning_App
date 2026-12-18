import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useNetworkState } from 'expo-network';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { loadPron, soundsLike } from '../../lib/hanja';
import { t } from '../../lib/i18n';
import { formIn } from '../../lib/korean-match';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, activityTime, Capsule, Card, Highlighted, openPage } from './parts';
import { useWordAudio, voicesFor } from './use-word-audio';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "I can't catch it when I hear it" (study schedule Batch 7): 3 rounds, each a different voice saying the
// card's sentence (round 1 slower). Listen for the word, then see the sentence with it in green.
// docs/plans/tricky-word-hooks.md Part 3: from round 2, how the dictionary says it sounds when that's different from
// the spelling (협력 → [혐녁]); in round 3, an optional button to hear real people say it (YouGlish's own page, in the
// browser: nothing of theirs is embedded or saved).
const ROUNDS = 3;

// null = nothing to search for (a grammar pattern like -(으)ㄹ 때)
const realSpeechUrl = (text: string) => (/[-~()]/.test(text) ? null : `https://youglish.com/pronounce/${encodeURIComponent(text)}/korean`);

export function HearRounds({ word, onDone, onBrowserTime }: {
  word: Word; onDone: (result: { caught: number; real: boolean } | null) => void; onBrowserTime: (ms: number) => void;
}) {
  const c = useTheme();
  const audio = useWordAudio();
  const [voices] = useState(() => voicesFor(word));
  const [round, setRound] = useState(0);
  const [shown, setShown] = useState(false);
  const [caught, setCaught] = useState(0);
  const [sound, setSound] = useState<string | null>(null); // read between rounds, so it never changes during one
  const [real, setReal] = useState(false); // opened YouGlish
  const online = useNetworkState().isConnected === true;
  // A verb in another form sounds different from its dictionary form: 읽다 [익따], but 읽어요 in the sentence
  const form = formIn(word.sentenceKo, word.word);
  const otherForm = word.word.endsWith('다') && !form?.startsWith(word.word);
  const realUrl = realSpeechUrl(otherForm && form ? form : word.word);
  const voice = voices.length ? voices[round % voices.length] : null;
  const slow = round === 0;

  useEffect(() => { void loadPron(word); }, [word]); // usually saved already, when the question appeared
  useEffect(() => {
    audio.play(word, 'sentence', voice, slow);
    // a new round plays by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  function next(gotIt: boolean) {
    const n = caught + (gotIt ? 1 : 0);
    setCaught(n);
    audio.stop();
    if (round + 1 >= ROUNDS) onDone({ caught: n, real });
    else {
      setShown(false);
      setSound(soundsLike(word));
      setRound(round + 1);
    }
  }

  return (
    <View style={{ gap: 18 }}>
      <ActivityHeader title={t('Hear it', '듣기')} step={`${t(`${round + 1} of ${ROUNDS}`, `${round + 1}/${ROUNDS}`)} · ${activityTime('hear')}`} onSkip={() => { audio.stop(); onDone(null); }} />
      <View style={{ gap: 4 }}>
        <Text style={[typography.title, { color: c.ink, textAlign: 'center' }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
        {!!sound && (
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.accent, textAlign: 'center' }} lineBreakStrategyIOS="hangul-word">
            {otherForm ? t(`${word.word} by itself: [${sound}]`, `${word.word}만 읽으면: [${sound}]`) : t(`Sounds like [${sound}]`, `발음: [${sound}]`)}
          </Text>
        )}
      </View>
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
          {round + 1 >= ROUNDS && online && realUrl && (
            <Capsule label={t('Hear real people say it', '실제로 말하는 소리 듣기')} onPress={() => { audio.stop(); setReal(true); void openPage(realUrl, onBrowserTime); }} />
          )}
        </>
      ) : (
        <GlowButton label={t('Show the sentence', '문장 보기')} onPress={() => setShown(true)} />
      )}
    </View>
  );
}
