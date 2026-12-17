import { Alert, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../../constants/colors';
import { examPill, type ExamStatus } from '../../lib/exam-status';
import type { Streak } from '../../lib/streak';
import { Glass } from '../glass/glass';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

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
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityHint={t('Shows how ready you are for this exam', '이 시험 준비 상태 보기')}
      style={{ flexShrink: 1, height: 40, overflow: 'hidden' }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 13,
        backgroundColor: tint?.bg, borderRadius: 20, borderWidth: tint ? 1 : 0, borderColor: tint?.edge,
      }}>
        <SymbolView name="graduationcap.fill" size={14} tintColor={fg} />
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ ...textStyle.label, fontFamily: font.semibold, flexShrink: 1, color: fg }}>{text}</Text>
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
      t(`${s.days}-day streak`, `${s.days}일 연속`),
      t(`This week (Mon–Sun)\n${dots}\n\nLongest: ${s.longest} ${s.longest === 1 ? 'day' : 'days'}\n\n`, `이번 주 (월–일)\n${dots}\n\n최장 기록: ${s.longest}일\n\n`) +
        t('A day counts when your waves or homework are done. One rest day a week never breaks it.', '복습 웨이브나 숙제를 끝내면 하루로 셉니다. 일주일에 하루는 쉬어도 끊기지 않아요.') +
        (s.restUsed ? t('\n\nThis week’s rest day is used.', '\n\n이번 주 쉬는 날을 썼어요.') : ''),
    );
  }
  return (
    <Glass radius={20} onPress={show} accessibilityRole="button" accessibilityLabel={t(`${s.days}-day streak${s.restUsed ? ', rest day used' : ''}`, `${s.days}일 연속${s.restUsed ? ', 쉬는 날 사용' : ''}`)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 10, paddingRight: 14 }}>
      <Flame />
      <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'] }}>{s.days}</Text>
      {s.restUsed && <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, color: c.muted }}>{t('rest day used', '쉬는 날 사용')}</Text>}
    </Glass>
  );
}
