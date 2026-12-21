import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import type { RoundEnd } from '../../lib/free-play';
import { growth } from '../../lib/growth';
import { t } from '../../lib/i18n';
import type { MeterPart } from '../../lib/today';
import { GlowButton } from '../glass/glow-button';
import { Training } from '../home/training';
import { PlantWatering } from '../home/watering';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Free play's finish moment (docs/plans/free-play.md Part 2): "Round 3 done · 10 words · 3 min", one payoff line,
// and the companion gets this round's drop (plant: the can pours into a new soil band, which turns wet; warrior: a
// hit on the dummy). Today's rounds are the bands / the health pieces, so the soil changes with every round.
// "Another round" sits where the last answer was tapped (`tapY`, window y), so you can keep tapping; Done is small
// underneath. The scene shrinks to fit the room above the button.

const BTN_H = 54;
const DONE_H = 44;
const STAGE = { w: 250, h: 200 };
const LINES_H = 74; // the two lines under the scene
const MAX_BANDS = 8; // the soil row shows today's last 8 rounds

export function RoundDone({ end, tapY, onAnother, onDone, onListen }: {
  end: RoundEnd;
  tapY: number | null;
  onAnother: () => void;
  onDone: () => void;
  onListen: () => void; // Listen (Part 3): the same words as a podcast
}) {
  const c = useTheme();
  const box = useRef<ComponentRef<typeof View>>(null);
  const [frame, setFrame] = useState<{ y: number; h: number } | null>(null);
  const [pop] = useState(() => new Animated.Value(1));
  const [g] = useState(growth); // the look last shown (a new stage plays on Home or the night's last screen)
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [fade]);

  const parts: MeterPart[] = end.rounds.slice(-MAX_BANDS).map((minutes) => ({ wave: 1, cards: 0, left: 0, minutes: Math.max(1, minutes), done: true }));
  const done = parts.length;

  // Where the button goes: centered on the last tap, kept inside the screen with Done under it
  let btnTop = 0;
  let scale = 1;
  if (frame) {
    const want = tapY === null ? frame.h * 0.62 : tapY - frame.y - BTN_H / 2;
    btnTop = Math.min(Math.max(want, 120), frame.h - BTN_H - DONE_H - 8);
    scale = Math.min(1.2, Math.max(0.45, (btnTop - LINES_H - 24) / STAGE.h));
  }

  return (
    <View ref={box} style={{ flex: 1 }}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        box.current?.measureInWindow((_x, y) => setFrame({ y, h }));
      }}>
      {frame && (
        <Animated.View style={{ flex: 1, opacity: fade }}>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: btnTop - 16, alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
            <View accessible accessibilityLabel={g.companion === 'warrior' ? t('A hit for this round', '이번 판의 한 방') : t('A drop of water for this round', '이번 판의 물 한 방울')}>
              {g.companion === 'warrior' ? (
                <Training parts={parts} done={done} stage={g.stage} belt={g.step} pop={pop} scale={scale} from={done - 1} test />
              ) : (
                <PlantWatering parts={parts} done={done} art={g.art} step={g.step} tree={g.stage === 5} pop={pop} scale={scale} from={done - 1} closeUp test />
              )}
            </View>
            <View style={{ alignItems: 'center', gap: 4, paddingHorizontal: 8 }}>
              <Text accessibilityRole="header" style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }} maxFontSizeMultiplier={1.3} numberOfLines={2}>
                {t(`Round ${end.number} done · ${end.words} ${end.words === 1 ? 'word' : 'words'} · ${end.minutes} min`,
                  `${end.number}번째 판 끝 · 단어 ${end.words}개 · ${end.minutes}분`)}
              </Text>
              <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: end.good ? c.goodText : c.textSecondary, textAlign: 'center' }} maxFontSizeMultiplier={1.3} numberOfLines={2}>
                {end.payoff}
              </Text>
            </View>
          </View>
          <View style={{ position: 'absolute', top: btnTop, left: 0, right: 0, gap: 2 }}>
            <GlowButton label={t('Another round', '한 판 더')} icon="arrow.clockwise" onPress={onAnother} />
            {/* Done and Listen: small, side by side, so Another round stays the one to tap */}
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 28 }}>
              <Pressable onPress={onDone} accessibilityRole="button" hitSlop={6}
                style={({ pressed }) => ({ height: DONE_H, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Done', '완료')}</Text>
              </Pressable>
              <Pressable onPress={onListen} accessibilityRole="button" hitSlop={6}
                accessibilityHint={t('Plays this week’s homework and tricky words like a podcast', '이번 주 숙제와 어려운 단어를 팟캐스트처럼 들려줘요')}
                style={({ pressed }) => ({ height: DONE_H, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
                <SymbolView name="headphones" size={14} tintColor={c.textSecondary} />
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Listen', '듣기')}</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      )}
    </View>
  );
}
