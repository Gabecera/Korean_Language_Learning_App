import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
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
import { CHECKPOINTS, examHeading, examSubtitle, projection, readyShare, startBoost, stopBoost, type Projection } from '../lib/exam-projection';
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
const SHAKY_SHOWN = 5;

export default function ExamDetails() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [exam, setExam] = useState(() => getExam(id));
  const [p, setP] = useState<Projection | null | undefined>(undefined); // undefined = working it out
  const [allShaky, setAllShaky] = useState(false);
  const [plant] = useState(() => getCompanion() === 'plant'); // plant: flowers instead of gear

  useFocusEffect(useCallback(() => {
    const e = getExam(id);
    setExam(e);
    const t = setTimeout(() => setP(e ? projection(e) : null), 0);
    return () => clearTimeout(t);
  }, [id]));

  // After turning the extra minutes on/off: fresh numbers here and on Home's pill
  function redraw(e: Exam) {
    forgetExamStatus();
    setP(projection(e));
  }
  function addMinutes(e: Exam, minutes: number) {
    startBoost(e, minutes);
    redraw(e);
    offerUndo(`Added ${minutes} min a night`, () => stopBoost(e));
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
            {p.boost && !p.boost.on && p.short && (
              <GlowButton label={`Add ${p.boost.minutes} min tonight`} icon="plus"
                accessibilityHint={`Adds about ${p.boost.tonight} of your shakiest words to your words to keep fresh each night until you're back on track`}
                onPress={() => addMinutes(exam, p.boost!.minutes)} />
            )}
            {p.boost?.on && (
              <View style={{ flexDirection: 'row' }}>
                <Pill icon="xmark" label="Turn off extra minutes" onPress={() => turnOff(exam, p.boost!.minutes)} />
              </View>
            )}

            <Glass radius={26} style={{ padding: 16, gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Exam words ready</Text>
                <Text style={{ fontSize: 13, color: c.muted }}>Goal {p.goal} of {p.total}</Text>
              </View>
              <ExamChart p={p} />
            </Glass>

            {/* Milestones: the unit quizzes on the way, each with its goal (docs/plans/exam-milestones.md) */}
            {p.milestones.length > 0 && (
              <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
                <Text style={{ ...typography.label, color: c.muted }}>Milestones</Text>
                {p.milestones.map((m) => {
                  const v = m.value ?? 0;
                  const line = m.past
                    ? `Goal ${m.goal} · you had ${v}${m.ok ? ' ✓' : ''}`
                    : `Goal ${m.goal} · forecast ${v}${m.ok ? ' ✓' : ` · ${m.goal - v} short`}`;
                  return (
                    <Pressable key={m.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: m.exam.id } })}
                      accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : 1 })}>
                      <View style={{ width: 10, height: 10, marginHorizontal: 2, backgroundColor: m.ok ? c.good : c.amberLine, transform: [{ rotate: '45deg' }] }} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }} numberOfLines={1}>
                          {m.exam.name} · <Text style={{ fontWeight: '400', color: c.textSecondary }}>{m.past ? new Date(m.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : relativeDay(m.day)} · {m.scope}</Text>
                        </Text>
                        <Text style={{ fontSize: 13, fontWeight: '600', color: m.ok ? c.goodText : c.amberText }}>{line}</Text>
                      </View>
                      <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
                    </Pressable>
                  );
                })}
                <Text style={{ fontSize: 12, color: c.muted }}>By each quiz, the words of every unit so far should be ready. The goal path on the chart steps through them.</Text>
              </Glass>
            )}

            <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{p.days < 0 ? 'Ready on exam day' : 'Ready now'}</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{Math.round(readyShare(p) * 100)}%</Text>
              </View>
              {/* The bar, with a small mark at each gear checkpoint */}
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.chartGrid }}>
                <View style={{ width: `${readyShare(p) * 100}%`, height: 8, borderRadius: 4, backgroundColor: c.good }} />
                {CHECKPOINTS.map((cp) => (
                  <View key={cp.key} style={{ position: 'absolute', left: `${cp.at * 100}%`, top: -2, width: 2, height: 12, marginLeft: -1, borderRadius: 1, backgroundColor: c.textSecondary }} />
                ))}
              </View>
              <GearRow share={readyShare(p)} plant={plant} />
              <Text style={{ fontSize: 12, color: c.textSecondary }}>
                {nextGearLine(readyShare(p), plant)} · {p.ready} of {p.total} studied words would be remembered on exam day with the reviews already planned.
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
