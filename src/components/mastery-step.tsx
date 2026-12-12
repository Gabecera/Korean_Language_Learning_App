import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../constants/colors';
import { Glass } from './glass/glass';
import { masteryOffer, skipMasteryToday } from '../lib/mastery';
import { nav } from '../lib/nav';

// "Real-speech check · 3 ready": the optional step after Today's review (done screen) and on Home.
// Glass card (Part 3). Only shows when today's checks have their clips on the phone. Never blocks anything.
// replace: open the checks in place of this screen (the review done screen) instead of on top.
export function MasteryStep({ replace = false }: { replace?: boolean }) {
  const c = useTheme();
  const [hidden, setHidden] = useState(false);
  const offer = hidden ? null : masteryOffer();
  if (!offer) return null;
  const n = offer.ids.length;
  const go = () => (replace ? nav.replace : nav.push)({ pathname: '/mastery', params: { ids: offer.ids.join(','), from: 'queue' } });
  return (
    <Glass blur={false} radius={26} style={{ padding: 16, gap: 8, alignSelf: 'stretch' }}>
      <Text style={{ ...typography.label, color: c.muted }}>Optional</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <SymbolView name="headphones" size={18} tintColor={c.good} />
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.ink }}>Real-speech check · {n} ready</Text>
      </View>
      <Text style={{ fontSize: 14, color: c.textSecondary }}>
        Hear {n === 1 ? 'a word' : `${n} words`} in a new dialogue and write the gist. About {offer.minutes} min.
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <Pressable onPress={go} accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge, opacity: pressed ? 0.75 : 1 })}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: c.ink }}>Start</Text>
        </Pressable>
        <Pressable onPress={() => { skipMasteryToday(); setHidden(true); }} accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.textSecondary }}>Not today</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
