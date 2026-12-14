import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import { nav } from '../../lib/nav';
import { today } from '../../lib/today';
import { WAVE_NAMES } from '../../lib/waves';
import { t } from '../../lib/i18n';

// The Review tab (screen 18 of docs/plans/simple-home-and-add.md; glass Part 4a): tonight's required waves
// in order with a status circle (✓ done / green ring = now / number = later), a thin effort bar sized by
// minutes and "9 cards · 3 min"; one GlowButton "Continue: <wave>", or "Done for today ✓"; then the
// optional pills (easy words, real-speech check). Opens Today's review like Home's Next card.
export default function ReviewTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [td, setT] = useState(() => today());
  useFocusEffect(useCallback(() => setT(today()), []));

  const waves = td.meter;
  const current = waves.find((w) => !w.done);
  const most = Math.max(1, ...waves.map((w) => w.minutes));
  const allDone = waves.length > 0 && !current;

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}>
      <View style={{ gap: 2 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Review', '복습')}</Text>
        <Text style={{ fontSize: 15, color: c.textSecondary }}>{t('Tonight · hardest first', '오늘 밤 · 어려운 것부터')}</Text>
      </View>

      {waves.length === 0 ? (
        <Glass style={{ padding: 20, alignItems: 'center', gap: 6 }}>
          <SymbolView name="checkmark.circle.fill" size={30} tintColor={c.good} />
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{t('Nothing due tonight ✓', '오늘 밤 복습할 카드 없음 ✓')}</Text>
        </Glass>
      ) : (
        <Glass style={{ padding: 8, gap: 4 }}>
          {waves.map((w) => {
            const now = w === current;
            return (
              <View key={w.wave} accessible
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 22, borderCurve: 'continuous', borderWidth: 1,
                  borderColor: now ? c.goodEdge : 'transparent', backgroundColor: now ? c.glassChip : 'transparent' }}
                accessibilityLabel={t(`Wave ${w.wave}, ${WAVE_NAMES[w.wave]}: ${w.done ? 'done' : `${w.left} cards, about ${w.minutes} minutes`}${now ? ', next' : ''}`, `웨이브 ${w.wave}, ${WAVE_NAMES[w.wave]}: ${w.done ? '완료' : `카드 ${w.left}장, 약 ${w.minutes}분`}${now ? ', 다음' : ''}`)}>
                {/* status circle */}
                <View style={{
                  width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                  ...(w.done ? { backgroundColor: c.good, boxShadow: `0 0 12px ${c.goodEdge}` }
                    : now ? { borderWidth: 2, borderColor: c.good }
                    : { borderWidth: 1.5, borderColor: c.muted }),
                }}>
                  {w.done
                    ? <SymbolView name="checkmark" size={14} weight="bold" tintColor={c.onGood} />
                    : <Text style={{ fontSize: 14, fontWeight: '700', color: now ? c.good : c.muted }}>{w.wave}</Text>}
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={{ fontSize: 16, fontWeight: '600', color: w.done ? c.textSecondary : c.ink }}>
                    Wave {w.wave} · {WAVE_NAMES[w.wave]}
                  </Text>
                  {/* effort bar: width by minutes */}
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
                    <View style={{ width: `${(w.minutes / most) * 100}%`, height: 4, borderRadius: 2, backgroundColor: w.done ? c.good : now ? c.drop : c.waveIdle }} />
                  </View>
                </View>
                <Text style={{ fontSize: 13, color: w.done ? c.goodText : c.textSecondary, fontVariant: ['tabular-nums'] }}>
                  {w.done ? t('Done ✓', '완료 ✓') : t(`${w.left} ${w.left === 1 ? 'card' : 'cards'} · ${w.minutes} min`, `카드 ${w.left}장 · ${w.minutes}분`)}
                </Text>
              </View>
            );
          })}
        </Glass>
      )}

      {current ? (
        <GlowButton label={t(`Continue: ${WAVE_NAMES[current.wave]}`, `계속하기: ${WAVE_NAMES[current.wave]}`)} icon="play.fill" size="lg"
          onPress={() => nav.push({ pathname: '/review', params: { group: 'all' } })} />
      ) : allDone ? (
        <Text style={{ fontSize: 17, fontWeight: '700', color: c.goodText, textAlign: 'center' }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
      ) : null}

      {td.optional.length > 0 && (
        <View style={{ gap: 10, marginTop: 8 }}>
          <Text style={{ ...typography.label, color: c.muted }}>{t('Optional, if you have time', '시간이 있으면 해 보세요 (선택)')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {td.optional.map((o) => (
              <Glass key={o.label} radius={20} blur={false} onPress={() => nav.push(o.href)} accessibilityRole="button"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40 }}>
                <SymbolView name={o.icon} size={13} tintColor={c.ink} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>{o.label} · {t(`${o.minutes} min`, `${o.minutes}분`)}{o.question ? ` · ${o.question}` : ''}</Text>
              </Glass>
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}
