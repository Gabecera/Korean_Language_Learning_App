import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Text, View, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Ellipse, Line, Path, Rect } from 'react-native-svg';

import { useTheme } from '../../constants/colors';
import type { GearKey } from '../../lib/exam-projection';
import { startOfToday } from '../../lib/scheduler';
import type { MeterPart } from '../../lib/today';
import { GearIcon } from '../exam-gear';
import { WarriorFigure } from './warrior-figure';

// The Warrior's daily scene (docs/plans/warrior-companion.md §2–4): the drawn warrior (warrior-figure.tsx) on
// the left, a training dummy on the right whose health is tonight's waves: one red segment per required
// wave, sized by minutes. A finished wave lands a hit: the warrior lunges, a spark and "-1" pop on the
// dummy, its segment drains (medium haptic). All waves done = the dummy tips over ("Foe defeated ✓").
// In an exam's window the Midterm/Final boss stands there instead (red, horns); it staggers but never
// falls (the boss is beaten on exam day), and the earned gear shows next to the warrior.
// Home plays a hit once per finished wave (localStorage `home.hitSeen`); the end-of-wave screen starts
// from `from` and can `skip`. Reduce Motion: no lunge, wobble or fall; segments just drain.
// Same 250 × 200 stage as the plant (watering.tsx), so Home and the moment place it the same way.

const W = 250;
const H = 200;
const FOE = { x: 150, w: 80, h: 120 };  // dummy/boss box (bottom-aligned to the stage)
const BAR = { w: 84, h: 9 };
const SEEN_KEY = 'home.hitSeen'; // "day:count": a hit plays once per finished wave

function readSeen(): number {
  const [day, count] = (localStorage.getItem(SEEN_KEY) ?? '').split(':').map(Number);
  return day === startOfToday() && Number.isFinite(count) ? count : 0;
}
function writeSeen(count: number) {
  localStorage.setItem(SEEN_KEY, `${startOfToday()}:${count}`);
}

// "2 hits left" / "Foe defeated ✓" (Home's line under the stats)
// finished = today's tasks are all done (Home: every wave + tonight's homework); default = every wave
export function trainingLine(parts: MeterPart[], done: number, boss: boolean, finished = parts.length > 0 && done >= parts.length): string {
  if (finished) return boss ? 'Boss down for tonight ✓' : 'Foe defeated ✓';
  if (parts.length === 0) return 'No foe today';
  if (done >= parts.length) return 'Homework left';
  if (parts.some((p) => p.homework && !p.done)) {
    const waves = parts.filter((p) => !p.homework && !p.done).length;
    return waves ? `Homework + ${waves} ${waves === 1 ? 'hit' : 'hits'} left` : 'Homework hit left';
  }
  const left = parts.length - done;
  return `${left} ${left === 1 ? 'hit' : 'hits'} left`;
}

export function TrainingLabel({ parts, done, boss, finished }: { parts: MeterPart[]; done: number; boss: boolean; finished?: boolean }) {
  const c = useTheme();
  const all = finished ?? (parts.length > 0 && done >= parts.length);
  return (
    <Text style={{ fontSize: 14, fontWeight: all ? '600' : '400', color: all ? c.goodText : c.textSecondary }}>
      {trainingLine(parts, done, boss, all)}
    </Text>
  );
}

function Dummy({ boss }: { boss: boolean }) {
  const dark = useColorScheme() === 'dark';
  const wood = dark ? '#A57A55' : '#8A5F3E';
  const sack = boss ? '#C9364A' : dark ? '#E2C79A' : '#D9B98C';
  const seam = boss ? '#8E1F30' : dark ? '#B99A6C' : '#B08F62';
  return (
    <Svg width={FOE.w} height={FOE.h} viewBox={`0 0 ${FOE.w} ${FOE.h}`}>
      {/* post and base */}
      <Rect x={37} y={50} width={6} height={64} rx={2} fill={wood} />
      <Rect x={22} y={112} width={36} height={6} rx={3} fill={wood} />
      {/* crossbar arms */}
      <Rect x={8} y={56} width={64} height={6} rx={3} fill={wood} />
      {/* body sack */}
      <Ellipse cx={40} cy={78} rx={20} ry={24} fill={sack} />
      <Line x1={40} y1={56} x2={40} y2={100} stroke={seam} strokeWidth={1.5} strokeDasharray="3 3" />
      <Line x1={24} y1={80} x2={56} y2={80} stroke={seam} strokeWidth={1.5} />
      {/* head */}
      <Circle cx={40} cy={34} r={15} fill={sack} />
      {boss ? (
        <>
          {/* horns and angry eyes */}
          <Path d="M28 24 L20 6 L34 20 Z" fill="#F4E6D0" />
          <Path d="M52 24 L60 6 L46 20 Z" fill="#F4E6D0" />
          <Path d="M31 31 L38 34" stroke="#2A0A10" strokeWidth={2.5} strokeLinecap="round" />
          <Path d="M49 31 L42 34" stroke="#2A0A10" strokeWidth={2.5} strokeLinecap="round" />
          <Circle cx={35} cy={36} r={2} fill="#FFE27A" />
          <Circle cx={45} cy={36} r={2} fill="#FFE27A" />
        </>
      ) : (
        <>
          {/* a painted target on the face */}
          <Circle cx={40} cy={34} r={8} fill="none" stroke={seam} strokeWidth={2} />
          <Circle cx={40} cy={34} r={2.5} fill={seam} />
        </>
      )}
    </Svg>
  );
}

