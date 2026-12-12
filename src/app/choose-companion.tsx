import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { WarriorFigure } from '../components/home/warrior-figure';
import { PLACEHOLDER, STAGES } from '../lib/growth';
import { nav } from '../lib/nav';
import { getCompanion, setCompanion, setCompanionChosen, type Companion } from '../lib/settings';

// "Choose what grows" (screen 13, docs/plans/warrior-companion.md §1). Shown once from Home until a
// choice is saved, and from Settings → WHAT GROWS (`?from=settings`, with a close button).
// Switching keeps the stage and words remembered: the stage is about words, not the companion.
const OPTIONS: { key: Companion; title: string; range: string }[] = [
  { key: 'plant', title: 'Plant', range: `${STAGES[0].plant[1]} → ${STAGES[4].plant[1].toLowerCase()}` },
  { key: 'warrior', title: 'Warrior', range: `${STAGES[0].warrior[1]} → ${STAGES[4].warrior[1].toLowerCase()}` },
];

export default function ChooseCompanion() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { from } = useLocalSearchParams<{ from?: string }>();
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
          <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
        ) : <View style={{ height: 24 }} />}

        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Choose what grows</Text>
        <Text style={{ fontSize: 16, color: c.textSecondary, lineHeight: 22 }}>
          It grows as words stick in your memory. It never shrinks if you miss a day. You can change it any time in Settings.
        </Text>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
          {OPTIONS.map((o) => {
            const on = pick === o.key;
            return (
              <Glass key={o.key} radius={28} onPress={() => setPick(o.key)} selected={on}
                accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${o.title}: ${o.range}`}
                style={[{ flex: 1, padding: 16, alignItems: 'center', gap: 6 },
                  on && { borderColor: c.good, boxShadow: `0 0 18px ${c.goodEdge}` }]}>
                <View style={{ alignSelf: 'flex-end', width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                  ...(on ? { backgroundColor: c.good } : { borderWidth: 1.5, borderColor: c.muted }) }}>
                  {on && <SymbolView name="checkmark" size={12} weight="bold" tintColor={c.onGood} />}
                </View>
                {o.key === 'warrior'
                  ? <WarriorFigure stage={3} size={0.62} />
                  : <Text style={{ fontSize: 64, lineHeight: 87 }}>{PLACEHOLDER.plant[2]}</Text>}
                <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }}>{o.title}</Text>
                <Text style={{ fontSize: 13, color: c.textSecondary, textAlign: 'center' }}>{o.range}</Text>
              </Glass>
            );
          })}
        </View>

        <View style={{ borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.muted, paddingVertical: 14, alignItems: 'center' }}>
          <Text style={{ fontSize: 14, color: c.muted }}>More to choose from later</Text>
        </View>

        <View style={{ flexGrow: 1 }} />
        <GlowButton label="Continue" size="lg" onPress={save} />
      </ScrollView>
    </AuroraBackground>
  );
}
