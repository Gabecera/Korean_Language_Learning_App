import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { capsule, CloseButton, glassCard } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { AheadCard } from '../components/free-play/ahead-card';
import { PickCard, type PickFeedback } from '../components/free-play/pick-card';
import { MixupStep } from '../components/third-miss/mixup-step';
import { useWordAudio, voicesFor } from '../components/third-miss/use-word-audio';
import { holdAudioSession } from '../lib/audio-mode';
import { heardVoices, lastHeardGender, recordHeard } from '../lib/db';
import {
  ROUND, answerAhead, answerMixup, answerPick, loadRound, markServed, nextItem, saveRound, type FreeItem,
} from '../lib/free-play';
import { pileName } from '../lib/homework';
import { t } from '../lib/i18n';
import { nav } from '../lib/nav';
import type { Choice } from '../lib/scheduler';
import { holdAudio } from '../lib/server-audio';
import { fetchAudioFor } from '../lib/sync';
import { setConfusedWith } from '../lib/third-miss';
import { pickVariant, type AudioVariant } from '../lib/voice-picker';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Free play (docs/plans/free-play.md, Part 1): /free-play. One tap, no choices: rounds of 10, each turn the first of
// Study ahead → Real speech → Mixed-up pairs → (Easy wins) that has something (lib/free-play.ts). Every answer is
// saved right away and the round's count after every turn, so ✕ any time loses nothing.

const RIGHT_PAUSE_MS = 1000; // a right pick moves on by itself after this

