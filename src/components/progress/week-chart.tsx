import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { G, Line, Rect } from 'react-native-svg';

import { useTheme } from '../../constants/colors';
import { useReduceMotion } from '../glass/accessibility';
import { ACTIONS, ACTION_LABEL, columnDetail, fmtWords, wordsLabel, type Action, type Week, type WeekColumn } from '../../lib/daily-goal';
import { locale, t as tr } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// THIS WEEK (Batch 6c, docs/plans/progress-minutes-cram.md §1): Mon–Sun, the words each day made ready for
// the chosen exam (words you'd remember on exam day = its Earned so far in words), stacked by action (Homework, Reviews, Cram, Extra; muted colors, today at full
// strength). A short yellow dashed mark on each day = that day's goal (the average still needed, so it steps
// up after a missed day). The scale follows the goal (it sits about 2/3 up), so half a word is visible.
// Missed day = empty column with an amber dashed outline (tap = make it up); away = "Away"; future = a thin
// placeholder. Tap a day: its breakdown under the chart. `flash` = today's column flashes white 3 times.

const H = 160;
const TOP = 8;
const BOTTOM = 4;
const AXIS = 50; // the word labels on the left

// Round tick steps for the words axis: about 3 gridlines whatever the scale
function ticksFor(max: number): number[] {
  const step = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find((s) => max / s <= 3.5) ?? 50;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 10) / 10);
  return out;
}

