import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import { nav } from '../../lib/nav';
import { today } from '../../lib/today';
import { startCatchupHref } from '../../lib/catchup';
import { shortNightToday } from '../../lib/night';
import { t } from '../../lib/i18n';
import { goalReviews } from '../../lib/goal-review';
import { GoalSection } from '../../components/review/goal-section';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The Review tab (screen 18 of docs/plans/simple-home-and-add.md; glass Part 4a; study schedule Batch 2):
// tonight's blocks (night.ts: homework, exam words, tricky, quick check, keep fresh) in order with a status
// circle (✓ done / green ring = now / number = later), a thin effort bar sized by minutes and
// "9 cards · 3 min" (done: the real minutes); one GlowButton "Continue: <block>", or "Done for today ✓"; then
// the optional pills (easy words, real-speech check). Opens Today's review like Home's Next card.
export default function ReviewTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [td, setT] = useState(() => today());
  const [fixes, setFixes] = useState(() => goalReviews()); // To reach your goal (lib/goal-review.ts)
  useFocusEffect(useCallback(() => { setT(today()); setFixes(goalReviews()); }, []));

  const blocks = td.night.blocks;
  // The review blocks (waves, Catch-up (Batch 4), Early words (Batch 5)); homework has its own tab
  const now = blocks.find((b) => !b.done && b.kind !== 'homework');
  const most = Math.max(1, ...blocks.map((b) => b.minutes));
  const allDone = blocks.some((b) => b.kind !== 'homework') && !now;

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}>
      <View style={{ gap: 2 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Review', '복습')}</Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{blocks.length ? t(`Tonight · ${td.night.totalMin} min`, `오늘 밤 · ${td.night.totalMin}분`) : t('Tonight', '오늘 밤')}</Text>
      </View>

      {blocks.length === 0 ? (
        <Glass style={{ padding: 20, alignItems: 'center', gap: 6 }}>
          <SymbolView name="checkmark.circle.fill" size={30} tintColor={c.good} />
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{t('Nothing due tonight ✓', '오늘 밤 복습할 카드 없음 ✓')}</Text>
        </Glass>
      ) : (
        <Glass style={{ padding: 8, gap: 4 }}>
          {blocks.map((w, i) => {
            const isNow = w === now;
            const unit = w.kind === 'homework' ? (w.left === 1 ? t('word', '단어') : t('words', '단어')) : w.left === 1 ? t('card', '카드') : t('cards', '카드');
            return (
              <View key={w.kind} accessible
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 22, borderCurve: 'continuous', borderWidth: 1,
                  borderColor: isNow ? c.goodEdge : 'transparent', backgroundColor: isNow ? c.glassChip : 'transparent' }}
                accessibilityLabel={t(`${w.name}: ${w.done ? `done, ${w.minutes} minutes` : `${w.left} ${unit}, about ${w.minutes} minutes`}${isNow ? ', next' : ''}`, `${w.name}: ${w.done ? `완료, ${w.minutes}분` : `${unit} ${w.left}개, 약 ${w.minutes}분`}${isNow ? ', 다음' : ''}`)}>
                {/* status circle */}
                <View style={{
                  width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                  ...(w.done ? { backgroundColor: c.good, boxShadow: `0 0 12px ${c.goodEdge}` }
                    : isNow ? { borderWidth: 2, borderColor: c.good }
                    : { borderWidth: 1.5, borderColor: c.muted }),
                }}>
                  {w.done
                    ? <SymbolView name="checkmark" size={14} weight="bold" tintColor={c.onGood} />
                    : <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: isNow ? c.good : c.muted }}>{i + 1}</Text>}
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: w.done ? c.textSecondary : c.ink }}>
                    {w.name}
                  </Text>
                  {/* effort bar: width by minutes */}
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
                    <View style={{ width: `${(w.minutes / most) * 100}%`, height: 4, borderRadius: 2, backgroundColor: w.done ? c.good : isNow ? c.drop : c.waveIdle }} />
                  </View>
                </View>
                <Text style={{ ...textStyle.note, color: w.done ? c.goodText : c.textSecondary, fontVariant: ['tabular-nums'] }}>
                  {w.done ? t(`Done · ${w.minutes} min`, `완료 · ${w.minutes}분`) : t(`${w.left} ${unit} · ${w.minutes} min`, `${unit} ${w.left}개 · ${w.minutes}분`)}
                </Text>
              </View>
            );
          })}
        </Glass>
      )}

      {now ? (
        <GlowButton label={t(`Continue: ${now.name}`, `계속하기: ${now.name}`)} icon="play.fill" size="lg"
          onPress={() => {
            if (now.kind === 'early') return nav.push({ pathname: '/review', params: { group: 'all', mode: 'early' } });
            if (now.kind !== 'catchup') return nav.push({ pathname: '/review', params: { group: 'all' } });
            const href = startCatchupHref();
            if (href) nav.push(href);
          }} />
      ) : allDone ? (
        <Text style={{ ...textStyle.button, color: c.goodText, textAlign: 'center' }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
      ) : null}

      {shortNightToday() && (
        <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{t('Short night ✓ · the rest moves to the next 2 nights', '짧게 끝낸 날 ✓ · 나머지는 이틀에 나눠서 해요')}</Text>
      )}

      {td.optional.length > 0 && (
        <View style={{ gap: 10, marginTop: 8 }}>
          <Text style={{ ...typography.label, color: c.muted }}>{t('Optional, if you have time', '시간이 있으면 해 보세요 (선택)')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {td.optional.map((o) => (
              <Glass key={o.label} radius={20} blur={false} onPress={() => nav.push(o.href)} accessibilityRole="button"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40 }}>
                <SymbolView name={o.icon} size={13} tintColor={c.ink} />
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{o.label} · {t(`${o.minutes} min`, `${o.minutes}분`)}{o.question ? ` · ${o.question}` : ''}</Text>
              </Glass>
            ))}
          </View>
        </View>
      )}

      <GoalSection fixes={fixes} />
    </ScrollView>
  );
}
