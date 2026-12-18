import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { glassInput } from '../components/glass/form';
import { GearRow } from '../components/exam-gear';
import { Training } from '../components/home/training';
import { PlantWatering } from '../components/home/watering';
import { TrophyCup } from '../components/trophy-cup';
import { examTitle } from '../lib/exam-status';
import { getExam } from '../lib/exams';
import { pct } from '../lib/exam-projection';
import { growth, PLACEHOLDER } from '../lib/growth';
import type { Companion } from '../lib/settings';
import { nav } from '../lib/nav';
import { t as tr } from '../lib/i18n';
import type { MeterPart } from '../lib/today';
import { markTrophySeen, saveExamScore, tierFor, trophyBasisLine, trophyFor, type Trophy, type TrophyTier } from '../lib/trophy';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The exam trophy moment (docs/plans/warrior-trophy.md), opened once from Home after a midterm, final
// or other exam: the trophy springs in with sparkles, the warrior stands over the fallen boss (plant:
// watered in the sun), "Your grade 82%" / "Expected 88%", the gear earned, one button.
// Before it (bot findings Batch 4), once: "How did it go? Enter your grade (optional)" with Skip; the
// score picks the tier, else the expected score on exam day.
// /trophy?exam=<id>, or (dev test) /trophy?test=1&tier=gold&companion=warrior&ask=1: nothing saved.

const SPARKLES = [{ x: -70, y: 10 }, { x: 72, y: 0 }, { x: -56, y: 92 }, { x: 64, y: 86 }];
const DONE_PART: MeterPart[] = [{ wave: 1, cards: 1, left: 0, minutes: 1, done: true }];
const TEST_SHARE: Record<TrophyTier, number> = { gold: 0.96, silver: 0.88, bronze: 0.74, ribbon: 0.55 };

