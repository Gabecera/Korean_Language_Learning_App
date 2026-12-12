import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../constants/colors';
import type { Track } from '../data/words';

// Keep / Quiz only / Already know (see Track in data/words.ts)
export const TRACKS: { value: Track; label: string; short: string; help: string }[] = [
  { value: 'keep', label: 'Keep', short: '', help: 'Today’s review keeps it for the long run, plus homework and exams.' },
  { value: 'quiz', label: 'Quiz only', short: 'QUIZ ONLY', help: 'Homework and exam review only. Never in Today’s review.' },
  { value: 'known', label: 'Already know', short: 'KNOW', help: 'Exam review only. Skipped in homework and Today’s review.' },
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
            <Text style={{ fontSize: small ? 12 : 14, fontWeight: '600', color: on ? c.ink : c.textSecondary }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
