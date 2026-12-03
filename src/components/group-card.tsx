import { Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { nav } from '../lib/nav';
import type { GroupSummary } from '../lib/stats';

// One group in a list (Home's "My groups" and the All groups screen): name, due badge,
// learned / total and a progress bar. Tap to open the group.
export function GroupCard({ g, c }: { g: GroupSummary; c: Theme }) {
  return (
    <Pressable
      onPress={() => nav.push({ pathname: '/group/[id]', params: { id: g.id } })}
      style={({ pressed }) => ({ backgroundColor: c.surface, borderRadius: 14, borderCurve: 'continuous', padding: 16, gap: 8, opacity: pressed ? 0.7 : 1 })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '500', color: c.ink, flexShrink: 1 }}>{g.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {g.due > 0 && (
            <View style={{ backgroundColor: c.ink, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: c.onInk, fontVariant: ['tabular-nums'] }}>{g.due} due</Text>
            </View>
          )}
          <Text style={{ fontSize: 13, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>
            {g.learned} / {g.total}
          </Text>
          <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
        </View>
      </View>
      <View style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
        <View style={{ height: 5, width: `${(g.learned / Math.max(1, g.total)) * 100}%`, backgroundColor: c.ink }} />
      </View>
    </Pressable>
  );
}