export default function TrophyScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ exam?: string; test?: string; tier?: TrophyTier; companion?: Companion; ask?: string }>();
  const test = params.test === '1';
  const g = growth();
  const companion: Companion = test && params.companion ? params.companion : g.companion;
  type Shown = Pick<Trophy, 'tier' | 'basis' | 'value' | 'expected' | 'ready' | 'words'> & { name: string };
  const load = (): Shown | null => {
    if (test) {
      const share = TEST_SHARE[params.tier ?? 'gold'];
      return { name: tr('Midterm', '중간고사'), tier: tierFor(share), basis: 'expected', value: share, expected: share, words: 150, ready: Math.round(share * 150) };
    }
    const e = params.exam ? getExam(params.exam) : null;
    const found = e ? trophyFor(e) : null;
    return found ? { ...found, name: examTitle(found.exam) } : null;
  };
  const [t, setT] = useState(load);
  // Ask for the real score first, once (the trophy is marked seen as it opens), unless it's in already
  const [asking, setAsking] = useState(() => (test ? params.ask === '1' : !!t && t.basis === 'expected'));
  const [score, setScore] = useState('');
  const scoreValue = score.trim() === '' ? null : Math.min(100, Number(score));
  function finishAsking(save: boolean) {
    Keyboard.dismiss();
    if (save && scoreValue !== null) {
      if (test) setT((x) => x && { ...x, basis: 'score', value: scoreValue / 100, tier: tierFor(scoreValue / 100) });
      else if (params.exam) {
        saveExamScore(params.exam, scoreValue);
        setT(load());
      }
    }
    setAsking(false);
  }

  // Shown once: marked as soon as it opens (so it never comes back, however it's closed)
  useEffect(() => { if (!test && params.exam) markTrophySeen(params.exam); }, [test, params.exam]);

  // The cup springs in, then the sparkles; Reduce Motion = everything simply there
  const [cup] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (asking) return;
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
  }, [cup, shine, asking]);
  const [pop] = useState(() => new Animated.Value(1));

  if (!t) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{tr('This trophy isn’t available.', '이 트로피는 볼 수 없어요.')}</Text>
          <GlowButton label={tr('Close', '닫기')} onPress={() => nav.back()} />
        </View>
      </AuroraBackground>
    );
  }

  if (asking) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 12, paddingHorizontal: 20, gap: 16 }}>
          <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word"
              style={{ ...textStyle.title, letterSpacing: -0.5, color: c.ink, textAlign: 'center' }}>{tr(`${t.name} done. How did it go?`, `${t.name} 끝! 어땠어요?`)}</Text>
            <Glass radius={26} style={{ padding: 18, gap: 12 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Enter your Grade (optional)', '점수 입력 (선택)')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TextInput value={score} onChangeText={(x) => setScore(x.replace(/[^0-9]/g, '').slice(0, 3))} placeholder="82"
                  placeholderTextColor={c.muted} keyboardType="number-pad" autoFocus accessibilityLabel={tr('Your Grade in percent', '내 성적 (퍼센트)')}
                  returnKeyType="done" onSubmitEditing={() => finishAsking(true)} style={[glassInput(c), { flex: 1, ...textStyle.heading, fontFamily: font.regular }]} />
                <Text style={{ ...textStyle.heading, fontFamily: font.regular, color: c.textSecondary }}>%</Text>
              </View>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {tr(`Your trophy uses it. Without it, the trophy uses your expected Grade: ${pct(t.expected)}.`, `트로피에 쓰여요. 없으면 예상 성적(${pct(t.expected)})로 정해져요.`)}
              </Text>
            </Glass>
          </View>
          <GlowButton label={tr('Save Grade', '점수 저장')} size="lg" disabled={scoreValue === null} onPress={() => finishAsking(true)} />
          <Pressable onPress={() => finishAsking(false)} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', padding: 8 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{tr('Skip', '건너뛰기')}</Text>
          </Pressable>
        </View>
      </AuroraBackground>
    );
  }

  const won = t.tier !== 'ribbon';
  const title = won
    ? (companion === 'warrior' ? tr(`${t.name} boss defeated!`, `${t.name} 보스 격파!`) : tr(`${t.name} done! Great work`, `${t.name} 끝! 수고했어요`))
    : tr(`${t.name} done ✓`, `${t.name} 끝 ✓`);
  const line = trophyBasisLine(t);
  const solid = tr(`${t.ready} of ${t.words} words solid on exam day${t.basis === 'score' ? ` · expected ${pct(t.expected)}` : ''}`,
    `시험 날 단어 ${t.words}개 중 ${t.ready}개 확실${t.basis === 'score' ? ` · 예상 ${pct(t.expected)}` : ''}`);
  const sub = t.tier === 'gold' ? tr('Gold trophy. You reached the goal.', '금 트로피. 목표를 달성했어요.')
    : t.tier === 'silver' ? tr('Silver trophy. So close to the goal.', '은 트로피. 목표에 거의 다 왔어요.')
    : t.tier === 'bronze' ? tr('Bronze trophy. A solid exam.', '동 트로피. 탄탄한 시험이었어요.')
    : tr('Finisher ribbon. You saw it through.', '완주 리본. 끝까지 해냈어요.');
  const stage = test ? 5 : g.stage;
  const step = test ? null : g.step;

  return (
    <AuroraBackground>
      <View style={{ flex: 1, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
        <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word"
            style={{ ...textStyle.title, letterSpacing: -0.5, color: c.ink, textAlign: 'center' }}>{title}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{sub}</Text>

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
          <Text style={{ ...textStyle.button, marginTop: 6, color: won ? c.goodText : c.textSecondary }}>{line}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{solid}</Text>

          {/* The scene: the warrior over the fallen boss, or the plant watered in the sun */}
          <Glass radius={32} style={{ marginTop: 14, width: 300, height: 210, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {companion === 'warrior' ? (
              <Training parts={DONE_PART} done={1} stage={stage} belt={step} pop={pop} from={1} boss finished test />
            ) : (
              <PlantWatering parts={DONE_PART} done={1} art={PLACEHOLDER.plant[stage - 1]} step={step} tree={stage === 5} pop={pop} from={1} test />
            )}
          </Glass>

          <View style={{ marginTop: 14, alignSelf: 'stretch' }}>
            <GearRow share={t.expected} plant={companion === 'plant'} />
          </View>
        </View>

        <GlowButton label={tr('Put it on the shelf', '선반에 올리기')} icon="trophy.fill" size="lg" onPress={() => nav.back()} />
      </View>
    </AuroraBackground>
  );
}
