import { Pressable, View } from 'react-native';
import { useTheme } from '../constants/colors';
import type { Track } from '../data/words';
import { t as tr } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Keep / Quiz only / Already know (see Track in data/words.ts)
export const TRACKS: { value: Track; label: string; short: string; help: string }[] = [
  { value: 'keep', label: tr('Keep', '기억 유지'), short: '', help: tr('Today’s review keeps it for the long run, plus homework and exams.', '오늘의 복습에서 오래 기억하게 하고, 숙제와 시험에도 나와요.') },
  { value: 'quiz', label: tr('Quiz only', '퀴즈만'), short: tr('QUIZ ONLY', '퀴즈만'), help: tr('Homework and exam review only. Never in Today’s review.', '숙제와 시험 복습에만 나와요. 오늘의 복습에는 안 나와요.') },
  { value: 'known', label: tr('Already know', '이미 앎'), short: tr('KNOW', '앎'), help: tr('Exam review only. Skipped in homework and Today’s review.', '시험 복습에만 나와요. 숙제와 오늘의 복습에서는 빠져요.') },
];

// A three-part switch. small = compact, for rows in a list.
export function TrackPicker({ value, onChange, small = false }: { value: Track; onChange: (t: Track) => void; small?: boolean }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', padding: 3, borderRadius: 14, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill }}>
      {TRACKS.map((t) => {
        const on = t.value === value;
        return (
          <Pressable key={t.value} onPress={() => onChange(t.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ flex: 1, alignItems: 'center', paddingVertical: small ? 5 : 8, borderRadius: 11, backgroundColor: on ? c.glassChip : 'transparent', borderWidth: 1, borderColor: on ? c.goodEdge : 'transparent' }}>
            <Text style={{ ...(small ? textStyle.caption : textStyle.small), fontFamily: font.semibold, color: on ? c.ink : c.textSecondary }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
