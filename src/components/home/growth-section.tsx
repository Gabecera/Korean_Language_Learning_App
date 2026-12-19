import { useMemo, useState, type ComponentRef, type Ref } from 'react';
import { Animated, View, useColorScheme } from 'react-native';

import { useTheme } from '../../constants/colors';
import { isKo, t } from '../../lib/i18n';
import { growthLabel, type Growth, type GrowthStep } from '../../lib/growth';
import type { MeterPart } from '../../lib/today';
import { CHECKPOINTS } from '../../lib/exam-projection';
import { useGrowthMoment } from './growth-moment';
import { Training, TrainingLabel, warriorTop } from './training';
import { PlantWatering, plantTop, WateringLabel } from './watering';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Home's growth section (screen 14): the companion at its stage being watered by today's waves
// (watering.tsx), "Sapling" / "묘목", "312 words remembered" (stage 1: "6 words safe for a week") (+ "+3 today"), "1 of 3 waves watered".
// Art is a placeholder emoji until the Figma PNGs are in assets/growth/ (stage 1 is drawn: seedling.tsx).
// During an exam window (3c-4): one bud per gear checkpoint, open when earned (`buds`); dew drops on a seed/sprout.
export function GrowthSection({ g: growth, meter, wavesDone, buds, finished, play = false, room = null, textRef, onTextLayout }: {
  g: Growth; meter: MeterPart[]; wavesDone: number; buds?: boolean[] | null;
  play?: boolean;     // Home is really on screen: a new stage or step may play its moment now
  finished?: boolean; // today's tasks all done (waves + homework): the warrior's dummy goes down
  room?: number | null;    // pt Home has left for the scene: it shrinks to fit (SMALLEST at most). null = full size
  textRef?: Ref<ComponentRef<typeof View>>; onTextLayout?: () => void; // Home measures the lines under the scene
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const [pop] = useState(() => new Animated.Value(1));

  // After Home's own pour or hit (about 1.2 s), so the two bounces don't run into each other
  const { g, line, on } = useGrowthMoment(growth, play, pop, { delay: 1400 });
  const gained = g.stage === 1 ? g.safeToday : g.today; // the same words as the line it sits next to

  const dew = g.stage <= 2; // seed and sprout can't flower: dew drops instead of buds
  const warrior = g.companion === 'warrior';
  const gear = buds?.filter(Boolean).length ?? 0; // VoiceOver
  const markers = warrior
    ? (buds ? t(`, facing the exam boss${gear ? `, ${gear} gear earned` : ''}`, `, 시험 보스와 대결 중${gear ? `, 장비 ${gear}개 획득` : ''}`) : '')
    : buds ? t(`, ${buds.filter(Boolean).length} of ${buds.length} ${dew ? 'dew drops lit' : 'buds open'}`, `, ${buds.length}개 중 ${buds.filter(Boolean).length}개 ${dew ? '이슬 빛남' : '꽃봉오리 핌'}`) : '';
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ alignSelf: 'stretch' }} accessible accessibilityLabel={`${growthLabel(g)}${markers}`}>
        <CompanionScene companion={g.companion} stage={g.stage} step={g.step} art={g.art} parts={meter} done={wavesDone} pop={pop} buds={buds} finished={finished} room={room} />
      </View>

      <View ref={textRef} onLayout={onTextLayout} style={{ alignSelf: 'stretch', alignItems: 'center', gap: 4, paddingTop: 10 }}>

      {/* A stage or step just reached: its line takes the name's place for this visit, so nothing moves. Otherwise
          just the stage's name: no "3 of 5" (Gabe: users don't need to know how many stages there are) */}
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.heading, textAlign: 'center', color: on ? c.goodText : c.ink }}>{on ? line : isKo() ? g.name[0] : g.name[1]}</Text>

      {/* No progress bar to the next stage on purpose: only what you've grown, and today's gain */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{g.stage === 1
          ? t(`${g.safe} ${g.safe === 1 ? 'word' : 'words'} safe for a week`, `일주일은 안 잊을 단어 ${g.safe}개`)
          : t(`${g.remembered} words remembered`, `기억하는 단어 ${g.remembered}개`)}</Text>
        {gained > 0 && (
          <View style={{
            borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1,
            backgroundColor: dark ? 'rgba(124,227,166,0.16)' : 'rgba(255,255,255,0.7)',
            borderColor: dark ? 'rgba(124,227,166,0.4)' : 'rgba(255,255,255,0.9)',
          }}>
            <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: dark ? '#B9FFD6' : '#14794A' }}>{t(`+${gained} today`, `오늘 +${gained}`)}</Text>
          </View>
        )}
      </View>
      {/* Stage 2 only: the stage 1 number stays next to the new, much smaller one, so it doesn't look lost */}
      {g.stage === 2 && (
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`${g.safe} ${g.safe === 1 ? 'word' : 'words'} safe for a week`, `일주일은 안 잊을 단어 ${g.safe}개`)}</Text>
      )}
      {warrior ? <TrainingLabel parts={meter} done={wavesDone} boss={!!buds} finished={finished} /> : <WateringLabel parts={meter} done={wavesDone} />}
      </View>
    </View>
  );
}

