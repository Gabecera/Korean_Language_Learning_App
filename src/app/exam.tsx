import { useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import { nav } from '../lib/nav';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { capsule, chipStyle, chipText as glassChipText, CloseButton, glassCard, glassInput } from '../components/glass/form';
import { ExamTimeRow } from '../components/exam-time';
import { offerUndo } from '../lib/undo';
import { listUnits, type Unit } from '../lib/user-words';
import { canMarkMisses, markedMisses } from '../lib/quiz-misses';
import { forgetProjections } from '../lib/exam-projection';
import { saveExamScore } from '../lib/trophy';
import {
  EXAM_KINDS, addExam, coversAll, dayStart, deleteExam, examWords, getExam, scopeLabel, setExamScore, suggestExam, updateExam,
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
  const words = examWords({ id: '', groupId, ...draft, time: draft.time ?? null, score: null, scoreExpected: null }).length;
  // Your real score, for a past midterm / final / other exam (bot findings Batch 4): the trophy uses it
  const [scorable] = useState(() => !!existing && existing.kind !== 'quiz' && existing.date !== null && existing.date < dayStart(Date.now()));
  const [score, setScore] = useState(existing?.score != null ? String(existing.score) : '');
  const scoreValue = score.trim() === '' ? null : Math.max(0, Math.min(100, Math.round(Number(score))));
  const scoreOk = score.trim() === '' || Number.isFinite(Number(score));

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
    // Undo on the screen you go back to (exam details, the course page, the Exams tab)
    const name = draft.name.trim();
    if (existing) {
      updateExam(existing.id, draft);
      if (scorable && scoreOk && scoreValue !== existing.score) saveExamScore(existing.id, scoreValue);
      offerUndo(`Saved ${name}`, () => {
        updateExam(existing.id, existing);
        if (scorable) setExamScore(existing.id, existing.score, existing.scoreExpected);
        forgetProjections();
      });
    } else {
      const newId = addExam(groupId, draft);
      offerUndo(`Added ${name}`, () => deleteExam(newId));
    }
    nav.back();
  }

  function remove() {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, 'The exam is removed. Your words and their progress stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteExam(existing.id); nav.back(); } },
    ]);
  }

  const label = { ...typography.label, color: c.muted } as const;
  const card = glassCard(c);
  const note = { fontSize: 13, color: c.textSecondary } as const;
  const chip = (on: boolean) => ({ paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' as const, ...chipStyle(c, on) });
  const chipText = (on: boolean) => glassChipText(c, on);

  const unitRow = (u: Unit) => {
    const on = draft.unitIds.includes(u.id) || (!!u.book && draft.books.includes(u.book));
    return (
      <Pressable key={u.id} onPress={() => toggleUnit(u)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
        <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
        <Text style={{ fontSize: 16, color: c.ink, flex: 1 }} numberOfLines={1}>{u.name}</Text>
      </Pressable>
    );
  };

  return (
    <AuroraBackground>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, fontSize: 28, color: c.ink }}>{existing ? 'Edit exam' : 'New exam'}</Text>
        <CloseButton c={c} onPress={() => nav.back()} label="Close without saving" />
      </View>

      <Text style={label}>NAME</Text>
      <TextInput value={draft.name} onChangeText={(name) => set({ name })} placeholder="For example “Quiz 3” or “Midterm”"
        placeholderTextColor={c.muted} returnKeyType="done" style={glassInput(c)} />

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
        {draft.date !== null && <ExamTimeRow value={draft.time ?? null} onChange={(time) => set({ time })} />}
        <Text style={note}>With a date, the exam shows on its units and on Home as it gets close. With a time, Home asks about missed words right after it.</Text>
      </View>

      {scorable && (
        <>
          <Text style={label}>YOUR SCORE</Text>
          <View style={card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TextInput value={score} onChangeText={(t) => setScore(t.replace(/[^0-9]/g, '').slice(0, 3))} placeholder="Optional"
                placeholderTextColor={c.muted} keyboardType="number-pad" returnKeyType="done" accessibilityLabel="Your score in percent"
                style={[glassInput(c), { flex: 1 }]} />
              <Text style={{ fontSize: 17, color: c.textSecondary }}>%</Text>
            </View>
            <Text style={note}>Your real score picks the trophy. Without one, the trophy uses the expected score on exam day.</Text>
          </View>
        </>
      )}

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

      <GlowButton label={existing ? 'Save' : 'Add exam'} onPress={save} disabled={!draft.name.trim()} />
      {existing && canMarkMisses(existing) && (
        <Pressable onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: existing.id } })}
          style={capsule(c)}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>
            Mark missed words{markedMisses(existing.id).size ? ` (${markedMisses(existing.id).size})` : ''}
          </Text>
        </Pressable>
      )}
      {existing && (
        <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.amberText }}>Delete exam</Text>
        </Pressable>
      )}
    </ScrollView>
    </AuroraBackground>
  );
}
