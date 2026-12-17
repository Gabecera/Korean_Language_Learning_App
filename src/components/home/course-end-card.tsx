import { Pressable, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { capsule } from '../glass/form';
import { answerAfterEnd } from '../../lib/course-state';
import { offerUndo } from '../../lib/undo';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Study schedule Batch 8: the day after a course's last final (no later exam, no homework left), Home asks once
// what happens next. Light = its words on Mon, Wed and Fri, 5 minutes; Stop = its words are paused (nothing
// deleted; the course page has Start again). Saved in course settings (afterEnd), with Undo.
export function CourseEndCard({ q, onChange }: { q: { groupId: string; name: string; examName: string }; onChange: () => void }) {
  const c = useTheme();
  const pick = (answer: 'light' | 'stop') => {
    const undo = answerAfterEnd(q.groupId, answer);
    offerUndo(answer === 'light' ? t('Light review: Mon, Wed, Fri', '가볍게 복습: 월, 수, 금') : t(`${q.name} stopped`, `${q.name} 멈춤`), undo);
    onChange();
  };
  return (
    <Glass radius={22} blur={false} style={{ padding: 16, gap: 12 }}>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, color: c.ink }}>
        {t(`Your ${q.examName} is done. What now for ${q.name}?`, `${q.examName}이(가) 끝났어요. ${q.name}은(는) 이제 어떻게 할까요?`)}
      </Text>
      <View style={{ gap: 10 }}>
        <Pressable onPress={() => pick('light')} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), borderColor: c.goodEdge, minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Keep a light review · 5 min, 3 days a week', '가볍게 복습하기 · 일주일에 3일, 5분')}</Text>
        </Pressable>
        <Pressable onPress={() => pick('stop')} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Stop for now', '지금은 그만하기')}</Text>
        </Pressable>
      </View>
      <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.note, color: c.textSecondary }}>{t('Nothing is deleted. You can start again from the course page.', '아무것도 지워지지 않아요. 과정 페이지에서 다시 시작할 수 있어요.')}</Text>
    </Glass>
  );
}
