import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, View, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../../constants/colors';
import { isKo, t } from '../../lib/i18n';
import { growthLabel, type Growth } from '../../lib/growth';
import type { MeterPart } from '../../lib/today';
import { CHECKPOINTS } from '../../lib/exam-projection';
import { useStepMoment } from './step-moment';
import { Training, TrainingLabel } from './training';
import { PlantWatering, WateringLabel } from './watering';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Home's growth section (screen 14): the companion at its stage being watered by today's waves
// (watering.tsx), "Sapling" / "묘목", "312 words remembered" (stage 1: "6 words safe for a week") (+ "+3 today"), "1 of 3 waves watered".
// Art is a placeholder emoji until the Figma PNGs are in assets/growth/ (stage 1 is drawn: seedling.tsx).
// During an exam window (3c-4): one bud per gear checkpoint, open when earned (`buds`); dew drops on a seed/sprout.
export function GrowthSection({ g, meter, wavesDone, buds, finished, play = false }: {
  g: Growth; meter: MeterPart[]; wavesDone: number; buds?: boolean[] | null;
  play?: boolean;     // Home is really on screen: a step reached in stage 1 may play its moment now
  finished?: boolean; // today's tasks all done (waves + homework): the warrior's dummy goes down
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const [pop] = useState(() => new Animated.Value(1));

  // After Home's own pour or hit (about 1.2 s), so the two bounces don't run into each other
  const moment = useStepMoment(g, play, pop, { delay: 1400 });

  // Stage went up: one spring + success haptic (growth() reports it once)
  useEffect(() => {
    if (!g.stageUp) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      pop.setValue(0.6);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 160 }).start();
    });
  }, [g.stageUp, pop]);

  // Glass redesign Part 2 (YourHome2.dc.html): a soft glow behind the scene (dark: green → winter blue,
  // light: white) and a flat glass "platform" under the pot; the scene itself 1.38× bigger
  const glow = dark
    ? 'radial-gradient(circle at 50% 55%, rgba(124,227,166,0.30), rgba(44,100,151,0.12) 45%, transparent 68%)'
    : 'radial-gradient(circle at 50% 55%, rgba(255,255,255,0.85), rgba(255,255,255,0.3) 45%, transparent 70%)';
  const dew = g.stage <= 2; // seed and sprout can't flower: dew drops instead of buds
  const warrior = g.companion === 'warrior';
  // Warrior: the boss stands there during an exam's window, and the earned gear shows next to the warrior
  const gear = buds ? CHECKPOINTS.filter((_, i) => buds[i]).map((cp) => cp.key) : [];
  const markers = warrior
    ? (buds ? t(`, facing the exam boss${gear.length ? `, ${gear.length} gear earned` : ''}`, `, 시험 보스와 대결 중${gear.length ? `, 장비 ${gear.length}개 획득` : ''}`) : '')
    : buds ? t(`, ${buds.filter(Boolean).length} of ${buds.length} ${dew ? 'dew drops lit' : 'buds open'}`, `, ${buds.length}개 중 ${buds.filter(Boolean).length}개 ${dew ? '이슬 빛남' : '꽃봉오리 핌'}`) : '';
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <View style={{ alignSelf: 'stretch', height: STAGE_H, alignItems: 'center' }} accessible accessibilityLabel={`${growthLabel({ ...g, step: moment.step })}${markers}`}>
        <View pointerEvents="none" style={{ position: 'absolute', top: -10, bottom: -10, left: -20, right: -20, backgroundImage: glow }} />
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: 2, width: 250, height: 46, borderRadius: 125,
          backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.45)',
          borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.8)',
        }} />
        {warrior
          ? <Training parts={meter} done={wavesDone} stage={g.stage} belt={moment.step} pop={pop} scale={SCALE} boss={!!buds} gear={gear} finished={finished} />
          : <PlantWatering parts={meter} done={wavesDone} art={g.art} step={moment.step} tree={g.stage === 5} pop={pop} scale={SCALE} buds={buds} budKind={dew ? 'dew' : 'bud'} />}
      </View>

      {/* A step just reached: its line takes the name's place for this visit, so nothing moves. Otherwise
          just the stage's name: no "3 of 5" (Gabe: users don't need to know how many stages there are) */}
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.heading, textAlign: 'center', color: moment.on ? c.goodText : c.ink }}>{moment.on ? moment.line : isKo() ? g.name[0] : g.name[1]}</Text>

      {/* No progress bar to the next stage on purpose: only what you've grown, and today's gain */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{g.stage === 1
          ? t(`${g.safe} ${g.safe === 1 ? 'word' : 'words'} safe for a week`, `일주일은 안 잊을 단어 ${g.safe}개`)
          : t(`${g.remembered} words remembered`, `기억하는 단어 ${g.remembered}개`)}</Text>
        {g.today > 0 && (
          <View style={{
            borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1,
            backgroundColor: dark ? 'rgba(124,227,166,0.16)' : 'rgba(255,255,255,0.7)',
            borderColor: dark ? 'rgba(124,227,166,0.4)' : 'rgba(255,255,255,0.9)',
          }}>
            <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: dark ? '#B9FFD6' : '#14794A' }}>{t(`+${g.today} today`, `오늘 +${g.today}`)}</Text>
          </View>
        )}
      </View>
      {/* Stage 2 only: the stage 1 number stays next to the new, much smaller one, so it doesn't look lost */}
      {g.stage === 2 && (
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`${g.safe} ${g.safe === 1 ? 'word' : 'words'} safe for a week`, `일주일은 안 잊을 단어 ${g.safe}개`)}</Text>
      )}
      {warrior ? <TrainingLabel parts={meter} done={wavesDone} boss={!!buds} finished={finished} /> : <WateringLabel parts={meter} done={wavesDone} />}
    </View>
  );
}

const SCALE = 1.38;
const STAGE_H = 300;
