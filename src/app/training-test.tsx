import { useCallback, useState } from 'react';
import { Animated, Pressable, ScrollView, Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton, capsule, chipStyle, chipText, glassCard } from '../components/glass/form';
import { CompanionScene } from '../components/home/growth-section';
import { TrainingLabel } from '../components/home/training';
import { WateringLabel } from '../components/home/watering';
import { PLACEHOLDER, STAGES, STEPS, type GrowthStep } from '../lib/growth';
import { CHECKPOINTS } from '../lib/exam-projection';
import { homeworkDoneToday } from '../lib/homework';
import { nav } from '../lib/nav';
import { today, type MeterPart } from '../lib/today';
import { todaysWaves } from '../lib/budget';
import { catchUpDay, catchUpSkipped } from '../lib/events';
import { allWords } from '../lib/groups';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Dev only (Settings → Developer tools → Test the warrior and plant): the Home scene with pretend waves and
// homework, so you can watch each hit and the dummy (or exam boss) fall, or each drop pour and the
// sun come out for the plant, without studying. Nothing is saved: Home's own hits, pours and sun
// aren't marked as seen. Also shows what Home thinks of today.

type Homework = 'none' | 'left' | 'done';

export default function TrainingTest() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [waves, setWaves] = useState(3);
  const [done, setDone] = useState(0);
  const [homework, setHomework] = useState<Homework>('left');
  const [plant, setPlant] = useState(false);
  const [boss, setBoss] = useState(false);
  const [gear, setGear] = useState(0); // earned gear (exam window)
  const [stage, setStage] = useState(1);
  const [step, setStep] = useState<GrowthStep>(0); // the small step inside stage 1
  const [run, setRun] = useState(0); // remounts the scene on Reset
  const [pop] = useState(() => new Animated.Value(1));

  // Home's real numbers right now
  const [real, setReal] = useState<string>('');
  useFocusEffect(useCallback(() => {
    const t = today();
    const w = todaysWaves(allWords());
    const bonusLeft = w.leftover.length + w.bonus.length;
    const hw = homeworkDoneToday();
    setReal([
      `Waves: ${t.wavesDone} of ${t.meter.length} done`,
      `Next card: ${t.next.kind}`,
      `Homework session finished today: ${hw ? 'yes' : 'no'}`,
      `Dummy down on Home: ${t.finished ? 'yes ✓' : 'no'}`,
      `Done card pills: ${t.optional.map((o) => o.label).join(', ') || 'none'}`,
      `Weekend catch-up: ${!catchUpDay() ? 'no (needs a Sat/Sun after a project or presentation in the last 7 days, and no busy night tonight)' : catchUpSkipped() ? 'skipped today' : bonusLeft === 0 ? 'yes, but no words waited, so there\u2019s nothing to catch up' : `yes · ${bonusLeft} words waiting`}`,
    ].join('\n'));
  }, []));

  // As on Home: homework (if any) is the gold part first, then the waves
  const waveParts: MeterPart[] = Array.from({ length: waves }, (_, i) => ({
    wave: (i + 1) as 1 | 2 | 3, cards: 8, left: i < done ? 0 : 8, minutes: 3 + i, done: i < done,
  }));
  const hwPart: MeterPart | null = homework === 'none' ? null
    : { wave: 1, homework: true, cards: 12, left: homework === 'done' ? 0 : 12, minutes: 8, done: homework === 'done' };
  const parts = hwPart ? [hwPart, ...waveParts] : waveParts;
  const sceneDone = done + (homework === 'done' ? 1 : 0);
  // The same rule as today().finished: every wave done, and homework not still waiting
  const finished = done >= waves && homework !== 'left' && (waves > 0 || homework === 'done');

  function reset() {
    setDone(0);
    if (homework === 'done') setHomework('left');
    setRun((n) => n + 1);
  }

  const label = { ...typography.label, color: c.muted } as const;
  const chip = (text: string, on: boolean, onPress: () => void) => (
    <Pressable key={text} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={[chipStyle(c, on), { paddingHorizontal: 14, paddingVertical: 8 }]}>
      <Text style={chipText(c, on)}>{text}</Text>
    </Pressable>
  );

  return (
    <AuroraBackground>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32, gap: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Growth test</Text>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>

        {/* The scene, exactly as on Home (a thin line shows where it ends) */}
        <View style={{ alignItems: 'center', gap: 4 }}>
          <View style={{ alignSelf: 'stretch', borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.hairline }}>
            <CompanionScene key={`${plant ? 'p' : 'w'}${run}`} companion={plant ? 'plant' : 'warrior'} stage={stage} step={stage === 1 ? step : null}
              art={PLACEHOLDER.plant[stage - 1]} parts={parts} done={sceneDone} pop={pop} from={0} finished={finished} test
              buds={boss ? CHECKPOINTS.map((_, i) => i < gear) : null} />
          </View>
          {plant ? <WateringLabel parts={parts} done={sceneDone} />
            : <TrainingLabel parts={parts} done={sceneDone} boss={boss} finished={finished} />}
        </View>

        <View style={{ gap: 10 }}>
          <GlowButton label={done < waves ? `Finish wave ${done + 1}` : 'All waves done ✓'} icon="bolt.fill"
            disabled={done >= waves} onPress={() => setDone((n) => Math.min(waves, n + 1))} />
          <Pressable onPress={() => setHomework('done')} disabled={homework !== 'left'} accessibilityRole="button"
            style={(st) => [capsule(c)(st), { opacity: homework === 'left' ? 1 : 0.45 }]}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
              {homework === 'left' ? 'Finish homework' : homework === 'done' ? 'Homework done ✓' : 'No homework tonight'}
            </Text>
          </Pressable>
          <Pressable onPress={reset} accessibilityRole="button" style={capsule(c)}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{plant ? 'Reset (dry soil, sun hidden)' : 'Reset (dummy stands up)'}</Text>
          </Pressable>
        </View>

        <View style={[glassCard(c), { gap: 12 }]}>
          <Text style={label}>WHAT GROWS</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {chip('Warrior', !plant, () => { setPlant(false); reset(); })}
            {chip('Plant', plant, () => { setPlant(true); reset(); })}
          </View>
          <Text style={label}>WAVES TONIGHT</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[1, 2, 3].map((n) => chip(String(n), waves === n, () => { setWaves(n); setDone(0); setRun((r) => r + 1); }))}
          </View>
          <Text style={label}>HOMEWORK</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {chip('Waiting', homework === 'left', () => { setHomework('left'); setRun((r) => r + 1); })}
            {chip('None tonight', homework === 'none', () => { setHomework('none'); setRun((r) => r + 1); })}
          </View>
          <Text style={label}>STAGE</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {STAGES.map((s, i) => chip(plant ? s.plant[0] : s.warrior[0], stage === i + 1, () => setStage(i + 1)))}
          </View>
          {stage === 1 && <>
            <Text style={label}>WORDS SAFE FOR A WEEK</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {STEPS.map((s, i) => chip(String(s.min), step === i, () => setStep(i as GrowthStep)))}
            </View>
          </>}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{plant ? 'Exam window (buds or dew drops)' : 'Exam boss instead of the dummy'}</Text>
            <Switch value={boss} onValueChange={(on) => { setBoss(on); setRun((r) => r + 1); setDone(0); }} accessibilityLabel="Exam boss" />
          </View>
          {boss && <>
            <Text style={label}>EARNED GEAR</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[0, 1, 2, 3, 4].map((n) => chip(String(n), gear === n, () => setGear(n)))}
            </View>
          </>}
        </View>

        <View style={[glassCard(c), { gap: 6 }]}>
          <Text style={label}>HOME RIGHT NOW (REAL)</Text>
          <Text selectable style={{ ...textStyle.small, color: c.textSecondary }}>{real}</Text>
        </View>
      </ScrollView>
    </AuroraBackground>
  );
}
