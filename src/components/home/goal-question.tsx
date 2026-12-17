import { Pressable, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { capsule } from '../glass/form';
import { dismissGoalQuestion, startBoost, stopBoost, type GoalAsk } from '../../lib/exam-projection';
import { forgetExamStatus } from '../../lib/exam-status';
import { offerUndo } from '../../lib/undo';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Study schedule Batch 6: the target-grade question under Home's Next card, "You're on track for a B. Add 5
// minutes a night to reach an A?" Yes = the existing extra minutes (exam-projection.ts startBoost); No = not
// again for this exam and target. When the minutes don't fit the night it only says so (OK hides it).
export function GoalQuestion({ q, onChange }: { q: GoalAsk; onChange: () => void }) {
  const c = useTheme();
  const yes = () => {
    startBoost(q.exam, q.minutes);
    forgetExamStatus();
    offerUndo(t(`Added ${q.minutes} min a night`, `매일 밤 ${q.minutes}분 추가됨`), () => { stopBoost(q.exam); forgetExamStatus(); });
    onChange();
  };
  const no = () => {
    dismissGoalQuestion(q);
    onChange();
  };
  return (
    <Glass radius={22} blur={false} style={{ padding: 16, gap: 12 }}>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, color: c.ink }}>{q.text}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {q.canAdd && (
          <Pressable onPress={yes} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), flex: 1, borderColor: c.goodEdge, minHeight: 44 })}>
            <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t(`Yes · +${q.minutes} min`, `네 · +${q.minutes}분`)}</Text>
          </Pressable>
        )}
        <Pressable onPress={no} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), flex: 1, minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{q.canAdd ? t('No', '아니요') : t('OK', '확인')}</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
