import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useNetworkState } from 'expo-network';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { shortMeaning, type Hint } from '../../lib/hanja';
import { josa, t } from '../../lib/i18n';
import { usesWord } from '../../lib/korean-match';
import { hookReady, loadHook, photoSearchUrl, pickHook, removePhoto, type HookName, type Picked } from '../../lib/word-hook';
import { glassInput } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, activityTime, Capsule, Card, Highlighted, openPage } from './parts';
import { useWordAudio } from './use-word-audio';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// How long to wait for a hint that isn't on the phone yet
const HINT_WAIT_MS = 3000;

export type MeaningResult = { hook: HookName; sentence: string; usesWord: boolean } | { hook: HookName; skipped: true };

// "The meaning won't stick" (study schedule Batch 7; docs/plans/tricky-word-hooks.md Part 1): one hint that fits
// the word (a scene for a feeling, what to picture for a thing, or its hanja shared with your other words; else
// the plain word parts), then write one sentence of your own with the word. The hint is usually on the phone
// already (asked for when the question appeared). Once a hint is showing, nothing that arrives later changes it.
export function MeaningStep({ word, onDone, onBrowserTime }: { word: Word; onDone: (result: MeaningResult) => void; onBrowserTime: (ms: number) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  const online = useNetworkState().isConnected === true;
  const [picked, setPicked] = useState<Picked | null>(() => (hookReady(word) ? pickHook(word) : null)); // null = still looking
  const [at, setAt] = useState(0);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const used = text.trim() ? usesWord(text, word.word) : false;
  const hook: HookName = picked?.hooks[at] ?? 'plain';

  useEffect(() => {
    if (picked) return;
    let alive = true;
    const show = () => { if (alive) setPicked((p) => p ?? pickHook(word)); };
    const timer = setTimeout(show, HINT_WAIT_MS);
    void loadHook(word).then(show);
    return () => { alive = false; clearTimeout(timer); };
  }, [picked, word]);

  function seePhotos() {
    audio.stop();
    void openPage(photoSearchUrl(word), onBrowserTime);
  }

  function seePhotoPage() {
    if (!picked?.photo?.page) return;
    audio.stop();
    void openPage(picked.photo.page, onBrowserTime);
  }
  function wrongPhoto() {
    removePhoto(word);
    setPicked((p) => p && { ...p, photo: null });
  }

  return (
    <View style={{ gap: 16 }}>
      <ActivityHeader title={t('Make it stick', '뜻 익히기')} step={`${writing ? t('2 of 2', '2/2') : t('1 of 2', '1/2')} · ${activityTime('meaning')}`} onSkip={() => { audio.stop(); onDone({ hook, skipped: true }); }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <Text style={[typography.title, { color: c.ink }]} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{word.word}</Text>
        <PlayButton size={52} playing={audio.playing} onPress={() => audio.play(word, 'word')} accessibilityLabel={t('Play the word', '단어 듣기')} />
      </View>
      <Text style={{ ...textStyle.body, color: c.ink, textAlign: 'center' }}>{word.meaning}</Text>

      {!writing ? (
        <>
          <Card>
            {!picked ? (
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Finding a hint…', '힌트를 찾고 있어요…')}</Text>
            ) : hook === 'scene' || hook === 'photo' ? (
              <>
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                  {hook === 'scene' ? t('Imagine this', '이런 장면을 떠올려 보세요') : t('Picture this', '이런 모습을 떠올려 보세요')}
                </Text>
                {hook === 'photo' && picked.photo && (
                  <View style={{ gap: 6 }}>
                    <Image source={{ uri: picked.photo.uri }} contentFit="cover" style={{ width: '100%', height: 190, borderRadius: 16 }} accessibilityLabel={picked.picture} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                      <Pressable onPress={seePhotoPage} disabled={!online || !picked.photo.page} hitSlop={8} style={{ flexShrink: 1 }} accessibilityRole="link">
                        <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{t('Photo', '사진')}: {picked.photo.by ? `${picked.photo.by} / ` : ''}Pixabay</Text>
                      </Pressable>
                      <Pressable onPress={wrongPhoto} hitSlop={8} accessibilityRole="button">
                        <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.textSecondary }}>{t('Wrong photo', '사진이 달라요')}</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
                <Text style={{ ...textStyle.body, color: c.ink }}>{picked.picture}</Text>
                {hook === 'photo' && !picked.photo && online && <Capsule label={t('See photos', '사진 보기')} onPress={seePhotos} />}
              </>
            ) : <WordParts hint={picked.hint} />}
            {!!picked && picked.hooks.length > 1 && (
              <Pressable onPress={() => setAt((n) => (n + 1) % picked.hooks.length)} hitSlop={10} style={{ alignSelf: 'flex-start' }} accessibilityRole="button">
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Another hint', '다른 힌트')}</Text>
              </Pressable>
            )}
          </Card>
          {!!word.sentenceKo && (
            <Card>
              <Highlighted sentence={word.sentenceKo} word={word.word} size={18} />
              {!!word.sentenceEn && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{word.sentenceEn}</Text>}
            </Card>
          )}
          <GlowButton label={t('Next: write one sentence', '다음: 문장 하나 쓰기')} onPress={() => { audio.stop(); setPicked((p) => p ?? pickHook(word, true)); setWriting(true); }} />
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
          <GlowButton label={t('Done', '완료')} disabled={!text.trim()} onPress={() => onDone({ hook, sentence: text.trim(), usesWord: used })} />
        </>
      )}
    </View>
  );
}

// The word's hanja, each character's meaning and your other words with it (or what kind of word it is)
function WordParts({ hint }: { hint: Hint }) {
  const c = useTheme();
  if (hint.status !== 'hanja') {
    return (
      <Text style={{ ...textStyle.small, color: c.textSecondary }}>
        {hint.status === 'unknown' ? t('No hanja hint on the phone for this word.', '이 단어는 한자 힌트가 없어요.')
          : hint.status === 'loanword' ? t(`From ${hint.origin}`, `${hint.origin}에서 온 말이에요`)
          : t('A native Korean word (no hanja). Picture the example below.', '고유어예요 (한자 없음). 아래 예문을 떠올려 보세요.')}
      </Text>
    );
  }
  return (
    <>
      <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Made of', '한자')} · {hint.origin}</Text>
      {hint.chars.map((ch) => {
        const meaning = shortMeaning(ch.meaning);
        const also = hint.related.find((r) => r.ch === ch.ch)?.words ?? [];
        return (
          <View key={ch.ch} style={{ gap: 4 }}>
            <Text style={{ ...textStyle.body, color: c.ink, lineHeight: textStyle.title.lineHeight }}>
              <Text style={{ ...textStyle.title, fontFamily: font.regular }}>{ch.ch}</Text>  {ch.reading}{meaning ? ` · ${meaning}` : ''}
            </Text>
            {also.length > 0 && (
              <Text style={{ ...textStyle.small, color: c.textSecondary }} lineBreakStrategyIOS="hangul-word">
                {t('Also in', '같은 글자')}: {also.map((w) => `${w.word} (${w.meaning})`).join(', ')}
              </Text>
            )}
          </View>
        );
      })}
    </>
  );
}
