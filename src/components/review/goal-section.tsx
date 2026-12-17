import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { capsule } from '../glass/form';
import { letterOf } from '../../lib/grades';
import { shortDate, t } from '../../lib/i18n';
import { nav } from '../../lib/nav';
import type { UnitFix } from '../../lib/goal-review';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "To reach your goal" on the Review tab (Dec 16, lib/goal-review.ts): one card per unit whose quiz came back
// under the course's Target grade, grouped by the midterm / final that still covers it. Says which words and
// why (missed on the quiz, tricky now, shaky by the exam), how much they can add, and starts an optional review.
export function GoalSection({ fixes }: { fixes: UnitFix[] }) {
  const c = useTheme();
  if (!fixes.length) return null;
  const byTarget = new Map<string, UnitFix[]>();
  for (const f of fixes) byTarget.set(f.target.id, [...(byTarget.get(f.target.id) ?? []), f]);
  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      <Text style={{ ...typography.label, color: c.muted }}>{t('TO REACH YOUR GOAL', '목표를 위해')}</Text>
      {[...byTarget.values()].map((list) => {
        const target = list[0].target;
        const goalLetter = letterOf(list[0].goal);
        const total = list.reduce((a, f) => a + f.gain, 0);
        return (
          <View key={target.id} style={{ gap: 10 }}>
            <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, color: c.textSecondary }}>
              {list.length === 1
                ? t(`${list[0].unit.name} scored under your target (${goalLetter}) on its quiz. It's on the ${target.name} (${target.date !== null ? shortDate(target.date) : ''}), so fixing it now still counts.`,
                  `${list[0].unit.name}이(가) 퀴즈에서 목표(${goalLetter})보다 낮았어요. ${target.name}(${target.date !== null ? shortDate(target.date) : ''})에 나오니까 지금 고치면 아직 늦지 않았어요.`)
                : t(`${list.length} units scored under your target (${goalLetter}) on their quizzes. They're all on the ${target.name} (${target.date !== null ? shortDate(target.date) : ''}): fixing them could add up to ${Math.round(total * 100)} points.`,
                  `${list.length}개 단원이 퀴즈에서 목표(${goalLetter})보다 낮았어요. 모두 ${target.name}(${target.date !== null ? shortDate(target.date) : ''})에 나와요: 고치면 최대 ${Math.round(total * 100)}점까지 오를 수 있어요.`)}
            </Text>
            {list.map((f) => <UnitCard key={f.unit.id} f={f} />)}
          </View>
        );
      })}
      <Text style={{ ...textStyle.note, color: c.textSecondary }}>
        {t('Missed words come first, then tricky, then shaky. Do each unit again 2–3 days later: words stick when they come back.', '틀린 단어 먼저, 그다음 어려운 단어, 그다음 헷갈리는 단어예요. 2~3일 뒤에 한 번 더 하면 더 잘 기억돼요.')}
      </Text>
    </View>
  );
}

function UnitCard({ f }: { f: UnitFix }) {
  const c = useTheme();
  const parts = [
    f.missed ? t(`${f.missed} missed on the quiz`, `퀴즈에서 틀린 ${f.missed}개`) : null,
    f.tricky ? t(`${f.tricky} tricky`, `어려운 단어 ${f.tricky}개`) : null,
    f.shaky ? t(`${f.shaky} shaky by the ${f.target.name}`, `${f.target.name}까지 헷갈릴 ${f.shaky}개`) : null,
  ].filter(Boolean).join(' · ');
  const pts = Math.round(f.gain * 100);
  const start = () => nav.push({ pathname: '/review', params: { mode: 'goal', group: f.groupId, unit: f.unit.id } });
  const label = t(`Review ${f.unit.name} · ${f.ids.length} words · ${f.minutes} min`, `${f.unit.name} 복습 · ${f.ids.length}개 · ${f.minutes}분`);
  return (
    <Glass radius={22} blur={false} style={{ padding: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <SymbolView name="target" size={16} tintColor={c.missText} />
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>{f.unit.name}</Text>
        <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.label, fontFamily: font.semibold, color: c.missText }}>{t(`${f.quiz.name}: ${letterOf(f.real)} · ${Math.round(f.real * 100)}%`, `${f.quiz.name}: ${letterOf(f.real)} · ${Math.round(f.real * 100)}%`)}</Text>
      </View>
      <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, color: c.textSecondary }}>{parts}</Text>
      {pts >= 1 && <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, color: c.goodText }}>{t(`Up to +${pts} points on the ${f.target.name} if they stick`, `기억에 남으면 ${f.target.name}에서 최대 +${pts}점`)}</Text>}
      {f.doneToday ? (
        <View style={{ gap: 6 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{t('Reviewed today ✓ · again in 2–3 days', '오늘 복습함 ✓ · 2~3일 뒤에 다시')}</Text>
          <Pressable onPress={start} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), minHeight: 40 })}>
            <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Go over it again', '한 번 더 하기')}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={start} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), borderColor: c.goodEdge, minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{label}</Text>
        </Pressable>
      )}
    </Glass>
  );
}