export function Training({ parts, done, stage, pop, scale = 1, from, skip = false, onLanded, boss = false, gear = [], finished, test = false }: {
  parts: MeterPart[]; done: number; stage: number; pop: Animated.Value;
  scale?: number;          // 1 = Home size
  from?: number;           // finished waves already drained at the start (default: what Home last showed)
  skip?: boolean;          // jump to the end (tap to skip on the end-of-wave screen)
  onLanded?: () => void;   // the hit landed (or was skipped)
  boss?: boolean;          // exam window: the boss instead of the dummy
  gear?: GearKey[];        // earned gear, shown next to the warrior
  finished?: boolean;      // today's tasks are all done (Home: waves + homework); default = every wave done
  test?: boolean;          // dev test page: never marks Home's hits as seen
}) {
  const c = useTheme();
  const [landedState, setLanded] = useState(() => Math.min(done, from ?? readSeen()));
  const landed = skip ? done : Math.min(landedState, done);
  // Which parts are emptied: a snapshot of the done parts when the last hit / drop landed, so finishing
  // an earlier part (homework after the waves) never refills a later one while the new hit plays
  const doneKey = parts.map((p) => (p.done ? '1' : '0')).join('');
  const [emptied, setEmptied] = useState(() => {
    let left = Math.min(done, from ?? readSeen());
    return parts.map((p) => p.done && left-- > 0);
  });
  // Knocked down once today's tasks are done and the last hit has landed (the exam boss too:
  // down for tonight, back up tomorrow)
  const allDown = (finished ?? parts.length > 0) && landed >= parts.length;
  const [lunge] = useState(() => new Animated.Value(0));
  const [wobble] = useState(() => new Animated.Value(0));
  const [spark] = useState(() => new Animated.Value(0));
  const [tip] = useState(() => new Animated.Value(allDown ? 1 : 0));
  const hitFor = useRef(-1); // each hit runs once, even though `parts` is new on every render
  // The health lost by the last hit: a white chunk at the right end of the bar that shrinks away
  const minutesKey = parts.map((p) => p.minutes).join(',');
  const [damage, setDamage] = useState(0); // minutes
  const [dmg] = useState(() => new Animated.Value(0));

  // The dummy's pose follows allDown: it tips over just after the last hit lands (or as soon as the
  // last task, e.g. homework, is done), and stands up again on a new day. Skip / Reduce Motion = no fall.
  useEffect(() => {
    if (!allDown) { tip.setValue(0); return; }
    let stopped = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (stopped) return;
      if (reduce || skip) { tip.setValue(1); return; }
      Animated.sequence([
        Animated.delay(450),
        Animated.spring(tip, { toValue: 1, useNativeDriver: true, damping: 9, stiffness: 90 }),
      ]).start();
    });
    return () => { stopped = true; };
  }, [allDown, skip, tip]);

  useEffect(() => {
    if (done <= landed || hitFor.current === done) return;
    hitFor.current = done;
    const settle = (trail: boolean) => {
      const now = doneKey.split('').map((x) => x === '1');
      const mins = minutesKey.split(',').map(Number);
      const lost = now.reduce((n, d, i) => n + (d && !emptied[i] ? mins[i] : 0), 0);
      setLanded(done);
      setEmptied(now);
      if (!trail || lost <= 0) return;
      setDamage(lost);
      dmg.setValue(1);
      Animated.sequence([
        Animated.delay(260),
        Animated.timing(dmg, { toValue: 0, duration: 450, useNativeDriver: false }),
      ]).start(() => setDamage(0));
    };
    if (!test) writeSeen(done); // Home won't play this hit again
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        settle(false);
        onLanded?.();
        return;
      }
      Animated.timing(lunge, { toValue: 1, duration: 220, useNativeDriver: true }).start(({ finished }) => {
        settle(finished); // even if the lunge was cut short (e.g. Home was left mid-hit), the hit counts
        if (!finished) { lunge.setValue(0); onLanded?.(); return; }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onLanded?.();
        spark.setValue(0);
        wobble.setValue(0);
        Animated.parallel([
          Animated.spring(lunge, { toValue: 0, useNativeDriver: true, damping: 12, stiffness: 160 }),
          Animated.sequence([
            Animated.timing(spark, { toValue: 1, duration: 160, useNativeDriver: true }),
            Animated.timing(spark, { toValue: 2, duration: 600, useNativeDriver: true }),
          ]),
          Animated.sequence([
            Animated.timing(wobble, { toValue: 1, duration: 90, useNativeDriver: true }),
            Animated.timing(wobble, { toValue: -0.6, duration: 120, useNativeDriver: true }),
            Animated.spring(wobble, { toValue: 0, useNativeDriver: true, damping: 6, stiffness: 200 }),
          ]),
        ]).start();
      });
    });
  }, [done, landed, lunge, spark, wobble, onLanded, test, doneKey, minutesKey, emptied, dmg]);

  const total = parts.reduce((n, p) => n + p.minutes, 0) || 1;
  const drained = parts.map((p, i) => p.done && (landed >= done || !!emptied[i]));

  const foeRotate = Animated.add(
    wobble.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] }),
    tip.interpolate({ inputRange: [0, 1], outputRange: [0, 78] }),
  ).interpolate({ inputRange: [-90, 90], outputRange: ['-90deg', '90deg'] });

  return (
    <View style={{ width: W * scale, height: H * scale }}>
    <View style={{ position: 'absolute', left: (W * scale - W) / 2, top: (H * scale - H) / 2, width: W, height: H, transform: [{ scale }] }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">

      {/* The warrior (drawn, gear by stage), lunging toward the foe on a hit */}
      <Animated.View style={{
        position: 'absolute', left: 30, bottom: 4, alignItems: 'center',
        transform: [{ translateX: lunge.interpolate({ inputRange: [0, 1], outputRange: [0, 36] }) }, { scale: pop }],
      }}>
        <WarriorFigure stage={stage} />
      </Animated.View>

      {/* Earned gear (exam window), small, next to the warrior */}
      {gear.length > 0 && (
        <View style={{ position: 'absolute', left: 30, top: 6, flexDirection: 'row', gap: 6 }}>
          {gear.map((k) => <GearIcon key={k} gear={k} earned size={28} />)}
        </View>
      )}

      {/* The dummy (or boss): wobbles on a hit, tips over when today's foe is down */}
      <Animated.View style={{
        position: 'absolute', left: FOE.x, bottom: 18, width: FOE.w, height: FOE.h,
        transformOrigin: 'bottom', transform: [{ rotate: foeRotate }],
      }}>
        <Dummy boss={boss} />
      </Animated.View>

      {/* Spark and "-1" on the foe */}
      <Animated.Text style={{
        position: 'absolute', left: FOE.x + 18, top: H - 18 - FOE.h + 40, fontSize: 30,
        opacity: spark.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
        transform: [{ scale: spark.interpolate({ inputRange: [0, 1, 2], outputRange: [0.3, 1.1, 1.3] }) }],
      }}>💥</Animated.Text>
      <Animated.Text style={{
        position: 'absolute', left: FOE.x + 54, top: H - 18 - FOE.h + 20, fontSize: 18, fontWeight: '800', color: c.foe,
        opacity: spark.interpolate({ inputRange: [0, 1, 1.6, 2], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: spark.interpolate({ inputRange: [0, 2], outputRange: [8, -18] }) }],
      }}>-1</Animated.Text>

      {/* Health, like a game's: what's left stays packed from the left (one piece per task, width by
          minutes; homework = gold, waves = red), whatever order you finish them in. The piece a hit
          takes off flashes white at the right end, then shrinks away. */}
      {parts.length > 0 && (
        <View style={{ position: 'absolute', left: FOE.x + (FOE.w - BAR.w) / 2, bottom: 0, width: BAR.w, height: BAR.h }}>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 3, borderWidth: 1, borderColor: c.chartGrid }} />
          <View style={{ flexDirection: 'row', height: BAR.h }}>
            {parts.map((p, i) => {
              if (drained[i]) return null;
              const fill = p.homework ? c.flame : c.foe;
              return (
                <View key={i} style={{
                  width: Math.max(2, (p.minutes / total) * BAR.w - 2), marginRight: 2, borderRadius: 3,
                  backgroundColor: fill, boxShadow: `0 0 6px ${fill}`,
                }} />
              );
            })}
            {damage > 0 && (
              <Animated.View style={{
                width: dmg.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(2, (damage / total) * BAR.w - 2)] }),
                opacity: dmg.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
                borderRadius: 3, backgroundColor: '#FFFFFF',
              }} />
            )}
          </View>
        </View>
      )}
    </View>
    </View>
  );
}
