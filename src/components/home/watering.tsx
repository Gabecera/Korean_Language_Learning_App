import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, View, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import { t } from '../../lib/i18n';
import { studyDay } from '../../lib/day';
import type { MeterPart } from '../../lib/today';
import type { GrowthStep } from '../../lib/growth';
import { BlossomTree, TREE } from './blossom-tree';
import { SEEDLING, Seedling } from './seedling';
import { Text, AnimatedText } from '@/components/ui/text';
import { font, textStyle, display } from '@/constants/typography';

// Home's daily meter for the Plant: waves water the plant (docs/plans/simple-home-and-add.md, Home §3).
// A watering can above the plant holds tonight's drops (one per required wave, bigger = more minutes).
// A finished wave pours its drop into the pot: the drop leaves the can and its band of soil turns dark
// and wet. When Home appears after a wave finished, that drop falls once (Reduce Motion: no fall).
// Can and pot are drawn placeholders until the Figma art exists.

const W = 250;          // stage size
const H = 200;
const GLOW_R = 180; // the sun's warm light (its square box; the gradient is gone by ~0.99 × this)
const POT = { w: 124, h: 58 };
const SOIL_H = 12;
const SPOUT = { x: 104, y: 48 }; // where drops leave the can (tilted)
const BUDS = [{ x: 156, y: 84 }, { x: 96, y: 108 }, { x: 162, y: 122 }, { x: 104, y: 72 }]; // around the plant emoji
const DROP = { min: 12, max: 24 };
const FALL_MS = 600;
const SEEN_KEY = 'home.wateredSeen'; // "day:count", so the pour plays once per finished wave
const SUN_KEY = 'home.sunSeen';      // the day the sun last came out (homework done), so it plays once
const SUN = { x: 184, y: 6, size: 40 };
const sunSeenToday = () => Number(localStorage.getItem(SUN_KEY)) === studyDay();

function readSeen(): number {
  const [day, count] = (localStorage.getItem(SEEN_KEY) ?? '').split(':').map(Number);
  return day === studyDay() && Number.isFinite(count) ? count : 0;
}
function writeSeen(count: number) {
  localStorage.setItem(SEEN_KEY, `${studyDay()}:${count}`);
}

// How high Home's drawing reaches above the pot's bottom edge, in stage units. The can (tilted) and the sun use
// the whole stage; on a day without homework, once every drop has been poured on an earlier visit, only the
// plant is left. Reads what Home has shown, so ask when Home opens, not while a pour is running.
export function plantTop(allParts: MeterPart[], { tree, step, buds }: { tree: boolean; step: GrowthStep | null; buds: boolean }): number {
  const waves = allParts.filter((p) => !p.homework);
  const can = waves.some((p) => !p.done) || readSeen() < waves.length;
  if (can || waves.length < allParts.length || tree) return H;
  return step === null || buds ? 142 : 121;
}

// Where a wave's soil band sits, in the 250 × 200 stage (the end-of-wave camera zooms there): the bands
// share the soil row (pot inset by 6) by minutes, waves only (homework is the sun). y = the soil's middle.
const SOIL = { left: (W - POT.w) / 2 + 6, width: POT.w - 12, y: H - POT.h + 3 + SOIL_H / 2 };
export function soilBandCenter(allParts: MeterPart[], index: number): { x: number; y: number } {
  const parts = allParts.filter((p) => !p.homework);
  const total = parts.reduce((n, p) => n + p.minutes, 0) || 1;
  const before = parts.slice(0, Math.max(0, index)).reduce((n, p) => n + p.minutes, 0);
  const mine = parts[index]?.minutes ?? 0;
  return { x: SOIL.left + (SOIL.width * (before + mine / 2)) / total, y: SOIL.y };
}
// The wave this moment is about: the last finished wave (index among the waves only), -1 = none
export function newestWave(allParts: MeterPart[]): number {
  const parts = allParts.filter((p) => !p.homework);
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].done) return i;
  return -1;
}

