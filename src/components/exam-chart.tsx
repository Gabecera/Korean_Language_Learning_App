import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, { useAnimatedProps, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { useTheme } from '../constants/colors';
import { shortDate, t as tr, weekday } from '../lib/i18n';
import { useReduceMotion } from './glass/accessibility';
import { gradeColor, gradeOf } from '../lib/grades';
import { minutesNeeded, nextMilestone, pct, pctNum, realPct, realScore, statusText, type BoostView, type Milestone, type Point, type Projection } from '../lib/exam-projection';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Goal-vs-you chart (docs/design/glass/YourExam.dc.html): the expected score in percent (bot findings
// Batch 4; adding words to the exam can make it dip, since new words count 0 until studied). You =
// solid green + soft fill with a dot on today, Forecast = dotted (amber when short), Goal path = gray
// dashed. `compact` = the Exams tab card (no legend).
// Batch 6: `view` = the minutes slider's numbers (exam-details): the dashed line and the diamonds follow it, and
// "+7 min" tags sit by the next diamond not reached and the exam end. `flash` = a piece of the You line drawn
// white and pulsed `times` times (new since your last visit, or a cram's gain); Reduce Motion: not drawn.
// Dec 13: past percentages are shown: a % scale on the left (full chart only), a dot on each past day of
// the You line with its % on a few of them (spaced out), and the newest change (yesterday's point → today)
// drawn in a lighter green (goodNew) that flashes 3 times when the chart appears, with "+3%" by today's dot.
// Milestones, made easier to see (Dec 13): a full-height dashed guide, a bigger diamond with a soft halo, a
// "Q3 · 38%" pill above it (full chart), and the next one to come pulses a ring 3 times when the chart
// appears (Reduce Motion: no pulse). Green = reached (or forecast to), amber = short.
// Dec 15: the slider's line is slate and dotted, with a dot + its % at each quiz still to come and on exam
// day, so you see where the extra minutes would take you by then (full chart only).

const DAY = 86_400_000;

export function ExamChart({ p, height = 120, compact = false, view = null, flash = null }: {
  p: Projection; height?: number; compact?: boolean; view?: BoostView | null; flash?: { from: Point; times: number } | null;
}) {
  const c = useTheme();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null); // the milestone whose numbers are showing (tap a diamond)
  const end = p.exam.date!;
  // Dec 15: the chart takes the color of the Grade it ends on: your real Grade once it's in, else the expected
  // one (the slider's while it's moved); under C = pink
  const endShare = p.days < 0 ? (realScore(p.exam) ?? p.score) : view && view.minutes > 0 ? view.forecast : p.score;
  const endGrade = gradeOf(endShare);
  const gc = endGrade ? gradeColor(endGrade, c) : c.missLine;
  const lineColor = gc;

  // "With +5 min": shown while short or while the extra minutes are on; the slider's value while it's moved
  const boostLine = view ? (view.minutes > 0 ? view.line : null) : p.boost && (p.short || p.boost.on) ? p.boost.line : null;
  const boostMin = view ? view.minutes : p.boost?.minutes ?? 0;
  const boostForecast = view ? view.forecast : p.boost?.forecast ?? 0;
  // Milestones (unit quizzes) inside the chart's range: a tick, a diamond at their goal, a label
  const marks = (view ? view.milestones : p.milestones).filter((m) => m.day >= p.start && m.day <= end);
  // A past quiz with your score: two diamonds on its guide, the app's guess (hollow) and your score (filled)
  const all = [...p.history, ...p.forecastLine, ...p.goalLine, ...(boostLine ?? []), ...marks.flatMap((m) => [{ day: m.day, value: xOf(m) }, ...(m.adjusted !== null ? [{ day: m.day, value: m.adjusted }] : [])])];
  const lo = Math.min(...all.map((x) => x.value));
  const hi = Math.max(...all.map((x) => x.value), p.goal);
  const pad = Math.max(0.02, (hi - lo) * 0.12);
  const yMin = Math.max(0, lo - pad);
  const yMax = Math.min(1.02, hi + pad);
  const span = Math.max(DAY, end - p.start);
  const GUTTER = compact ? 4 : 34; // room for the % scale
  const x = (day: number) => GUTTER + ((day - p.start) / span) * (width - GUTTER - 4);
  const y = (v: number) => 4 + (1 - (v - yMin) / Math.max(0.01, yMax - yMin)) * (height - 10);
  const path = (pts: Point[]) => pts.map((pt, i) => `${i ? 'L' : 'M'}${x(pt.day).toFixed(1)} ${y(pt.value).toFixed(1)}`).join(' ');

  const you = p.history;
  const last = you.at(-1)!;
  const prev = you.length > 1 ? you.at(-2)! : null;
  const change = prev ? pctNum(last.value) - pctNum(prev.value) : 0;
  // The % scale: round steps (5 or 10 points), at most 4 lines
  const step = yMax - yMin > 0.3 ? 0.2 : yMax - yMin > 0.15 ? 0.1 : 0.05;
  const ticks: number[] = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax - 0.01; v += step) ticks.push(Math.round(v * 100) / 100);
  // Past days' labels: the first point and any point at least 3 points from the last labeled one,
  // 40 pt apart, never next to today's dot
  const labeled: Point[] = [];
  if (!compact && width > 0) {
    for (const pt of you.slice(0, -1)) {
      const before = labeled.at(-1);
      if (x(last.day) - x(pt.day) < 44) break;
      if (marks.some((m) => Math.abs(x(m.day) - x(pt.day)) < 58)) continue; // a milestone pill may sit there
      if (!before || (x(pt.day) - x(before.day) >= 40 && Math.abs(pctNum(pt.value) - pctNum(before.value)) >= 3)) labeled.push(pt);
    }
  }
  const area = you.length > 1 ? `${path(you)} L${x(last.day).toFixed(1)} ${height} L${x(you[0].day).toFixed(1)} ${height} Z` : '';
  const fmt = shortDate;
  // "+7 min" tags: the next diamond not reached, and the exam end while short (the fewest minutes that get there)
  const nextMark = !compact && p.boost ? marks.find((m) => !m.past && !m.ok && m.value !== null) ?? null : null;
  const nextNeed = nextMark ? minutesNeeded(p, nextMark) : null;
  const examReached = view ? view.reachable : !p.short;
  const examNeed = !compact && p.boost && !examReached ? minutesNeeded(p) : null;
  // The slider line's stops: each quiz still to come and exam day, labels kept 36 pt apart (the exam's wins)
  const boostStops: Point[] = [];
  if (!compact && width > 0 && boostLine && boostLine.length > 1) {
    const at = (day: number) => boostLine.find((pt) => pt.day >= day) ?? boostLine.at(-1)!;
    const days = [...marks.filter((m) => m.day > last.day).map((m) => m.day), end];
    for (const d of days.reverse()) {
      if (boostStops.some((s) => Math.abs(x(s.day) - x(d)) < 36)) continue;
      boostStops.push({ day: d, value: at(d).value });
    }
  }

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
  // The newest change: lighter green, 3 flashes when the chart appears (Reduce Motion: steady)
  const fresh = useSharedValue(1);
  const freshKey = `${last.day}:${last.value}`;
  useEffect(() => {
    if (reduce || !width || !prev) return;
    fresh.value = withSequence(
      withTiming(0.25, { duration: 220 }), withTiming(1, { duration: 260 }),
      withTiming(0.25, { duration: 220 }), withTiming(1, { duration: 260 }),
      withTiming(0.25, { duration: 220 }), withTiming(1, { duration: 320 }),
    );
  }, [freshKey, reduce, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const freshProps = useAnimatedProps(() => ({ strokeOpacity: fresh.value }));
  // The next milestone: a ring that grows and fades, 3 times, when the chart appears
  const coming = nextMilestone(view ? { ...p, milestones: view.milestones } : p);
  const nextMark2 = coming && marks.some((m) => m.exam.id === coming.exam.id) ? coming : null;
  const ring = useSharedValue(0);
  useEffect(() => {
    if (reduce || !width || !nextMark2) return;
    ring.value = 0;
    ring.value = withSequence(
      withTiming(1, { duration: 900 }), withTiming(0, { duration: 0 }),
      withTiming(1, { duration: 900 }), withTiming(0, { duration: 0 }),
      withTiming(1, { duration: 900 }), withTiming(0, { duration: 0 }),
    );
  }, [nextMark2?.exam.id, reduce, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const dr = compact ? 6 : 8.5; // diamond size
  // Every diamond's spot, for the touch layer (the nearest one to the finger wins)
  const spots = !compact && width > 0 ? marks.flatMap((m) => diamondsOf(m).map((d) => ({
    key: `${m.exam.id}:${d.kind}`, cx: x(m.day), cy: y(d.value), label: `${m.exam.name}. ${d.text}${d.sub ? `. ${d.sub}` : ''}`,
  }))) : [];
  const nearest = (px: number, py: number, within: number): string | null => {
    let best: string | null = null, bd = within * within;
    for (const sp of spots) {
      const d2 = (sp.cx - px) ** 2 + (sp.cy - py) ** 2;
      if (d2 <= bd) { bd = d2; best = sp.key; }
    }
    return best;
  };
  // "+3%" by today's dot: above it, or below when a milestone diamond sits right above
  const changeBelow = marks.some((m) => Math.abs(x(m.day) - x(last.day)) < 34 && y(xOf(m)) < y(last.value));
  // Milestone tags ("Q2") at the foot of each dashed guide, where the chart is empty: the next one first,
  // the others when there's room (not on top of another tag or of the You line). The card below lists them all
  const tags: { m: (typeof marks)[number]; at: number }[] = [];
  if (!compact && width > 0) {
    const order = [...marks].sort((a, b) => (a.exam.id === coming?.exam.id ? -1 : b.exam.id === coming?.exam.id ? 1 : a.day - b.day));
    const lineAt = (day: number) => {
      const before = you.filter((pt) => pt.day <= day).at(-1);
      return before && day <= last.day ? y(before.value) : null;
    };
    for (const m of order) {
      const at = x(m.day);
      if (tags.some((tg) => Math.abs(tg.at - at) < 34)) continue;
      const ly = lineAt(m.day);
      if (ly !== null && ly > height - 30) continue;
      tags.push({ m, at });
    }
  }
  const ringProps = useAnimatedProps(() => ({ r: dr + 2 + ring.value * 12, strokeOpacity: ring.value > 0 ? 0.9 * (1 - ring.value) : 0 }));

  const label = p.days < 0
    ? tr(`Expected Grade on exam day ${pct(p.score)}, goal ${pct(p.goal)}`, `시험 날 예상 성적 ${pct(p.score)}, 목표 ${pct(p.goal)}`)
    : tr(`Earned so far ${pct(p.earned)}, forecast ${pct(p.score)} by exam day, goal ${pct(p.goal)}`, `지금까지 얻은 점수 ${pct(p.earned)}, 시험 날 예상 ${pct(p.score)}, 목표 ${pct(p.goal)}`);

  return (
    <View style={{ gap: 8 }}>
      {!compact && (
        <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
          {/* Dec 15: the green line is "Exam readiness"; ⓘ explains every line and the small % on it, so the chart itself stays uncluttered */}
          <Pressable onPress={explainChart} hitSlop={8} accessibilityRole="button" accessibilityHint={tr('Explains the chart', '그래프 설명')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Legend color={gc} kind="solid" text={tr(`Exam readiness ${pct(last.value)}`, `시험 준비도 ${pct(last.value)}`)} />
            <SymbolView name="info.circle" size={13} tintColor={c.textSecondary} />
          </Pressable>
          {p.days >= 0 && <Legend color={lineColor} kind="dotted" text={`${p.short ? tr('Current pace', '지금 속도') : tr('Forecast', '예상')} ${pct(p.score)}`} />}
          {boostLine && <Legend color={c.boostLine} kind="dotted" text={tr(`With +${boostMin} min ${pct(boostForecast)}`, `+${boostMin}분이면 ${pct(boostForecast)}`)} />}
          <Legend color={c.muted} kind="dashed" text={tr('Goal path', '목표 경로')} />
          {marks.length > 0 && <Legend color={c.milestone} kind="diamond" text={tr('Quiz goals', '퀴즈 목표')} />}
        </View>
      )}
      <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible accessibilityRole="image" accessibilityLabel={label}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={`fillYou${p.exam.id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={gc} stopOpacity={0.35} />
                <Stop offset="1" stopColor={gc} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {compact ? (
              <>
                <Line x1={0} x2={width} y1={height * 0.3} y2={height * 0.3} stroke={c.chartGrid} />
                <Line x1={0} x2={width} y1={height * 0.63} y2={height * 0.63} stroke={c.chartGrid} />
              </>
            ) : ticks.map((v) => (
              <Line key={`g${v}`} x1={GUTTER} x2={width} y1={y(v)} y2={y(v)} stroke={c.chartGrid} />
            ))}
            {area ? <Path d={area} fill={`url(#fillYou${p.exam.id})`} /> : null}
            {marks.map((m) => (
              <Line key={`t${m.exam.id}`} x1={x(m.day)} x2={x(m.day)} y1={height} y2={0} stroke={m.ok ? c.milestone : c.missLine}
                strokeWidth={1.5} strokeDasharray="3 4" strokeOpacity={0.55} />
            ))}
            <Path d={path(p.goalLine)} fill="none" stroke={c.muted} strokeWidth={1.5} strokeDasharray="6 4" />
            {p.forecastLine.length > 1 && (
              <Path d={path(p.forecastLine)} fill="none" stroke={lineColor} strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" />
            )}
            {boostLine && boostLine.length > 1 && (
              <Path d={path(boostLine)} fill="none" stroke={c.boostLine} strokeWidth={compact ? 2 : 3} strokeDasharray={compact ? '2 4' : '0.1 6'} strokeLinecap="round" />
            )}
            {boostStops.map((s) => (
              <Circle key={`b${s.day}`} cx={x(s.day)} cy={y(s.value)} r={4} fill={c.boostLine} stroke={c.auroraBase} strokeWidth={1.5} />
            ))}
            {you.length > 2 && (
              <Path d={path(you.slice(0, -1))} fill="none" stroke={gc} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {/* Past days: a small dot each (full chart) */}
            {!compact && you.slice(0, -1).map((pt) => (
              <Circle key={`h${pt.day}`} cx={x(pt.day)} cy={y(pt.value)} r={2.4} fill={gc} />
            ))}
            {/* The newest change in lighter green, flashing */}
            {prev && (
              <AnimatedPath d={`M${x(prev.day).toFixed(1)} ${y(prev.value).toFixed(1)} L${x(last.day).toFixed(1)} ${y(last.value).toFixed(1)}`}
                stroke={gc} strokeWidth={3.2} strokeLinecap="round" fill="none" animatedProps={freshProps} />
            )}
            {/* Milestone diamonds (Dec 15, all on the big exam's readiness scale): gray = X, the readiness that day
                (expected); a marked quiz adds R = X × your score ÷ the quiz's expected score, blue when it reaches the
                goal path, amber when short, joined to X by a short line */}
            {marks.map((m) => {
              const cx = x(m.day), r = dr, xy = y(xOf(m));
              const color = m.ok ? c.milestone : c.missLine;
              return (
                <G key={`d${m.exam.id}`}>
                  {m.adjusted !== null && <Line x1={cx} x2={cx} y1={xy} y2={y(m.adjusted)} stroke={color} strokeWidth={2} strokeOpacity={0.6} />}
                  {nextMark2?.exam.id === m.exam.id && !reduce && (
                    <AnimatedCircle cx={cx} cy={xy} fill="none" stroke={c.textSecondary} strokeWidth={2} animatedProps={ringProps} />
                  )}
                  <Path d={`M${cx} ${xy - r} L${cx + r} ${xy} L${cx} ${xy + r} L${cx - r} ${xy} Z`}
                    fill={c.muted} stroke={c.auroraBase} strokeWidth={2} />
                  {m.adjusted !== null && (
                    <>
                      <Circle cx={cx} cy={y(m.adjusted)} r={r + 6} fill={color} fillOpacity={0.22} />
                      <Path d={`M${cx} ${y(m.adjusted) - r} L${cx + r} ${y(m.adjusted)} L${cx} ${y(m.adjusted) + r} L${cx - r} ${y(m.adjusted)} Z`}
                        fill={color} stroke={c.auroraBase} strokeWidth={2} />
                    </>
                  )}
                </G>
              );
            })}
            {/* The diamond being held: a ring round it */}
            {(() => {
              const sp = spots.find((q) => q.key === picked);
              return sp ? <Circle cx={sp.cx} cy={sp.cy} r={dr + 5} fill="none" stroke={c.ink} strokeWidth={2} /> : null;
            })()}
            {flash && !reduce && (
              <AnimatedPath d={`M${x(flash.from.day).toFixed(1)} ${y(flash.from.value).toFixed(1)} L${x(last.day).toFixed(1)} ${y(last.value).toFixed(1)}`}
                stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" animatedProps={flashProps} />
            )}
            <Circle cx={x(last.day)} cy={y(last.value)} r={5.5} fill={gc} stroke={c.auroraBase} strokeWidth={2} />
          </Svg>
        )}
        {/* The % scale and the past days' percentages (full chart) */}
        {width > 0 && !compact && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {ticks.map((v) => (
              <Text key={`t${v}`} maxFontSizeMultiplier={1.2} numberOfLines={1}
                style={{ position: 'absolute', left: 0, width: GUTTER - 4, textAlign: 'right', top: y(v) - 7, fontSize: 10, color: c.muted, fontVariant: ['tabular-nums'] }}>
                {Math.round(v * 100)}%
              </Text>
            ))}
            {labeled.map((pt) => (
              <Text key={`v${pt.day}`} maxFontSizeMultiplier={1.2} numberOfLines={1}
                style={{ position: 'absolute', left: x(pt.day) - 20, width: 40, textAlign: 'center', top: Math.max(0, y(pt.value) - 17), fontSize: 10, fontWeight: '600', color: c.textSecondary, fontVariant: ['tabular-nums'] }}>
                {pct(pt.value)}
              </Text>
            ))}
            {prev && change !== 0 && (
              <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
                style={{ position: 'absolute', left: Math.min(width - 44, x(last.day) - 22), width: 44, textAlign: 'center', top: changeBelow ? Math.min(height - 16, y(last.value) + 9) : Math.max(0, y(last.value) - 22), fontSize: 11, fontWeight: '700', color: change > 0 ? c.goodText : c.amberText, fontVariant: ['tabular-nums'] }}>
                {change > 0 ? '+' : ''}{change}%
              </Text>
            )}
          </View>
        )}
        {/* The slider line's % at each stop: above the dot, below when a diamond or the forecast sits right above */}
        {boostStops.length > 0 && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {boostStops.map((s) => {
              const cx = x(s.day), cy = y(s.value);
              const crowded = marks.some((m) => Math.abs(x(m.day) - cx) < 14 && cy - y(xOf(m)) > 0 && cy - y(xOf(m)) < 26) || cy < 18;
              return (
                <Text key={`bl${s.day}`} maxFontSizeMultiplier={1.2} numberOfLines={1}
                  style={{ position: 'absolute', left: Math.min(width - 40, Math.max(GUTTER - 4, cx - 20)), width: 40, textAlign: 'center', top: crowded ? Math.min(height - 16, cy + 7) : cy - 19, fontSize: 11, fontWeight: '800', color: c.boostText, fontVariant: ['tabular-nums'] }}>
                  {pct(s.value)}
                </Text>
              );
            })}
          </View>
        )}
        {/* Milestone tags ("Q2") at the foot of their guides */}
        {tags.length > 0 && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {tags.map(({ m, at }) => {
              const isNext = m.exam.id === coming?.exam.id;
              return (
                <View key={`p${m.exam.id}`} style={{ position: 'absolute', left: Math.min(width - 44, Math.max(GUTTER - 4, at - 22)), width: 44, alignItems: 'center', top: height - 20 }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
                    style={{
                      fontSize: 11, fontWeight: '800', color: m.ok ? c.milestoneText : c.missText, overflow: 'hidden', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1,
                      ...(isNext ? { backgroundColor: m.ok ? c.milestoneBg : c.missBg, borderWidth: 1, borderColor: m.ok ? c.milestoneEdge : c.missEdge } : {}),
                    }}>
                    {m.short}{m.past && m.ok ? ' ✓' : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        {/* Touch and slide over the diamonds (or hover with a pointer): the nearest one's number in a small bubble, gone when you let go (Dec 15) */}
        {width > 0 && !compact && marks.length > 0 && (
          <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {/* One touch layer: put a finger on or near a diamond and slide; the nearest diamond shows its bubble
                (so two close diamonds are easy to tell apart), lift to hide. A mouse pointer works the same */}
            <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
              onStartShouldSetResponder={(e) => nearest(e.nativeEvent.locationX, e.nativeEvent.locationY, 30) !== null}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => setPicked(nearest(e.nativeEvent.locationX, e.nativeEvent.locationY, 30))}
              onResponderMove={(e) => { const k = nearest(e.nativeEvent.locationX, e.nativeEvent.locationY, 80); if (k) setPicked(k); }}
              onResponderRelease={() => setPicked(null)} onResponderTerminate={() => setPicked(null)}
              onPointerMove={(e) => { if (e.nativeEvent.pointerType === 'mouse') setPicked(nearest(e.nativeEvent.offsetX, e.nativeEvent.offsetY, 30)); }}
              onPointerLeave={() => setPicked(null)} />
            {spots.map((sp) => (
              <View key={`a11y${sp.key}`} accessible accessibilityRole="text" accessibilityLabel={sp.label} pointerEvents="none"
                style={{ position: 'absolute', left: sp.cx - 14, top: sp.cy - 14, width: 28, height: 28 }} />
            ))}
            {(() => {
              const m = marks.find((mm) => picked?.startsWith(`${mm.exam.id}:`));
              const d = m && diamondsOf(m).find((dd) => picked === `${m.exam.id}:${dd.kind}`);
              if (!m || !d) return null;
              const W = d.sub ? 176 : 150, H = d.sub ? 62 : 46;
              const cy = y(d.value);
              const left = Math.min(width - W, Math.max(0, x(m.day) - W / 2));
              const top = cy > H + 12 ? cy - H - 10 : Math.min(height - H, cy + 14);
              const fg = d.kind === 'r' ? (m.ok ? c.milestoneText : c.missText) : c.ink;
              return (
                <View pointerEvents="none"
                  style={{ position: 'absolute', left, top, width: W, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12,
                    backgroundColor: c.glassSolid, borderWidth: 1, borderColor: d.kind === 'r' ? (m.ok ? c.milestoneEdge : c.missEdge) : c.glassEdge }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: 11, color: c.textSecondary }}>
                    {m.exam.name} · {m.past ? shortDate(m.day) : weekday(m.day)}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 13, fontWeight: '700', color: fg, fontVariant: ['tabular-nums'] }}>
                    {d.text}
                  </Text>
                  {d.sub && <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 11, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{d.sub}</Text>}
                </View>
              );
            })()}
          </View>
        )}
        {/* "+7 min" tags over the chart */}
        {width > 0 && (nextMark && nextNeed !== null || examNeed !== null) && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height }}>
            {nextMark && nextNeed !== null && nextNeed > 0 && (
              <Tag left={x(nextMark.day)} top={y(nextMark.goal) + 40} text={tr(`+${nextNeed} min`, `+${nextNeed}분`)} reached={nextMark.ok} />
            )}
            {examNeed !== null && examNeed > 0 && <Tag left={width - 30} top={y(p.goal)} text={tr(`+${examNeed} min`, `+${examNeed}분`)} reached={false} />}
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', height: 14 }}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.muted }}>{p.days > 0 && you.length === 1 ? tr('Today', '오늘') : fmt(p.start)}</Text>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.muted }}>{tr('Exam', '시험')} · {fmt(end)}</Text>
        {/* Compact chart: "Q3" under each milestone's guide, when it doesn't crowd the end labels (the full chart has tags at the foot of each guide) */}
        {width > 0 && compact && marks.map((m) => {
          const at = x(m.day);
          if (at < 46 || at > width - 96) return null;
          return (
            <Text key={`l${m.exam.id}`} numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ position: 'absolute', left: at - 16, width: 32, textAlign: 'center', fontSize: 11, fontWeight: '800', color: m.ok ? c.milestoneText : c.missText }}>{m.short}</Text>
          );
        })}
        {/* "Today" under the dot, when there's room between the two end labels */}
        {width > 0 && p.days > 0 && you.length > 1 && x(last.day) > 70 && x(last.day) < width - 110 && (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ position: 'absolute', left: x(last.day) - 30, width: 60, textAlign: 'center', fontSize: 11, fontWeight: '600', color: c.textSecondary }}>{tr('Today', '오늘')}</Text>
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

// Where a milestone's gray diamond sits: X, the big exam's readiness that day (its goal when nothing was saved)
const xOf = (m: Milestone) => m.value ?? m.goal;

// A milestone's diamonds and what each says while held: X (gray) and, on a marked quiz, R
function diamondsOf(m: Milestone): { kind: 'x' | 'r'; value: number; text: string; sub?: string }[] {
  const xs = { kind: 'x' as const, value: xOf(m), text: m.value === null ? tr('No readiness saved', '저장된 준비도 없음') : tr(`Expected readiness ${pct(m.value)}`, `예상 준비도 ${pct(m.value)}`) };
  if (m.adjusted === null) return [xs];
  return [xs, {
    kind: 'r', value: m.adjusted,
    text: tr(`Actual readiness ${pct(m.adjusted)}`, `실제 준비도 ${pct(m.adjusted)}`),
    sub: tr(`Grade ${realPct(m.real!)} of ${pct(m.expected!)} expected`, `예상 ${pct(m.expected!)} 중 ${realPct(m.real!)} 받음`),
  }];
}

// What the chart's lines and numbers mean (the legend's ⓘ)
function explainChart() {
  Alert.alert(tr('Reading the chart', '그래프 보는 법'), tr(
    'Exam readiness (solid line): the score you’d expect on exam day, from how well you know the exam’s words that day. Its color is the Grade it ends on: C purple, B lime, A green, A+ blue, pink under C (your real Grade once the exam is done). The small % on the line are earlier days.\n\nForecast (dotted): where readiness is heading if you keep up your reviews.\n\nWith +N min (dark dotted): the same with extra minutes a night from the slider, with the % you’d reach by each quiz and on exam day.\n\nGoal path (gray): where you need to be to reach 90% on exam day. Gray diamonds: your expected readiness on each quiz day. On a quiz you’ve marked, a second diamond shows your actual readiness: expected readiness × your Grade ÷ the quiz’s expected Grade (blue = on the goal path, pink = under it). Touch a diamond and slide between them to see each number.',
    '시험 준비도(실선): 그날 시험 단어를 얼마나 잘 아는지로 본 시험 날 예상 성적이에요. 선 색은 끝나는 등급이에요: C 보라, B 라임, A 초록, A+ 파랑, C 아래는 분홍 (시험이 끝나면 실제 성적). 선 위의 작은 %는 지난 날들의 준비도예요.\n\n예상(점선): 복습을 계속하면 준비도가 갈 곳이에요.\n\n+N분(진한 점선): 슬라이더의 매일 밤 추가 시간을 더했을 때예요. 각 퀴즈와 시험 날에 도달할 %가 표시돼요.\n\n목표 경로(회색): 시험 날 90%에 가려면 있어야 할 위치예요. 회색 다이아몬드: 각 퀴즈 날의 예상 준비도예요. 결과를 표시한 퀴즈는 두 번째 다이아몬드가 실제 준비도를 보여줘요: 예상 준비도 × 내 성적 ÷ 퀴즈 예상 성적 (파란색 = 목표 경로 위, 분홍색 = 아래). 다이아몬드를 누른 채 움직이면 각 숫자가 보여요.',
  ));
}

function Legend({ color, kind, text }: { color: string; kind: 'solid' | 'dotted' | 'dashed' | 'diamond'; text: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {kind === 'diamond'
        ? <View style={{ width: 10, height: 10, marginHorizontal: 2, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
        : kind === 'solid'
        ? <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: color }} />
        : <View style={{ width: 14, borderTopWidth: 2, borderStyle: kind, borderColor: color }} />}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}

// Status colors: green on track (or done), pink a little short. Never red.
function tone(p: Projection, c: ReturnType<typeof useTheme>) {
  // Dec 15: a finished exam with your Grade takes that Grade's color; pink only when it's under C (failed).
  // No Grade yet, or a little short before the exam: calm slate (the amber tokens); else green
  if (p.days < 0) {
    const r = realScore(p.exam);
    const g = r === null ? null : gradeOf(r);
    if (g) {
      const col = gradeColor(g, c);
      return { fg: c.ink, bg: `${col}22`, edge: `${col}66`, icon: col, glow: undefined };
    }
    if (r !== null) return { fg: c.missText, bg: c.missBg, edge: c.missEdge, icon: c.missLine, glow: undefined };
    return { fg: c.amberText, bg: c.amberBg, edge: c.amberEdge, icon: c.amberLine, glow: undefined };
  }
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
  const [held, setHeld] = useState(false);
  // Every exam (Dec 15): the title alone; the detail shows while you hold the ⓘ
  return (
    <View accessible accessibilityLabel={`${title}. ${detail}`} style={{
      borderRadius: 22, borderCurve: 'continuous', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12,
      backgroundColor: t.bg, borderWidth: 1, borderColor: t.edge, boxShadow: t.glow,
    }}>
      <SymbolView name={p.amber ? 'arrow.up.right' : 'chart.line.uptrend.xyaxis'} size={24} weight="semibold" tintColor={t.icon} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.fg }}>{title}</Text>
        {held && <Text style={{ fontSize: 13, color: t.fg, opacity: 0.8, marginTop: 1 }}>{detail}</Text>}
      </View>
      {(
        <Pressable onPressIn={() => setHeld(true)} onPressOut={() => setHeld(false)} hitSlop={12} accessibilityElementsHidden>
          <SymbolView name={held ? 'info.circle.fill' : 'info.circle'} size={20} tintColor={t.fg} />
        </Pressable>
      )}
    </View>
  );
}
