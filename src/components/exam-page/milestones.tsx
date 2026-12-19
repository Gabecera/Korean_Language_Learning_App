import { Alert, Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../../constants/colors';
import { examHeadingShort, nextMilestone, pct, realPct, type Projection } from '../../lib/exam-projection';
import { relativeDay } from '../../lib/exams';
import { letterOf } from '../../lib/grades';
import { shortDate, t } from '../../lib/i18n';
import { nav } from '../../lib/nav';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Milestones: the unit quizzes on the way, each with its goal (docs/plans/exam-milestones.md), with a "2 of 4
// reached" count and the next one highlighted. In the exam page's "Chart and quizzes" row, under the chart.
export function Milestones({ p }: { p: Projection }) {
  const c = useTheme();
  if (!p.milestones.length) return null;
  const next = nextMilestone(p);
  const done = p.milestones.filter((m) => m.past);
  const reached = done.filter((m) => m.ok).length;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Pressable onPress={() => explainMilestones(p)} accessibilityRole="button" hitSlop={10}
          accessibilityHint={t('Explains the numbers', '숫자 설명')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text style={{ ...typography.label, color: c.muted }}>{t('Milestones', '중간 목표')}</Text>
          <SymbolView name="info.circle" size={13} tintColor={c.muted} />
        </Pressable>
        {done.length > 0 && (
          <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: reached === done.length ? c.milestoneText : c.textSecondary }}>
            {t(`${reached} of ${done.length} reached`, `${done.length}개 중 ${reached}개 달성`)}{reached === done.length ? ' ✓' : ''}
          </Text>
        )}
      </View>
      {p.milestones.map((m) => {
        const v = m.value ?? 0;
        const short = Math.max(1, Math.round((m.goal - v) * 100));
        // A past quiz with a real score: just that score. Otherwise the big exam's numbers, named as such
        const big = examHeadingShort(p.exam);
        const goal = t(`${big} Grade ${pct(m.goal)}`, `${big} 성적 ${pct(m.goal)}`);
        // A marked quiz (Dec 15): the big exam's readiness that day, and R = readiness × score ÷ expected
        const line = m.adjusted !== null && m.value !== null
          ? t(`Grade ${letterOf(m.real!)} · ${realPct(m.real!)} · expected readiness ${pct(m.value)} · actual readiness ${pct(m.adjusted)}`, `퀴즈 ${letterOf(m.real!)} · ${realPct(m.real!)} · 예상 준비도 ${pct(m.value)} · 실제 준비도 ${pct(m.adjusted)}`) + (m.ok ? ' ✓' : '')
          : m.value === null
          ? goal
          : m.past
          ? goal + t(` · you had ${pct(v)}`, ` · 당시 ${pct(v)}`) + (m.ok ? ' ✓' : '')
          : goal + t(` · forecast ${pct(v)}`, ` · 예상 ${pct(v)}`) + (m.ok ? ' ✓' : t(` · ${short} ${short === 1 ? 'point' : 'points'} short`, ` · ${short}점 부족`));
        const isNext = next?.exam.id === m.exam.id;
        const color = m.ok ? c.milestone : c.missLine;
        return (
          <Pressable key={m.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: m.exam.id } })}
            accessibilityRole="button" accessibilityLabel={`${isNext ? t('Next milestone: ', '다음 중간 목표: ') : ''}${m.exam.name}. ${line}`}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : m.past ? 0.85 : 1,
              ...(isNext ? { marginHorizontal: -10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 16, backgroundColor: m.ok ? c.milestoneBg : c.missBg, borderWidth: 1, borderColor: m.ok ? c.milestoneEdge : c.missEdge } : {}),
            })}>
            <View style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: color, opacity: 0.22 }} />
              <View style={{ width: 12, height: 12, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              {isNext && <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.6, color: m.ok ? c.milestoneText : c.missText }}>{t('NEXT', '다음')}</Text>}
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} numberOfLines={1}>
                {m.exam.name} · <Text style={{ fontWeight: '400', color: c.textSecondary }}>{m.past ? shortDate(m.day) : relativeDay(m.day)} · {m.scope}</Text>
              </Text>
              <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: m.ok ? c.milestoneText : c.missText }}>{line}</Text>
            </View>
            <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}

// The ⓘ by MILESTONES: what the numbers in each row mean, in plain words
function explainMilestones(p: Projection) {
  const big = examHeadingShort(p.exam);
  const goal = pct(p.goal);
  Alert.alert(
    t('Quizzes on the way', '가는 길의 퀴즈'),
    t(`Each quiz is a checkpoint on the way to your ${big}.\n\n`
      + `${big} Grade: how much of the ${big} you should know by that day. Only some of its words have been taught by then, so early goals are low and climb to ${goal}.\n\n`
      + `You had / forecast: how much of the ${big} the app thinks you know that day.\n\n`
      + `Actual readiness: once you mark a quiz's missed words, the app adjusts that day's readiness by how you did: readiness × your quiz score ÷ the quiz score it expected. Scored 60% where it expected 92%: 15% readiness becomes 10%. That number decides reached or not.`,
      `퀴즈 하나하나가 ${big}까지 가는 중간 목표예요.\n\n`
      + `${big} 성적: 그날까지 ${big} 단어를 얼마나 알아야 하는지예요. 그때까지 배운 단어가 일부라서, 처음엔 낮고 점점 ${goal}까지 올라가요.\n\n`
      + `당시 / 예상: 그날 ${big} 단어를 얼마나 알고 있다고 앱이 보는지예요.\n\n`
      + `실제 준비도: 퀴즈에서 틀린 단어를 표시하면, 결과에 맞춰 그날 준비도를 고쳐요: 준비도 × 내 퀴즈 점수 ÷ 앱이 예상한 퀴즈 점수. 92%를 예상했는데 60%였다면 준비도 15%가 10%가 돼요. 달성 여부는 이 숫자로 정해요.`),
  );
}
