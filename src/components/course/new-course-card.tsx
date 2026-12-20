import { Alert, Pressable, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { capsule } from '../glass/form';
import { answerNewCourse, newCourseQuestion, type NewCourseQuestion } from '../../lib/new-course';
import { offerUndo } from '../../lib/undo';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "Pause your other courses?" after starting a new one (lib/new-course.ts): a card on the course's page and on
// Home, or an alert right after a textbook course's Start. onChange also runs after Undo.

function answer(q: NewCourseQuestion, pause: boolean, onChange: () => void) {
  const undo = answerNewCourse(q, pause);
  if (undo) {
    offerUndo(q.ids.length === 1 ? t('Course paused', '과정 쉬는 중') : t(`${q.ids.length} courses paused`, `과정 ${q.ids.length}개 쉬는 중`), () => { undo(); onChange(); });
  }
  onChange();
}

export function askNewCourse(groupId: string, onChange: () => void) {
  const q = newCourseQuestion(groupId);
  if (!q) return;
  Alert.alert(q.title, `${q.lines.join('\n')}\n\n${q.body}`, [
    { text: q.yes, onPress: () => answer(q, true, onChange) },
    { text: q.no, style: 'cancel', onPress: () => answer(q, false, onChange) },
  ]);
}

export function NewCourseCard({ q, onChange }: { q: NewCourseQuestion; onChange: () => void }) {
  const c = useTheme();
  return (
    <Glass radius={22} blur={false} style={{ padding: 16, gap: 12 }}>
      <View style={{ gap: 4 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{q.title}</Text>
        {q.lines.map((l, i) => <Text key={i} maxFontSizeMultiplier={1.3} style={{ ...textStyle.note, color: c.ink }}>{l}</Text>)}
      </View>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.note, color: c.textSecondary }}>{q.body}</Text>
      <View style={{ gap: 10 }}>
        <Pressable onPress={() => answer(q, true, onChange)} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), borderColor: c.goodEdge, minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{q.yes}</Text>
        </Pressable>
        <Pressable onPress={() => answer(q, false, onChange)} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), minHeight: 44 })}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{q.no}</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
