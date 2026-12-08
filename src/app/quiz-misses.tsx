import { useState } from 'react';
import { Pressable, SectionList, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { UndoToast } from '../components/undo-toast';
import type { Word } from '../data/words';
import { examWords, getExam } from '../lib/exams';
import { nav } from '../lib/nav';
import { markedMisses, saveMisses } from '../lib/quiz-misses';
import { pushQueue } from '../lib/sync';
import { offerUndo } from '../lib/undo';
import { listUnits } from '../lib/user-words';

// Mark the words I missed (/quiz-misses?exam=): tap the words you got wrong on a paper quiz.
// Save = each becomes tricky and counts as a Repeat (lib/quiz-misses.ts), with Undo.
// Then Practice these now (nothing saved) or Done.

export default function QuizMissesScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam: examId } = useLocalSearchParams<{ exam: string }>();
  const [exam] = useState(() => getExam(examId));
  const [sections] = useState(() => {
    if (!exam) return [];
    const units = new Map(listUnits(exam.groupId).map((u) => [u.id, u] as const));
    const out: { key: string; title: string; data: Word[] }[] = [];
    for (const w of examWords(exam)) {
      const key = w.unitId && units.has(w.unitId) ? w.unitId : 'none';
      let s = out.find((x) => x.key === key);
      if (!s) {
        const u = units.get(key);
        out.push((s = { key, title: u ? [u.book, u.name].filter(Boolean).join(' · ') : 'No unit', data: [] }));
      }
      s.data.push(w);
    }
    return out;
  });
  const [saved, setSaved] = useState(() => markedMisses(examId));
  const [picked, setPicked] = useState(() => new Set(saved));
  const [done, setDone] = useState<number | null>(null); // after saving: how many are newly marked

  const changed = picked.size !== saved.size || [...picked].some((id) => !saved.has(id));
  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  function save() {
    const { added, undo } = saveMisses(examId, [...picked]);
    void pushQueue();
    setSaved(new Set(picked));
    setDone(added);
    offerUndo(added ? `Marked ${added} word${added === 1 ? '' : 's'} as missed` : 'Saved', () => {
      undo();
      void pushQueue();
      const back = markedMisses(examId);
      setSaved(back);
      setPicked(new Set(back));
      setDone(null);
    });
  }

  if (!exam) {
    return (
      <View style={{ flex: 1, backgroundColor: c.background, padding: 24, paddingTop: insets.top + 24 }}>
        <Text style={{ fontSize: 17, color: c.ink }}>This exam was deleted.</Text>
      </View>
    );
  }

  const ids = [...saved];
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>Missed words</Text>
          <Text style={{ fontSize: 14, color: c.textSecondary }} numberOfLines={1}>{exam.name}</Text>
        </View>
        <Pressable onPress={() => nav.back()} hitSlop={12} accessibilityLabel="Close">
          <SymbolView name="xmark" size={20} tintColor={c.ink} />
        </Pressable>
      </View>

      {done !== null ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>Saved ✓</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary, lineHeight: 21 }}>
            {ids.length
              ? `${ids.length} word${ids.length === 1 ? ' is' : 's are'} marked for ${exam.name}. They’re tricky now and come back first in Today’s review (wave 1), tonight or tomorrow.`
              : 'No words are marked for this quiz.'}
          </Text>
          {ids.length > 0 && (
            <Pressable onPress={() => nav.replace({ pathname: '/review', params: { mode: 'practice', group: exam.groupId, ids: ids.join(',') } })}
              style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>Practice these now</Text>
            </Pressable>
          )}
          <Pressable onPress={() => nav.back()}
            style={({ pressed }) => ({ borderWidth: 1.5, borderColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Done</Text>
          </Pressable>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Practice doesn’t change anything; the real review is in Today’s review.</Text>
        </View>
      ) : (
        <>
          <Text style={{ fontSize: 14, color: c.textSecondary, paddingHorizontal: 16, paddingBottom: 8, lineHeight: 20 }}>
            Tap the words you got wrong. They become tricky and count as a Repeat, so they come back first in Today’s review.
          </Text>
          <SectionList
            sections={sections}
            keyExtractor={(w) => w.id}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 100 }}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) => (
              <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: c.textSecondary, marginTop: 14, marginBottom: 6 }}>
                {section.title.toUpperCase()}
              </Text>
            )}
            renderItem={({ item: w }) => {
              const on = picked.has(w.id);
              return (
                <Pressable onPress={() => toggle(w.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 0.5, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name={on ? 'xmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.error : c.textSecondary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 17, color: c.ink }}>{w.word}</Text>
                    <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
                  </View>
                </Pressable>
              );
            }}
          />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 12, backgroundColor: c.background, borderTopWidth: 0.5, borderColor: c.border }}>
            <Pressable onPress={save} disabled={!changed}
              style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: !changed ? 0.4 : pressed ? 0.8 : 1 })}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>
                {changed ? `Save (${picked.size} missed)` : picked.size ? `Saved ✓ (${picked.size} missed)` : 'Tap the words you missed'}
              </Text>
            </Pressable>
          </View>
        </>
      )}
      <UndoToast at="top" />
    </View>
  );
}
