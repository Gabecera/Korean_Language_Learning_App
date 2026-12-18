import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';

import { useTheme } from '../constants/colors';
import { REMEMBERED_STABILITY_DAYS } from '../lib/growth';
import { t } from '../lib/i18n';
import type { Choice } from '../lib/scheduler';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The memory bar on a card's written side, above the rating buttons: how long this word will stay in memory
// (the card's FSRS stability in days). Full at 21 days, the same rule that makes the plant grow (growth.ts).
// After a rating it shows the pay-off for a moment ("3 → 9 days"). It never shrinks: Repeat says "Coming back
// soon", and a number that didn't go up is just shown.

export const MEMORY_WAIT_MS = 400; // the longest a rating waits for the bar (review.tsx)
const MOVE_MS = 300;

export type MemoryResult = { choice: Choice; days: number }; // the rating tapped, and the stability it gives

const share = (days: number) => Math.min(1, Math.max(0, days / REMEMBERED_STABILITY_DAYS));
const daysText = (n: number) => t(`${n} ${n === 1 ? 'day' : 'days'}`, `${n}일`);

function restingText(days: number, isNew: boolean): string {
  if (isNew) return t('New word', '새 단어');
  if (days < 1) return t('You’ll remember this for less than a day', '하루 안에 잊을 수 있어요');
  return t(`You’ll remember this for about ${daysText(Math.round(days))}`, `약 ${daysText(Math.round(days))} 동안 기억할 거예요`);
}

function resultText(days: number, isNew: boolean, r: MemoryResult): string {
  if (r.choice === 'repeat') return t('Coming back soon', '곧 다시 나와요');
  if (r.days < 1) return t('Less than a day', '하루 미만');
  const after = Math.round(r.days);
  const before = days < 1 ? 0 : Math.round(days);
  if (after <= before) return daysText(after);
  const from = isNew ? t('New', '새 단어') : days < 1 ? t('<1', '1일 미만') : t(String(before), `${before}일`);
  return `${from} → ${daysText(after)}`;
}

export function MemoryBar({ days, isNew, result }: {
  days: number;                // stability now (0 for a new word)
  isNew: boolean;
  result: MemoryResult | null; // set for a moment after a rating
}) {
  const c = useTheme();
  const [fill] = useState(() => new Animated.Value(share(days)));
  const up = !!result && result.choice !== 'repeat' && result.days > days;
  const target = share(up ? result.days : days);
  useEffect(() => {
    const move = Animated.timing(fill, { toValue: target, duration: MOVE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [fill, target]);

  const text = result ? resultText(days, isNew, result) : restingText(days, isNew);
  return (
    <View accessible accessibilityLabel={text} style={{ gap: 5, paddingHorizontal: 4 }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}
        style={{ ...textStyle.label, fontFamily: font.semibold, textAlign: 'center', color: up ? c.goodText : c.textSecondary, fontVariant: ['tabular-nums'] }}>
        {text}
      </Text>
      <View style={{ height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: c.waveIdle }}>
        <Animated.View style={{ height: 6, borderRadius: 3, backgroundColor: c.good, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      </View>
    </View>
  );
}
