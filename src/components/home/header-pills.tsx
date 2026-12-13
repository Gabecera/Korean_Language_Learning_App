import { Alert, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../../constants/colors';
import { examPill, type ExamStatus } from '../../lib/exam-status';
import type { Streak } from '../../lib/streak';
import { Glass } from '../glass/glass';

// Home's header pills (plan doc, Home §1 and "Exam countdown on home"; glass look from YourHome2.dc.html).

// "🎓 Midterm in 9 days · on track ✓": gray glass, amber 3 days out or a little short, green on exam day.
// Replaces the date inside an exam's window. Tap = exam details.
export function ExamPill({ s, onPress }: { s: ExamStatus; onPress: () => void }) {
  const c = useTheme();
  const { text, tone } = examPill(s);
  const tint = tone === 'amber' ? { bg: c.amberBg, edge: c.amberEdge, fg: c.amberText }
    : tone === 'green' ? { bg: c.goodBg, edge: c.goodEdge, fg: c.goodText }
    : null;
  const fg = tint?.fg ?? c.ink;
  return (
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityHint="Shows how ready you are for this exam"
      style={{ flexShrink: 1, height: 40, overflow: 'hidden' }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 13,
        backgroundColor: tint?.bg, borderRadius: 20, borderWidth: tint ? 1 : 0, borderColor: tint?.edge,
      }}>
        <SymbolView name="graduationcap.fill" size={14} tintColor={fg} />
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, fontSize: 13, fontWeight: '600', color: fg }}>{text}</Text>
      </View>
    </Glass>
  );
}

// The flame from the design (outer + inner), instead of the 🔥 emoji
export function Flame({ size = 20 }: { size?: number }) {
  const c = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 2.5c.6 3.4-1.6 5.2-3.2 6.9C7.3 11 6 13 6 15.4A6 6 0 0 0 18 15.4c0-2.2-1.1-4.3-2.3-5.6-.3 1.6-1.1 2.7-2.3 3.1.6-3.6-.2-7.4-1.4-10.4z" fill={c.flame} />
      <Path d="M12 21.4a3.4 3.4 0 0 1-3.4-3.4c0-1.6 1.2-2.6 2.1-3.5.4 1 1 1.5 1.8 1.7-.1-1.2.3-2.3 1-3.1.9 1.1 1.9 2.6 1.9 4.9a3.4 3.4 0 0 1-3.4 3.4z" fill={c.flameInner} />
    </Svg>
  );
}

// "🔥 12": the day streak. Nothing negative ever: no pill at 0, a reset just starts again at 1.
// Tap = longest streak + this week's days.
export function StreakPill({ s }: { s: Streak }) {
  const c = useTheme();
  if (s.days === 0) return null;
  function show() {
    // ● studied · ◉ made up later · ○ not (yet)
    const dots = s.weekKinds.map((k) => (k === 'madeUp' ? '◉' : k === 'done' ? '●' : '○')).join(' ');
    Alert.alert(
      `${s.days}-day streak`,
      `This week (Mon–Sun)\n${dots}\n\nLongest: ${s.longest} ${s.longest === 1 ? 'day' : 'days'}\n\n` +
        'A day counts when your waves or homework are done. One rest day a week never breaks it.' +
        (s.restUsed ? '\n\nThis week’s rest day is used.' : ''),
    );
  }
  return (
    <Glass radius={20} onPress={show} accessibilityRole="button" accessibilityLabel={`${s.days}-day streak${s.restUsed ? ', rest day used' : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 10, paddingRight: 14 }}>
      <Flame />
      <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 16, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{s.days}</Text>
      {s.restUsed && <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 11, color: c.muted }}>rest day used</Text>}
    </Glass>
  );
}
