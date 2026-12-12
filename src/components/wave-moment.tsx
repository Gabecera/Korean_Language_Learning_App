import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { primaryButton, primaryText, useTheme } from '../constants/colors';
import { CHECKPOINTS, earnedGear, type TonightGain } from '../lib/exam-projection';
import type { Growth } from '../lib/growth';
import type { MeterPart } from '../lib/today';
import { PlantWatering } from './home/watering';
import { ReadyGain } from './ready-gain';

// The end-of-wave moment (screen 16, docs/plans/simple-home-and-add.md "End-of-wave moment").
// After each required wave of Today's review: title, the can pouring this wave's drop into the
// pot (about 1.2 s; tap anywhere to skip; Reduce Motion = no fall), the drops row sized by effort,
// progress chips, one button. After the optional bonus wave: sunshine only, nothing to fail.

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
};

const TITLES: Record<1 | 2 | 3, string> = { 1: 'Hardest part done ✓', 2: 'Quick check done ✓', 3: 'Keep fresh done ✓' };
const DROP = { min: 22, max: 40 };

export function WaveMoment({ info, onNext, onDone, bonus }: {
  info: WaveMomentInfo;
  onNext: () => void;              // next wave (or Done after the last)
  onDone: () => void;              // "Done for now" / Done
  bonus: { minutes: number; start: () => void } | null; // after the last wave: "Optional: easy words"
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [skip, setSkip] = useState(false);
  const [landed, setLanded] = useState(false);
  const [pop] = useState(() => new Animated.Value(1));
  const [fade] = useState(() => new Animated.Value(0));
  const [sparkle] = useState(() => new Animated.Value(0));
  const isBonus = info.wave === 4;
  const done = info.parts.filter((p) => p.done).length;
  const plant = info.growth.name[1].toLowerCase();

  // The screen fades in; with Reduce Motion that's all that moves
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [fade]);

  // After the last wave (and the bonus): a short sparkle once the water has landed
  const showSparkle = info.last || isBonus;
  useEffect(() => {
    if (!showSparkle || !(landed || skip || isBonus)) return; // the bonus has no pour: sun right away
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { sparkle.setValue(1); return; }
      Animated.spring(sparkle, { toValue: 1, useNativeDriver: true, damping: 10, stiffness: 180 }).start();
    });
  }, [showSparkle, landed, skip, isBonus, sparkle]);

  const title = isBonus ? 'Bonus done ✓' : info.last ? 'Watered today ✓' : TITLES[info.wave as 1 | 2 | 3];
  const sub = isBonus
    ? `Extra sunshine for your ${plant}. Nothing more needed tonight.`
    : info.last
      ? `Wave ${info.wave} · Keep fresh. Your ${plant} is watered for today.`
      : info.wave === 1
        ? `Wave 1 · Tricky. Your ${plant} got its first water.`
        : `Wave ${info.wave} · ${info.wave === 2 ? 'Quick check' : 'Keep fresh'}. More water for your ${plant}.`;
  const under = isBonus || info.last ? null
    : info.wave === 1 ? `The rest gets easier · about ${info.minutesLeft} min left`
    : `About ${info.minutesLeft} min left`;
  const most = Math.max(1, ...info.parts.map((p) => p.minutes));

  return (
    <Animated.View style={{ flex: 1, opacity: fade, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 12, paddingHorizontal: 20, backgroundColor: c.background }}>
      {/* Tap anywhere above the buttons skips to the end */}
      <Pressable style={{ flex: 1, alignItems: 'center', gap: 6 }} onPress={() => setSkip(true)}
        accessibilityHint="Skips the animation">
        <Text accessibilityRole="header" style={{ fontSize: 32, fontWeight: '800', color: c.ink, textAlign: 'center' }}>{title}</Text>
        <Text style={{ fontSize: 16, color: c.textSecondary, textAlign: 'center' }}>{sub}</Text>

        <View style={{ marginTop: 16 }} accessible accessibilityLabel={isBonus ? 'The plant in the sun' : `${done} of ${info.parts.length} waves watered`}>
          <PlantWatering parts={info.parts} done={done} art={info.growth.art} pop={pop} scale={1.3}
            buds={info.exam ? earnedGear(info.exam.after) : null} budKind={info.growth.stage <= 2 ? 'dew' : 'bud'}
            from={isBonus ? done : Math.max(0, done - 1)} skip={skip} onLanded={() => setLanded(true)} />
          {showSparkle && (
            <Animated.Text style={{
              position: 'absolute', top: 6, right: 10, fontSize: 34,
              opacity: sparkle, transform: [{ scale: sparkle.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
            }}>
              {isBonus ? '☀️' : '✨'}
            </Animated.Text>
          )}
        </View>

        {/* The day's drops, sized by effort (not after the bonus: no meter, nothing to fail) */}
        {!isBonus && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 18, marginTop: 18 }}>
            {info.parts.map((p) => (
              <SymbolView key={p.wave} name={p.done ? 'drop.fill' : 'drop'}
                size={DROP.min + (DROP.max - DROP.min) * (p.minutes / most)}
                tintColor={p.done ? c.dropFull : c.dropEmpty} />
            ))}
          </View>
        )}
        {info.exam && <ReadyGain g={info.exam} />}
        {under && <Text style={{ fontSize: 15, color: c.textSecondary, marginTop: 10 }}>{under}</Text>}

        {/* Progress chips: hidden when 0 */}
        {!isBonus && (info.rescued > 0 || info.gained > 0 || !!info.exam?.earned.length) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 }}>
            {/* A gear checkpoint crossed tonight (announced once) */}
            {info.exam?.earned.map((k) => (
              <View key={k} style={{ backgroundColor: c.chipBg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.chipText }}>{CHECKPOINTS.find((cp) => cp.key === k)!.label} earned ✓</Text>
              </View>
            ))}
            {info.rescued > 0 && (
              <View style={{ backgroundColor: c.chipBg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.chipText }}>{info.rescued} {info.rescued === 1 ? 'word' : 'words'} rescued</Text>
              </View>
            )}
            {info.gained > 0 && (
              <View style={{ backgroundColor: c.raised, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.textSecondary }}>+{info.gained} remembered</Text>
              </View>
            )}
          </View>
        )}
      </Pressable>

      {/* One button; everything else is quiet */}
      <View style={{ gap: 12 }}>
        <Pressable onPress={info.next ? onNext : onDone} accessibilityRole="button" style={({ pressed }) => [primaryButton(c), { opacity: pressed ? 0.85 : 1 }]}>
          <Text style={primaryText(c)}>{info.next ? `Next: ${info.next}` : 'Done'}</Text>
        </Pressable>
        {info.next ? (
          <Pressable onPress={onDone} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>Done for now</Text>
          </Pressable>
        ) : bonus ? (
          <Pressable onPress={bonus.start} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>Optional: easy words · {bonus.minutes} min</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}
