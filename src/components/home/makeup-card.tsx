import { ActionSheetIOS, Pressable, Text, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { chooseMakeup, markDayAway, notNowMakeup, SPREAD_NIGHTS, type Makeup } from '../../lib/makeup';
import { nav } from '../../lib/nav';
import { capsule } from '../glass/form';
import { Glass } from '../glass/glass';

// "You missed Tuesday. Make it up?" (Batch 6, lib/makeup.ts): a quiet card under Home's Next card.
// Make up now · Spread over 3 nights · Mark as away · Not now. Progress's missed column opens the same
// choices as an action sheet (makeupSheet).

export function startMakeup(m: Makeup) {
  chooseMakeup(m.day, 'now');
  nav.push({ pathname: '/review', params: { group: 'all', mode: 'makeup', day: String(m.day) } });
}

export function spreadMakeup(m: Makeup) {
  chooseMakeup(m.day, 'spread');
}

export function makeupSheet(m: Makeup, after: () => void) {
  ActionSheetIOS.showActionSheetWithOptions({
    title: `You missed ${m.name}. Make it up?`,
    message: `${m.left.length} ${m.left.length === 1 ? 'card' : 'cards'} that were due that day.`,
    options: [`Make up ${m.name} · ${m.minutes} min`, `Spread over ${SPREAD_NIGHTS} nights · ${m.perNight} min each`, 'Mark as away (sick or traveling)', 'Cancel'],
    cancelButtonIndex: 3,
  }, (i) => {
    if (i === 0) startMakeup(m);
    else if (i === 1) spreadMakeup(m);
    else if (i === 2) markDayAway(m.day);
    after();
  });
}

export function MakeupCard({ m, onChange }: { m: Makeup; onChange: () => void }) {
  const c = useTheme();
  const cap = capsule(c);
  return (
    <Glass style={{ padding: 16, gap: 10 }}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>
        {m.plan === 'now' ? `Finish making up ${m.name}?` : `You missed ${m.name}. Make it up?`}
      </Text>
      <Text style={{ fontSize: 13, color: c.textSecondary }}>
        {m.left.length} {m.left.length === 1 ? 'card' : 'cards'} that were due that day, shakiest first. It counts for your streak this week.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pressable onPress={() => startMakeup(m)} accessibilityRole="button" style={(s) => ({ ...cap(s), minHeight: 44, flexGrow: 1 })}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Make up {m.name} · {m.minutes} min</Text>
        </Pressable>
        {m.plan === null && (
          <Pressable onPress={() => { spreadMakeup(m); onChange(); }} accessibilityRole="button" style={(s) => ({ ...cap(s), minHeight: 44, flexGrow: 1 })}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Spread over {SPREAD_NIGHTS} nights · {m.perNight} min each</Text>
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Pressable onPress={() => { markDayAway(m.day); onChange(); }} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Was sick or traveling? <Text style={{ fontWeight: '700', color: c.ink }}>Mark as away</Text></Text>
        </Pressable>
        <Pressable onPress={() => { notNowMakeup(); onChange(); }} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Not now</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