export default function FreePlayScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const audio = useWordAudio();
  const [round, setRound] = useState(loadRound);
  const [item, setItem] = useState<FreeItem | null | undefined>(undefined); // undefined = still looking
  const [turn, setTurn] = useState(0); // goes up with every item shown (the same word can come straight back)
  const [ended, setEnded] = useState(false);
  const [shown, setShown] = useState(false); // Study ahead: the card turned over
  const [feedback, setFeedback] = useState<PickFeedback | null>(null);
  const voice = useRef<AudioVariant | null>(null);
  const lastAt = useRef(Date.now()); // homework time: the gap since the last answer (max 2 min, homework.ts)

  useEffect(() => holdAudioSession(), []);

  // The first item after the screen is up (it reads every word: kept out of the first draw)
  useEffect(() => {
    const id = setTimeout(() => { setItem(nextItem()); setTurn((n) => n + 1); }, 0);
    return () => clearTimeout(id);
  }, []);

  // Its words stay on the phone (and are downloaded if missing)
  const ids = item ? (item.kind === 'mixup' ? [item.word.id, item.other.id] : [item.word.id]) : [];
  const idsKey = ids.join(',');
  useEffect(() => {
    if (!idsKey) return;
    const list = idsKey.split(',');
    const release = holdAudio(list);
    void fetchAudioFor(list);
    return release;
  }, [idsKey]);

  // A new item: pick a voice the way review does (not one of the word's last 2, switch gender), then play it:
  // Real speech plays the sentence, the others the word. A mixed-up pair plays its own sounds.
  useEffect(() => {
    if (!item || item.kind === 'mixup') return;
    const v = pickVariant(voicesFor(item.word), heardVoices(item.word.id), lastHeardGender());
    voice.current = v;
    if (v) recordHeard(item.word.id, v.id, v.gender);
    audio.play(item.word, item.kind === 'speech' ? 'sentence' : 'word', v);
    // audio is a fresh object each draw; only a new item should play
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  // A right pick moves on by itself
  useEffect(() => {
    if (!feedback?.right) return;
    const id = setTimeout(() => finishItem(true), RIGHT_PAUSE_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedback]);

  function finishItem(right: boolean) {
    const next = { ...round, done: round.done + 1, right: round.right + (right ? 1 : 0) };
    saveRound(next);
    setRound(next);
    setFeedback(null);
    setShown(false);
    if (next.done >= ROUND) {
      audio.stop();
      setEnded(true);
      return;
    }
    setItem(nextItem());
    setTurn((n) => n + 1);
  }

  function anotherRound() {
    const fresh = loadRound(); // the finished one was saved with 10: a new one starts at 0
    setRound(fresh);
    setEnded(false);
    setItem(nextItem());
    setTurn((n) => n + 1);
  }

  function rate(choice: Choice) {
    if (!item || item.kind !== 'ahead') return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    audio.stop();
    answerAhead(item, choice, voice.current?.id ?? null, lastAt.current);
    lastAt.current = Date.now();
    finishItem(choice === 'okay' || choice === 'easy');
  }

  function pick(right: boolean, answer: string) {
    if (!item || (item.kind !== 'speech' && item.kind !== 'easy') || feedback) return;
    void Haptics.notificationAsync(right ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
    answerPick(item.word, right, voice.current?.id ?? null);
    setFeedback({ right, answer });
  }

  function playAgain(kind?: 'word' | 'sentence') {
    if (!item || item.kind === 'mixup') return;
    audio.play(item.word, kind ?? (item.kind === 'speech' ? 'sentence' : 'word'), voice.current);
  }

  const title = !item ? '' : item.kind === 'ahead'
    ? `${t('Study ahead', '미리 공부')} · ${pileName(item.groupId, item.setId) ?? ''}`
    : item.kind === 'speech' ? t('Real speech', '실제 문장')
    : item.kind === 'mixup' ? t('Mixed-up pair', '헷갈리는 단어')
    : t('Easy win', '쉬운 단어');

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.label, color: c.muted }} maxFontSizeMultiplier={1.3}>{t('FREE PLAY', '자유 연습')}</Text>
        {!ended && item && (
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {t(`${round.done + 1} of ${ROUND}`, `${ROUND}개 중 ${round.done + 1}번째`)} · {title}
          </Text>
        )}
      </View>
      <CloseButton c={c} onPress={() => { audio.stop(); nav.back(); }} />
    </View>
  );

  let body: ReactNode = null;
  if (ended) {
    body = (
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ ...glassCard(c), alignItems: 'center', gap: 6, paddingVertical: 28 }}>
          <Text accessibilityRole="header" style={{ ...textStyle.title, color: c.ink, textAlign: 'center' }} maxFontSizeMultiplier={1.3}>{t('Round done ✓', '한 판 끝 ✓')}</Text>
          <Text style={{ ...textStyle.body, color: c.textSecondary, textAlign: 'center' }}>{t(`${round.right} of ${ROUND} right`, `${ROUND}개 중 ${round.right}개 맞혔어요`)}</Text>
        </View>
        <GlowButton label={t('Another round', '한 판 더')} icon="arrow.clockwise" onPress={anotherRound} />
        <Pressable style={capsule(c)} onPress={() => nav.back()} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
        </Pressable>
      </View>
    );
  } else if (item === null) {
    body = (
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ ...glassCard(c), alignItems: 'center', gap: 8, paddingVertical: 28 }}>
          <Text accessibilityRole="header" style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{t('Nothing to play right now', '지금은 할 게 없어요')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {t('Free play uses your next homework sets and words you’ve already learned. Words due tonight stay in tonight’s plan.',
              '자유 연습은 다음 숙제 세트와 이미 배운 단어로 해요. 오늘 밤 복습할 단어는 오늘 밤 계획에 남아 있어요.')}
          </Text>
        </View>
        <Pressable style={capsule(c)} onPress={() => nav.back()} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
        </Pressable>
      </View>
    );
  } else if (item?.kind === 'ahead') {
    body = (
      <AheadCard key={turn} word={item.word} shown={shown} playing={audio.playing}
        onPlayWord={() => playAgain('word')} onPlaySentence={() => playAgain('sentence')}
        onShow={() => setShown(true)} onRate={rate} />
    );
  } else if (item?.kind === 'speech' || item?.kind === 'easy') {
    body = (
      <PickCard key={turn} word={item.word} choices={item.choices} sentence={item.kind === 'speech'} feedback={feedback}
        playing={audio.playing} onPlay={() => playAgain()} onAnswer={pick} onNext={() => finishItem(false)} />
    );
  } else if (item?.kind === 'mixup') {
    const pair = item;
    body = (
      <MixupStep key={turn} word={pair.word} known={pair.other.id} onDone={(result, otherId) => {
        if (!result) { markServed([pair.word.id, pair.other.id]); finishItem(false); return; } // Skip
        if (otherId && otherId !== pair.other.id) setConfusedWith(pair.word.id, otherId); // "Different word"
        const allRight = result.right === result.rounds;
        answerMixup([pair.word.id, otherId ?? pair.other.id], allRight);
        finishItem(allRight);
      }} />
    );
  }

  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        {header}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 16, flexGrow: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {body}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </AuroraBackground>
  );
}
