import { Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { nav } from '../lib/nav';
import type { OfflineStatus } from '../lib/server-audio';
import type { GroupSummary } from '../lib/stats';
import { Glass } from './glass/glass';
import { OfflineLine } from './offline-status';

// One group in the Groups tab (glass Part 4a): a solid glass card (it's in a list, so no blur) with the
// name, a drop-blue "n due" capsule, "450 words · 6 units · Midterm Thu 12/10", book chips, the Ready
// offline line and a thin green progress bar (learned ÷ total). Tap to open the group.
export function GroupCard({ g, c, offline }: { g: GroupSummary; c: Theme; offline?: OfflineStatus | null }) {
  const course = g.course;
  const detail = [
    `${g.total} ${g.total === 1 ? 'word' : 'words'}`,
    course && course.units > 0 ? `${course.units} ${course.units === 1 ? 'unit' : 'units'}` : null,
    course?.nextExam ?? null,
  ].filter(Boolean).join(' · ');
  return (
    <Glass blur={false} radius={24} onPress={() => nav.push({ pathname: '/group/[id]', params: { id: g.id } })}
      accessibilityRole="button" accessibilityLabel={`${g.name}, ${detail}${g.due ? `, ${g.due} due` : ''}`}
      style={{ padding: 18, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.ink }} numberOfLines={2}>{g.name}</Text>
        {g.due > 0 && (
          <View style={{ backgroundColor: c.drop, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#06121F', fontVariant: ['tabular-nums'] }}>{g.due} due</Text>
          </View>
        )}
        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
      </View>
      <Text style={{ fontSize: 13, color: c.textSecondary, marginTop: -4 }} numberOfLines={1}>{detail}</Text>
      {course && course.books.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {course.books.map((b) => (
            <View key={b.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <SymbolView name="book.closed" size={12} tintColor={c.ink} />
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{b.name}</Text>
              <Text style={{ fontSize: 12, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{b.words}</Text>
            </View>
          ))}
        </View>
      )}
      <OfflineLine status={offline ?? null} c={c} compact />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
          <View style={{ height: 5, width: `${(g.learned / Math.max(1, g.total)) * 100}%`, backgroundColor: c.good }} />
        </View>
        <Text style={{ fontSize: 12, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{g.learned} / {g.total}</Text>
      </View>
    </Glass>
  );
}
