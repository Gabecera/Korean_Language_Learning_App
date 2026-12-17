import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { hintsFor, loadHints, type Hint } from '../../lib/hanja';
import { josa, t } from '../../lib/i18n';
import { usesWord } from '../../lib/korean-match';
import { glassInput } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, Card, Highlighted } from './parts';
import { useWordAudio } from './use-word-audio';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "The meaning won't stick" (study schedule Batch 7): the hint first (hanja and your other words with the same
// character, or the meaning and example for a native word), then write one sentence of your own with the word.
// Works offline: the hanja comes from what's saved on the phone (a lookup is tried, nothing waits for it).
export function MeaningStep({ word, onDone }: { word: Word; onDone: (result: { sentence: string; usesWord: boolean } | null) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  const [hint, setHint] = useState<Hint>(() => hintsFor([word])[0]);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const used = text.trim() ? usesWord(text, word.word) : false;

  useEffect(() => {
    if (hint.status !== 'unknown') return;
    let alive = true;
    void loadHints([word]).then(() => { if (alive) setHint(hintsFor([word])[0]); });
    return () => { alive = false; };
  }, [hint.status, word]);

  return (
    <View style={{ gap: 16 }}>
      <ActivityHeader title={t('Make it stick', '뜻 익히기')} step={writing ? t('2 of 2', '2/2') : t('1 of 2', '1/2')} onSkip={() => { audio.stop(); onDone(null); }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <Text style={[typography.title, { color: c.ink }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
        <PlayButton size={52} playing={audio.playing} onPress={() => audio.play(word, 'word')} accessibilityLabel={t('Play the word', '단어 듣기')} />
      </View>
      <Text style={{ ...textStyle.body, color: c.ink, textAlign: 'center' }}>{word.meaning}</Text>

      {!writing ? (
        <>
          <Card>
            {hint.status === 'hanja' ? (
              <>
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Made of', '한자')} · {hint.origin}</Text>
                {hint.chars.map((ch) => (
                  <View key={ch.ch} style={{ gap: 4 }}>
                    <Text style={{ ...textStyle.body, color: c.ink, lineHeight: textStyle.title.lineHeight }}>
                      <Text style={{ ...textStyle.title, fontFamily: font.regular }}>{ch.ch}</Text>  {ch.reading}{ch.meaning ? ` · ${ch.meaning}` : ''}
                    </Text>
                    {(hint.related.find((r) => r.ch === ch.ch)?.words.length ?? 0) > 0 && (
                      <Text style={{ ...textStyle.small, color: c.textSecondary }} lineBreakStrategyIOS="hangul-word">
                        {t('Also in', '같은 글자')}: {hint.related.find((r) => r.ch === ch.ch)!.words.map((w) => `${w.word} (${w.meaning})`).join(', ')}
                      </Text>
                    )}
                  </View>
                ))}
              </>
            ) : (
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                {hint.status === 'unknown' ? t('No hanja hint on the phone for this word.', '이 단어는 한자 힌트가 없어요.')
                  : hint.status === 'loanword' ? t(`From ${hint.origin}`, `${hint.origin}에서 온 말이에요`)
                  : t('A native Korean word (no hanja). Picture the example below.', '고유어예요 (한자 없음). 아래 예문을 떠올려 보세요.')}
              </Text>
            )}
          </Card>
          {!!word.sentenceKo && (
            <Card>
              <Highlighted sentence={word.sentenceKo} word={word.word} size={18} />
              {!!word.sentenceEn && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{word.sentenceEn}</Text>}
            </Card>
          )}
          <GlowButton label={t('Next: write one sentence', '다음: 문장 하나 쓰기')} onPress={() => { audio.stop(); setWriting(true); }} />
        </>
      ) : (
        <>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }} lineBreakStrategyIOS="hangul-word">
            {t(`Write one sentence of your own with ${word.word}.`, `${josa(word.word, '으로', '로')} 내 문장을 하나 써 보세요.`)}
          </Text>
          <TextInput
            value={text} onChangeText={setText} multiline autoFocus
            placeholder={t('Your sentence', '내 문장')} placeholderTextColor={c.muted}
            style={[glassInput(c), { minHeight: 96, textAlignVertical: 'top' }]}
            accessibilityLabel={t('Your sentence', '내 문장')}
          />
          {!!text.trim() && (
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: used ? c.accent : c.amberText }}>
              {used ? t(`Uses ${word.word} ✓`, `${word.word} 사용 ✓`) : t(`${word.word} isn't in it yet`, `아직 ${josa(word.word, '이', '가')} 없어요`)}
            </Text>
          )}
          <GlowButton label={t('Done', '완료')} disabled={!text.trim()} onPress={() => onDone({ sentence: text.trim(), usesWord: used })} />
        </>
      )}
    </View>
  );
}
