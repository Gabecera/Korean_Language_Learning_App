import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { chipStyle, chipText as glassChipText, CloseButton, glassCard } from '../components/glass/form';
import type { Word } from '../data/words';
import { getGroups } from '../lib/groups';
import { listUnits } from '../lib/user-words';
import { startSession } from '../lib/homework';
import { relativeDay } from '../lib/exams';
import { allTricky, type TrickyStatus } from '../lib/tricky';
import { masteredWords } from '../lib/mastery';

// Tricky words of a course: /tricky?group=<id> (whole course) or &unit=<id|none> (one unit).
// Scope chips switch between the whole course, each book and that unit; the filter shows words
// tricky now or ever tricky. Study = the homework pile loop (a 'tricky' session).

type Scope = string; // 'course' | 'book:<name>' | 'unit:<id>'

const STATUS: Record<TrickyStatus, string> = { tricky: 'Tricky', improving: 'Improving', solid: 'Solid' };
const SOURCE: Record<string, string> = { homework: 'homework', review: 'Today’s review', exam: 'an exam review', prep: 'exam prep', mastery: 'a real-speech check', quiz: 'a quiz' };

export default function TrickyScreen() {
  const c = useTheme();
  const { group: groupId, unit: unitParam } = useLocalSearchParams<{ group: string; unit?: string }>();
  const [group] = useState(() => getGroups().find((g) => g.id === groupId) ?? null);
  const [units] = useState(() => listUnits(groupId));
  const [rows, setRows] = useState(() => allTricky());
  const [mastered, setMastered] = useState(() => masteredWords());
  // Back from a real-speech check: show its effect
  useFocusEffect(useCallback(() => { setRows(allTricky()); setMastered(masteredWords()); }, []));
  const books = [...new Set(units.map((u) => u.book).filter((b): b is string => !!b))];
  const unit = unitParam ? (units.find((u) => u.id === unitParam) ?? null) : null;
  const unitLabel = unitParam === 'none' ? 'No unit' : unit?.name;
  const [scope, setScope] = useState<Scope>(unitParam ? `unit:${unitParam}` : 'course');
  const [filter, setFilter] = useState<'now' | 'ever'>('now');

  // The words in the chosen scope that are in the tricky history
  const inScope = useMemo(() => {
    if (!group) return [];
    const known = new Set(units.map((u) => u.id));
    const bookUnits = scope.startsWith('book:') ? new Set(units.filter((u) => u.book === scope.slice(5)).map((u) => u.id)) : null;
    const take = (w: Word) =>
      scope === 'course' ? true
      : bookUnits ? !!w.unitId && bookUnits.has(w.unitId)
      : scope === 'unit:none' ? !w.unitId || !known.has(w.unitId)
      : w.unitId === scope.slice(5);
    return group.words.filter((w) => rows.has(w.id) && take(w));
  }, [group, units, rows, scope]);

  const nowCount = inScope.filter((w) => rows.get(w.id)!.status === 'tricky').length;
  const shown = inScope
    .filter((w) => filter === 'ever' || rows.get(w.id)!.status === 'tricky')
    .sort((a, b) => {
      const ra = rows.get(a.id)!, rb = rows.get(b.id)!;
      const order = { tricky: 0, improving: 1, solid: 2 };
      return order[ra.status] - order[rb.status] || rb.last_missed_at - ra.last_missed_at;
    });

  if (!group) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ color: c.ink, fontSize: 17 }}>This group no longer exists.</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>Back</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }

  function study() {
    const ids = shown.map((w) => w.id);
    if (!ids.length) return;
    const key = `tricky:${scope}`; // its own pile, so it never replaces a unit's unfinished homework
    const session = startSession(group!.id, key, ids, 'tricky');
    nav.replace({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session } });
  }

  const chip = (on: boolean) => ({ paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' as const, ...chipStyle(c, on) });
  const chipText = (on: boolean) => glassChipText(c, on);
  const scopes: { value: Scope; label: string }[] = [
    { value: 'course', label: 'Whole course' },
    ...books.map((b) => ({ value: `book:${b}`, label: b })),
    ...(unitParam && unitLabel ? [{ value: `unit:${unitParam}`, label: unitLabel }] : []),
  ];
  const badge = (st: TrickyStatus) => ({
    color: st === 'tricky' ? c.amberText : st === 'solid' ? c.goodText : c.textSecondary,
  });

  return (
    <AuroraBackground>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, fontSize: 28, color: c.ink }}>Tricky words</Text>
            <Text style={{ fontSize: 15, color: c.textSecondary }} numberOfLines={1}>{group.name}</Text>
          </View>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>

        {scopes.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {scopes.map((s) => (
              <Pressable key={s.value} onPress={() => setScope(s.value)} accessibilityState={{ selected: scope === s.value }} style={chip(scope === s.value)}>
                <Text style={chipText(scope === s.value)}>{s.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['now', `Now tricky (${nowCount})`], ['ever', `Was ever tricky (${inScope.length})`]] as const).map(([value, label]) => (
            <Pressable key={value} onPress={() => setFilter(value)} accessibilityState={{ selected: filter === value }}
              style={[chip(filter === value), { flex: 1, alignItems: 'center', paddingHorizontal: 0 }]}>
              <Text style={chipText(filter === value)}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {shown.length === 0 ? (
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            {filter === 'now'
              ? inScope.length > 0 ? 'Nothing tricky right now. 잘했어요! See “Was ever tricky” for the full history.' : 'No tricky words here yet.'
              : 'No tricky words here yet. Words you miss in homework, Today’s review or an exam review show up here.'}
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {shown.map((w) => {
              const r = rows.get(w.id)!;
              return (
                <Pressable key={w.id} onPress={() => nav.push({ pathname: '/hints', params: { ids: w.id } })}
                  accessibilityLabel={`${w.word}, ${STATUS[r.status]}. Tap for hanja hints.`}
                  style={({ pressed }) => ({ ...glassCard(c), padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{w.word}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', ...badge(r.status) }}>{STATUS[r.status].toUpperCase()}</Text>
                      {mastered.has(w.id) && <Text style={{ fontSize: 12, fontWeight: '700', color: c.goodText }}>MASTERED ✓</Text>}
                    </View>
                    <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
                    <Text style={{ fontSize: 12, color: c.textSecondary }}>
                      Missed {r.miss_count}× · last {relativeDay(r.last_missed_at)} in {SOURCE[r.source] ?? r.source}
                      {r.status === 'tricky' && r.correct_days > 0 ? ` · right ${r.correct_days} day${r.correct_days === 1 ? '' : 's'} since` : ''}
                    </Text>
                  </View>
                  <Pressable onPress={() => nav.push({ pathname: '/mastery', params: { id: w.id } })} hitSlop={10}
                    accessibilityLabel={`Test ${w.word} in real speech`}
                    style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
                    <SymbolView name="headphones" size={18} tintColor={c.ink} />
                  </Pressable>
                  <SymbolView name="lightbulb" size={15} tintColor={c.textSecondary} />
                </Pressable>
              );
            })}
          </View>
        )}
        <Text style={{ fontSize: 12, color: c.textSecondary }}>
          Tricky: missed twice in one homework, a Repeat in Today’s review, or a miss in an exam review.
          Improving: right on 3 different days in a row. Solid: right again after 3+ weeks.
        </Text>
      </ScrollView>

      {shown.length > 0 && (
        <Glass radius={30} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 24, padding: 10 }}>
          <Pressable onPress={() => nav.push({ pathname: '/hints', params: { ids: shown.map((w) => w.id).join(',') } })} accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <SymbolView name="lightbulb" size={14} tintColor={c.ink} />
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Hints</Text>
          </Pressable>
          <Pressable onPress={() => nav.push({ pathname: '/write', params: { group: group.id, scope: `tricky:${scope}`, ids: shown.map((w) => w.id).join(',') } })}
            accessibilityLabel="Write with these words"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <SymbolView name="pencil" size={14} tintColor={c.ink} />
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Write</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <GlowButton label={`Study ${shown.length}`} onPress={study} />
          </View>
        </Glass>
      )}
    </AuroraBackground>
  );
}
