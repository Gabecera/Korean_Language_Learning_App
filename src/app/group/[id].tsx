import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheetIOS, Alert, Pressable, SectionList, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Button as UIButton, DatePicker, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';
import { nav } from '../../lib/nav';
import { canMarkMisses, markedMisses } from '../../lib/quiz-misses';
import { EVENT_KINDS, eventLabel, listEvents, type CourseEvent } from '../../lib/events';
import { getCourseSettings } from '../../lib/course-settings';
import { typography, useTheme, type Theme } from '../../constants/colors';
import { AuroraBackground } from '../../components/glass/aurora-background';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import type { Track, Word } from '../../data/words';
import { TRACKS } from '../../components/track-picker';
import { keepCost } from '../../lib/stats';
import { variantsFor } from '../../lib/server-audio';
import { getGroups, originalWord } from '../../lib/groups';
import {
  addSet, addUnit, deleteGroupSoon, deleteSet, deleteUnit, undoDeleteGroup, examsOnlyFor, isUserGroup, listBooks, listGroupSets, listUnits, moveSet,
  moveUnit, moveWordsToUnit, renameSet, renameUnit, setTrack, setUnitBook, type HomeworkSet, type Unit,
} from '../../lib/user-words';
import { finishedHomework, openSession, startSession } from '../../lib/homework';
import {
  EXAM_KINDS, coversUnit, dayStart, examWhen, examWords, listExams, relativeDay, scopeLabel, setUnitQuiz, examExtra, unitQuiz, type Exam,
} from '../../lib/exams';
import { allTricky } from '../../lib/tricky';
import { masteredWords } from '../../lib/mastery';
import { dismissUndo, offerUndo } from '../../lib/undo';
import { UndoToast } from '../../components/undo-toast';
import { OfflineLine, useOfflineSnapshot, wordsOffline } from '../../components/offline-status';
import { writingCount } from '../../lib/writing';
import { examPrep, forecastLine, prepExams } from '../../lib/prep';

// A section of the word list: one unit, or "No unit" (unit = null).
// Its rows: each homework set's header followed by that set's words.
type Row = { kind: 'set'; set: HomeworkSet; words: Word[] } | { kind: 'word'; word: Word };
type Section = { key: string; unit: Unit | null; words: Word[]; data: Row[] };

// Glass look (Part 4b, docs/plans/glass-part4-tabs-groups.md). Rows in the long list use the glass
// fill without blur (cheap to scroll); small actions are glass pills, `main` = the green one.
const rowStyle = (c: Theme) => ({
  borderRadius: 20, borderCurve: 'continuous' as const, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill,
});
const pillStyle = (c: Theme, main: boolean) => ({ pressed }: { pressed: boolean }) => ({
  flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, paddingHorizontal: 14, minHeight: 36, borderRadius: 18,
  borderWidth: 1, borderColor: main ? c.goodEdge : c.glassEdge, backgroundColor: main ? c.goodBg : c.glassChip, opacity: pressed ? 0.6 : 1,
});


