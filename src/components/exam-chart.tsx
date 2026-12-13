import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, { useAnimatedProps, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { useTheme } from '../constants/colors';
import { useReduceMotion } from './glass/accessibility';
import { minutesNeeded, pct, statusText, type BoostView, type Point, type Projection } from '../lib/exam-projection';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Goal-vs-you chart (docs/design/glass/YourExam.dc.html): the expected score in percent (bot findings
// Batch 4; adding words to the exam can make it dip, since new words count 0 until studied). You =
// solid green + soft fill with a dot on today, Forecast = dotted (amber when short), Goal path = gray
// dashed. `compact` = the Exams tab card (no legend).
// Batch 6: `view` = the minutes slider's numbers (exam-details): the dashed line and the diamonds follow it, and
// "+7 min" tags sit by the next diamond not reached and the exam end. `flash` = a piece of the You line drawn
// white and pulsed `times` times (new since your last visit, or a cram's gain); Reduce Motion: not drawn.

const DAY = 86_400_000;

export function ExamChart({ p, height = 120, compact = false, view = null, flash = null }: {
  p: Projection; height?: number; compact?: boolean; view?: BoostView | null; flash?: { from: Point; times: number } | null;
}) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const end = p.exam.date!;
  const lineColor = p.short ? c.amberLine : c.good;

  // "With +5 min": shown while short or while the extra minutes are on; the slider's value while it's moved
  const boostLine = view ? (view.minutes > 0 ? view.line : null) : p.boost && (p.short || p.boost.on) ? p.boost.line : null;
  const boostMin = view ? view.minutes : p.boost?.minutes ?? 0;
  const boostForecast = view ? view.forecast : p.boost?.forecast ?? 0;
  // Milestones (unit quizzes) inside the chart's range: a tick, a diamond at their goal, a label
  const marks = (view ? view.milestones : p.milestones).filter((m) => m.day >= p.start && m.day <= end);
  const all = [...p.history, ...p.forecastLine, ...p.goalLine, ...(boostLine ?? []), ...marks.map((m) => ({ day: m.day, value: m.goal }))];
  const lo = Math.min(...all.map((x) => x.value));
  const hi = Math.max(...all.map((x) => x.value), p.goal);
  const pad = Math.max(0.02, (hi - lo) * 0.12);
  const yMin = Math.max(0, lo - pad);
  const yMax = Math.min(1.02, hi + pad);
  const span = Math.max(DAY, end - p.start);
  const x = (day: number) => 4 + ((day - p.start) / span) * (width - 8);
  const y = (v: number) => 4 + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * (height - 10);
  const path = (pts: Point[]) => pts.map((pt, i) => `${i ? 'L' : 'M'}${x(pt.day).toFixed(1)} ${y(pt.value).toFixed(1)}`).join(' ');

  const you = p.history;
  const last = you.at(-1)!;
  const area = you.length > 1 ? `${path(you)} L${x(last.day).toFixed(1)} ${height} L${x(you[0].day).toFixed(1)} ${height} Z` : '';
  const fmt = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  // "+7 min" tags: the next diamond not reached, and the exam end while short (the fewest minutes that get there)
  const nextMark = !compact && p.boost ? marks.find((m) => !m.past && !m.ok && m.value !== null) ?? null : null;
  const nextNeed = nextMark ? minutesNeeded(p, nextMark) : null;
  const examReached = view ? view.reachable : !p.short;
  const examNeed = !compact && p.boost && !examReached ? minutesNeeded(p) : null;

  // The flash: white, pulsing (opacity 0 → 1 → 0, `times` times)
  const glow = useSharedValue(0);
  const flashKey = flash ? `${flash.from.day}:${flash.from.value}:${flash.times}` : '';
  useEffect(() => {
    if (!flash || reduce || !width) return;
    const pulses = [];
    for (let i = 0; i < flash.times; i++) pulses.push(withTiming(1, { duration: 200 }), withTiming(0, { duration: 260 }));
    glow.value = withSequence(...pulses);
  }, [flashKey, reduce, width, glow]); // eslint-disable-line react-hooks/exhaustive-deps
  const flashProps = useAnimatedProps(() => ({ strokeOpacity: glow.value }));

  const label = p.days < 0
    ? `Expected score on exam day ${pct(p.score)}, goal ${pct(p.goal)}`
    : `Earned so far ${pct(p.earned)}, forecast ${pct(p.score)} by exam day, goal ${pct(p.goal)}`;

  return (
    <View style={{ gap: 8 }}>
      {!compact && (
        <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
          <Legend color={c.good} kind="solid" text={`You ${pct(last.value)}`} />
          {p.days >= 0 && <Legend color={lineColor} kind="dotted" text={`${p.short ? 'Current pace' : 'Forecast'} ${pct(p.score)}`} />}
          {boostLine && <Legend color={c.good} kind="dashed" text={`With +${boostMin} min ${pct(boostForecast)}`} />}
          <Legend color={c.muted} kind="dashed" text="Goal path" />
          {marks.length > 0 && <Legend color={c.good} kind="diamond" text="Quiz goals" />}
        </View>
      )}
      <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole="image" accessibilityLabel={label}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="fillYou" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c.good} stopOpacity={0.35} />
                <Stop offset="1" stopColor={c.good} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Line x1={0} x2={width} y1={height * 0.3} y2={height * 0.3} stroke={c.chartGrid} />
            <Line x1={0} x2={width} y1={height * 0.63} y2={height * 0.63} stroke={c.chartGrid} />
            {area ? <Path d={area} fill="url(#fillYou)" /> : null}
            {marks.map((m) => (
              <Line key={`t${m.exam.id}`} x1={x(m.day)} x2={x(m.day)} y1={height} y2={y(m.goal)} stroke={m.ok ? c.goodEdge : c.amberEdge} strokeWidth={1} />
            ))}
            <Path d={path(p.goalLine)} fill="none" stroke={c.muted} strokeWidth={1.5} strokeDasharray="6 4" />
            {p.forecastLine.length > 1 && (
              <Path d={path(p.forecastLine)} fill="none" stroke={lineColor} strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" />
            )}
            {boostLine && boostLine.length > 1 && (
              <Path d={path(boostLine)} fill="none" stroke={c.good} strokeWidth={2} strokeDasharray="8 5" strokeLinecap="round" />
            )}
            {you.length > 1 && (
              <Path d={path(you)} fill="none" stroke={c.good} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {/* Milestone diamonds: green when you (or the forecast) reach that goal, amber when short */}
            {marks.map((m) => {
              const cx = x(m.day), cy = y(m.goal), r = compact ? 4.5 : 6;
              return (
                <Path key={`d${m.exam.id}`} d={`M${cx} ${cy - r} L${cx + r} ${cy} L${cx} ${cy + r} L${cx - r} ${cy} Z`}
                  fill={m.ok ? c.good : c.amberLine} stroke={c.auroraBase} strokeWidth={1.5} />
              );
            })}
            {flash && !reduce && (
              <AnimatedPath d={`M${x(flash.from.day).toFixed(1)} ${y(flash.from.value).toFixed(1)} L${x(last.day).toFixed(1)} ${y(last.value).toFixed(1)}`}
                stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" animatedProps={flashProps} />
            )}
            <Circle cx={x(last.day)} cy={y(last.value)} r={5.5} fill={c.good} stroke={c.auroraBase} strokeWidth={2} />
          </Svg>
        )}
        {/* "+7 min" tags over the chart */}
        {width > 0 && (nextMark && nextNeed !== null || examNeed !== null) && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {nextMark && nextNeed !== null && nextNeed > 0 && (
              <Tag left={x(nextMark.day)} top={y(nextMark.goal)} text={`+${nextNeed} min`} reached={nextMark.ok} />
            )}
            {examNeed !== null && examNeed > 0 && <Tag left={width - 30} top={y(p.goal)} text={`+${examNeed} min`} reached={false} />}
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', height: 14 }}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.muted }}>{p.days > 0 && you.length === 1 ? 'Today' : fmt(p.start)}</Text>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.muted }}>Exam · {fmt(end)}</Text>
        {/* Milestone labels ("Q3") under their ticks, when they don't crowd the end labels */}
        {width > 0 && !compact && marks.map((m) => {
          const at = x(m.day);
          if (at < 46 || at > width - 96) return null;
          return (
            <Text key={`l${m.exam.id}`} numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ position: 'absolute', left: at - 16, width: 32, textAlign: 'center', fontSize: 11, fontWeight: '700', color: m.ok ? c.goodText : c.amberText }}>{m.short}</Text>
          );
        })}
        {/* "Today" under the dot, when there's room between the two end labels */}
        {width > 0 && p.days > 0 && you.length > 1 && x(last.day) > 70 && x(last.day) < width - 110 && (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ position: 'absolute', left: x(last.day) - 30, width: 60, textAlign: 'center', fontSize: 11, fontWeight: '600', color: c.textSecondary }}>Today</Text>
        )}
      </View>
    </View>
  );
}

