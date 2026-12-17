import { useEffect, useRef, useState } from 'react';
import { Animated, View } from 'react-native';

import { useTheme } from '../constants/colors';
import type { MeterPart } from '../lib/today';
import { trainingLine } from './home/training';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The foe's health bar, shared by the dummy's small bar (home/training.tsx) and the big one under the
// end-of-wave panel (FoeMeter, "Close-up" camera). Health like a game's: what's left stays packed from
// the left (one piece per task, width by minutes; homework = gold c.flame, waves = red c.foe, soft glow),
// whatever order you finish them in. The piece a hit takes off flashes white at the right end, then
// shrinks away (`damage` minutes, `dmg` 1 → 0).

export function FoeBar({ parts, drained, damage, dmg, width, height, radius, gap = 2, glow = 6 }: {
  parts: MeterPart[];
  drained: boolean[];          // pieces already taken off
  damage: number;              // minutes of the white chunk (0 = none)
  dmg: Animated.Value;         // the chunk: 1 = full width, 0 = gone
  width: number; height: number; radius: number;
  gap?: number; glow?: number;
}) {
  const c = useTheme();
  const total = parts.reduce((n, p) => n + p.minutes, 0) || 1;
  return (
    <>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, borderWidth: 1, borderColor: c.chartGrid }} />
      <View style={{ flexDirection: 'row', height }}>
        {parts.map((p, i) => {
          if (drained[i]) return null;
          const fill = p.homework ? c.flame : c.foe;
          return (
            <View key={i} style={{
              width: Math.max(2, (p.minutes / total) * width - gap), marginRight: gap, borderRadius: radius,
              backgroundColor: fill, boxShadow: `0 0 ${glow}px ${fill}`,
            }} />
          );
        })}
        {damage > 0 && (
          <Animated.View style={{
            width: dmg.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(2, (damage / total) * width - gap)] }),
            opacity: dmg.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
            borderRadius: radius, backgroundColor: '#FFFFFF',
          }} />
        )}
      </View>
    </>
  );
}

// The big copy under the end-of-wave panel: "Today's foe" + "2 hits left", then a 280 × 28 bar.
// `hit` = the piece tonight's wave takes off; it stays on the bar until `landed`, then flashes white and
// shrinks (260 ms delay, 450 ms, like the small bar). `animate` false (skip, Reduce Motion) = no chunk.
const BIG = { w: 280, h: 28, r: 9 };

export function FoeMeter({ parts, done, hit, landed, boss, animate }: {
  parts: MeterPart[]; done: number; hit: number; landed: boolean; boss: boolean; animate: boolean;
}) {
  const c = useTheme();
  const drained = parts.map((p, i) => p.done && (landed || i !== hit));
  const [damage, setDamage] = useState(0);
  const [dmg] = useState(() => new Animated.Value(0));
  const was = useRef(landed);
  useEffect(() => {
    if (landed && !was.current && animate && hit >= 0) {
      setDamage(parts[hit]?.minutes ?? 0);
      dmg.setValue(1);
      Animated.sequence([
        Animated.delay(260),
        Animated.timing(dmg, { toValue: 0, duration: 450, useNativeDriver: false }),
      ]).start(() => setDamage(0));
    }
    was.current = landed;
  }, [landed, animate, hit, parts, dmg]);
  const line = trainingLine(parts, done, boss);
  return (
    <View accessible accessibilityLabel={`${t('Today’s foe', '오늘의 상대')}: ${line}`} style={{ width: BIG.w, gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.note, color: c.textSecondary }}>{t('Today’s foe', '오늘의 상대')}</Text>
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{line}</Text>
      </View>
      <View style={{ width: BIG.w, height: BIG.h }}>
        <FoeBar parts={parts} drained={drained} damage={damage} dmg={dmg} width={BIG.w} height={BIG.h} radius={BIG.r} gap={3} glow={10} />
      </View>
    </View>
  );
}
