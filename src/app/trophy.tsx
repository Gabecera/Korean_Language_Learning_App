import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { GearRow } from '../components/exam-gear';
import { Training } from '../components/home/training';
import { PlantWatering } from '../components/home/watering';
import { TrophyCup } from '../components/trophy-cup';
import { examTitle } from '../lib/exam-status';
import { getExam } from '../lib/exams';
import { growth, PLACEHOLDER } from '../lib/growth';
import type { Companion } from '../lib/settings';
import { nav } from '../lib/nav';
import type { MeterPart } from '../lib/today';
import { markTrophySeen, tierFor, trophyFor, type TrophyTier } from '../lib/trophy';

// The exam trophy moment (docs/plans/warrior-trophy.md), opened once from Home after a midterm, final
// or other exam: the trophy springs in with sparkles, the warrior stands over the fallen boss (plant:
// watered in the sun), "143 of 150 words ready on exam day · 95%", the gear earned, one button.
// /trophy?exam=<id>, or (dev test) /trophy?test=1&tier=gold&companion=warrior: nothing saved.

const SPARKLES = [{ x: -70, y: 10 }, { x: 72, y: 0 }, { x: -56, y: 92 }, { x: 64, y: 86 }];
const DONE_PART: MeterPart[] = [{ wave: 1, cards: 1, left: 0, minutes: 1, done: true }];
const TEST_SHARE: Record<TrophyTier, number> = { gold: 0.96, silver: 0.88, bronze: 0.74, ribbon: 0.55 };

export default function TrophyScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ exam?: string; test?: string; tier?: TrophyTier; companion?: Companion }>();
  const test = params.test === '1';
  const g = growth();
  const companion: Companion = test && params.companion ? params.companion : g.companion;
  const [t] = useState(() => {
    if (test) {
      const share = TEST_SHARE[params.tier ?? 'gold'];
      return { name: 'Midterm', tier: tierFor(share), total: 150, ready: Math.round(share * 150), share };
    }
    const e = params.exam ? getExam(params.exam) : null;
    const tr = e ? trophyFor(e) : null;
    return tr ? { name: examTitle(tr.exam), tier: tr.tier, total: tr.total, ready: tr.ready, share: tr.share } : null;
  });

  // Shown once: marked as soon as it opens (so it never comes back, however it's closed)
  useEffect(() => { if (!test && params.exam) markTrophySeen(params.exam); }, [test, params.exam]);

  // The cup springs in, then the sparkles; Reduce Motion = everything simply there
  const [cup] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { cup.setValue(1); shine.setValue(1); return; }
      Animated.sequence([
        Animated.delay(250),
        Animated.spring(cup, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 140 }),
      ]).start(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Animated.loop(Animated.sequence([
          Animated.timing(shine, { toValue: 1, duration: 700, useNativeDriver: true }),
          Animated.timing(shine, { toValue: 0.35, duration: 900, useNativeDriver: true }),
        ]), { iterations: 3 }).start(() => shine.setValue(1));
      });
    });
  }, [cup, shine]);
  const [pop] = useState(() => new Animated.Value(1));

  if (!t) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}>
          <Text style={{ fontSize: 17, color: c.ink }}>This trophy isn’t available.</Text>
          <GlowButton label="Close" onPress={() => nav.back()} />
        </View>
      </AuroraBackground>
    );
  }

  const won = t.tier !== 'ribbon';
  const title = won ? (companion === 'warrior' ? `${t.name} boss defeated!` : `${t.name} done! 수고했어요`) : `${t.name} done ✓`;
  const pct = Math.round(t.share * 100);
  const line = `${t.ready} of ${t.total} words ready on exam day · ${pct}%`;
  const sub = t.tier === 'gold' ? 'Gold trophy. You reached the goal.'
    : t.tier === 'silver' ? 'Silver trophy. So close to the goal.'
    : t.tier === 'bronze' ? 'Bronze trophy. A solid exam.'
    : 'Finisher ribbon. You saw it through.';
  const stage = test ? 5 : g.stage;

  return (
    <AuroraBackground>
      <View style={{ flex: 1, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
        <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word"
            style={{ fontSize: 32, fontWeight: '700', letterSpacing: -0.5, color: c.ink, textAlign: 'center' }}>{title}</Text>
          <Text style={{ fontSize: 16, color: c.textSecondary, textAlign: 'center' }}>{sub}</Text>

          {/* The trophy, springing in, with a few sparkles around it */}
          <View accessible accessibilityLabel={`${sub} ${line}`} style={{ marginTop: 16, alignItems: 'center', justifyContent: 'center', height: 150 }}>
            {SPARKLES.map((s, i) => (
              <Animated.View key={i} style={{ position: 'absolute', transform: [{ translateX: s.x }, { translateY: s.y - 60 }], opacity: shine }}>
                <SymbolView name="sparkle" size={i % 2 ? 16 : 22} tintColor={won ? '#F2C14E' : c.drop} />
              </Animated.View>
            ))}
            <Animated.View style={{ opacity: cup, transform: [{ scale: cup.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }}>
              <TrophyCup tier={t.tier} size={140} />
            </Animated.View>
          </View>
          <Text style={{ marginTop: 6, fontSize: 15, fontWeight: '600', color: won ? c.goodText : c.textSecondary }}>{line}</Text>

          {/* The scene: the warrior over the fallen boss, or the plant watered in the sun */}
          <Glass radius={32} style={{ marginTop: 14, width: 300, height: 210, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {companion === 'warrior' ? (
              <Training parts={DONE_PART} done={1} stage={stage} pop={pop} from={1} boss finished test />
            ) : (
              <PlantWatering parts={DONE_PART} done={1} art={PLACEHOLDER.plant[stage - 1]} tree={stage === 5} pop={pop} from={1} test />
            )}
          </Glass>

          <View style={{ marginTop: 14, alignSelf: 'stretch' }}>
            <GearRow share={t.share} plant={companion === 'plant'} />
          </View>
        </View>

        <GlowButton label="Put it on the shelf" icon="trophy.fill" size="lg" onPress={() => nav.back()} />
      </View>
    </AuroraBackground>
  );
}
