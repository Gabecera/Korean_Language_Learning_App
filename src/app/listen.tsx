import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { capsule, chipStyle, chipText, CloseButton, glassCard } from '../components/glass/form';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { useListenPlayer, type Step } from '../components/listen/use-listen-player';
import { holdAudioSession } from '../lib/audio-mode';
import { t } from '../lib/i18n';
import { listenWords, newListenId, saveListening, type ListenItem } from '../lib/listen';
import { nav } from '../lib/nav';
import { holdAudio } from '../lib/server-audio';
import { fetchAudioFor } from '../lib/sync';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Listen (docs/plans/free-play.md Part 3): /listen, like a podcast. This week's homework words, then tricky
// words: Korean word → 2 s → English meaning → the 해요체 sentence → next. Big play / pause, skip, Slower.
// The screen stays awake while it plays. Nothing is tested (no answer, FSRS untouched); the minutes it really
// played go to listen_log for Progress. Listening first: each line is written only once it's been heard.

const KEEP_AWAKE = 'listen';
const ORDER: Step[] = ['word', 'pause', 'meaning', 'sentence', 'gap'];

export default function ListenScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ListenItem[] | null>(null); // null = still looking
  const [slow, setSlow] = useState(false);
  const [listenedMs, setListenedMs] = useState(0); // shown at the end
  const session = useRef({ id: '', startedAt: 0, ms: 0, words: 0, since: 0 }); // id and start set on the first play

  // Minutes: only while it's really playing
  const save = () => {
    const s = session.current;
    const ms = s.ms + (s.since ? Date.now() - s.since : 0);
    saveListening(s.id, s.startedAt, ms, s.words);
  };
  const player = useListenPlayer(items ?? [], slow, () => { session.current.words += 1; save(); });
  const { playing } = player;

  useEffect(() => holdAudioSession(), []);

  // The list (it reads every word: kept out of the first draw), then it starts by itself
  useEffect(() => {
    const id = setTimeout(() => setItems(listenWords()), 0);
    return () => clearTimeout(id);
  }, []);
  const ready = items !== null && items.length > 0;
  useEffect(() => {
    if (ready) player.play();
    // only once, when the list arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Their recordings stay on the phone (and are downloaded if missing)
  const idsKey = (items ?? []).map((x) => x.word.id).join(',');
  useEffect(() => {
    if (!idsKey) return;
    const ids = idsKey.split(',');
    const release = holdAudio(ids);
    void fetchAudioFor(ids);
    return release;
  }, [idsKey]);

  // Awake while playing; the clock runs while playing
  useEffect(() => {
    const s = session.current;
    if (!playing) return;
    s.since = Date.now();
    if (!s.id) { s.id = newListenId(); s.startedAt = s.since; }
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
    return () => {
      s.ms += Date.now() - s.since;
      s.since = 0;
      saveListening(s.id, s.startedAt, s.ms, s.words);
      setListenedMs(s.ms);
      void deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    };
  }, [playing]);

  // The app goes to the background: pause (the sound would stop anyway)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') player.pause(); });
    return () => sub.remove();
    // player.pause only uses refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (playing) player.pause(); else player.play();
  };
  const close = () => { player.pause(); nav.back(); };

  const item = items?.[player.index] ?? null;
  const heard = (s: Step) => ORDER.indexOf(player.step) >= ORDER.indexOf(s);
  const minutes = Math.round(listenedMs / 60000);

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.label, color: c.muted }} maxFontSizeMultiplier={1.3}>{t('LISTEN', '듣기')}</Text>
        {ready && !player.finished && item && (
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {t(`${player.index + 1} of ${items.length}`, `${items.length}개 중 ${player.index + 1}번째`)} · {item.from === 'homework' ? t('This week’s homework', '이번 주 숙제') : t('Tricky word', '어려운 단어')}
          </Text>
        )}
      </View>
      <CloseButton c={c} onPress={close} />
    </View>
  );

  let body = null;
  if (items === null) {
    body = null;
  } else if (items.length === 0) {
    body = (
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ ...glassCard(c), alignItems: 'center', gap: 8, paddingVertical: 28 }}>
          <Text accessibilityRole="header" style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{t('Nothing to listen to yet', '아직 들을 단어가 없어요')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {t('Listen plays this week’s homework words and your tricky words. Once you have some, they show up here.',
              '듣기는 이번 주 숙제 단어와 어려운 단어를 들려줘요. 그런 단어가 생기면 여기에 나와요.')}
          </Text>
        </View>
        <Pressable style={capsule(c)} onPress={() => nav.back()} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
        </Pressable>
      </View>
    );
  } else if (player.finished) {
    body = (
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ ...glassCard(c), alignItems: 'center', gap: 8, paddingVertical: 28 }}>
          <Text accessibilityRole="header" style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>
            {t(`That’s all ${items.length} ${items.length === 1 ? 'word' : 'words'} ✓`, `단어 ${items.length}개 다 들었어요 ✓`)}
          </Text>
          {minutes > 0 && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`${minutes} min of listening`, `${minutes}분 들었어요`)}</Text>}
        </View>
        <GlowButton label={t('Play again', '다시 듣기')} icon="arrow.clockwise" onPress={() => player.play()} />
        <Pressable onPress={() => nav.back()} accessibilityRole="button" hitSlop={6}
          style={({ pressed }) => ({ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Done', '완료')}</Text>
        </Pressable>
      </View>
    );
  } else if (item) {
    const w = item.word;
    body = (
      <View style={{ flex: 1, gap: 24 }}>
        {/* The word: each line written once it's been heard */}
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={{ ...glassCard(c), alignItems: 'center', gap: 12, paddingVertical: 32, minHeight: 260, justifyContent: 'center' }}>
            {heard('pause') ? (
              <Text style={{ ...textStyle.word, color: c.ink, textAlign: 'center' }} maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word">{w.word}</Text>
            ) : (
              <View style={{ alignItems: 'center', gap: 8 }} accessible accessibilityLabel={t('Listening', '듣는 중')}>
                <SymbolView name="ear" size={40} tintColor={playing ? c.good : c.muted} />
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{playing ? t('Listen…', '들어 보세요…') : t('Paused', '일시 정지')}</Text>
              </View>
            )}
            {heard('meaning') && <Text style={{ ...textStyle.body, color: c.textSecondary, textAlign: 'center' }}>{w.meaning}</Text>}
            {heard('sentence') && !!w.sentenceKo && (
              <Text style={{ ...textStyle.sentence, color: c.ink, textAlign: 'center', marginTop: 8 }} lineBreakStrategyIOS="hangul-word">{w.sentenceKo}</Text>
            )}
          </View>
        </View>

        {/* Slower · play / pause · skip */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={() => setSlow((s) => !s)} accessibilityRole="switch" accessibilityState={{ checked: slow }}
            accessibilityHint={t('Slower voices and longer pauses', '더 느린 목소리와 긴 쉼')} hitSlop={6}
            style={({ pressed }) => ({ ...chipStyle(c, slow), width: 96, minHeight: 40, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
            <SymbolView name="tortoise.fill" size={14} tintColor={slow ? c.good : c.textSecondary} />
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={chipText(c, slow)}>{t('Slower', '느리게')}</Text>
          </Pressable>
          <Glass radius={48} onPress={toggle} selected={playing} accessibilityRole="button"
            accessibilityLabel={playing ? t('Pause', '일시 정지') : t('Play', '재생')}
            style={{ width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name={playing ? 'pause.fill' : 'play.fill'} size={38} tintColor={c.ink} />
          </Glass>
          <View style={{ width: 96, alignItems: 'center' }}>
            <Glass radius={28} onPress={player.skip} accessibilityRole="button" accessibilityLabel={t('Next word', '다음 단어')}
              style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}>
              <SymbolView name="forward.end.fill" size={20} tintColor={c.ink} />
            </Glass>
          </View>
        </View>
        <Text style={{ ...textStyle.note, color: c.muted, textAlign: 'center' }}>
          {t('Nothing is tested here. Your listening time goes to Progress.', '여기서는 시험이 없어요. 들은 시간은 진도에 기록돼요.')}
        </Text>
      </View>
    );
  }

  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        {header}
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 16, flexGrow: 1 }} showsVerticalScrollIndicator={false}>
          {body}
        </ScrollView>
      </View>
    </AuroraBackground>
  );
}