export function WeekChart({ week, flash, onMissed }: { week: Week; flash: boolean; onMissed: (col: WeekColumn) => void }) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const color: Record<Action, string> = { homework: c.actHomework, reviews: c.actReviews, cram: c.actCram, extra: c.actExtra };
  const goals = week.columns.map((x) => x.goal ?? 0);
  const max = Math.max(1, Math.max(...goals) * 1.5, ...week.columns.map((x) => x.total * 1.08));
  const y = (v: number) => TOP + (1 - Math.min(v, max) / max) * (H - TOP - BOTTOM);
  const slot = width / 7;
  const bw = Math.min(30, slot * 0.6);
  const bx = (i: number) => i * slot + (slot - bw) / 2;
  const todayIdx = week.columns.indexOf(week.today);
  const t = week.today;
  // The goal shown on the axis: today's, else the latest day's that has one
  const axisGoal = t.goal ?? [...week.columns].reverse().find((x) => x.goal !== null)?.goal ?? null;
  // Tick labels that would sit under the goal's label (just above its line) are left out
  const ticks = ticksFor(max).filter((v) => axisGoal === null || axisGoal <= 0 || y(v) < y(axisGoal) - 32 || y(v) > y(axisGoal) + 8);

  const glow = useSharedValue(0);
  useEffect(() => {
    if (!flash || reduce || t.total <= 0 || !width) return;
    glow.value = withSequence(
      withTiming(0.8, { duration: 180 }), withTiming(0, { duration: 260 }),
      withTiming(0.8, { duration: 180 }), withTiming(0, { duration: 260 }),
      withTiming(0.8, { duration: 180 }), withTiming(0, { duration: 340 }),
    );
  }, [flash, reduce, t.total, width, glow]);
  const flashStyle = useAnimatedStyle(() => ({ opacity: glow.value }));

  const name = (d: number) => new Date(d).toLocaleDateString(locale(), { weekday: 'short' });
  const label = week.columns.map((x) => `${name(x.day)} ${x.kind === 'away' ? tr('away', '자리 비움') : x.kind === 'future' ? tr('to come', '아직') : x.kind === 'missed' || x.kind === 'rest' ? tr('missed', '놓침') : tr(`plus ${wordsLabel(x.total)}`, `+${wordsLabel(x.total)}`)}`).join(', ');
  const shown = picked !== null ? week.columns.find((x) => x.day === picked) ?? null : null;
  const isMissed = (col: WeekColumn) => (col.kind === 'missed' || col.kind === 'rest') && col.total === 0;

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row' }}>
      {/* The words axis: round ticks ("0, 2, 4 words"), and the day's goal next to a dashed yellow mark */}
      <View style={{ width: AXIS, height: H }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {ticks.map((v, i) => (
          <Text key={v} maxFontSizeMultiplier={1.2} numberOfLines={1}
            style={{ ...textStyle.caption, position: 'absolute', right: 6, top: y(v) - 7, color: c.muted, fontVariant: ['tabular-nums'] }}>
            {i === ticks.length - 1 && v > 0 ? tr(`${fmtWords(v)} words`, `${fmtWords(v)}단어`) : fmtWords(v)}
          </Text>
        ))}
        {axisGoal !== null && axisGoal > 0 && (
          <>
            {/* Label above the line, the dashed mark right on it */}
            <View style={{ position: 'absolute', right: 2, top: y(axisGoal) - 26, height: 24, justifyContent: 'flex-end', alignItems: 'flex-end' }}>
              <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.textSecondary }}>{tr('goal', '목표')}</Text>
              <Text maxFontSizeMultiplier={1.1} numberOfLines={1} adjustsFontSizeToFit style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'], maxWidth: AXIS - 2 }}>{wordsLabel(axisGoal)}</Text>
            </View>
            <View style={{ position: 'absolute', right: 0, top: y(axisGoal) - 1, width: 14, borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.goalLine }} />
          </>
        )}
      </View>
      <View style={{ flex: 1, height: H }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole="image" accessibilityLabel={tr(`Words made ready for ${week.exam?.name ?? 'your exam'} this week: ${label}`, `이번 주 ${week.exam?.name ?? '시험'} 대비 단어: ${label}`)}>
        {width > 0 && (
          <Svg width={width} height={H}>
            {ticks.filter((v) => v > 0).map((v) => (
              <Line key={v} x1={0} x2={width} y1={y(v)} y2={y(v)} stroke={c.chartGrid} strokeOpacity={0.5} />
            ))}
            <Line x1={0} x2={width} y1={H - BOTTOM} y2={H - BOTTOM} stroke={c.chartGrid} />
            {week.columns.map((col, i) => {
              const x = bx(i);
              if (col.kind === 'future') {
                return <Rect key={col.day} x={x + bw / 2 - 1} y={H - BOTTOM - 14} width={2} height={14} rx={1} fill={c.chartGrid} />;
              }
              if (col.kind === 'away') return null;
              const goalMark = col.goal !== null && col.goal > 0 && (
                <Line x1={x - 4} x2={x + bw + 4} y1={y(col.goal)} y2={y(col.goal)} stroke={c.goalLine} strokeWidth={2} strokeDasharray="4 3" />
              );
              if (isMissed(col)) {
                const top = y(col.goal && col.goal > 0 ? col.goal : max / 2);
                return (
                  <G key={col.day}>
                    <Rect x={x} y={top} width={bw} height={H - BOTTOM - top} rx={5}
                      fill="none" stroke={c.amberLine} strokeWidth={1.5} strokeDasharray="4 3" />
                    {goalMark}
                  </G>
                );
              }
              // Stacked from the bottom: homework, reviews, cram, extra (each piece at least 0)
              let base = 0;
              const pieces = ACTIONS.map((a) => {
                const v = Math.max(0, col.actions[a]);
                const from = base;
                base += v;
                return v > 0 ? { a, top: y(base), bottom: y(from) } : null;
              }).filter((x): x is { a: Action; top: number; bottom: number } => x !== null);
              const dim = i !== todayIdx && picked !== col.day;
              return (
                <G key={col.day} opacity={dim ? 0.6 : 1}>
                  {pieces.map((pc) => (
                    <Rect key={pc.a} x={x} y={pc.top} width={bw} height={Math.max(1.5, pc.bottom - pc.top)} fill={color[pc.a]} />
                  ))}
                  {goalMark}
                </G>
              );
            })}
          </Svg>
        )}
        {/* Today's flash: a white piece over today's column */}
        {width > 0 && todayIdx >= 0 && t.total > 0 && (
          <Animated.View pointerEvents="none" style={[{
            position: 'absolute', left: bx(todayIdx), top: y(t.total), width: bw, height: Math.max(2, H - BOTTOM - y(t.total)),
            backgroundColor: '#FFFFFF',
          }, flashStyle]} />
        )}
        {/* Today's words above its column */}
        {width > 0 && todayIdx >= 0 && t.total > 0 && (
          <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, fontFamily: font.semibold, position: 'absolute', left: bx(todayIdx) - 12, width: bw + 24, top: Math.max(0, y(t.total) - 17), textAlign: 'center', color: c.ink }}>
            +{fmtWords(t.total)}
          </Text>
        )}
        {/* Away days: a gray label instead of a column */}
        {width > 0 && week.columns.map((col, i) => col.kind === 'away' ? (
          <Text key={`a${col.day}`} maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, position: 'absolute', left: i * slot, width: slot, bottom: 8, textAlign: 'center', color: c.muted }}>{tr('Away', '비움')}</Text>
        ) : null)}
        {/* Tap a day: its breakdown (a missed day: make it up) */}
        {width > 0 && week.columns.map((col, i) => (
          <Pressable key={`p${col.day}`} accessibilityRole="button"
            accessibilityLabel={isMissed(col) ? tr(`${new Date(col.day).toLocaleDateString(locale(), { weekday: 'long' })} was missed. Make it up`, `${new Date(col.day).toLocaleDateString(locale(), { weekday: 'long' })}을 놓쳤어요. 보충하기`) : columnDetail(col, week.exam)}
            onPress={() => {
              if (isMissed(col)) onMissed(col);
              else setPicked((p) => (p === col.day ? null : col.day));
            }}
            style={{ position: 'absolute', left: i * slot, width: slot, top: 0, bottom: 0 }} />
        ))}
      </View>
      </View>
      <View style={{ flexDirection: 'row', marginLeft: AXIS }}>
        {week.columns.map((col, i) => (
          <Text key={col.day} maxFontSizeMultiplier={1.2} numberOfLines={1}
            style={{ ...textStyle.caption, fontFamily: i === todayIdx || picked === col.day ? font.semibold : font.regular, width: slot || undefined, flex: slot ? undefined : 1, textAlign: 'center', color: i === todayIdx || picked === col.day ? c.ink : c.muted }}>
            {new Date(col.day).toLocaleDateString(locale(), { weekday: 'narrow' })}
          </Text>
        ))}
      </View>
      {shown && <Text style={{ ...textStyle.note, color: c.ink }}>{columnDetail(shown, week.exam)}</Text>}
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        {ACTIONS.map((a) => <Key key={a} color={color[a]} text={ACTION_LABEL[a]} />)}
        <Key color={c.goalLine} dashed text={tr('Goal for the day', '하루 목표')} />
      </View>
    </View>
  );
}

function Key({ color, text, dashed = false }: { color: string; text: string; dashed?: boolean }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {dashed
        ? <View style={{ width: 14, borderTopWidth: 2, borderStyle: 'dashed', borderColor: color }} />
        : <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }} />}
      <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}