function Tag({ left, top, text, reached }: { left: number; top: number; text: string; reached: boolean }) {
  const c = useTheme();
  return (
    <View style={{ position: 'absolute', left: Math.max(0, left - 30), top: Math.max(0, top - 26), width: 60, alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
        style={{ fontSize: 11, fontWeight: '700', color: reached ? c.goodText : c.amberText, backgroundColor: reached ? c.goodBg : c.amberBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' }}>
        {text}
      </Text>
    </View>
  );
}

function Legend({ color, kind, text }: { color: string; kind: 'solid' | 'dotted' | 'dashed' | 'diamond'; text: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {kind === 'diamond'
        ? <View style={{ width: 8, height: 8, marginHorizontal: 3, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
        : kind === 'solid'
        ? <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: color }} />
        : <View style={{ width: 14, borderTopWidth: 2, borderStyle: kind, borderColor: color }} />}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}

// Status colors: green on track (or done), amber a little short. Never red.
function tone(p: Projection, c: ReturnType<typeof useTheme>) {
  return p.amber
    ? { fg: c.amberText, bg: c.amberBg, edge: c.amberEdge, icon: c.amberLine, glow: undefined }
    : { fg: c.goodText, bg: c.goodBg, edge: c.goodEdge, icon: c.good, glow: `0 0 30px ${c.goodBg}` };
}

// The Exams tab card's one-line status
export function ExamStatusLine({ p }: { p: Projection }) {
  const c = useTheme();
  const t = tone(p, c);
  return (
    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 13, backgroundColor: t.bg }}>
      <SymbolView name={p.amber ? 'arrow.up.right' : 'checkmark'} size={12} weight="bold" tintColor={t.icon} />
      <Text style={{ fontSize: 13, fontWeight: '600', color: t.fg }}>{statusText(p).title}</Text>
    </View>
  );
}

// The details page's status card (glowing green / amber)
export function ExamStatusCard({ p }: { p: Projection }) {
  const c = useTheme();
  const t = tone(p, c);
  const { title, detail } = statusText(p);
  return (
    <View accessible style={{
      borderRadius: 22, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12,
      backgroundColor: t.bg, borderWidth: 1, borderColor: t.edge, boxShadow: t.glow,
    }}>
      <SymbolView name={p.amber ? 'arrow.up.right' : 'chart.line.uptrend.xyaxis'} size={24} weight="semibold" tintColor={t.icon} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.fg }}>{title}</Text>
        <Text style={{ fontSize: 13, color: t.fg, opacity: 0.8, marginTop: 1 }}>{detail}</Text>
      </View>
    </View>
  );
}
