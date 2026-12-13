import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, Text, View, useColorScheme } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { earnedGear, type GearKey, type TonightGain } from '../lib/exam-projection';
import type { Growth } from '../lib/growth';
import type { MeterPart } from '../lib/today';
import { Training } from './home/training';
import { PlantWatering } from './home/watering';
import { gearLabel } from './exam-gear';
import { ReadyGain } from './ready-gain';
import { AuroraBackground } from './glass/aurora-background';
import { Glass } from './glass/glass';
import { GlowButton } from './glass/glow-button';

// The end-of-wave moment (screen 16, docs/plans/simple-home-and-add.md "End-of-wave moment").
// After each required wave of Today's review: title, the can pouring this wave's drop into the
// pot (about 1.2 s; tap anywhere to skip; Reduce Motion = no fall), the drops row sized by effort,
// progress chips, one button. After the optional bonus wave: sunshine only, nothing to fail.
// Glass look (Part 3, docs/design/glass/YourWaveDone.dc.html): aurora, the scene in a glass panel, GlowButton.

export type WaveMomentInfo = {
  wave: 1 | 2 | 3 | 4;        // 4 = the optional bonus
  last: boolean;              // the last required wave: "Watered today ✓"
  parts: MeterPart[];         // this session's waves, done up to and including this one
  growth: Growth;
  rescued: number;            // words in this wave right on the first try
  gained: number;             // words remembered gained during this wave
  minutesLeft: number;        // required waves still to go
  next: string | null;        // the next wave's name ("Quick check")
  exam: TonightGain | null;   // last wave in an exam window: tonight's readiness gain, once a night (3c-4)
  boss: { name: string; gear: GearKey[] } | null; // exam window: the Warrior faces this boss ("Midterm")
  practice?: boolean;         // going over today's words again: same scene, nothing saved or marked on Home
};

const TITLES: Record<1 | 2 | 3, string> = { 1: 'Hardest part done ✓', 2: 'Quick check done ✓', 3: 'Words kept fresh ✓' };
const DROP = { min: 22, max: 40 };

