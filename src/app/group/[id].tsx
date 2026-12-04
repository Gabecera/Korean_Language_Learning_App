import { useCallback, useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheetIOS, Alert, Pressable, SectionList, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import { nav } from '../../lib/nav';
import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { variantsFor } from '../../lib/server-audio';
import { getGroups, originalWord } from '../../lib/groups';
import {
  addUnit, deleteUnit, deleteUserGroup, examsOnlyFor, isUserGroup, listBooks, listUnits, moveUnit, moveWordsToUnit,
  renameUnit, setUnitBook, type Unit,
} from '../../lib/user-words';
import { openSession, startSession } from '../../lib/homework';
import {
  EXAM_KINDS, coversUnit, dayStart, examWhen, examWords, listExams, relativeDay, scopeLabel, setUnitQuiz, examExtra, unitQuiz, type Exam,
} from '../../lib/exams';
import { allTricky } from '../../lib/tricky';
import { examPrep, forecastLine, prepExams } from '../../lib/prep';

// A section of the word list: one unit, or "No unit" (unit = null)
type Section = { key: string; unit: Unit | null; data: Word[] };


export default function GroupScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [groups, setGroups] = useState(() => getGroups());
  const [units, setUnits] = useState(() => listUnits(id));
  const [exams, setExams] = useState(() => listExams(id));
  const [tricky, setTricky] = useState(() => allTricky()); // tricky word history (status per word)
  const [today, setToday] = useState(() => dayStart(Date.now())); // updated each time the screen shows
  const refresh = useCallback(() => {
    setGroups(getGroups()); setUnits(listUnits(id)); setExams(listExams(id)); setTricky(allTricky()); setToday(dayStart(Date.now()));
  }, [id]);
  useFocusEffect(refresh);
  const group = groups.find((g) => g.id === id);
  // Scroll position, for the top bar's line and small title
  const [scrolled, setScrolled] = useState(false);
  const [pastTitle, setPastTitle] = useState(false);
  // Choosing several words to move at once
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // The unit whose quiz date is being set, and the date shown in the picker
  const [dating, setDating] = useState<string | null>(null);
  // The last move, so it can be undone: each word's unit before, and a unit made for it (if any)
  const [lastMove, setLastMove] = useState<{ before: Map<string, string | null>; label: string; createdUnit: string | null } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const [draftDate, setDraftDate] = useState(new Date());
  const [showPast, setShowPast] = useState(false);

  if (!group) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: c.background }}>
        <Text style={{ color: c.ink, fontSize: 17 }}>This group no longer exists.</Text>
        <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>Back</Text></Pressable>
      </View>
    );
  }

  // Units are only for groups made in the app; built-in groups stay one plain list
  const userGroup = isUserGroup(group.id);
  const showUnits = userGroup && units.length > 0;
  const sections: Section[] = showUnits
    ? [
        ...units.map((u) => ({ key: u.id, unit: u, data: group.words.filter((w) => w.unitId === u.id) })),
        { key: 'none', unit: null, data: group.words.filter((w) => !w.unitId || !units.some((u) => u.id === w.unitId)) },
      ].filter((s) => s.unit || s.data.length > 0) // "No unit" only when it has words
    : [{ key: 'all', unit: null, data: group.words }];

  // Recorded voices only match if the word and sentence haven't been edited
  const voiceLabel = (w: Word) => {
    const o = originalWord(w.id);
    const voices = variantsFor(w.id).length;
    if (voices === 0) return 'Phone voice';
    if (o && (o.word !== w.word || o.sentenceKo !== w.sentenceKo)) return 'Edited · some parts use phone voice';
    return `${voices} voices`;
  };

  // ---------- Units ----------

  // Homework for a unit ('none' = words with no unit): resume unfinished homework, or start fresh
  function homework(unitKey: string, name: string, words: Word[]) {
    const go = (session: string) =>
      nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: unitKey, session } });
    const fresh = () => go(startSession(group!.id, unitKey, words.map((w) => w.id)));
    const open = openSession(group!.id, unitKey);
    if (!open || open.state.queue.length === 0) return fresh();
    Alert.alert(`${name} homework`, `You’ve finished ${open.state.done.length} of ${open.state.words.length} words. Pick up where you left off?`, [
      { text: 'Resume', onPress: () => go(open.id) },
      { text: 'Start over', style: 'destructive', onPress: fresh },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function groupMenu() {
    ActionSheetIOS.showActionSheetWithOptions(
      { title: group!.name, options: ['Course settings', 'Delete group', 'Cancel'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) nav.push({ pathname: '/course-settings', params: { group: group!.id } });
        else if (i === 1) confirmDeleteGroup();
      },
    );
  }

  function confirmDeleteGroup() {
    Alert.alert('Delete group?', `Delete ${group!.name}, its ${group!.words.length} words and their progress? This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteUserGroup(group!.id); nav.back(); } },
    ]);
  }

  function newUnit() {
    Alert.prompt('New unit', 'For example “Unit 3” or “3과”.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Add', onPress: (name?: string) => { if (name?.trim()) { addUnit(group!.id, name); refresh(); } } },
    ], 'plain-text', `Unit ${units.length + 1}`);
  }

  // The nearest exam from today on that covers this unit (null = "No unit")
  const nextExam = (u: Unit | null) => {
    return exams.find((e) => e.date !== null && e.date >= today && coversUnit(e, u)) ?? null;
  };

  // Puts a unit in a book: one of the group's books, a new one, or none
  function bookMenu(u: Unit) {
    const books = listBooks(group!.id);
    const options = [...books, 'New book…', 'No book', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: `${u.name}: which book?`, message: 'For example 4A and 4B. Exams can pick a whole book.', options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i < books.length) setUnitBook(u.id, books[i]);
        else if (i === books.length) {
          Alert.prompt('New book', 'For example “4A”.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Save', onPress: (name?: string) => { if (name?.trim()) { setUnitBook(u.id, name); refresh(); } } },
          ], 'plain-text');
          return;
        } else if (i === books.length + 1) setUnitBook(u.id, null);
        else return;
        refresh();
      },
    );
  }

  function unitMenu(u: Unit, index: number) {
    const options = ['Rename', u.book ? `Book: ${u.book}` : 'Set book…', 'Set quiz date', 'Move up', 'Move down', 'Delete unit', 'Cancel'];
    const disabled = [index === 0 ? 3 : -1, index === units.length - 1 ? 4 : -1].filter((i) => i >= 0);
    ActionSheetIOS.showActionSheetWithOptions(
      { title: u.name, options, destructiveButtonIndex: 5, cancelButtonIndex: 6, disabledButtonIndices: disabled },
      (i) => {
        if (i === 0) {
          Alert.prompt('Rename unit', undefined, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Save', onPress: (name?: string) => { renameUnit(u.id, name ?? ''); refresh(); } },
          ], 'plain-text', u.name);
        } else if (i === 1) {
          bookMenu(u);
        } else if (i === 2) {
          setDraftDate(new Date(unitQuiz(group!.id, u.id)?.date ?? Date.now() + 24 * 60 * 60 * 1000));
          setDating(u.id);
        } else if (i === 3 || i === 4) {
          moveUnit(u.id, i === 3 ? 'up' : 'down');
          refresh();
        } else if (i === 5) {
          const quizzes = examsOnlyFor(u.id).length;
          const also = quizzes ? ` Its quiz${quizzes > 1 ? 'zes' : ''} will be deleted too.` : '';
          Alert.alert(`Delete ${u.name}?`, `Its words move to “No unit”. No words are deleted.${also}`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete unit', style: 'destructive', onPress: () => { deleteUnit(u.id); refresh(); } },
          ]);
        }
      },
    );
  }

  // Picks a unit (or "No unit", or a new unit) and moves the words there
  function moveTo(wordIds: string[], title: string, done?: () => void) {
    const options = [...units.map((u) => u.name), 'No unit', 'New unit…', 'Cancel'];
    const newIndex = units.length + 1;
    ActionSheetIOS.showActionSheetWithOptions({ title, options, cancelButtonIndex: options.length - 1 }, (i) => {
      if (i === newIndex) {
        Alert.prompt('New unit', `The ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} will move into it.`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Create and move', onPress: (name?: string) => {
            if (!name?.trim()) return;
            const unit = addUnit(group!.id, name);
            move(wordIds, unit.id, unit.name, unit.id);
            done?.();
          } },
        ], 'plain-text', `Unit ${units.length + 1}`);
        return;
      }
      if (i >= options.length - 1) return;
      move(wordIds, i < units.length ? units[i].id : null, i < units.length ? units[i].name : 'No unit');
      done?.();
    });
  }

  // Moves the words and offers Undo for a few seconds
  function move(wordIds: string[], unitId: string | null, unitName: string, createdUnit: string | null = null) {
    const before = new Map(wordIds.map((wid) => [wid, group!.words.find((w) => w.id === wid)?.unitId ?? null]));
    moveWordsToUnit(wordIds, unitId);
    setLastMove({ before, label: `Moved ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} to ${unitName}`, createdUnit });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setLastMove(null), 8000);
    refresh();
  }

  // Puts every word back where it was (and removes a unit that was made just for this move)
  function undoMove() {
    if (!lastMove) return;
    const byUnit = new Map<string | null, string[]>();
    for (const [wid, unitId] of lastMove.before) byUnit.set(unitId, [...(byUnit.get(unitId) ?? []), wid]);
    for (const [unitId, wordIds] of byUnit) moveWordsToUnit(wordIds, unitId);
    if (lastMove.createdUnit) deleteUnit(lastMove.createdUnit); // it's empty again
    clearTimeout(undoTimer.current);
    setLastMove(null);
    refresh();
  }

  // Ticks every word in the list (or clears them all if they're already ticked)
  function toggleAll(words: Word[]) {
    const all = words.length > 0 && words.every((w) => selected.has(w.id));
    setSelected((s) => {
      const next = new Set(s);
      for (const w of words) {
        if (all) next.delete(w.id);
        else next.add(w.id);
      }
      return next;
    });
  }
  const allTicked = (words: Word[]) => words.length > 0 && words.every((w) => selected.has(w.id));

  function toggle(wordId: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(wordId)) next.delete(wordId);
      else next.add(wordId);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  // ---------- Exams ----------

  function addExamMenu() {
    const options = [...EXAM_KINDS.map((k) => k.label), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Add exam', message: 'You can change the name, date and units next.', options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i < EXAM_KINDS.length) nav.push({ pathname: '/exam', params: { group: group!.id, kind: EXAM_KINDS[i].value } });
      },
    );
  }

  const examRow = (e: Exam) => {
    const n = examWords(e).length;
    const when = e.date === null
      ? 'No date'
      : `${relativeDay(e.date)} · ${new Date(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}`;
    const open = openSession(group!.id, e.id);
    const resume = !!open && open.state.queue.length > 0;
    // Midterm / final: words tricky now in its units; other exams: their own shaky words
    const extra = examExtra(e);
    const shaky = resume ? [] : extra.ids;
    const pill = (filled: boolean) => ({ pressed }: { pressed: boolean }) => ({
      flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
      backgroundColor: filled ? c.ink : 'transparent', borderWidth: 1.5, borderColor: c.ink, opacity: pressed ? 0.7 : 1,
    });
    // Shaky words: straight into a review of just those
    const studyShaky = () => {
      const session = startSession(group!.id, e.id, shaky, 'exam-shaky');
      nav.push({ pathname: '/review', params: { mode: 'exam', group: group!.id, exam: e.id, session } });
    };
    return (
      <Pressable key={e.id} onPress={() => nav.push({ pathname: '/exam', params: { group: group!.id, id: e.id } })}
        accessibilityLabel={`${e.name}, ${when}. Tap to edit.`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
        <SymbolView name={e.kind === 'quiz' ? 'checklist' : e.kind === 'other' ? 'doc.text' : 'graduationcap'} size={20} tintColor={c.ink} />
        <View style={{ flex: 1, gap: 8 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }} numberOfLines={1}>{e.name}</Text>
            <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={2}>
              {when} · {scopeLabel(e, units)} · {n} word{n === 1 ? '' : 's'}
            </Text>
            {/* In its prep window: the exam-day forecast */}
            {inPrep.has(e.id) && (
              <Text style={{ fontSize: 13, color: c.ink }}>{forecastLine(examPrep(e))}</Text>
            )}
          </View>
          {n > 0 && (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Pressable onPress={() => nav.push({ pathname: '/exam-start', params: { exam: e.id } })}
                accessibilityLabel={`${resume ? 'Resume' : 'Start'} review for ${e.name}`} style={pill(true)}>
                <SymbolView name={resume ? 'arrow.clockwise' : 'play.fill'} size={11} tintColor={c.onInk} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.onInk }}>
                  {resume ? `Resume ${open!.state.done.length}/${open!.state.words.length}` : 'Review'}
                </Text>
              </Pressable>
              {shaky.length > 0 && (
                <Pressable onPress={studyShaky} accessibilityLabel={`Review ${shaky.length} ${extra.label.toLowerCase()} words for ${e.name}`} style={pill(false)}>
                  <SymbolView name="exclamationmark.triangle" size={12} tintColor={c.ink} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>{extra.label} {shaky.length}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} style={{ marginTop: 4 }} />
      </Pressable>
    );
  };

  const inPrep = new Set(userGroup ? prepExams().map((e) => e.id) : []);
  const upcoming = exams.filter((e) => e.date === null || e.date >= today);
  const past = exams.filter((e) => e.date !== null && e.date < today).reverse(); // most recent first

  // ---------- Pieces of the list ----------

  const unitHeader = (section: Section) => {
    if (!showUnits) return null;
    const u = section.unit;
    const index = u ? units.findIndex((x) => x.id === u.id) : -1;
    const exam = nextExam(u);
    const quiz = u ? unitQuiz(group.id, u.id) : null;
    return (
      <View style={{ backgroundColor: c.background, paddingTop: 14, paddingBottom: 6, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }} numberOfLines={1}>{u ? u.name : 'No unit'}</Text>
            <Text style={{ fontSize: 13, color: c.textSecondary }}>
              {u?.book ? `${u.book} · ` : ''}
              {section.data.length} word{section.data.length === 1 ? '' : 's'}
              {exam ? ` · ${examWhen(exam)}` : ''}
            </Text>
          </View>
          {u && !selecting && (
            <Pressable onPress={() => unitMenu(u, index)} hitSlop={10} accessibilityLabel={`${u.name} options`}>
              <SymbolView name="ellipsis.circle" size={22} tintColor={c.ink} />
            </Pressable>
          )}
          {selecting && section.data.length > 0 && (
            <Pressable onPress={() => toggleAll(section.data)} hitSlop={8}
              style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>
                {allTicked(section.data) ? 'Deselect' : `Select all ${section.data.length}`}
              </Text>
            </Pressable>
          )}
        </View>
        {/* Homework (learn the whole unit tonight) and Study (normal review, daily limits) */}
        {section.data.length > 0 && !selecting && (() => {
          const key = u ? u.id : 'none';
          const name = u ? u.name : 'No unit';
          const open = openSession(group.id, key);
          const resume = open && open.state.queue.length > 0;
          return (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => homework(key, name, section.data)}
                accessibilityLabel={`${resume ? 'Resume' : 'Start'} homework for ${name}`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: c.ink, opacity: pressed ? 0.7 : 1 })}>
                <SymbolView name={resume ? 'arrow.clockwise' : 'checklist'} size={12} tintColor={c.onInk} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.onInk }}>
                  {resume ? `Resume ${open.state.done.length}/${open.state.words.length}` : 'Homework'}
                </Text>
              </Pressable>
              <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: group.id, unit: key } })}
                accessibilityLabel={`Study ${name}`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: c.ink, opacity: pressed ? 0.6 : 1 })}>
                <SymbolView name="play.fill" size={11} tintColor={c.ink} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Study</Text>
              </Pressable>
              {/* Tricky words of this unit (only once it has some history) */}
              {(() => {
                const ever = section.data.filter((w) => tricky.has(w.id));
                if (!ever.length) return null;
                const now = ever.filter((w) => tricky.get(w.id)!.status === 'tricky').length;
                return (
                  <Pressable onPress={() => nav.push({ pathname: '/tricky', params: { group: group.id, unit: key } })}
                    accessibilityLabel={`Tricky words in ${name}: ${now} now, ${ever.length} ever`}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
                    <SymbolView name="exclamationmark.triangle" size={12} tintColor={c.ink} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Tricky {now}</Text>
                  </Pressable>
                );
              })()}
            </View>
          );
        })()}
        {u && dating === u.id && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12, backgroundColor: c.surface }}>
            <Text style={{ fontSize: 14, color: c.ink }}>Quiz date</Text>
            <Host matchContents>
              <DatePicker selection={draftDate} displayedComponents={['date']} onDateChange={setDraftDate} />
            </Host>
            <View style={{ flex: 1 }} />
            {quiz && (
              <Pressable onPress={() => { setUnitQuiz(u, null); setDating(null); refresh(); }} hitSlop={8}>
                <Text style={{ fontSize: 14, color: c.error }}>Remove</Text>
              </Pressable>
            )}
            <Pressable onPress={() => {
              setUnitQuiz(u, dayStart(draftDate.getTime())); // the quiz day, not a time
              setDating(null);
              refresh();
            }} hitSlop={8}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Done</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

  const wordRow = (w: Word) => {
    const on = selected.has(w.id);
    return (
      <Pressable
        onPress={() => (selecting ? toggle(w.id) : nav.push({ pathname: '/edit-word', params: { id: w.id } }))}
        onLongPress={userGroup && !selecting ? () => moveTo([w.id], `Move ${w.word} to…`) : undefined}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
        {selecting && (
          <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.ink : c.textSecondary} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{w.word}</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
          <Text style={{ fontSize: 11, color: c.textSecondary }}>{voiceLabel(w)}</Text>
        </View>
        {!selecting && <SymbolView name="pencil" size={16} tintColor={c.textSecondary} />}
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {/* Top bar: stays at the top while you scroll. Back on the left, "Add words" on the right;
          a line and the group's name appear once you've scrolled past the big title. */}
      <View style={{
        paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 20, backgroundColor: c.background,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        borderBottomWidth: 1, borderBottomColor: scrolled ? c.border : 'transparent',
      }}>
        <Pressable onPress={() => nav.back()} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <SymbolView name="chevron.left" size={16} tintColor={c.ink} />
          <Text style={{ color: c.ink, fontSize: 16 }}>Home</Text>
        </Pressable>
        <Text numberOfLines={1} pointerEvents="none"
          style={{ position: 'absolute', left: 120, right: 120, bottom: 10, textAlign: 'center', fontSize: 16, fontWeight: '600', color: c.ink, opacity: pastTitle ? 1 : 0 }}>
          {group.name}
        </Text>
        <Pressable onPress={() => nav.push({ pathname: '/add-words', params: { group: group.id } })} hitSlop={10}
          accessibilityLabel="Add words to this group"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
          <SymbolView name="plus" size={15} tintColor={c.ink} />
          <Text style={{ color: c.ink, fontSize: 16, fontWeight: '500' }}>Add words</Text>
        </Pressable>
      </View>

      <SectionList
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: (selecting ? 110 : 48) + insets.bottom }}
        sections={sections}
        keyExtractor={(w) => w.id}
        stickySectionHeadersEnabled
        scrollEventThrottle={16}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          setScrolled(y > 2);
          setPastTitle(y > 44); // the big title is about this tall
        }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 8 }}>
            <View style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Text style={{ flex: 1, fontSize: 28, fontWeight: '700', color: c.ink }}>{group.name}</Text>
                {userGroup && (
                  <Pressable onPress={groupMenu} hitSlop={10} accessibilityLabel="Group options: course settings, delete">
                    <SymbolView name="ellipsis.circle" size={24} tintColor={c.ink} />
                  </Pressable>
                )}
              </View>
              <Text style={{ fontSize: 14, color: c.textSecondary }}>
                {group.words.length} words · {userGroup ? 'tap to edit, hold to move to a unit' : 'tap a word to edit or delete it'}
              </Text>
            </View>
            {/* The main action: big and filled */}
            <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: group.id } })}
              disabled={group.words.length === 0}
              style={({ pressed }) => ({
                flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10,
                backgroundColor: c.ink, borderRadius: 16, borderCurve: 'continuous', paddingVertical: 18,
                opacity: group.words.length === 0 ? 0.4 : pressed ? 0.8 : 1,
              })}>
              <SymbolView name="play.fill" size={18} tintColor={c.onInk} />
              <Text style={{ color: c.onInk, fontSize: 18, fontWeight: '700' }}>Study this group</Text>
            </Pressable>
            {/* The whole course's tricky words (book chips are on that screen) */}
            {!selecting && (() => {
              const ever = group.words.filter((w) => tricky.has(w.id));
              if (!ever.length) return null;
              const now = ever.filter((w) => tricky.get(w.id)!.status === 'tricky').length;
              return (
                <Pressable onPress={() => nav.push({ pathname: '/tricky', params: { group: group.id } })} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
                  <SymbolView name="exclamationmark.triangle" size={16} tintColor={c.ink} />
                  <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>Tricky words</Text>
                  <Text style={{ fontSize: 14, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{now} now · {ever.length} ever</Text>
                  <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
                </Pressable>
              );
            })()}
            {/* Exams: quizzes, midterm, final */}
            {userGroup && !selecting && (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <Text style={{ fontSize: 18, fontWeight: '700', color: c.ink }}>Exams</Text>
                  <Pressable onPress={addExamMenu} hitSlop={8} accessibilityLabel="Add exam"
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
                    <SymbolView name="plus" size={14} tintColor={c.ink} />
                    <Text style={{ fontSize: 15, fontWeight: '500', color: c.ink }}>Add exam</Text>
                  </Pressable>
                </View>
                {upcoming.map(examRow)}
                {upcoming.length === 0 && (
                  <Text style={{ fontSize: 13, color: c.textSecondary }}>
                    No exams coming up. Add a quiz, midterm or final to review its units before the day.
                  </Text>
                )}
                {past.length > 0 && (
                  <Pressable onPress={() => setShowPast((v) => !v)} hitSlop={6}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
                    <SymbolView name={showPast ? 'chevron.down' : 'chevron.right'} size={11} tintColor={c.textSecondary} />
                    <Text style={{ fontSize: 14, color: c.textSecondary }}>Past exams ({past.length})</Text>
                  </Pressable>
                )}
                {showPast && past.map(examRow)}
              </View>
            )}
            {userGroup && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Pressable onPress={newUnit} hitSlop={8} accessibilityLabel="New unit"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name="plus" size={14} tintColor={c.ink} />
                  <Text style={{ fontSize: 15, fontWeight: '500', color: c.ink }}>New unit</Text>
                </Pressable>
                {group.words.length > 0 && !selecting && (
                  <Pressable onPress={() => { setSelecting(true); setLastMove(null); }} hitSlop={8} accessibilityLabel="Select several words to move">
                    <Text style={{ fontSize: 15, fontWeight: '500', color: c.ink }}>Multi-select</Text>
                  </Pressable>
                )}
                {selecting && (
                  <Pressable onPress={() => toggleAll(group.words)} hitSlop={8}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>
                      {allTicked(group.words) ? 'Deselect all' : `Select all ${group.words.length}`}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => unitHeader(section)}
        renderSectionFooter={({ section }) =>
          showUnits && section.unit && section.data.length === 0
            ? <Text style={{ fontSize: 13, color: c.textSecondary, paddingBottom: 4 }}>No words yet. Add some, or hold a word to move it here.</Text>
            : null}
        renderItem={({ item }) => wordRow(item)}
        ListEmptyComponent={<Text style={{ color: c.textSecondary, fontSize: 15 }}>No words yet. Tap Add words.</Text>}
        ListFooterComponent={
          userGroup && !selecting ? (
            <Pressable style={{ alignItems: 'center', paddingVertical: 20 }} onPress={confirmDeleteGroup}>
              <Text style={{ color: c.error, fontWeight: '600' }}>Delete this group</Text>
            </Pressable>
          ) : undefined
        }
      />

      {/* Just moved words: offer Undo for 8 seconds */}
      {lastMove && !selecting && (
        <View style={{
          position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 12,
          flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14,
          borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.ink,
        }}>
          <Text style={{ flex: 1, fontSize: 15, color: c.onInk }} numberOfLines={2}>{lastMove.label}</Text>
          <Pressable onPress={undoMove} hitSlop={10} accessibilityLabel="Undo the move">
            <Text style={{ fontSize: 15, fontWeight: '700', color: c.onInk }}>Undo</Text>
          </Pressable>
        </View>
      )}

      {/* Select mode: move the ticked words */}
      {selecting && (
        <View style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12,
          flexDirection: 'row', gap: 10, backgroundColor: c.background, borderTopWidth: 1, borderTopColor: c.border,
        }}>
          <Pressable onPress={stopSelecting}
            style={{ paddingHorizontal: 18, paddingVertical: 14, borderRadius: 14, borderWidth: 1.5, borderColor: c.border }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Cancel</Text>
          </Pressable>
          <Pressable disabled={selected.size === 0}
            onPress={() => moveTo([...selected], `Move ${selected.size} word${selected.size === 1 ? '' : 's'} to…`, stopSelecting)}
            style={{ flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 14, backgroundColor: c.ink, opacity: selected.size === 0 ? 0.4 : 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>
              {selected.size === 0 ? 'Tick words to move' : `Move ${selected.size} to…`}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
