import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { WarriorFigure } from '../components/home/warrior-figure';
import { Seedling } from '../components/home/seedling';
import { growthLook, PLACEHOLDER, STAGES, STEPS } from '../lib/growth';
import { nav } from '../lib/nav';
import { getCompanion, setCompanion, setCompanionChosen, type Companion } from '../lib/settings';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font, display } from '@/constants/typography';

// "Choose what grows" (screen 13, docs/plans/warrior-companion.md §1). Shown once from Home until a
// choice is saved, and from Settings → WHAT GROWS (`?from=settings`, with a close button).
// Switching keeps the stage and words remembered: the stage is about words, not the companion.
const OPTIONS: { key: Companion; title: string; range: string }[] = [
  { key: 'plant', title: t('Plant', '식물'), range: t(`${STAGES[0].plant[1]} → ${STAGES[4].plant[1].toLowerCase()}`, `${STAGES[0].plant[0]} → ${STAGES[4].plant[0]}`) },
  { key: 'warrior', title: t('Warrior', '전사'), range: t(`${STAGES[0].warrior[1]} → ${STAGES[4].warrior[1].toLowerCase()}`, `${STAGES[0].warrior[0]} → ${STAGES[4].warrior[0]}`) },
];

export default function ChooseCompanion() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { from } = useLocalSearchParams<{ from?: string }>();
  // Still in stage 1: what you really have now (your seed or belt); later: the stage 3 picture, as a preview
  const [{ step }] = useState(() => growthLook());
  const [pick, setPick] = useState<Companion>(() => getCompanion());

  function save() {
    setCompanion(pick);
    setCompanionChosen();
    nav.back();
  }

  return (
    <AuroraBackground>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 16, paddingHorizontal: 20, paddingBottom: insets.bottom + 16, gap: 16 }}>
        {from === 'settings' ? (
          <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t('Close', '닫기')} hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
        ) : <View style={{ height: 24 }} />}

        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Choose what grows', '키울 것 고르기')}</Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary, lineHeight: 22 }}>
          {t('It grows as words stick in your memory. It never shrinks if you miss a day. You can change it any time in Settings.', '단어가 기억에 남을수록 자라요. 하루 빠져도 줄어들지 않아요. 설정에서 언제든 바꿀 수 있어요.')}
        </Text>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
          {OPTIONS.map((o) => {
            const on = pick === o.key;
            return (
              <Glass key={o.key} radius={28} onPress={() => setPick(o.key)} selected={on}
                accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${o.title}: ${o.range}${step === null ? '' : `. ${t('Now', '지금')}: ${STEPS[step][o.key]}`}`}
                style={[{ flex: 1, padding: 16, alignItems: 'center', gap: 6 },
                  on && { borderColor: c.good, boxShadow: `0 0 18px ${c.goodEdge}` }]}>
                <View style={{ alignSelf: 'flex-end', width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                  ...(on ? { backgroundColor: c.good } : { borderWidth: 1.5, borderColor: c.muted }) }}>
                  {on && <SymbolView name="checkmark" size={12} weight="bold" tintColor={c.onGood} />}
                </View>
                {o.key === 'warrior'
                  ? <WarriorFigure stage={step === null ? 3 : 1} belt={step} size={0.62} />
                  : step !== null ? <View style={{ height: 87, justifyContent: 'flex-end' }}><Seedling step={step} size={1.15} /></View>
                  : <Text allowFontScaling={false} style={{ ...display(64), fontFamily: font.regular, lineHeight: 87 }}>{PLACEHOLDER.plant[2]}</Text>}
                <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{o.title}</Text>
                <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{o.range}</Text>
              </Glass>
            );
          })}
        </View>

        <View style={{ borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.muted, paddingVertical: 14, alignItems: 'center' }}>
          <Text style={{ ...textStyle.small, color: c.muted }}>{t('More to choose from later', '나중에 더 생겨요')}</Text>
        </View>

        <View style={{ flexGrow: 1 }} />
        <GlowButton label={t('Continue', '계속하기')} size="lg" onPress={save} />
      </ScrollView>
    </AuroraBackground>
  );
}
