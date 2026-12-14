import { Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { nav } from '../lib/nav';
import { t } from '../lib/i18n';
import type { OfflineStatus } from '../lib/server-audio';
import type { GroupSummary } from '../lib/stats';
import { Glass } from './glass/glass';
import { OfflineLine } from './offline-status';
import { Ring } from './course/course-path';

const DOTS = 12; // unit rings shown on a course card

// One group in the Groups tab (glass Part 4a): a solid glass card (it's in a list, so no blur) with a
// badge (graduation cap = a course: units or exams; stack = a plain word group), the name, a drop-blue
// "n due" capsule, "450 words · 6 units · Midterm Thu 12/10", a course's unit rings (a small copy of
// its path: homework done per unit), the Ready offline line and a thin green bar (learned ÷ total).
export function GroupCard({ g, c, offline }: { g: GroupSummary; c: Theme; offline?: OfflineStatus | null }) {
  const course = g.course;
  const detail = [
    t(`${g.total} ${g.total === 1 ? 'word' : 'words'}`, `단어 ${g.total}개`),
    course && course.units > 0 ? t(`${course.units} ${course.units === 1 ? 'unit' : 'units'}`, `단원 ${course.units}개`) : null,
    course && course.books.length > 0 ? course.books.map((b) => b.name).join(' · ') : null,
    course?.nextExam ?? null,
  ].filter(Boolean).join(' · ');
  return (
    <Glass blur={false} radius={24} onPress={() => nav.push({ pathname: '/group/[id]', params: { id: g.id } })}
      accessibilityRole="button" accessibilityLabel={`${g.name}, ${detail}` + (g.due ? t(`, ${g.due} due`, `, 복습 ${g.due}개`) : '')}
      style={{ padding: 18, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{
          width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
          borderColor: course ? c.goodEdge : c.glassEdge, backgroundColor: course ? c.goodBg : c.glassChip,
        }}>
          <SymbolView name={course ? 'graduationcap.fill' : 'square.stack.fill'} size={16} tintColor={course ? c.goodText : c.textSecondary} />
        </View>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.ink }} numberOfLines={2}>{g.name}</Text>
        {g.due > 0 && (
          <View style={{ backgroundColor: c.drop, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#06121F', fontVariant: ['tabular-nums'] }}>{t(`${g.due} due`, `복습 ${g.due}`)}</Text>
          </View>
        )}
        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
      </View>
      <Text style={{ fontSize: 13, color: c.textSecondary, marginTop: -4 }} numberOfLines={1}>{detail}</Text>
      {course && course.unitShares.length > 0 && (
        <View accessible accessibilityLabel={t(`${course.unitShares.filter((s) => s >= 1).length} of ${course.unitShares.length} units through homework`, `단원 ${course.unitShares.length}개 중 ${course.unitShares.filter((s) => s >= 1).length}개 숙제 완료`)}
          style={{ flexDirection: 'row', alignItems: 'center' }}>
          {course.unitShares.slice(0, DOTS).map((share, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
              {i > 0 && <View style={{ width: 8, height: 2, backgroundColor: c.glassEdge }} />}
              <Ring share={share} size={16} />
            </View>
          ))}
          {course.unitShares.length > DOTS && (
            <Text style={{ marginLeft: 6, fontSize: 12, color: c.textSecondary }}>+{course.unitShares.length - DOTS}</Text>
          )}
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
