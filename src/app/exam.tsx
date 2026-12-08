import { useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import { nav } from '../lib/nav';
import { useTheme } from '../constants/colors';
import { listUnits, type Unit } from '../lib/user-words';
import { canMarkMisses, markedMisses } from '../lib/quiz-misses';
import {
  EXAM_KINDS, addExam, coversAll, dayStart, deleteExam, examWords, getExam, scopeLabel, suggestExam, updateExam,
  type ExamInput, type ExamKind,
} from '../lib/exams';

// Add or edit an exam (quiz, midterm, final…): /exam?group=<id>&kind=midterm (new) or /exam?group=<id>&id=<exam id>.
// Units can be picked one by one or a whole book at a time; picking nothing = all units.

export default function ExamScreen() {
  const c = useTheme();
  const { group: groupId, id, kind: startKind } = useLocalSearchParams<{ group: string; id?: string; kind?: string }>();
  const [units] = useState(() => listUnits(groupId));
  const [existing] = useState(() => (id ? getExam(id) : null));
  const [draft, setDraft] = useState<ExamInput>(() =>
    existing ?? suggestExam(groupId, (EXAM_KINDS.some((k) => k.value === startKind) ? startKind : 'other') as ExamKind),
  );
  const set = (patch: Partial<ExamInput>) => setDraft((d) => ({ ...d, ...patch }));

  // Units grouped by book, then units with no book
  const books = [...new Set(units.map((u) => u.book).filter((b): b is string => !!b))];
  const noBook = units.filter((u) => !u.book);
  const words = examWords({ id: '', groupId, ...draft }).length;

  function toggleBook(book: string) {
    if (draft.books.includes(book)) {
      set({ books: draft.books.filter((b) => b !== book) });
    } else {
      // The book's units are now covered by the book itself
      const inBook = new Set(units.filter((u) => u.book === book).map((u) => u.id));
      set({ books: [...draft.books, book], unitIds: draft.unitIds.filter((u) => !inBook.has(u)) });
    }
  }

  function toggleUnit(u: Unit) {
    if (u.book && draft.books.includes(u.book)) {
      // Unticking one unit of a picked book: keep the book's other units instead
      const others = units.filter((x) => x.book === u.book && x.id !== u.id).map((x) => x.id);
      set({ books: draft.books.filter((b) => b !== u.book), unitIds: [...draft.unitIds, ...others] });
    } else if (draft.unitIds.includes(u.id)) {
      set({ unitIds: draft.unitIds.filter((x) => x !== u.id) });
    } else {
      set({ unitIds: [...draft.unitIds, u.id] });
    }
  }

  function save() {
    if (!draft.name.trim()) return;
    if (existing) updateExam(existing.id, draft);
    else addExam(groupId, draft);
    nav.back();
  }

  function remove() {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, 'The exam is removed. Your words and their progress stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteExam(existing.id); nav.back(); } },
    ]);
  }

  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 10 } as const;
  const note = { fontSize: 13, color: c.textSecondary } as const;
  const chip = (on: boolean) => ({
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5,
    borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent',
  });
  const chipText = (on: boolean) => ({ fontSize: 14, fontWeight: '600' as const, color: on ? c.onInk : c.ink });

  const unitRow = (u: Unit) => {
    const on = draft.unitIds.includes(u.id) || (!!u.book && draft.books.includes(u.book));
    return (
      <Pressable key={u.id} onPress={() => toggleUnit(u)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
        <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.ink : c.textSecondary} />
        <Text style={{ fontSize: 16, color: c.ink, flex: 1 }} numberOfLines={1}>{u.name}</Text>
      </Pressable>
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 28, fontWeight: '700', color: c.ink }}>{existing ? 'Edit exam' : 'New exam'}</Text>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close without saving">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      <Text style={label}>NAME</Text>
      <TextInput value={draft.name} onChangeText={(name) => set({ name })} placeholder="For example “Quiz 3” or “Midterm”"
        placeholderTextColor={c.textSecondary} returnKeyType="done"
        style={{ borderWidth: 1.5, borderColor: c.ink, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13, fontSize: 17, color: c.ink }} />

      <Text style={label}>KIND</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {EXAM_KINDS.map((k) => {
          const on = draft.kind === k.value;
          return (
            <Pressable key={k.value} onPress={() => set({ kind: k.value })} accessibilityState={{ selected: on }}
              style={[chip(on), { flex: 1, alignItems: 'center', paddingHorizontal: 0 }]}>
              <Text style={chipText(on)}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={label}>DATE</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <Text style={{ fontSize: 16, color: c.ink }}>Has a date</Text>
          <Switch value={draft.date !== null} accessibilityLabel="Has a date"
            onValueChange={(on) => set({ date: on ? dayStart(Date.now() + 7 * 86_400_000) : null })} />
        </View>
        {draft.date !== null && (
          <Host matchContents>
            <DatePicker selection={new Date(draft.date)} displayedComponents={['date']}
              onDateChange={(d) => set({ date: dayStart(d.getTime()) })} />
          </Host>
        )}
        <Text style={note}>With a date, the exam shows on its units and on Home as it gets close.</Text>
      </View>

      <Text style={label}>COVERS</Text>
      <View style={card}>
        <Pressable onPress={() => set({ unitIds: [], books: [] })} accessibilityState={{ selected: coversAll(draft) }}
          style={[chip(coversAll(draft)), { alignSelf: 'flex-start' }]}>
          <Text style={chipText(coversAll(draft))}>All units</Text>
        </Pressable>
        {units.length === 0 && <Text style={note}>This group has no units yet, so the exam covers all its words.</Text>}
        {books.map((book) => {
          const on = draft.books.includes(book);
          return (
            <View key={book} style={{ gap: 2 }}>
              <Pressable onPress={() => toggleBook(book)} accessibilityState={{ selected: on }}
                style={[chip(on), { alignSelf: 'flex-start', marginTop: 6 }]}>
                <Text style={chipText(on)}>All of {book}</Text>
              </Pressable>
              {units.filter((u) => u.book === book).map(unitRow)}
            </View>
          );
        })}
        {noBook.length > 0 && (
          <View style={{ gap: 2 }}>
            {books.length > 0 && <Text style={[label, { marginTop: 8 }]}>NO BOOK</Text>}
            {noBook.map(unitRow)}
          </View>
        )}
        <Text style={note}>
          {scopeLabel(draft, units)} · {words} word{words === 1 ? '' : 's'}
          {books.length > 0 && draft.books.length > 0 ? '. Units added to a picked book later are included too.' : ''}
          {coversAll(draft) ? '. Includes words with no unit.' : ''}
        </Text>
      </View>

      <Pressable onPress={save} disabled={!draft.name.trim()}
        style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center', opacity: !draft.name.trim() ? 0.4 : pressed ? 0.8 : 1 })}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>{existing ? 'Save' : 'Add exam'}</Text>
      </Pressable>
      {existing && canMarkMisses(existing) && (
        <Pressable onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: existing.id } })}
          style={({ pressed }) => ({ borderWidth: 1.5, borderColor: c.ink, borderRadius: 14, paddingVertical: 14, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>
            Mark missed words{markedMisses(existing.id).size ? ` (${markedMisses(existing.id).size})` : ''}
          </Text>
        </Pressable>
      )}
      {existing && (
        <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.error }}>Delete exam</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