export function wateredLine(parts: MeterPart[], done: number): string {
  if (parts.length === 0) return t('Nothing to water today', '오늘은 물 줄 게 없어요');
  if (done >= parts.length) return t('Watered today ✓', '오늘 물 주기 완료 ✓');
  const hw = parts.find((p) => p.homework);
  if (hw) { // homework brings the sun; the waves are the water
    const waves = parts.filter((p) => !p.homework);
    const wavesDone = done - (hw.done ? 1 : 0);
    const water = waves.length === 0 ? null
      : wavesDone >= waves.length ? t('watered ✓', '물 주기 완료 ✓') : t(`${wavesDone} of ${waves.length} ${waves.length === 1 ? 'wave' : 'waves'} watered`, `웨이브 ${waves.length}개 중 ${wavesDone}개 물 주기 완료`);
    if (!hw.done) return water ? t(`${water[0].toUpperCase()}${water.slice(1)} · homework brings the sun`, `${water} · 숙제를 하면 해가 떠요`) : t('Homework brings the sun', '숙제를 하면 해가 떠요');
    return water ? t(`Sun's out ✓ · ${water}`, `해가 떴어요 ✓ · ${water}`) : t('Sun’s out ✓', '해가 떴어요 ✓');
  }
  return t(`${done} of ${parts.length} ${parts.length === 1 ? 'wave' : 'waves'} watered`, `웨이브 ${parts.length}개 중 ${done}개 물 주기 완료`);
}

