import { useCallback, useState } from 'react';
import { Host, Slider } from '@expo/ui/swift-ui';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { ExamChart, ExamStatusCard } from '../components/exam-chart';
import { GearRow, nextGearLine } from '../components/exam-gear';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { UndoToast } from '../components/undo-toast';
import { CHECKPOINTS, boostAt, examHeading, examSubtitle, gearShare, needsLine, nextMilestone, pct, pctNum, projection, startBoost, stopBoost, type Point, type Projection } from '../lib/exam-projection';
import { MAX_BOOST_MIN } from '../lib/exam-boost';
import { cramOffered } from '../lib/cram';
import { forgetExamStatus } from '../lib/exam-status';
import { getExam, relativeDay, type Exam } from '../lib/exams';
import { nav } from '../lib/nav';
import { markedMisses, missedLinkOpen } from '../lib/quiz-misses';
import { getCompanion } from '../lib/settings';
import { offerUndo } from '../lib/undo';

// Exam details (docs/design/glass/YourExam.dc.html, screens 25/26): status, the goal-vs-you chart,
// ready now and the still-shaky words. Opened from the Exams tab and Home's exam pill.
// "Add 5 min tonight" (3c-3, docs/plans/exam-boost.md) shows under the status card while short.
// Gear checkpoints (Shield 70 · Helmet 85 · Sword 95, 3c-4) on the Ready now card.
// Batch 6: a 0–30 extra-minutes slider under the chart (live chart, number and diamonds; "+7 min" tags),
// "Add 7 min a night", the Cram button, and the You line's new piece since your last visit flashes white.
const SHAKY_SHOWN = 5;

// The You line's last point shown here, per exam (localStorage, phone only): what's new since then flashes
const seenKey = (id: string) => `examSeen.${id}`;
function sinceLastVisit(p: Projection): { from: Point; times: number } | null {
  const last = p.history.at(-1);
  if (!last || p.days < 0) return null;
  let seen: Point | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(seenKey(p.exam.id)) ?? 'null');
  } catch {}
  localStorage.setItem(seenKey(p.exam.id), JSON.stringify(last));
  if (!seen || pctNum(last.value) <= pctNum(seen.value)) return null;
  // From the point shown last time (or the start of the chart, if that's older)
  return { from: seen.day >= p.start ? seen : { day: p.start, value: seen.value }, times: 3 };
}