export default function GroupScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [groups, setGroups] = useState(() => getGroups());
  const [units, setUnits] = useState(() => listUnits(id));
  const [sets, setSets] = useState(() => listGroupSets(id));
  const [finished, setFinished] = useState(() => finishedHomework()); // words that have been through homework
  const [writingN, setWritingN] = useState(() => writingCount(id));
  const [exams, setExams] = useState(() => listExams(id));
  const [events, setEvents] = useState(() => listEvents(id));
  const [tricky, setTricky] = useState(() => allTricky()); // tricky word history (status per word)
  const [mastered, setMastered] = useState(() => masteredWords()); // passed a real-speech check
  const [today, setToday] = useState(() => dayStart(Date.now())); // updated each time the screen shows
  const offline = useOfflineSnapshot(); // Ready offline lines (group and each unit)
  const refresh = useCallback(() => {
    setGroups(getGroups()); setUnits(listUnits(id)); setSets(listGroupSets(id)); setFinished(finishedHomework()); setExams(listExams(id)); setEvents(listEvents(id)); setTricky(allTricky()); setMastered(masteredWords()); setToday(dayStart(Date.now())); setWritingN(writingCount(id));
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
  // The last move, so it can be undone: each word's unit and set before, and a unit or set made for it (if any)
  type Before = { unitId: string | null; setId: string | null };
  const [draftDate, setDraftDate] = useState(new Date());
  const [showPast, setShowPast] = useState(false);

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

  // Units are only for groups made in the app; built-in groups stay one plain list
  const userGroup = isUserGroup(group.id);
  const showUnits = userGroup && units.length > 0;
  const asRows = (words: Word[]): Row[] => words.map((w) => ({ kind: 'word', word: w }));
  // A unit's rows: each set (oldest first) with its words; words whose set is gone come last
  const unitRows = (u: Unit, words: Word[]): Row[] => {
    const own = sets.filter((x) => x.unitId === u.id);
    const known = new Set(own.map((x) => x.id));
    return [
      ...own.flatMap((x) => {
        const inSet = words.filter((w) => w.setId === x.id);
        return [{ kind: 'set', set: x, words: inSet } as Row, ...asRows(inSet)];
      }),
      ...asRows(words.filter((w) => !w.setId || !known.has(w.setId))),
    ];
  };
  const sections: Section[] = showUnits
    ? [
        ...units.map((u) => {
          const words = group.words.filter((w) => w.unitId === u.id);
          return { key: u.id, unit: u, words, data: unitRows(u, words) };
        }),
        (() => {
          const words = group.words.filter((w) => !w.unitId || !units.some((u) => u.id === w.unitId));
          return { key: 'none', unit: null, words, data: asRows(words) };
        })(),
      ].filter((s) => s.unit || s.words.length > 0) // "No unit" only when it has words
    : [{ key: 'all', unit: null, words: group.words, data: asRows(group.words) }];

  // Recorded voices only match if the word and sentence haven't been edited
  const voiceLabel = (w: Word) => {
    const o = originalWord(w.id);
    const voices = variantsFor(w.id).length;
    if (voices === 0) return 'Phone voice';
    if (o && (o.word !== w.word || o.sentenceKo !== w.sentenceKo)) return 'Edited · some parts use phone voice';
    return `${voices} voices`;
  };

  // ---------- Units ----------

  // Homework for a set ('none' = words with no unit): resume unfinished homework, or start fresh
  function homework(unitKey: string, name: string, words: Word[]) {
    const go = (session: string) =>
      nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: unitKey, session } });
    const fresh = () => go(startSession(group!.id, unitKey, words.filter((w) => w.track !== 'known').map((w) => w.id)));
    const open = openSession(group!.id, unitKey);
    if (!open || open.state.queue.length === 0) return fresh();
    Alert.alert(`${name} homework`, `You’ve finished ${open.state.done.length} of ${open.state.words.length} words. Pick up where you left off?`, [
      { text: 'Resume', onPress: () => go(open.id) },
      { text: 'Start over', style: 'destructive', onPress: fresh },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function confirmDeleteGroup() {
    Alert.alert('Delete group?', `Delete ${group!.name}, its ${group!.words.length} words and their progress? You can undo for a few seconds.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        // Hidden now, really deleted after the Undo time (lib/user-words.ts deleteGroupSoon)
        const id = group!.id;
        deleteGroupSoon(id);
        offerUndo(`Deleted ${group!.name}`, () => undoDeleteGroup(id));
        nav.back();
      } },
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

  function setMenu(x: HomeworkSet) {
    const own = sets.filter((y) => y.unitId === x.unitId);
    const i = own.findIndex((y) => y.id === x.id);
    const options = ['Rename', 'Move up', 'Move down', 'Delete set', 'Mark all as…', 'Write with this set', 'Cancel'];
    const disabled = [i === 0 ? 1 : -1, i === own.length - 1 ? 2 : -1, own.length === 1 ? 3 : -1].filter((n) => n >= 0);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: x.name, options, destructiveButtonIndex: 3, cancelButtonIndex: 6, disabledButtonIndices: disabled,
        message: own.length === 1 ? 'A unit always has at least one set. Delete the unit instead.' : undefined,
      },
      (n) => {
        if (n === 0) {
          Alert.prompt('Rename set', 'For example “Day 3” or “p. 42–45”.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Save', onPress: (name?: string) => { renameSet(x.id, name ?? ''); refresh(); } },
          ], 'plain-text', x.name);
        } else if (n === 1 || n === 2) {
          moveSet(x.id, n === 1 ? 'up' : 'down');
          refresh();
        } else if (n === 3) {
          const into = own[i - 1] ?? own[i + 1];
          Alert.alert(`Delete ${x.name}?`, `Its words move to ${into.name}. No words are deleted.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete set', style: 'destructive', onPress: () => {
              const restore = deleteSet(x.id);
              if (restore) offerUndo(`Deleted ${x.name}`, restore);
              refresh();
            } },
          ]);
        } else if (n === 4) {
          trackMenu(group!.words.filter((w) => w.setId === x.id).map((w) => w.id), `Mark all of ${x.name} as…`);
        } else if (n === 5) {
          nav.push({ pathname: '/write', params: { group: group!.id, set: x.id } });
        }
      },
    );
  }

  // Keep / Quiz only / Already know for several words, with Undo
  function trackMenu(wordIds: string[], title: string, done?: () => void) {
    if (!wordIds.length) return;
    const options = [...TRACKS.map((t) => t.label), 'Cancel'];
    const notKept = wordIds.filter((wid) => { const t = group!.words.find((w) => w.id === wid)?.track; return t && t !== 'keep'; }).length;
    const cost = keepCost(notKept);
    const message = [...TRACKS.map((t) => `${t.label}: ${t.help}`), ...(cost ? [`\nKeep: ${cost}`] : [])].join('\n');
    ActionSheetIOS.showActionSheetWithOptions(
      { title, message, options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i >= TRACKS.length) return;
        const before = new Map<Track, string[]>();
        for (const wid of wordIds) {
          const t = group!.words.find((w) => w.id === wid)?.track ?? 'keep';
          before.set(t, [...(before.get(t) ?? []), wid]);
        }
        setTrack(wordIds, TRACKS[i].value);
        offerUndo(`${wordIds.length} word${wordIds.length === 1 ? '' : 's'} → ${TRACKS[i].label}`, () => {
          for (const [t, ids] of before) setTrack(ids, t);
        });
        done?.();
        refresh();
      },
    );
  }

  // Picks a unit (or "No unit", or a new unit), then a set of that unit, and moves the words there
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
            move(wordIds, unit.id, null, unit.name, unit.id);
            done?.();
          } },
        ], 'plain-text', `Unit ${units.length + 1}`);
        return;
      }
      if (i >= options.length - 1) return;
      if (i === units.length) {
        move(wordIds, null, null, 'No unit');
        done?.();
        return;
      }
      pickSet(wordIds, units[i], done);
    });
  }

  // Second step of a move: which set of the unit (or a new one)
  function pickSet(wordIds: string[], u: Unit, done?: () => void) {
    const own = sets.filter((x) => x.unitId === u.id);
    if (own.length === 0) {
      move(wordIds, u.id, null, u.name); // a unit with no sets yet: its first set is made
      done?.();
      return;
    }
    const options = [...own.map((x) => x.name), 'New set', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions({ title: `${u.name}: which set?`, options, cancelButtonIndex: options.length - 1 }, (i) => {
      if (i === own.length) {
        const created = addSet(u.id);
        move(wordIds, u.id, created.id, `${created.name} · ${u.name}`, null, created.id);
      } else if (i < own.length) {
        move(wordIds, u.id, own[i].id, `${own[i].name} · ${u.name}`);
      } else return;
      done?.();
    });
  }

  // Moves the words and offers Undo for a few seconds
  function move(
    wordIds: string[], unitId: string | null, setId: string | null, label: string,
    createdUnit: string | null = null, createdSet: string | null = null,
  ) {
    const before = new Map(wordIds.map((wid) => {
      const w = group!.words.find((x) => x.id === wid);
      return [wid, { unitId: w?.unitId ?? null, setId: w?.setId ?? null }] as const;
    }));
    moveWordsToUnit(wordIds, unitId, setId ?? undefined);
    offerUndo(`Moved ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} to ${label}`, () => undoMove(before, createdUnit, createdSet));
    refresh();
  }

  // Puts every word back where it was (and removes a unit or set that was made just for this move)
  function undoMove(before: Map<string, Before>, createdUnit: string | null, createdSet: string | null) {
    const byPlace = new Map<string, { to: Before; ids: string[] }>();
    for (const [wid, to] of before) {
      const k = `${to.unitId}|${to.setId}`;
      byPlace.set(k, { to, ids: [...(byPlace.get(k)?.ids ?? []), wid] });
    }
    for (const { to, ids } of byPlace.values()) moveWordsToUnit(ids, to.unitId, to.setId ?? undefined);
    if (createdUnit) deleteUnit(createdUnit); // it's empty again
    else if (createdSet) deleteSet(createdSet);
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
    const options = [...EXAM_KINDS.map((k) => k.label), ...EVENT_KINDS.map((k) => k.label), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Add exam or event', message: 'Projects and presentations make the nights before them lighter.', options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i < EXAM_KINDS.length) nav.push({ pathname: '/exam', params: { group: group!.id, kind: EXAM_KINDS[i].value } });
        else if (i < EXAM_KINDS.length + EVENT_KINDS.length) {
          nav.push({ pathname: '/event', params: { group: group!.id, kind: EVENT_KINDS[i - EXAM_KINDS.length].value } });
        }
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
    const pill = (main: boolean) => pillStyle(c, main);
    // Shaky words: straight into a review of just those
    const studyShaky = () => {
      const session = startSession(group!.id, e.id, shaky, 'exam-shaky');
      nav.push({ pathname: '/review', params: { mode: 'exam', group: group!.id, exam: e.id, session } });
    };
    return (
      <Pressable key={e.id} onPress={() => nav.push({ pathname: '/exam', params: { group: group!.id, id: e.id } })}
        accessibilityLabel={`${e.name}, ${when}. Tap to edit.`}
        style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, opacity: pressed ? 0.7 : 1 })}>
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
                <SymbolView name={resume ? 'arrow.clockwise' : 'play.fill'} size={11} tintColor={c.goodText} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.goodText }}>
                  {resume ? `Resume ${open!.state.done.length}/${open!.state.words.length}` : 'Review'}
                </Text>
              </Pressable>
              {canMarkMisses(e) && (
                <Pressable onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: e.id } })}
                  accessibilityLabel={`Mark the words you missed on ${e.name}`} style={pill(false)}>
                  <SymbolView name="xmark.circle" size={12} tintColor={c.ink} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>
                    {(() => { const m = markedMisses(e.id).size; return m ? `Missed ${m}` : 'Mark missed'; })()}
                  </Text>
                </Pressable>
              )}
              {shaky.length > 0 && (
                <Pressable onPress={studyShaky} accessibilityLabel={`Review ${shaky.length} ${extra.label.toLowerCase()} words for ${e.name}`} style={pill(false)}>
                  <SymbolView name="exclamationmark.triangle" size={12} tintColor={c.amberText} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>{extra.label} {shaky.length}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.muted} style={{ marginTop: 4 }} />
      </Pressable>
    );
  };

  // Projects and presentations (review waves Part 5): name, day, "busy nights" note
  const eventRow = (ev: CourseEvent) => {
    const d = Math.round((ev.date - today) / 86_400_000);
    return (
      <Pressable key={ev.id} onPress={() => nav.push({ pathname: '/event', params: { group: group!.id, id: ev.id } })}
        accessibilityLabel={`${ev.name}, ${relativeDay(ev.date)}. Tap to edit.`}
        style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, opacity: pressed ? 0.7 : 1 })}>
        <SymbolView name={ev.kind === 'project' ? 'folder' : 'person.wave.2'} size={20} tintColor={c.ink} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }} numberOfLines={1}>{ev.name}</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>
            {eventLabel(ev.kind)} · {d === 0 ? 'today' : d === 1 ? 'tomorrow' : new Date(ev.date).toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}
            {d >= 1 && d <= busyNights ? ' · vocab light tonight' : ''}
          </Text>
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
      </Pressable>
    );
  };
  const busyNights = userGroup ? getCourseSettings(group!.id).busyNights : 0;
  const upcomingEvents = events.filter((ev) => ev.date >= today);
  const pastEvents = events.filter((ev) => ev.date < today).reverse();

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
      <View style={{ marginTop: 18, marginBottom: 8, padding: 16, gap: 12, borderRadius: 24, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {u?.book ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, borderWidth: 1, borderColor: c.glassEdge, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <SymbolView name="book.closed" size={11} tintColor={c.textSecondary} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: c.textSecondary }}>{u.book}</Text>
                </View>
              ) : null}
              <Text style={{ flexShrink: 1, fontSize: 19, fontWeight: '700', color: c.ink }} numberOfLines={1}>{u ? u.name : 'No unit'}</Text>
            </View>
            <Text style={{ fontSize: 13, color: c.textSecondary }}>
              {section.words.length} word{section.words.length === 1 ? '' : 's'}
              {u && (() => {
                const own = sets.filter((x) => x.unitId === u.id);
                if (own.length < 2) return '';
                const done = own.filter((x) => setDone(x)).length;
                return ` · ${done} of ${own.length} sets done`;
              })()}
              {exam ? ` · ${examWhen(exam)}` : ''}
            </Text>
            {!selecting && <OfflineLine status={wordsOffline(section.words.map((w) => w.id), offline)} c={c} />}
          </View>
          {u && !selecting && (
            <Pressable onPress={() => unitMenu(u, index)} hitSlop={6} accessibilityLabel={`${u.name} options`}
              style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name="ellipsis" size={16} weight="semibold" tintColor={c.ink} />
            </Pressable>
          )}
          {selecting && section.words.length > 0 && (
            <Pressable onPress={() => toggleAll(section.words)} hitSlop={8} style={pillStyle(c, false)}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>
                {allTicked(section.words) ? 'Deselect' : `Select all ${section.words.length}`}
              </Text>
            </Pressable>
          )}
        </View>
        {/* Study (normal review of the whole unit, daily limits) and Tricky words. Homework is on each set;
            "No unit" words have no sets, so their Homework button is here. */}
        {section.words.length > 0 && !selecting && (() => {
          const key = u ? u.id : 'none';
          const name = u ? u.name : 'No unit';
          return (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {!u && homeworkButton('none', 'No unit', section.words, true)}
              {/* Whole-unit homework started before sets existed: can still be finished */}
              {u && (openSession(group.id, u.id)?.state.queue.length ?? 0) > 0 && homeworkButton(u.id, name, section.words, true)}
              <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: group.id, unit: key } })}
                accessibilityLabel={`Study ${name}`} style={pillStyle(c, true)}>
                <SymbolView name="play.fill" size={11} tintColor={c.goodText} />
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.goodText }}>Study</Text>
              </Pressable>
              {userGroup && (
                <Pressable onPress={() => nav.push({ pathname: '/write', params: { group: group.id, unit: key } })}
                  accessibilityLabel={`Write with ${name}`} style={pillStyle(c, false)}>
                  <SymbolView name="pencil" size={12} tintColor={c.ink} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Write</Text>
                </Pressable>
              )}
              {/* Tricky words of this unit (only once it has some history) */}
              {(() => {
                const ever = section.words.filter((w) => tricky.has(w.id));
                if (!ever.length) return null;
                const now = ever.filter((w) => tricky.get(w.id)!.status === 'tricky').length;
                return (
                  <Pressable onPress={() => nav.push({ pathname: '/tricky', params: { group: group.id, unit: key } })}
                    accessibilityLabel={`Tricky words in ${name}: ${now} now, ${ever.length} ever`} style={pillStyle(c, false)}>
                    <SymbolView name="exclamationmark.triangle" size={12} tintColor={c.amberText} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Tricky {now}</Text>
                  </Pressable>
                );
              })()}
            </View>
          );
        })()}
        {u && dating === u.id && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill }}>
            <Text style={{ fontSize: 14, color: c.ink }}>Quiz date</Text>
            <Host matchContents>
              <DatePicker selection={draftDate} displayedComponents={['date']} onDateChange={setDraftDate} />
            </Host>
            <View style={{ flex: 1 }} />
            {quiz && (
              <Pressable onPress={() => { setUnitQuiz(u, null); setDating(null); refresh(); }} hitSlop={8}>
                <Text style={{ fontSize: 14, color: c.amberText }}>Remove</Text>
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

  // Every word of the set has been through homework (Already-know words don't need it)
  const setDone = (x: HomeworkSet) => {
    const all = group.words.filter((w) => w.setId === x.id);
    const words = all.filter((w) => w.track !== 'known');
    return all.length > 0 && words.every((w) => finished.has(w.id));
  };

  // Homework (or Resume n/m) for a set, or 'none'
  const homeworkButton = (key: string, name: string, words: Word[], filled: boolean) => {
    const open = openSession(group.id, key);
    const resume = !!open && open.state.queue.length > 0;
    return (
      <Pressable onPress={() => homework(key, name, words)}
        accessibilityLabel={`${resume ? 'Resume' : 'Start'} homework for ${name}`}
        style={pillStyle(c, filled)}>
        <SymbolView name={resume ? 'arrow.clockwise' : 'checklist'} size={12} tintColor={filled ? c.goodText : c.ink} />
        <Text style={{ fontSize: 14, fontWeight: '600', color: filled ? c.goodText : c.ink }}>
          {resume ? `Resume ${open!.state.done.length}/${open!.state.words.length}` : 'Homework'}
        </Text>
      </Pressable>
    );
  };

  // A set's header inside its unit: name, day, words, Homework, ⋯
  const setRow = (x: HomeworkSet, words: Word[]) => {
    const unitName = units.find((u) => u.id === x.unitId)?.name ?? '';
    const done = setDone(x);
    const day = new Date(x.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8, paddingBottom: 2, paddingHorizontal: 4 }}>
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: c.ink }} numberOfLines={1}>{x.name}</Text>
            {done && <SymbolView name="checkmark.circle.fill" size={14} tintColor={c.good} />}
          </View>
          <Text style={{ fontSize: 12, color: c.textSecondary }}>
            {day} · {words.length} word{words.length === 1 ? '' : 's'}{done ? ' · homework done' : ''}
          </Text>
        </View>
        {!selecting && words.some((w) => w.track !== 'known') && homeworkButton(x.id, `${x.name} · ${unitName}`, words, !done)}
        {!selecting && (
          <Pressable onPress={() => setMenu(x)} hitSlop={10} accessibilityLabel={`${x.name} options`}
            style={{ width: 32, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="ellipsis" size={18} tintColor={c.textSecondary} />
          </Pressable>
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
        style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, opacity: pressed ? 0.7 : 1,
          ...(on ? { borderColor: c.goodEdge, backgroundColor: c.goodBg } : null) })}>
        {selecting && (
          <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{w.word}</Text>
            {w.track && w.track !== 'keep' && (
              <View style={{ borderRadius: 6, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, paddingHorizontal: 6, paddingVertical: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: c.textSecondary }}>{TRACKS.find((t) => t.value === w.track)?.short}</Text>
              </View>
            )}
            {mastered.has(w.id) && <Text style={{ fontSize: 11, fontWeight: '700', color: c.goodText }}>MASTERED ✓</Text>}
          </View>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
          <Text style={{ fontSize: 11, color: c.textSecondary }}>{voiceLabel(w)}</Text>
        </View>
        {!selecting && <SymbolView name="pencil" size={15} tintColor={c.muted} />}
      </Pressable>
    );
  };

  return (
    <AuroraBackground>
      {/* Top bar: stays at the top while you scroll. Glass back circle on the left, glass "Add words" pill
          on the right; a line and the group's name appear once you've scrolled past the big title. */}
      <View style={{
        paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 20,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        borderBottomWidth: 1, borderBottomColor: scrolled ? c.glassEdge : 'transparent',
      }}>
        <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
          style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="chevron.left" size={16} weight="semibold" tintColor={c.ink} />
        </Glass>
        <Text numberOfLines={1} pointerEvents="none"
          style={{ position: 'absolute', left: 120, right: 120, bottom: 20, textAlign: 'center', fontSize: 16, fontWeight: '600', color: c.ink, opacity: pastTitle ? 1 : 0 }}>
          {group.name}
        </Text>
        <Glass radius={20} onPress={() => nav.push({ pathname: '/add-words', params: { group: group.id } })} hitSlop={8}
          accessibilityRole="button" accessibilityLabel="Add words to this group"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40 }}>
          <SymbolView name="plus" size={14} weight="semibold" tintColor={c.ink} />
          <Text style={{ color: c.ink, fontSize: 15, fontWeight: '600' }}>Add words</Text>
        </Glass>
      </View>

      <SectionList
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: (selecting ? 110 : 48) + insets.bottom }}
        sections={sections}
        keyExtractor={(r) => (r.kind === 'set' ? r.set.id : r.word.id)}
        stickySectionHeadersEnabled={false}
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
                <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, color: c.ink }}>{group.name}</Text>
                {userGroup && (
                  // A small iOS pull-down menu (not the full-width action sheet)
                  <Host matchContents>
                    <Menu label={<UIImage systemName="ellipsis.circle" size={24} color={c.ink} />}>
                      <UIButton label="Course settings" systemImage="slider.horizontal.3"
                        onPress={() => nav.push({ pathname: '/course-settings', params: { group: group.id } })} />
                      <UIButton label="Delete group" systemImage="trash" role="destructive" onPress={confirmDeleteGroup} />
                    </Menu>
                  </Host>
                )}
              </View>
              <Text style={{ fontSize: 14, color: c.textSecondary }}>
                {group.words.length} words · {userGroup ? 'tap to edit, hold to move to another unit or set' : 'tap a word to edit or delete it'}
              </Text>
              {!selecting && (
                <View style={{ marginTop: 4 }}>
                  <OfflineLine status={wordsOffline(group.words.map((w) => w.id), offline)} c={c} />
                </View>
              )}
            </View>
            {/* The main action: big and filled */}
            <GlowButton label="Study this group" icon="play.fill" size="lg" disabled={group.words.length === 0}
              onPress={() => nav.push({ pathname: '/review', params: { group: group.id } })} />
            {/* The whole course's tricky words (book chips are on that screen) */}
            {!selecting && (() => {
              const ever = group.words.filter((w) => tricky.has(w.id));
              if (!ever.length) return null;
              const now = ever.filter((w) => tricky.get(w.id)!.status === 'tricky').length;
              return (
                <Pressable onPress={() => nav.push({ pathname: '/tricky', params: { group: group.id } })} accessibilityRole="button"
                  style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, opacity: pressed ? 0.7 : 1 })}>
                  <SymbolView name="exclamationmark.triangle" size={16} tintColor={c.amberText} />
                  <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>Tricky words</Text>
                  <Text style={{ fontSize: 14, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{now} now · {ever.length} ever</Text>
                  <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
                </Pressable>
              );
            })()}
            {/* Writing practice pieces */}
            {userGroup && !selecting && writingN > 0 && (
              <Pressable onPress={() => nav.push({ pathname: '/writing', params: { group: group.id } })} accessibilityRole="button"
                style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, opacity: pressed ? 0.7 : 1 })}>
                <SymbolView name="pencil" size={16} tintColor={c.ink} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>Writing</Text>
                <Text style={{ fontSize: 14, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{writingN}</Text>
                <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
              </Pressable>
            )}
            {/* Exams: quizzes, midterm, final */}
            {userGroup && !selecting && (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <Text style={{ ...typography.label, color: c.muted }}>Exams</Text>
                  <Pressable onPress={addExamMenu} hitSlop={4} accessibilityLabel="Add exam or event" style={pillStyle(c, false)}>
                    <SymbolView name="plus" size={12} weight="semibold" tintColor={c.ink} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Add exam or event</Text>
                  </Pressable>
                </View>
                {upcoming.map(examRow)}
                {upcomingEvents.map(eventRow)}
                {upcoming.length === 0 && upcomingEvents.length === 0 && (
                  <Text style={{ fontSize: 13, color: c.textSecondary }}>
                    No exams coming up. Add a quiz, midterm or final to review its units before the day.
                  </Text>
                )}
                {past.length + pastEvents.length > 0 && (
                  <Pressable onPress={() => setShowPast((v) => !v)} hitSlop={6}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
                    <SymbolView name={showPast ? 'chevron.down' : 'chevron.right'} size={11} tintColor={c.textSecondary} />
                    <Text style={{ fontSize: 14, color: c.textSecondary }}>Past exams ({past.length + pastEvents.length})</Text>
                  </Pressable>
                )}
                {showPast && past.map(examRow)}
                {showPast && pastEvents.map(eventRow)}
              </View>
            )}
            {userGroup && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Pressable onPress={newUnit} hitSlop={4} accessibilityLabel="New unit" style={pillStyle(c, false)}>
                  <SymbolView name="plus" size={12} weight="semibold" tintColor={c.ink} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>New unit</Text>
                </Pressable>
                {group.words.length > 0 && !selecting && (
                  <Pressable onPress={() => { setSelecting(true); dismissUndo(); }} hitSlop={4} accessibilityLabel="Select several words to move" style={pillStyle(c, false)}>
                    <SymbolView name="checkmark.circle" size={13} tintColor={c.ink} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Multi-select</Text>
                  </Pressable>
                )}
                {selecting && (
                  <Pressable onPress={() => toggleAll(group.words)} hitSlop={4} style={pillStyle(c, false)}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>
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
          showUnits && section.unit && section.words.length === 0
            ? <Text style={{ fontSize: 13, color: c.textSecondary, paddingBottom: 4 }}>No words yet. Add some, or hold a word to move it here.</Text>
            : null}
        renderItem={({ item }) => (item.kind === 'set' ? setRow(item.set, item.words) : wordRow(item.word))}
        ListEmptyComponent={<Text style={{ color: c.textSecondary, fontSize: 15 }}>No words yet. Tap Add words.</Text>}
        ListFooterComponent={
          userGroup && !selecting ? (
            <Pressable style={{ alignItems: 'center', paddingVertical: 20 }} onPress={confirmDeleteGroup}>
              <Text style={{ color: c.amberText, fontWeight: '600' }}>Delete this group</Text>
            </Pressable>
          ) : undefined
        }
      />

      {/* Just moved or deleted something: Undo for a few seconds (lib/undo.ts) */}
      <UndoToast onUndo={refresh} hidden={selecting} />

      {/* Select mode: move the ticked words */}
      {selecting && (
        <Glass radius={30} style={{
          position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 8, padding: 10,
          flexDirection: 'row', alignItems: 'center', gap: 8,
        }}>
          <Pressable onPress={stopSelecting} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Cancel</Text>
          </Pressable>
          <Pressable disabled={selected.size === 0} accessibilityRole="button"
            onPress={() => trackMenu([...selected], `${selected.size} word${selected.size === 1 ? '' : 's'}: which track?`, stopSelecting)}
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: selected.size === 0 ? 0.4 : pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Track…</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <GlowButton label={selected.size === 0 ? 'Tick words' : `Move ${selected.size} to…`} disabled={selected.size === 0}
              onPress={() => moveTo([...selected], `Move ${selected.size} word${selected.size === 1 ? '' : 's'} to…`, stopSelecting)} />
          </View>
        </Glass>
      )}
    </AuroraBackground>
  );
}
