import { View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { pct, realScore, statusText, type Projection } from '../../lib/exam-projection';
import { gradeColor, gradeOf, letterOf } from '../../lib/grades';
import { t } from '../../lib/i18n';
import { nav } from '../../lib/nav';
import { trophyFor } from '../../lib/trophy';
import { TrophyCup } from '../trophy-cup';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The top of the exam page (Dec 18): "B · 82%", "Goal 90%", "Expected with your normal nights" and one bar:
// solid = what you'd get if you stopped now (earned), light = exam day with your normal nights (the forecast,
// without any extra minutes). On exam day both are the same number, so only one is written.
export function GradeCard({ p }: { p: Projection }) {
  const c = useTheme();
  const today = p.days === 0;
  const solid = Math.min(1, p.earned);
  const light = Math.max(solid, Math.min(1, p.score));
  const color = gradeColor(gradeOf(p.score), c);
  const label = { ...textStyle.note, color: c.textSecondary, fontVariant: ['tabular-nums' as const] };
  const expected = today ? t('Expected today. Good luck!', '오늘 예상 성적이에요. 화이팅!') : t('Expected with your normal nights', '평소처럼 공부하면 예상되는 성적');
  return (
    <Glass radius={26} style={{ padding: 16, gap: 10 }}>
      <View accessible accessibilityLabel={`${letterOf(p.score)}, ${pct(p.score)}. ${expected}. ${t(`Goal ${pct(p.goal)}`, `목표 ${pct(p.goal)}`)}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12 }}>
          <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.title, color: c.ink, fontVariant: ['tabular-nums'] }}>
            <Text style={{ color: gradeOf(p.score) ? color : c.ink }}>{letterOf(p.score)}</Text> · {pct(p.score)}
          </Text>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t(`Goal ${pct(p.goal)}`, `목표 ${pct(p.goal)}`)}</Text>
        </View>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{expected}</Text>
      </View>
      <View accessibilityElementsHidden style={{ height: 12, borderRadius: 6, backgroundColor: c.chartGrid }}>
        <View style={{ position: 'absolute', width: `${light * 100}%`, height: 12, borderRadius: 6, backgroundColor: color, opacity: 0.35 }} />
        <View style={{ position: 'absolute', width: `${solid * 100}%`, height: 12, borderRadius: 6, backgroundColor: color }} />
        <View style={{ position: 'absolute', left: `${p.goal * 100}%`, top: -3, width: 2, height: 18, marginLeft: -1, borderRadius: 1, backgroundColor: c.ink }} />
      </View>
      {!today && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 2 }}>
          <Text style={label}>{t(`${pct(solid)} if you stop now`, `지금 멈추면 ${pct(solid)}`)}</Text>
          <Text style={label}>{t(`${pct(light)} on exam day`, `시험 날 ${pct(light)}`)}</Text>
        </View>
      )}
      {p.exam.kind === 'quiz' && (
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t(`Based on the ${p.words} ${p.words === 1 ? 'word' : 'words'} added so far.`, `지금까지 추가한 단어 ${p.words}개 기준이에요.`)}
        </Text>
      )}
    </Glass>
  );
}

// A past exam: your result first, then what the app expected; a midterm / final / other shows its trophy (tap =
// the trophy screen)
export function ResultCard({ p }: { p: Projection }) {
  const c = useTheme();
  const { title, detail } = statusText(p);
  const real = realScore(p.exam);
  const grade = real === null ? null : gradeOf(real);
  const trophy = trophyFor(p.exam);
  return (
    <Glass radius={26} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, borderColor: grade ? gradeColor(grade, c) : c.glassEdge }}>
      <View accessible style={{ flex: 1, gap: 4 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.heading, color: c.ink }}>{title}</Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{detail}</Text>
      </View>
      {trophy && (
        <Glass radius={18} blur={false} onPress={() => nav.push({ pathname: '/trophy', params: { exam: p.exam.id } })}
          accessibilityRole="button" accessibilityLabel={t('Show the trophy', '트로피 보기')} style={{ padding: 10 }}>
          <TrophyCup tier={trophy.tier} size={58} />
        </Glass>
      )}
    </Glass>
  );
}