const SCALE = 1.38;
const HEADROOM = 12;                        // pt between the top of the drawing and the scene's edge
const BELOW = { warrior: 24, plant: 14 };   // pt under the drawing for the platform's front edge
const PLATFORM = { warrior: 336, plant: 250, h: 46 }; // the warrior's holds him and his foe, standing or fallen

// How small the scene may get to fit a tall Next card on one screen (Home scrolls after that). The plant goes
// further down: its can and sun need the full height, so it starts about 80 pt taller than the warrior.
const SMALLEST = { warrior: 0.6, plant: 0.43 };

// The scene itself, as tall as what's drawn in it (the done screens draw Training / PlantWatering in their own
// panels). Also on the Growth test page, with `test` and `from`.
export function CompanionScene({ companion, stage, step, art, parts, done, pop, buds = null, finished, test = false, from, room = null }: {
  companion: 'plant' | 'warrior'; stage: number; step: GrowthStep | null; art: string;
  parts: MeterPart[]; done: number; pop: Animated.Value;
  buds?: boolean[] | null; finished?: boolean; test?: boolean; from?: number; room?: number | null;
}) {
  const dark = useColorScheme() === 'dark';
  const warrior = companion === 'warrior';
  const tree = stage === 5;
  // The boss stands there during an exam's window, and the earned gear shows next to the warrior
  const gear = buds ? CHECKPOINTS.filter((_, i) => buds[i]).map((cp) => cp.key) : [];
  // Worked out when the day's parts are read (Home opens), so the scene keeps its height while the can fades away
  const hasBuds = !!buds;
  const plantUnits = useMemo(() => (test ? 200 : plantTop(parts, { tree, step, buds: hasBuds })), [parts, tree, step, hasBuds, test]);
  const kind = warrior ? 'warrior' : 'plant';
  const units = warrior ? warriorTop(stage, hasBuds) : plantUnits;
  const full = units * SCALE + BELOW[kind];
  const fit = room === null ? 1 : Math.min(1, Math.max(SMALLEST[kind], (room - HEADROOM) / full));
  const below = BELOW[kind] * fit;
  // Glass redesign Part 2 (YourHome2.dc.html): a soft glow behind the scene (dark: green → winter blue,
  // light: white; it fades out before the scene's edges) and a flat glass "platform" under the pot; the scene itself 1.38× bigger
  const glow = dark
    ? 'radial-gradient(ellipse closest-side at 50% 50%, rgba(124,227,166,0.30), rgba(44,100,151,0.12) 62%, rgba(44,100,151,0) 100%)'
    : 'radial-gradient(ellipse closest-side at 50% 50%, rgba(255,255,255,0.85), rgba(255,255,255,0.3) 62%, rgba(255,255,255,0) 100%)';
  return (
    <View style={{ alignSelf: 'stretch', height: Math.floor(HEADROOM + full * fit), alignItems: 'center' }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: -10, bottom: -10, left: -20, right: -20, backgroundImage: glow }} />
      <View pointerEvents="none" style={{
        position: 'absolute', bottom: 2, width: PLATFORM[kind] * fit, maxWidth: '100%', height: PLATFORM.h * fit, borderRadius: 125,
        backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.45)',
        borderWidth: 1, borderColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.8)',
      }} />
      {/* Stands on the scene's bottom; the empty top of the 250 × 200 stage reaches past the scene's edge */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: below }}>
        {warrior
          ? <Training parts={parts} done={done} stage={stage} belt={step} pop={pop} scale={SCALE * fit} boss={hasBuds} gear={gear} finished={finished} test={test} from={from} home />
          : <PlantWatering parts={parts} done={done} art={art} step={step} tree={tree} pop={pop} scale={SCALE * fit} buds={buds} budKind={stage <= 2 ? 'dew' : 'bud'} test={test} from={from} />}
      </View>
    </View>
  );
}
