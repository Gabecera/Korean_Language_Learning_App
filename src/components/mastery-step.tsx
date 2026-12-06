import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useTheme } from '../constants/colors';
import { masteryOffer, skipMasteryToday } from '../lib/mastery';
import { nav } from '../lib/nav';

// "Real-speech check · 3 ready": the optional step after Today's review (done screen) and on Home.
// Only shows when today's checks have their clips on the phone. Never blocks anything.
// replace: open the checks in place of this screen (the review done screen) instead of on top.
export function MasteryStep({ replace = false }: { replace?: boolean }) {
  const c = useTheme();
  const [hidden, setHidden] = useState(false);
  const offer = hidden ? null : masteryOffer();
  if (!offer) return null;
  const n = offer.ids.length;
  const go = () => (replace ? nav.replace : nav.push)({ pathname: '/mastery', params: { ids: offer.ids.join(','), from: 'queue' } });
  return (
    <View style={{ padding: 16, gap: 8, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border, alignSelf: 'stretch' }}>
      <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>OPTIONAL</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }}>🎧 Real-speech check · {n} ready</Text>
      <Text style={{ fontSize: 14, color: c.textSecondary }}>
        Hear {n === 1 ? 'a word' : `${n} words`} in a new dialogue and write the gist. About {offer.minutes} min.
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <Pressable onPress={go} accessibilityRole="button"
          style={{ flex: 1, backgroundColor: c.ink, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>Start</Text>
        </Pressable>
        <Pressable onPress={() => { skipMasteryToday(); setHidden(true); }} accessibilityRole="button"
          style={{ flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center', backgroundColor: c.surface }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Not today</Text>
        </Pressable>
      </View>
    </View>
  );
}
