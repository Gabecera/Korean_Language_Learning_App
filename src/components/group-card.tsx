import { Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { nav } from '../lib/nav';
import type { OfflineStatus } from '../lib/server-audio';
import type { GroupSummary } from '../lib/stats';
import { OfflineLine } from './offline-status';

// One group in a list (Home and the All groups screen): name, due badge, learned / total and a
// progress bar. A course (a group with units or exams) is a bigger card that also shows its
// books and next exam. Tap to open the group. `offline` = its Ready offline line (if words come up soon).
export function GroupCard({ g, c, offline }: { g: GroupSummary; c: Theme; offline?: OfflineStatus | null }) {
  const course = g.course;
  return (
    <Pressable
      onPress={() => nav.push({ pathname: '/group/[id]', params: { id: g.id } })}
      style={({ pressed }) => ({
        backgroundColor: c.surface, borderRadius: course ? 18 : 14, borderCurve: 'continuous', padding: course ? 18 : 16,
        gap: course ? 10 : 8, borderWidth: course ? 1.5 : 0, borderColor: c.ink, opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: course ? 19 : 16, fontWeight: course ? '700' : '500', color: c.ink, flexShrink: 1 }} numberOfLines={2}>
          {g.name}
        </Text>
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
      {course && course.books.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {course.books.map((b) => (
            <View key={b.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1.5, borderColor: c.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <SymbolView name="book.closed" size={12} tintColor={c.ink} />
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{b.name}</Text>
              <Text style={{ fontSize: 12, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{b.words}</Text>
            </View>
          ))}
        </View>
      )}
      {course && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <SymbolView name={course.nextExam ? 'calendar' : 'square.stack'} size={13} tintColor={c.textSecondary} />
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>
            {course.units} unit{course.units === 1 ? '' : 's'}{course.nextExam ? ` · ${course.nextExam}` : ''}
          </Text>
        </View>
      )}
      <OfflineLine status={offline ?? null} c={c} compact />
      <View style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
        <View style={{ height: 5, width: `${(g.learned / Math.max(1, g.total)) * 100}%`, backgroundColor: c.ink }} />
      </View>
    </Pressable>
  );
}
