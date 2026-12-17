import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, View } from 'react-native';

import { useTheme } from '../constants/colors';
import { CHECKPOINTS, pctNum, type TonightGain } from '../lib/exam-projection';
import { t } from '../lib/i18n';
import { Text, AnimatedText } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Once a night on "Watered today ✓" during an exam window (Part 3c-4, screen 23): "Midterm expected grade" (the expected score with what's scheduled, bot findings Batch 4),
// the bar with tonight's gain in light green, "+6% tonight" popping above it, "78% → 84%" counting up.
// Bar + number move over 0.7 s, the pop fades after 2 s. Reduce Motion = the final state.
const MOVE_MS = 700;
const POP_MS = 2000;

const KIND: Record<string, string> = { midterm: t('Midterm', '중간고사'), final: t('Final', '기말고사'), quiz: t('Quiz', '퀴즈') };

export function ReadyGain({ g, boss = false }: { g: TonightGain; boss?: boolean }) {
  if (boss) return <BossHealth g={g} />;
  return <ReadyBar g={g} />;
}

function ReadyBar({ g }: { g: TonightGain }) {
  const c = useTheme();
  const from = pctNum(g.before);
  const to = pctNum(g.after);
  const [move] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(from);

  useEffect(() => {
    const id = move.addListener(({ value }) => setShown(Math.round(from + (to - from) * value)));
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        move.setValue(1);
        pop.setValue(1);
        return;
      }
      Animated.sequence([
        Animated.delay(300),
        Animated.parallel([
          Animated.timing(move, { toValue: 1, duration: MOVE_MS, useNativeDriver: false }),
          Animated.timing(pop, { toValue: 1, duration: 200, useNativeDriver: false }),
        ]),
        Animated.delay(POP_MS),
        Animated.timing(pop, { toValue: 0, duration: 400, useNativeDriver: false }),
      ]).start();
    });
    return () => move.removeListener(id);
  }, [move, pop, from, to]);

  const name = KIND[g.exam.kind] ?? g.exam.name;
  const gainLeft = `${g.before * 100}%` as const;
  const gainWidth = move.interpolate({ inputRange: [0, 1], outputRange: ['0%', `${(g.after - g.before) * 100}%`] });

  return (
    <View style={{ alignSelf: 'stretch', gap: 6, marginTop: 14 }} accessible
      accessibilityLabel={t(`${name} expected Grade: ${from}% to ${to}%, plus ${to - from}% tonight`, `${name} 예상 성적: ${from}%에서 ${to}%로, 오늘 밤 +${to - from}%`)}>
      {/* "+6% tonight" pops above the gain */}
      <View style={{ height: 18 }}>
        <AnimatedText style={{
          position: 'absolute', left: `${Math.min(80, g.before * 100)}%`, ...textStyle.small, fontFamily: font.semibold, color: c.good,
          opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
        }}>
          {t(`+${to - from}% tonight`, `오늘 밤 +${to - from}%`)}
        </AnimatedText>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: gainLeft, backgroundColor: c.good }} />
        <Animated.View style={{ position: 'absolute', left: gainLeft, top: 0, bottom: 0, width: gainWidth, backgroundColor: c.good, opacity: 0.45 }} />
        {CHECKPOINTS.map((cp) => (
          <View key={cp.key} style={{ position: 'absolute', left: `${cp.at * 100}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: c.auroraBase, opacity: 0.6 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`${name} expected Grade`, `${name} 예상 성적`)}</Text>
        <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'] }}>{from}% → {shown}%</Text>
      </View>
    </View>
  );
}

// The Warrior's version (docs/plans/warrior-companion.md §4): "Midterm boss" health = 100% − Expected now.
// The red bar drops to tonight's health right away; a white damage trail drains after it (0.7 s),
// "-6% tonight" pops, "24% → 18%" counts down. Reduce Motion = the final state.
function BossHealth({ g }: { g: TonightGain }) {
  const c = useTheme();
  const from = Math.round((1 - g.before) * 100);
  const to = Math.round((1 - g.after) * 100);
  const [move] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(from);

  useEffect(() => {
    const id = move.addListener(({ value }) => setShown(Math.round(from + (to - from) * value)));
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        move.setValue(1);
        pop.setValue(1);
        return;
      }
      Animated.sequence([
        Animated.delay(450),
        Animated.parallel([
          Animated.timing(move, { toValue: 1, duration: MOVE_MS, useNativeDriver: false }),
          Animated.timing(pop, { toValue: 1, duration: 200, useNativeDriver: false }),
        ]),
        Animated.delay(POP_MS),
        Animated.timing(pop, { toValue: 0, duration: 400, useNativeDriver: false }),
      ]).start();
    });
    return () => move.removeListener(id);
  }, [move, pop, from, to]);

  const name = KIND[g.exam.kind] ?? g.exam.name;
  const trail = move.interpolate({ inputRange: [0, 1], outputRange: [`${(1 - g.before) * 100}%`, `${(1 - g.after) * 100}%`] });

  return (
    <View style={{ alignSelf: 'stretch', gap: 6, marginTop: 14 }} accessible
      accessibilityLabel={t(`${name} boss health: ${from}% to ${to}%, minus ${from - to}% tonight`, `${name} 보스 체력: ${from}%에서 ${to}%로, 오늘 밤 -${from - to}%`)}>
      <View style={{ height: 18 }}>
        <AnimatedText style={{
          position: 'absolute', left: `${Math.min(75, (1 - g.before) * 100)}%`, ...textStyle.small, fontFamily: font.semibold, color: c.foe,
          opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
        }}>
          {t(`-${from - to}% tonight`, `오늘 밤 -${from - to}%`)}
        </AnimatedText>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
        {/* damage trail (white) behind the health (red) */}
        <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: trail, backgroundColor: '#FFFFFF', opacity: 0.85 }} />
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${(1 - g.after) * 100}%`, backgroundColor: c.foe }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`${name} boss`, `${name} 보스`)}</Text>
        <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'] }}>{from}% → {shown}%</Text>
      </View>
    </View>
  );
}
