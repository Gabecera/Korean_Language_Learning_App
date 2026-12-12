import { Alert, Pressable, Text, useColorScheme } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../constants/colors';
import { examPill, type ExamStatus } from '../../lib/exam-status';
import type { Streak } from '../../lib/streak';

// Home's header pills (plan doc, Home §1 and "Exam countdown on home").

// "🎓 Midterm in 9 days · on track ✓": gray, amber 3 days out or a little short, green on exam day.
// Replaces the date inside an exam's window. Tap = exam details.
export function ExamPill({ s, onPress }: { s: ExamStatus; onPress: () => void }) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const { text, tone } = examPill(s);
  const colors = {
    gray: { bg: c.raised, fg: c.textSecondary },
    amber: dark ? { bg: 'rgba(242,179,61,0.16)', fg: '#F2B33D' } : { bg: '#FFF1D6', fg: '#9A5B00' },
    green: { bg: c.chipBg, fg: c.chipText },
  }[tone];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint="Shows how ready you are for this exam"
      style={({ pressed }) => ({
        flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12,
        borderRadius: 17, backgroundColor: colors.bg, opacity: pressed ? 0.75 : 1,
      })}>
      <SymbolView name="graduationcap.fill" size={14} tintColor={colors.fg} />
      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, fontWeight: '600', color: colors.fg }}>{text}</Text>
    </Pressable>
  );
}

// "🔥 12": the day streak. Nothing negative ever: no pill at 0, a reset just starts again at 1.
// Tap = longest streak + this week's days.
export function StreakPill({ s }: { s: Streak }) {
  const c = useTheme();
  if (s.days === 0) return null;
  function show() {
    const dots = s.week.map((d) => (d ? '●' : '○')).join(' ');
    Alert.alert(
      `${s.days}-day streak`,
      `This week (Mon–Sun)\n${dots}\n\nLongest: ${s.longest} ${s.longest === 1 ? 'day' : 'days'}\n\n` +
        'A day counts when your waves or homework are done. One rest day a week never breaks it.' +
        (s.restUsed ? '\n\nThis week’s rest day is used.' : ''),
    );
  }
  return (
    <Pressable onPress={show} accessibilityRole="button" accessibilityLabel={`${s.days}-day streak${s.restUsed ? ', rest day used' : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 10,
        borderRadius: 17, backgroundColor: c.raised, opacity: pressed ? 0.75 : 1,
      })}>
      <Text style={{ fontSize: 14 }}>🔥</Text>
      <Text style={{ fontSize: 14, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{s.days}</Text>
      {s.restUsed && <Text style={{ fontSize: 11, color: c.muted }}>rest day used</Text>}
    </Pressable>
  );
}
