import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { ExamChart, ExamStatusLine } from '../../components/exam-chart';
import { Glass } from '../../components/glass/glass';
import { loadSavedCards } from '../../lib/db';
import { allExams, examHeading, examSubtitle, nextMilestone, pct, projection, type Projection } from '../../lib/exam-projection';
import { relativeDay, type Exam } from '../../lib/exams';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { UndoToast } from '../../components/undo-toast';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The Exams tab (docs/plans/exams-tab.md; the aurora behind it is the tabs layout's): one glass card per upcoming dated exam, nearest first,
// across every course, each with its status and a small goal-vs-you chart. Tap = exam details.
// The cards draw first; the projections (which predict every exam word) fill in right after.
export default function ExamsTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState(() => allExams());
  const [proj, setProj] = useState<Map<string, Projection | null> | null>(null);
  const [showPast, setShowPast] = useState(false);

  const refresh = useCallback(() => {
    const l = allExams();
    setList(l);
    const t = setTimeout(() => {
      const saved = loadSavedCards();
      setProj(new Map([...l.upcoming, ...l.past].map((e) => [e.id, projection(e, saved)] as const)));
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useFocusEffect(refresh);

  const { upcoming, undated, past, groupNames } = list;
  const empty = !upcoming.length && !undated.length && !past.length;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 14 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Exams', '시험')}</Text>

        {empty && (
          <Glass style={{ padding: 20, gap: 6 }}>
            <Text style={{ ...textStyle.button, color: c.ink }}>{t('No exams yet', '아직 시험이 없어요')}</Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {t('Add a quiz, midterm or final from a course page (Library → a course → + Add exam). Each one gets a forecast here.', '과정 페이지에서 퀴즈, 중간고사, 기말고사를 추가하세요 (보관함 → 과정 → + 시험 추가). 시험마다 여기에 예상 성적이 나와요.')}
            </Text>
          </Glass>
        )}

        {upcoming.map((e) => (
          <ExamCard key={e.id} e={e} group={groupNames.get(e.groupId)} p={proj?.get(e.id)} loading={!proj} />
        ))}

        {undated.length > 0 && (
          <Glass blur={false} radius={24} style={{ overflow: 'hidden' }}>
            <Text style={{ ...typography.label, color: c.muted, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 6 }}>{t('No date yet', '날짜 없음')}</Text>
            {undated.map((e) => (
              <Row key={e.id} title={examHeading(e)} detail={examSubtitle(e, groupNames.get(e.groupId))}
                onPress={() => nav.push({ pathname: '/exam', params: { group: e.groupId, id: e.id } })} hint={t('Opens the exam to set its date', '시험을 열어 날짜 정하기')} />
            ))}
          </Glass>
        )}

        {past.length > 0 && (
          <Glass blur={false} radius={24} style={{ overflow: 'hidden' }}>
            <Pressable onPress={() => setShowPast((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showPast }}
              style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>{t('Past exams', '지난 시험')} ({past.length})</Text>
              <SymbolView name={showPast ? 'chevron.up' : 'chevron.down'} size={13} tintColor={c.muted} />
            </Pressable>
            {showPast && past.map((e) => (
              <Row key={e.id} title={examHeading(e)} detail={examSubtitle(e, groupNames.get(e.groupId))}
                onPress={() => nav.push({ pathname: '/exam-details', params: { id: e.id } })} />
            ))}
          </Glass>
        )}
      </ScrollView>
      {/* Undo after saving or adding an exam (src/app/exam.tsx) */}
      <UndoToast onUndo={() => { refresh(); }} aboveTabBar />
    </View>
  );
}

function ExamCard({ e, group, p, loading }: { e: Exam; group?: string; p: Projection | null | undefined; loading: boolean }) {
  const c = useTheme();
  return (
    <Glass onPress={() => nav.push({ pathname: '/exam-details', params: { id: e.id } })}
      accessibilityRole="button" accessibilityHint="Shows the forecast and your shakiest words" style={{ padding: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.heading, color: c.ink }}>{examHeading(e)}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{examSubtitle(e, group)}</Text>
        </View>
        <SymbolView name="chevron.right" size={14} tintColor={c.muted} style={{ marginTop: 6 }} />
      </View>
      {loading ? (
        <ActivityIndicator color={c.muted} style={{ height: 90 }} />
      ) : p ? (
        <>
          <ExamStatusLine p={p} />
          <ExamChart p={p} height={90} compact />
          <NextMilestoneLine p={p} />
        </>
      ) : (
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('The forecast starts when you study its words (homework).', '시험 단어를 공부하면(숙제) 예상 성적이 시작돼요.')}</Text>
      )}
    </Glass>
  );
}

// "Next milestone · Quiz 7 · Fri · goal 38% ✓" under the chart (Dec 13), when there's one still to come
function NextMilestoneLine({ p }: { p: Projection }) {
  const c = useTheme();
  const m = nextMilestone(p);
  if (!m) return null;
  const color = m.ok ? c.good : c.amberLine;
  const status = m.value === null ? '' : m.ok ? ' ✓' : t(` · forecast ${pct(m.value)}`, ` · 예상 ${pct(m.value)}`);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 10, height: 10, marginHorizontal: 2, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
      <Text numberOfLines={1} style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>
        <Text style={{ fontFamily: font.semibold, color: m.ok ? c.goodText : c.amberText }}>{t('Next milestone', '다음 중간 목표')}</Text> · {m.exam.name} · {relativeDay(m.day)} · {t('goal', '목표')} {pct(m.goal)}{status}
      </Text>
    </View>
  );
}

function Row({ title, detail, onPress, hint }: { title: string; detail: string; onPress: () => void; hint?: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={hint}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12,
        borderTopWidth: 1, borderTopColor: c.chartGrid, opacity: pressed ? 0.7 : 1,
      })}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{title}</Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{detail}</Text>
      </View>
      <SymbolView name="chevron.right" size={13} tintColor={c.muted} />
    </Pressable>
  );
}
