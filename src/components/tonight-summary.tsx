import { useState } from 'react';
import { View } from 'react-native';

import { useTheme } from '../constants/colors';
import { t } from '../lib/i18n';
import { nightFinished, tonightSummary } from '../lib/tonight-summary';
import { Glass } from './glass/glass';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// What tonight did: one glass card on the night's last done screen. Only gains, never a loss (nothing got
// stronger = "N words practised"). Worked out once, when the screen appears; nothing while tasks are left.
export function TonightSummary({ always = false, hideExam = false }: {
  always?: boolean;    // Only 5 minutes: that was the night
  hideExam?: boolean;  // the exam's own gain is already on the screen (ReadyGain)
}) {
  const c = useTheme();
  const [s] = useState(() => (always || nightFinished() ? tonightSummary() : null));
  if (!s) return null;
  const days = (n: number) => t(`${n} ${n === 1 ? 'day' : 'days'}`, `${n}일`);
  const from = s.jump && (s.jump.from === 0 ? t('New', '새 단어') : s.jump.from < 1 ? t('<1', '1일 미만') : t(String(Math.round(s.jump.from)), days(Math.round(s.jump.from))));
  const n = s.stronger || s.practised;
  const label = s.stronger
    ? t(`${n === 1 ? 'word' : 'words'} made stronger`, '단어가 더 튼튼해졌어요')
    : t(`${n === 1 ? 'word' : 'words'} practised`, '단어를 연습했어요');
  const lines = [
    s.jump ? t(`Biggest jump: ${s.jump.word} · ${from} → ${days(Math.round(s.jump.to))}`, `가장 많이 늘어난 단어: ${s.jump.word} · ${from} → ${days(Math.round(s.jump.to))}`) : null,
    s.exam && !hideExam ? t(`${s.exam.name}: +${s.exam.words} ${s.exam.words === 1 ? 'word' : 'words'} ready`, `${s.exam.name}: 준비된 단어 +${s.exam.words}개`) : null,
    s.tomorrowMin === null ? null
      : s.tomorrowMin === 0 ? t('Tomorrow: no reviews waiting', '내일: 기다리는 복습이 없어요')
      : t(`Tomorrow: about ${s.tomorrowMin} min of review`, `내일: 복습 약 ${s.tomorrowMin}분`),
  ].filter((x): x is string => x !== null);
  return (
    <Glass radius={24} blur={false} style={{ alignSelf: 'stretch', padding: 16, gap: 4 }}>
      <View accessible accessibilityLabel={[t(`${n} ${label}`, `${n}개 ${label}`), ...lines].join('. ')} style={{ alignItems: 'center', gap: 4 }}>
        <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.number, color: s.stronger ? c.goodText : c.ink, fontVariant: ['tabular-nums'] }}>{n}</Text>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink, textAlign: 'center', marginBottom: 4 }}>{label}</Text>
        {lines.map((x) => <Text key={x} style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{x}</Text>)}
      </View>
    </Glass>
  );
}