export default function ExamDetails() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [exam, setExam] = useState(() => getExam(id));
  const [p, setP] = useState<Projection | null | undefined>(undefined); // undefined = working it out
  const [allShaky, setAllShaky] = useState(false);
  const [plant] = useState(() => getCompanion() === 'plant'); // plant: flowers instead of gear
  const [minutes, setMinutes] = useState<number | null>(null); // the slider (null = not moved: the saved / offered minutes)
  const [flash, setFlash] = useState<{ from: Point; times: number } | null>(null);
  const [canCram, setCanCram] = useState(false);

  useFocusEffect(useCallback(() => {
    const e = getExam(id);
    setExam(e);
    const t = setTimeout(() => {
      const pr = e ? projection(e) : null;
      setP(pr);
      setMinutes(null);
      setFlash(pr ? sinceLastVisit(pr) : null);
      setCanCram(cramOffered(e));
    }, 0);
    return () => clearTimeout(t);
  }, [id]));

  // After turning the extra minutes on/off: fresh numbers here and on Home's pill
  function redraw(e: Exam) {
    forgetExamStatus();
    setP(projection(e));
  }
  function addMinutes(e: Exam, minutes: number, before: number | null) {
    startBoost(e, minutes);
    redraw(e);
    setMinutes(null);
    offerUndo(`Added ${minutes} min a night`, () => (before ? startBoost(e, before) : stopBoost(e)));
  }
  function turnOff(e: Exam, minutes: number) {
    stopBoost(e);
    redraw(e);
    offerUndo('Extra minutes off', () => startBoost(e, minutes));
  }

  const top = (
    <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel="Back"
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name="chevron.left" size={17} weight="semibold" tintColor={c.ink} />
    </Glass>
  );

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 16 }}>
          {top}
          <Text style={{ fontSize: 17, color: c.textSecondary }}>This exam was deleted.</Text>
        </View>
      </AuroraBackground>
    );
  }

  const shaky = p?.pool ?? [];
  const shakyNote = !p || p.days <= 0 || !p.hasPrep ? '' : p.prepStart > p.exam.date! - p.days * 86_400_000 // = today
    ? `prep starts ${new Date(p.prepStart).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
    : "in tonight's words to keep fresh";

  return (
    <AuroraBackground variant="session">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 32, gap: 14 }}>
        {top}
        <View>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{examHeading(exam)}</Text>
          <Text style={{ fontSize: 14, color: c.textSecondary, marginTop: 3 }}>{examSubtitle(exam)}</Text>
        </View>

        {p === undefined ? (
          <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
        ) : p === null ? (
          <Glass style={{ padding: 18 }}>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>
              {exam.date === null
                ? 'Give this exam a date to see a forecast.'
                : 'The forecast starts when you study its words (homework).'}
            </Text>
          </Glass>
        ) : (
          <>
            <ExamStatusCard p={p} />
            <BiasLine p={p} />

            <Glass radius={26} style={{ padding: 16, gap: 10 }}>
              {(() => {
                // The big number: the forecast, with the slider's minutes when moved
                const m = minutes ?? (p.boost?.on ? p.boost.minutes : 0);
                const v = p.boost ? boostAt(p, m) : null;
                const shown = v ? v.forecast : p.score;
                const gain = v ? pctNum(v.forecast) - pctNum(p.score) : 0;
                return (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>
                      Expected <Text style={{ fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{pct(shown)}</Text>
                      {gain > 0 ? <Text style={{ color: c.goodText }}> (+{gain} from your minutes)</Text> : null}
                    </Text>
                    <Text style={{ fontSize: 13, color: c.muted }}>Goal {pct(p.goal)}</Text>
                  </View>
                );
              })()}
              <ExamChart p={p} flash={flash}
                view={p.boost && (minutes !== null || p.boost.on) ? boostAt(p, minutes ?? p.boost.minutes) : null} />
              {/* The old count, as a detail: words at the prep target or more on exam day */}
              <Text style={{ fontSize: 12, color: c.textSecondary }}>
                {p.ready} of {p.words} words solid{p.days < 0 ? ' on exam day' : ''}{p.notStudied > 0 ? ` · ${p.notStudied} not studied yet` : ''}
              </Text>
            </Glass>

            {/* Milestones: the unit quizzes on the way, each with its goal (docs/plans/exam-milestones.md). Dec 13: right
                under the chart, with a "2 of 4 reached" count and the next one highlighted */}
            {p.milestones.length > 0 && (() => {
              const next = nextMilestone(p);
              const done = p.milestones.filter((m) => m.past);
              const reached = done.filter((m) => m.ok).length;
              return (
                <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={{ ...typography.label, color: c.muted }}>Milestones</Text>
                    {done.length > 0 && (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: reached === done.length ? c.goodText : c.textSecondary }}>
                        {reached} of {done.length} reached{reached === done.length ? ' ✓' : ''}
                      </Text>
                    )}
                  </View>
                  {p.milestones.map((m) => {
                    const v = m.value ?? 0;
                    const short = Math.max(1, Math.round((m.goal - v) * 100));
                    const line = m.value === null
                      ? `Goal ${pct(m.goal)}`
                      : m.past
                      ? `Goal ${pct(m.goal)} · you had ${pct(v)}${m.ok ? ' ✓' : ''}`
                      : `Goal ${pct(m.goal)} · forecast ${pct(v)}${m.ok ? ' ✓' : ` · ${short} ${short === 1 ? 'point' : 'points'} short`}`;
                    const isNext = next?.exam.id === m.exam.id;
                    const color = m.ok ? c.good : c.amberLine;
                    return (
                      <Pressable key={m.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: m.exam.id } })}
                        accessibilityRole="button" accessibilityLabel={`${isNext ? 'Next milestone: ' : ''}${m.exam.name}. ${line}`}
                        style={({ pressed }) => ({
                          flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : m.past ? 0.85 : 1,
                          ...(isNext ? { marginHorizontal: -10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 16, backgroundColor: m.ok ? c.goodBg : c.amberBg, borderWidth: 1, borderColor: m.ok ? c.goodEdge : c.amberEdge } : {}),
                        })}>
                        <View style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}>
                          <View style={{ position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: color, opacity: 0.22 }} />
                          <View style={{ width: 12, height: 12, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          {isNext && <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: m.ok ? c.goodText : c.amberText }}>NEXT</Text>}
                          <Text style={{ fontSize: isNext ? 16 : 15, fontWeight: isNext ? '700' : '600', color: c.ink }} numberOfLines={1}>
                            {m.exam.name} · <Text style={{ fontWeight: '400', color: c.textSecondary }}>{m.past ? new Date(m.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : relativeDay(m.day)} · {m.scope}</Text>
                          </Text>
                          <Text style={{ fontSize: 13, fontWeight: '600', color: m.ok ? c.goodText : c.amberText }}>{line}</Text>
                        </View>
                        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
                      </Pressable>
                    );
                  })}
                  <Text style={{ fontSize: 12, color: c.muted }}>Each goal is the {p.exam.name} average you need by that quiz: {pct(p.goal)} of the words covered so far, so the goals climb to {pct(p.goal)} on exam day.</Text>
                </Glass>
              );
            })()}


            {/* Extra minutes a night: 0–30 on a slider; the chart, number and diamonds follow it live */}
            {p.boost && (() => {
              const b = p.boost;
              const m = minutes ?? (b.on ? b.minutes : 0);
              const line = needsLine(p);
              const changed = b.on ? m !== b.minutes : m > 0;
              return (
                <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Extra minutes a night</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{m === 0 ? 'None' : `+${m} min`}</Text>
                  </View>
                  <Host matchContents={{ vertical: true }} style={{ alignSelf: 'stretch' }}>
                    <Slider value={m} min={0} max={MAX_BOOST_MIN} step={1} onValueChange={(x) => setMinutes(Math.round(x))} />
                  </Host>
                  {line && <Text style={{ fontSize: 13, fontWeight: '600', color: p.short ? c.amberText : c.goodText }}>{line}</Text>}
                  <Text style={{ fontSize: 12, color: c.textSecondary }}>
                    {Math.round((m * 60) / 20)} of your shakiest {exam.kind === 'quiz' ? 'quiz' : 'exam'} words a night join your words to keep fresh, until you’re back on track. This raises the forecast; Earned so far climbs as you do them.
                  </Text>
                  {changed && m > 0 && (
                    <GlowButton label={b.on ? `Change to ${m} min a night` : `Add ${m} min a night`} icon="plus"
                      onPress={() => addMinutes(exam, m, b.on ? b.minutes : null)} />
                  )}
                  {b.on && (
                    <View style={{ flexDirection: 'row' }}>
                      <Pill icon="xmark" label="Turn off extra minutes" onPress={() => turnOff(exam, b.minutes)} />
                    </View>
                  )}
                </Glass>
              );
            })()}

            <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{p.days < 0 ? 'On exam day' : 'Earned so far'}</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{pct(gearShare(p))}</Text>
              </View>
              {/* The bar, with a small mark at each gear checkpoint */}
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.chartGrid }}>
                <View style={{ width: `${Math.min(1, gearShare(p)) * 100}%`, height: 8, borderRadius: 4, backgroundColor: c.good }} />
                {CHECKPOINTS.map((cp) => (
                  <View key={cp.key} style={{ position: 'absolute', left: `${cp.at * 100}%`, top: -2, width: 2, height: 12, marginLeft: -1, borderRadius: 1, backgroundColor: c.textSecondary }} />
                ))}
              </View>
              <GearRow share={gearShare(p)} plant={plant} />
              <Text style={{ fontSize: 12, color: c.textSecondary }}>
                {nextGearLine(gearShare(p), plant)} · what you’d score if the exam were today’s memory carried to exam day, with no more reviews. Every answer raises it; a skipped day adds nothing (it doesn’t go down, but the forecast above does, because reviews pile up).
                {p.notStudied > 0 ? ` ${p.notStudied} not studied yet (homework).` : ''}
              </Text>
            </Glass>

            {shaky.length > 0 && (
              <Glass radius={24} style={{ overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 13, paddingBottom: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Still shaky</Text>
                  <Text style={{ fontSize: 13, color: c.muted }}>{shaky.length} {shaky.length === 1 ? 'word' : 'words'}{shakyNote ? ` · ${shakyNote}` : ''}</Text>
                </View>
                {(allShaky ? shaky : shaky.slice(0, SHAKY_SHOWN)).map((w) => (
                  <View key={w.word.id} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.chartGrid }}>
                    <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }}>{w.word.word}</Text>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: c.textSecondary }}>{w.word.meaning}</Text>
                  </View>
                ))}
                {shaky.length > SHAKY_SHOWN && (
                  <Pressable onPress={() => setAllShaky((v) => !v)} accessibilityRole="button"
                    style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.chartGrid }}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.textSecondary }}>{allShaky ? 'Show fewer' : `Show all ${shaky.length}`}</Text>
                  </Pressable>
                )}
              </Glass>
            )}
          </>
        )}

        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          {canCram && (
            <Pill icon="bolt.fill" label="Cram" onPress={() => nav.push({ pathname: '/cram', params: { exam: exam.id } })} />
          )}
          {exam.date !== null && (p?.days ?? 0) >= 0 && (
            <Pill icon="play.fill" label="Review now" onPress={() => nav.push({ pathname: '/exam-start', params: { exam: exam.id } })} />
          )}
          {/* For 7 days after the exam, even if Home's card was closed with "I didn't miss any" */}
          {missedLinkOpen(exam) && (() => {
            const n = markedMisses(exam.id).size;
            return <Pill icon="xmark.circle" label={n ? `Missed ${n}` : 'Mark missed words'}
              onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: exam.id } })} />;
          })()}
          <Pill icon="pencil" label="Edit exam" onPress={() => nav.push({ pathname: '/exam', params: { group: exam.groupId, id: exam.id } })} />
        </View>
      </ScrollView>
      <UndoToast onUndo={() => {
        // Undo of extra minutes or of an exam edit (src/app/exam.tsx): read the exam again
        const e = getExam(id);
        setExam(e);
        if (e) redraw(e);
      }} />
    </AuroraBackground>
  );
}

function Pill({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ height: 40, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <SymbolView name={icon} size={14} tintColor={c.ink} />
      <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{label}</Text>
    </Glass>
  );
}

// "Adjusted −12 points from your last 3 results": the forecast correction (scoreBias), only when it moves
// the numbers by a point or more. Tap = what it means.
function BiasLine({ p }: { p: Projection }) {
  const c = useTheme();
  const points = Math.round(p.bias * 100);
  if (!points || !p.biasFrom) return null;
  const sign = points > 0 ? '+' : '−';
  const from = p.biasFrom === 1 ? 'your last result' : `your last ${p.biasFrom} results`;
  const explain = () => Alert.alert(
    'Adjusted from your real results',
    `Your real scores have come in ${points < 0 ? 'lower' : 'higher'} than the app expected, so its numbers are now ${Math.abs(points)} points ${points < 0 ? 'lower' : 'higher'}. Enter your score after each exam (and mark missed quiz words) to keep it accurate.`,
  );
  return (
    <Pressable onPress={explain} accessibilityRole="button" accessibilityHint="Explains the adjustment"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, marginTop: -4 }}>
      <SymbolView name="slider.horizontal.3" size={13} tintColor={c.textSecondary} />
      <Text style={{ fontSize: 13, color: c.textSecondary, flexShrink: 1 }}>
        Adjusted {sign}{Math.abs(points)} points from {from}
      </Text>
      <SymbolView name="info.circle" size={13} tintColor={c.textSecondary} />
    </Pressable>
  );
}