// The pour: the can tilts in, the drop falls into the pot, its soil band turns wet, the plant bounces.
// Used on Home (plays once per finished wave, remembered in localStorage) and, bigger, on the
// end-of-wave screen (components/wave-moment.tsx), which starts from `from` and can `skip` to the end.
export function PlantWatering({ parts: allParts, done: allDone, art, pop, scale = 1, from: fromAll, skip = false, onLanded, buds, budKind = 'bud', tree = false, step = null, test = false, closeUp = false }: {
  parts: MeterPart[]; done: number; art: string; pop: Animated.Value;
  tree?: boolean;          // the last plant stage: the drawn blossom tree instead of the emoji
  step?: GrowthStep | null; // the first plant stage: the drawn seed at this step instead of the emoji
  buds?: boolean[] | null;  // exam window (3c-4): one bud per gear checkpoint, open when earned
  budKind?: 'bud' | 'dew';  // seed and sprout can't flower: dew drops that light up instead
  scale?: number;          // 1 = Home size
  from?: number;           // finished waves already wet at the start (default: what Home last showed)
  skip?: boolean;          // jump to the end (tap to skip on the end-of-wave screen)
  onLanded?: () => void;   // the drop landed (or was skipped)
  test?: boolean;          // dev test page: never marks Home's pours or the sun as seen
  closeUp?: boolean;       // end-of-wave close-up (wave-moment.tsx): a splash ring where the drop lands, the
                           // can dips 8° more while it falls, the band turns wet over 300 ms. Off on Home.
}) {
  const dark = useColorScheme() === 'dark';
  const c = useTheme();
  // Homework is the sun, not a drop: the can, the drops and the soil are about the waves only
  const hw = allParts.find((p) => p.homework) ?? null;
  const hwDone = !!hw?.done;
  const parts = allParts.filter((p) => !p.homework);
  const done = allDone - (hwDone ? 1 : 0);
  const from = fromAll === undefined ? undefined : Math.max(0, fromAll - (hwDone ? 1 : 0));

  // The sun: behind a cloud while homework waits; when it's done the cloud slides away and the sun
  // shines on the plant (once a day on Home; Reduce Motion / skip: just out)
  const [sunShown, setSunShown] = useState(() => hwDone && (skip || (!test && sunSeenToday())));
  const [sun] = useState(() => new Animated.Value(hwDone && (skip || (!test && sunSeenToday())) ? 1 : 0));
  useEffect(() => {
    if (!hwDone || sunShown) return;
    if (!test) localStorage.setItem(SUN_KEY, String(studyDay()));
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || skip) { sun.setValue(1); setSunShown(true); onLanded?.(); return; }
      Animated.sequence([
        Animated.delay(300),
        Animated.timing(sun, { toValue: 1, duration: 900, useNativeDriver: true }),
      ]).start(() => {
        setSunShown(true);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        pop.setValue(0.9);
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 8, stiffness: 200 }).start();
        onLanded?.();
      });
    });
  }, [hwDone, sunShown, skip, sun, pop, onLanded, test]);
  const sunOn = hwDone ? sun : 0;

  // How many finished waves already show as wet soil (the newest one waits for its drop to land)
  const [landedState, setLanded] = useState(() => Math.min(done, from ?? readSeen()));
  const landed = skip ? done : Math.min(landedState, done); // a new day or fewer waves: just follow
  // Which parts are emptied: a snapshot of the done parts when the last drop landed, so finishing
  // an earlier part (homework after the waves) never refills a later one while the new hit plays
  const doneKey = parts.map((p) => (p.done ? '1' : '0')).join('');
  const [emptied, setEmptied] = useState(() => {
    let left = Math.min(done, from ?? readSeen());
    return parts.map((p) => p.done && left-- > 0);
  });
  const [fall] = useState(() => new Animated.Value(0));
  const [tilt] = useState(() => new Animated.Value(parts.some((p) => !p.done) || landedState < done ? 1 : 0));
  const [fallingState, setFalling] = useState(false);
  // Close-up extras (off on Home): the can's extra dip, the splash ring, the band's wet fade
  const [dip] = useState(() => new Animated.Value(0));
  const [splash] = useState(() => new Animated.Value(0));
  const [wetFade] = useState(() => new Animated.Value(1));
  const [splashAt, setSplashAt] = useState(-1); // the band the last drop landed in
  const falling = fallingState && !skip;
  const pouredFor = useRef(-1); // each pour runs once, even though `parts` is new on every render
  // Every wave watered and its drop in the pot: the empty can goes away (it fades out after the last
  // pour; already gone when Home opens later; back the next day when there are new drops)
  // No waves tonight (only homework, or nothing due): no drops to pour, so no can either
  const allWatered = parts.every((p) => p.done) && landed >= done;
  const [canShown] = useState(() => new Animated.Value(allWatered ? 0 : 1));
  const pouring = useRef(false); // a pour is running: it fades the can itself at the end
  useEffect(() => {
    if (!allWatered) { canShown.setValue(1); return; }
    if (skip) { canShown.setValue(0); return; }
    // Every wave watered without a pour here (Home stayed open since yesterday, or the drop already
    // fell on the end-of-wave screen while homework was still waiting): the can still goes away
    if (!pouring.current) Animated.timing(canShown, { toValue: 0, duration: 450, useNativeDriver: true }).start();
  }, [allWatered, skip, canShown]);
  // A new day (or fewer waves): forget yesterday's pours (`landed` is already capped at `done` above)
  useEffect(() => {
    if (pouredFor.current > done) pouredFor.current = -1;
  }, [done]);

  useEffect(() => {
    if (done <= landed || pouredFor.current === done) return;
    pouredFor.current = done;
    pouring.current = true;
    // The band this drop wets: the first finished wave not wet yet
    const band = parts.findIndex((p, i) => p.done && !emptied[i]);
    const settle = () => { setLanded(done); setEmptied(doneKey.split('').map((x) => x === '1')); };
    if (!test) writeSeen(done); // Home won't pour this drop again
    const land = () => {
      setFalling(false);
      if (closeUp && band >= 0) {
        setSplashAt(band);
        splash.setValue(0);
        Animated.timing(splash, { toValue: 1, duration: 500, useNativeDriver: true }).start();
        wetFade.setValue(0);
        Animated.timing(wetFade, { toValue: 1, duration: 300, useNativeDriver: true }).start();
      }
      settle();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onLanded?.();
    };
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      const emptyAfter = parts.every((p) => p.done);
      if (reduce) { pouring.current = false; settle(); if (emptyAfter) canShown.setValue(0); onLanded?.(); return; }
      setFalling(true);
      fall.setValue(0);
      const drop = Animated.timing(fall, { toValue: 1, duration: FALL_MS, useNativeDriver: true });
      Animated.sequence([
        Animated.timing(tilt, { toValue: 1, duration: 220, useNativeDriver: true }),
        closeUp
          ? Animated.parallel([drop, Animated.sequence([
            Animated.timing(dip, { toValue: 1, duration: FALL_MS / 2, useNativeDriver: true }),
            Animated.timing(dip, { toValue: 0, duration: FALL_MS / 2, useNativeDriver: true }),
          ])])
          : drop,
      ]).start(({ finished }) => {
        land(); // even if the pour was cut short (Home left mid-pour), the drop counts
        if (!finished) { pouring.current = false; setFalling(false); if (emptyAfter) canShown.setValue(0); return; }
        // The plant bounces as the water lands; an empty can goes back upright, then fades away
        pop.setValue(0.92);
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, damping: 8, stiffness: 220 }).start();
        if (emptyAfter) Animated.sequence([
          Animated.timing(tilt, { toValue: 0, duration: 260, useNativeDriver: true }),
          Animated.delay(250),
          Animated.timing(canShown, { toValue: 0, duration: 450, useNativeDriver: true }),
        ]).start(() => { pouring.current = false; });
        else pouring.current = false;
      });
    });
  }, [done, landed, fall, tilt, pop, parts, onLanded, doneKey, test, canShown, closeUp, dip, splash, wetFade, emptied]);
  // Skipped: the band is just wet, no ring (the ring isn't drawn while skipped)
  useEffect(() => {
    if (!skip) return;
    dip.setValue(0);
    wetFade.setValue(1);
  }, [skip, dip, wetFade]);

  const most = Math.max(1, ...parts.map((p) => p.minutes));
  const total = parts.reduce((n, p) => n + p.minutes, 0) || 1;
  const size = (p: MeterPart) => DROP.min + (DROP.max - DROP.min) * (p.minutes / most);
  const hanging = parts.filter((p) => !p.done);
  const rotate = closeUp
    ? Animated.add(tilt.interpolate({ inputRange: [0, 1], outputRange: [0, 24] }), dip.interpolate({ inputRange: [0, 1], outputRange: [0, 8] }))
      .interpolate({ inputRange: [0, 90], outputRange: ['0deg', '90deg'] })
    : tilt.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '24deg'] });
  // Which bands are wet: the first `landed` finished waves
  const wet = parts.map((p, i) => p.done && (landed >= done || !!emptied[i]));

  const soilWet = dark ? '#4A3222' : '#5A3E2B';
  const soilDry = dark ? '#8A6F58' : '#C8AE93';
  const pot = dark ? '#C9967A' : '#E8B89A';
  const metal = dark ? '#7F97A6' : '#9DB8C9';
  const potTop = H - POT.h;
  const fallSize = DROP.max;
  const translateY = fall.interpolate({ inputRange: [0, 1], outputRange: [0, potTop - SPOUT.y - fallSize + SOIL_H / 2] });
  const opacity = fall.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] });

  return (
    <View style={{ width: W * scale, height: H * scale }}>
    <View style={{
      position: 'absolute', left: (W * scale - W) / 2, top: (H * scale - H) / 2, width: W, height: H, transform: [{ scale }],
      backgroundImage: dark ? 'radial-gradient(circle at 50% 60%, rgba(124,227,166,0.16) 0%, transparent 65%)' : undefined,
    }}>
      {/* Plant standing in the soil: placeholder emoji, or the drawn blossom tree at the last stage
          (drawn first so the can and its drops stay in front of the canopy) */}
      {tree ? (
        <Animated.View style={{ position: 'absolute', left: (W - TREE.w) / 2, bottom: POT.h - 6, transform: [{ scale: pop }] }}>
          <BlossomTree />
        </Animated.View>
      ) : step !== null ? null : (
        <AnimatedText allowFontScaling={false} style={{ position: 'absolute', left: 0, right: 0, bottom: POT.h - 14, textAlign: 'center', ...display(78), transform: [{ scale: pop }] }}>
          {art}
        </AnimatedText>
      )}

      {/* Homework's sun (only when there's homework tonight): warm light on the plant once it's out */}
      {hw && (
        <>
          {/* A square centered on the sun, fading out before its edges, so the light has no hard border */}
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: SUN.x + SUN.size / 2 - GLOW_R, top: SUN.y + SUN.size / 2 - GLOW_R,
            width: GLOW_R * 2, height: GLOW_R * 2, opacity: sunOn,
            backgroundImage: dark
              ? 'radial-gradient(circle at 50% 50%, rgba(255,200,110,0.30) 0%, rgba(255,200,110,0.12) 40%, transparent 70%)'
              : 'radial-gradient(circle at 50% 50%, rgba(255,190,90,0.35) 0%, rgba(255,190,90,0.14) 40%, transparent 70%)',
          }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: SUN.x, top: SUN.y, width: SUN.size, height: SUN.size }}>
            <Animated.View style={{ position: 'absolute', top: 0, left: 0, opacity: Animated.add(0.45, Animated.multiply(sunOn, 0.55)) }}>
              <SymbolView name="sun.max.fill" size={SUN.size} tintColor={c.flame} />
            </Animated.View>
            <Animated.View style={{
              position: 'absolute', top: 8, left: -10,
              opacity: typeof sunOn === 'number' ? 1 : sun.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 0.3, 0] }),
              transform: [{ translateX: typeof sunOn === 'number' ? 0 : sun.interpolate({ inputRange: [0, 1], outputRange: [0, 40] }) }],
            }}>
              <SymbolView name="cloud.fill" size={SUN.size + 8} tintColor={dark ? '#A7B0C2' : '#FFFFFF'} />
            </Animated.View>
          </View>
        </>
      )}

      {/* Watering can: tilted to pour while there are drops left, gone once every wave is watered */}
      <Animated.View style={{ position: 'absolute', left: 18, top: 6, width: 84, height: 54, opacity: canShown, transform: [{ rotate: skip && parts.every((p) => p.done) ? '0deg' : rotate }] }}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* handle */}
        <View style={{ position: 'absolute', left: 4, top: 2, width: 30, height: 26, borderRadius: 14, borderWidth: 5, borderColor: metal }} />
        {/* body */}
        <View style={{ position: 'absolute', left: 0, top: 16, width: 46, height: 36, borderRadius: 10, backgroundColor: metal }} />
        {/* spout */}
        <View style={{ position: 'absolute', left: 38, top: 22, width: 44, height: 7, borderRadius: 4, backgroundColor: metal, transform: [{ rotate: '-32deg' }] }} />
        <View style={{ position: 'absolute', left: 74, top: 4, width: 12, height: 12, borderRadius: 6, backgroundColor: metal }} />
      </Animated.View>

      {/* Drops still to pour, hanging under the spout */}
      <View style={{ position: 'absolute', left: SPOUT.x, top: SPOUT.y, flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
        {hanging.map((p, i) => <SymbolView key={i} name="drop.fill" size={size(p)} tintColor={c.dropFull} />)}
      </View>

      {/* The drop of a just-finished wave falling into the pot */}
      {falling && (
        <Animated.View style={{ position: 'absolute', left: SPOUT.x, top: SPOUT.y, opacity, transform: [{ translateY }] }}>
          <SymbolView name="drop.fill" size={fallSize} tintColor={c.dropFull} />
        </Animated.View>
      )}


      {/* Exam markers (placeholder art), one per gear checkpoint. Sapling and up: a closed pink bud until
          it's earned, then a flower. Seed and sprout: a dim dew drop that lights up when earned. */}
      {buds?.map((open, i) => (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: BUDS[i].x - 11, top: BUDS[i].y - 11, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
          {budKind === 'dew'
            ? <View style={{
                width: 9, height: 9, borderRadius: 5, backgroundColor: c.drop, opacity: open ? 1 : 0.35,
                boxShadow: open ? `0 0 10px ${c.drop}` : undefined,
              }} />
            : open
              ? <Text style={{ ...textStyle.body }}>🌸</Text>
              : <View style={{ width: 10, height: 12, borderRadius: 6, backgroundColor: '#F2A5C0', borderWidth: 1.5, borderColor: '#D9709A' }} />}
        </View>
      ))}

      {/* Pot with soil: one band per wave, width by minutes; dark = watered */}
      <View style={{ position: 'absolute', bottom: 0, left: (W - POT.w) / 2, width: POT.w, height: POT.h }}>
        <View style={{ height: SOIL_H + 6, borderRadius: 7, backgroundColor: pot, paddingHorizontal: 6, paddingVertical: 3 }}>
          <View style={{ flex: 1, flexDirection: 'row', borderRadius: 4, overflow: 'hidden', backgroundColor: parts.length ? soilDry : soilWet }}>
            {parts.map((p, i) => closeUp && i === splashAt && wet[i] ? (
              // Close-up: this wave's band goes from dry to wet over 300 ms
              <View key={i} style={{ flex: p.minutes / total, backgroundColor: soilDry, borderLeftWidth: i ? 1 : 0, borderLeftColor: pot }}>
                <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: soilWet, opacity: wetFade }} />
              </View>
            ) : (
              <View key={i} style={{ flex: p.minutes / total, backgroundColor: wet[i] ? soilWet : soilDry, borderLeftWidth: i ? 1 : 0, borderLeftColor: pot }} />
            ))}
          </View>
        </View>
        <View style={{ flex: 1, marginHorizontal: 8, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: pot, opacity: 0.92 }} />
      </View>

      {/* Close-up: a thin ring where the drop landed, growing to 2.6× and fading out over 500 ms */}
      {closeUp && !skip && splashAt >= 0 && (() => {
        const at = soilBandCenter(parts, splashAt);
        return (
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: at.x - 10, top: at.y - 3, width: 20, height: 6, borderRadius: 10,
            borderWidth: 2, borderColor: c.dropFull,
            opacity: splash.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
            transform: [{ scale: splash.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          }} />
        );
      })()}

      {/* The first stage's seed, drawn last so nothing covers it: it stands on the soil, and a falling drop
          lands behind it. Its foot is a few points into the soil row, so the bands still show. */}
      {!tree && step !== null && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: (W - SEEDLING.w) / 2, bottom: POT.h - 9, transformOrigin: 'bottom', transform: [{ scale: pop }] }}>
          <Seedling step={step} />
        </Animated.View>
      )}
    </View>
    </View>
  );
}

// Plain text for VoiceOver (the drawing itself is hidden from it)
export function WateringLabel({ parts, done }: { parts: MeterPart[]; done: number }) {
  const c = useTheme();
  const all = parts.length > 0 && done >= parts.length;
  return (
    <Text style={{ ...textStyle.small, textAlign: 'center', fontFamily: all ? font.semibold : font.regular, color: all ? c.goodText : c.textSecondary }}>
      {wateredLine(parts, done)}
    </Text>
  );
}