export function WaveMoment({ info, onNext, onDone, bonus }: {
  info: WaveMomentInfo;
  onNext: () => void;              // next wave (or Done after the last)
  onDone: () => void;              // "Done for now" / Done
  bonus: { minutes: number; start: () => void; label?: string } | null; // after the last wave: "Optional: easy words" (or "exam words")
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [skip, setSkip] = useState(false);
  const [landed, setLanded] = useState(false);
  const [pop] = useState(() => new Animated.Value(1));
  const [fade] = useState(() => new Animated.Value(0));
  const [sparkle] = useState(() => new Animated.Value(0));
  const isBonus = info.wave === 4;
  const done = info.parts.filter((p) => p.done).length;
  const plant = info.growth.name[1].toLowerCase();
  const warrior = info.growth.companion === 'warrior';
  const boss = warrior ? info.boss : null;

  // The screen fades in; with Reduce Motion that's all that moves
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [fade]);

  // After the last wave (and the bonus): a short sparkle once the water has landed
  const showSparkle = (info.last && !info.parts.some((p) => p.homework && !p.done)) || isBonus;
  useEffect(() => {
    if (!showSparkle || !(landed || skip || isBonus)) return; // the bonus has no pour: sun right away
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { sparkle.setValue(1); return; }
      Animated.spring(sparkle, { toValue: 1, useNativeDriver: true, damping: 10, stiffness: 180 }).start();
    });
  }, [showSparkle, landed, skip, isBonus, sparkle]);

  // The last wave ends the night only if homework isn't still waiting (homework = the gold part)
  const hwLeft = info.parts.some((p) => p.homework && !p.done);
  const allDone = info.last && !hwLeft;
  const practice = !!info.practice;
  const title = practice ? (info.last ? 'Practice done ✓' : `Wave ${info.wave} again ✓`)
    : isBonus ? 'Bonus done ✓'
    : allDone ? (warrior ? (boss ? 'Boss down for tonight ✓' : 'Foe defeated ✓') : 'Watered today ✓')
    : TITLES[info.wave as 1 | 2 | 3];
  const n = info.parts.filter((p) => !p.homework).length; // waves
  const sub = practice ? `Practice round · ${info.last ? 'every wave gone over again' : 'nothing is saved'}`
    : warrior ? (isBonus
    ? 'Bonus loot. Nothing more needed tonight.'
    : info.last && hwLeft
      ? `All ${n} ${n === 1 ? 'wave' : 'waves'}. Homework lands the last hit.`
    : info.last
      ? boss ? `All ${n} ${n === 1 ? 'wave' : 'waves'}. The ${boss.name.toLowerCase()} boss took a big hit.` : `All ${n} ${n === 1 ? 'wave' : 'waves'}. Today’s foe is down.`
      : info.wave === 1
        ? 'Wave 1 · Tricky. The biggest hit landed.'
        : `Wave ${info.wave} · ${info.wave === 2 ? 'Quick check' : 'Words to keep fresh'}. Another hit.`)
    : isBonus
    ? `Extra sunshine for your ${plant}. Nothing more needed tonight.`
    : info.last && hwLeft
      ? `All ${n} ${n === 1 ? 'wave' : 'waves'} watered. Homework brings the sun.`
    : info.last
      ? `Wave ${info.wave} · Words to keep fresh. Your ${plant} is watered for today.`
      : info.wave === 1
        ? `Wave 1 · Tricky. Your ${plant} got its first water.`
        : `Wave ${info.wave} · ${info.wave === 2 ? 'Quick check' : 'Words to keep fresh'}. More water for your ${plant}.`;
  const under = isBonus || info.last || practice ? null
    : info.wave === 1 ? `The rest gets easier · about ${info.minutesLeft} min left`
    : `About ${info.minutesLeft} min left`;
  const most = Math.max(1, ...info.parts.map((p) => p.minutes));

  return (
    <AuroraBackground>
    <Animated.View style={{ flex: 1, opacity: fade, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
      {/* Tap anywhere above the buttons skips to the end */}
      <Pressable style={{ flex: 1, alignItems: 'center', gap: 6 }} onPress={() => setSkip(true)}
        accessibilityHint="Skips the animation">
        <Text accessibilityRole="header" style={{ fontSize: 32, fontWeight: '700', letterSpacing: -0.5, color: c.ink, textAlign: 'center' }}>{title}</Text>
        <Text style={{ fontSize: 16, color: c.textSecondary, textAlign: 'center' }}>{sub}</Text>

        {/* The scene in a glass panel (330 × 300, radius 40) with a soft green glow */}
        <Glass radius={40} style={{ marginTop: 14, width: 330, height: 300, alignItems: 'center', justifyContent: 'center' }}>
        <View pointerEvents="none" style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 40,
          backgroundImage: dark ? 'radial-gradient(circle at 50% 62%, rgba(124,227,166,0.22), transparent 62%)' : 'radial-gradient(circle at 50% 62%, rgba(255,255,255,0.7), transparent 62%)',
        }} />
        <View accessible accessibilityLabel={warrior
          ? (isBonus ? 'Bonus loot' : `${done} of ${info.parts.length} hits landed`)
          : (isBonus ? 'The plant in the sun' : `${done} of ${info.parts.length} watered`)}>
          {warrior ? (
            <Training parts={info.parts} done={done} stage={info.growth.stage} pop={pop} scale={1.25}
              boss={!!boss} gear={boss?.gear ?? []}
              from={isBonus ? done : Math.max(0, done - 1)} skip={skip} onLanded={() => setLanded(true)} test={practice} />
          ) : (
          <PlantWatering parts={info.parts} done={done} art={info.growth.art} tree={info.growth.companion === 'plant' && info.growth.stage === 5} pop={pop} scale={1.25}
            buds={info.exam ? earnedGear(info.exam.after) : null} budKind={info.growth.stage <= 2 ? 'dew' : 'bud'}
            from={isBonus ? done : Math.max(0, done - 1)} skip={skip} onLanded={() => setLanded(true)} test={practice} />
          )}
          {showSparkle && (
            <Animated.Text style={{
              position: 'absolute', top: 6, right: 10, fontSize: 34,
              opacity: sparkle, transform: [{ scale: sparkle.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
            }}>
              {isBonus ? (warrior ? '🎁' : '☀️') : '✨'}
            </Animated.Text>
          )}
        </View>
        </Glass>

        {/* The day's drops, sized by effort (not after the bonus: no meter, nothing to fail) */}
        {!isBonus && !warrior && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: 14 }}>
            {info.parts.filter((p) => !p.homework).map((p, i) => (
              <SymbolView key={i} name={p.done ? 'drop.fill' : 'drop'}
                size={DROP.min + (DROP.max - DROP.min) * (p.minutes / most)}
                tintColor={p.done ? c.dropFull : c.dropEmpty} />
            ))}
          </View>
        )}
        {info.exam && <ReadyGain g={info.exam} boss={warrior} />}
        {under && <Text style={{ fontSize: 15, color: c.textSecondary, marginTop: 10 }}>{under}</Text>}

        {/* Progress chips: hidden when 0 */}
        {!isBonus && (info.rescued > 0 || info.gained > 0 || !!info.exam?.earned.length) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 }}>
            {/* A gear checkpoint crossed tonight (announced once) */}
            {info.exam?.earned.map((k) => (
              <View key={k} style={{ backgroundColor: c.goodBg, borderWidth: 1, borderColor: c.goodEdge, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.goodText }}>{gearLabel(k, !warrior)} earned ✓</Text>
              </View>
            ))}
            {info.rescued > 0 && (
              <View style={{ backgroundColor: c.goodBg, borderWidth: 1, borderColor: c.goodEdge, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.goodText }}>{info.rescued} {info.rescued === 1 ? 'word' : 'words'} rescued</Text>
              </View>
            )}
            {info.gained > 0 && (
              <Glass radius={10} blur={false} style={{ paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.textSecondary }}>+{info.gained} remembered</Text>
              </Glass>
            )}
          </View>
        )}
      </Pressable>

      {/* One button; everything else is quiet */}
      <View style={{ gap: 8 }}>
        <GlowButton label={info.next ? `Next: ${info.next}` : 'Done'} size="lg" onPress={info.next ? onNext : onDone} />
        {info.next ? (
          <Pressable onPress={onDone} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>Done for now</Text>
          </Pressable>
        ) : bonus ? (
          <Pressable onPress={bonus.start} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>Optional: {bonus.label ?? 'easy words'} · {bonus.minutes} min</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
    </AuroraBackground>
  );
}
