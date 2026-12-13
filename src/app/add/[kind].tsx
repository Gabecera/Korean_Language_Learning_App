import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { typography, useTheme, type Theme } from '../../constants/colors';
import { AuroraBackground } from '../../components/glass/aurora-background';
import { GlowButton } from '../../components/glass/glow-button';
import { capsule, chipStyle, chipText, glassCard, glassInput } from '../../components/glass/form';
import { ExamTimeRow } from '../../components/exam-time';
import { PasteList } from '../../components/paste-list';
import { COURSE_LEVELS, getCourseSettings, setCourseSetting, type CourseLevel } from '../../lib/course-settings';
import { addExam, dayStart, deleteExam, suggestQuiz } from '../../lib/exams';
import { offerUndo } from '../../lib/undo';
import { UndoToast } from '../../components/undo-toast';
import { startSession, unitWords } from '../../lib/homework';
import { nav } from '../../lib/nav';
import { groupSummaries } from '../../lib/stats';
import { addSet, addUnit, addUserGroup, listSets, listUnits, listUserGroups, todaysSet } from '../../lib/user-words';

// The Add sheets from the + menu (glass Part 5a): New set, Add homework, Add quiz, New group.
// They share one layout: Cancel + centered title, glass chips and fields over the aurora, a short
// muted note and one GlowButton at the bottom. The course you used last is picked for you.

const TITLES: Record<string, string> = { set: 'New set', homework: 'Add homework', quiz: 'Add quiz', group: 'New group' };

export default function AddSheet() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const title = TITLES[kind] ?? 'Add';
  return (
    <AuroraBackground variant="session" style={{ flex: 1 }}>
      {kind === 'group' ? <GroupSheet title={title} />
        : kind === 'quiz' ? <QuizSheet title={title} />
        : kind === 'homework' ? <HomeworkSheet title={title} />
        : <SetSheet title={title} />}
    </AuroraBackground>
  );
}

// ---------- Shared pieces ----------

function Shell({ title, children, note, button }: { title: string; children: ReactNode; note?: string; button?: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingBottom: Math.max(insets.bottom, 16) }}>
      {/* The header scrolls with the fields, in normal flow (nothing absolute), so the course chips
          can never slide under Cancel */}
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 20, gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32, marginBottom: 6 }}>
          <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityRole="button" style={{ width: 70 }}>
            <Text style={{ fontSize: 17, color: c.textSecondary }}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink }}>{title}</Text>
          <View style={{ width: 70 }} />
        </View>
        {children}
      </ScrollView>
      {(note || button) && (
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          {note && <Text style={{ fontSize: 13, color: c.muted, textAlign: 'center' }}>{note}</Text>}
          {button}
        </View>
      )}
      {/* Paste a list's "Move it here" / "Delete the original" offer Undo here */}
      <UndoToast />
    </View>
  );
}

const label = (c: Theme) => ({ ...typography.label, color: c.muted }) as const;

function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={({ pressed }) => [chipStyle(c, on), { paddingHorizontal: 14, paddingVertical: 9, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={chipText(c, on)}>{text}</Text>
    </Pressable>
  );
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <Text style={label(c)}>{title}</Text>
      {children}
    </View>
  );
}

const Chips = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;

// Your courses, most recently used first, with the one you used last picked
function useCourse() {
  const [groups] = useState(() => {
    const all = listUserGroups();
    const order = new Map(groupSummaries().map((s, i) => [s.id, i]));
    return [...all].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  });
  const [groupId, setGroupId] = useState<string | null>(() => groups[0]?.id ?? null);
  return { groups, groupId, setGroupId };
}

// With many courses: the picked one + the most recent few as chips, the rest behind "More (n)",
// which opens a search with a short list (no wall of chips).
const SHOWN = 5;

function CoursePicker({ groups, groupId, onPick }: { groups: { id: string; name: string }[]; groupId: string | null; onPick: (id: string) => void }) {
  const c = useTheme();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const top = groups.slice(0, SHOWN);
  const picked = groups.find((g) => g.id === groupId);
  const chips = picked && !top.some((g) => g.id === picked.id) ? [picked, ...top.slice(0, SHOWN - 1)] : top;
  const hidden = groups.length - chips.length;
  const q = query.trim().toLowerCase();
  const found = groups.filter((g) => !chips.includes(g) && (!q || g.name.toLowerCase().includes(q))).slice(0, 8);
  const choose = (id: string) => { onPick(id); setSearching(false); setQuery(''); };
  return (
    <Field title="Course">
      <Chips>
        {chips.map((g) => <Chip key={g.id} text={g.name} on={g.id === groupId} onPress={() => choose(g.id)} />)}
        {hidden > 0 && <Chip text={searching ? 'Close' : `More (${hidden})`} on={false} onPress={() => setSearching(!searching)} />}
      </Chips>
      {searching && (
        <View style={[glassCard(c), { padding: 10, gap: 4 }]}>
          <TextInput value={query} onChangeText={setQuery} placeholder="Search courses" placeholderTextColor={c.muted} autoFocus
            style={[glassInput(c), { fontSize: 15, paddingVertical: 10 }]} returnKeyType="search" accessibilityLabel="Search courses" />
          {found.map((g) => (
            <Pressable key={g.id} onPress={() => choose(g.id)} accessibilityRole="button"
              style={({ pressed }) => ({ paddingVertical: 11, paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontSize: 16, color: c.ink }} numberOfLines={1}>{g.name}</Text>
            </Pressable>
          ))}
          {found.length === 0 && <Text style={{ fontSize: 14, color: c.muted, padding: 8 }}>No course matches.</Text>}
        </View>
      )}
    </Field>
  );
}

// When there's no course yet
function NoCourse({ title }: { title: string }) {
  const c = useTheme();
  return (
    <Shell title={title}>
      <View style={[glassCard(c), { alignItems: 'center', paddingVertical: 24 }]}>
        <Text style={{ fontSize: 15, color: c.textSecondary, textAlign: 'center' }}>Make a group for your class first.</Text>
        <Pressable onPress={() => nav.replace('/add/group')} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>New group</Text>
        </Pressable>
      </View>
    </Shell>
  );
}

// Unit chips + "+ New unit" (asks for a name)
function UnitPicker({ groupId, unitId, onPick }: { groupId: string; unitId: string | null; onPick: (id: string) => void }) {
  const units = listUnits(groupId);
  const newUnit = () =>
    Alert.prompt('New unit', 'What is it called?', (name) => {
      if (name?.trim()) onPick(addUnit(groupId, name.trim()).id);
    }, 'plain-text', `Unit ${units.length + 1}`);
  return (
    <Field title="Unit">
      <Chips>
        {units.map((u) => <Chip key={u.id} text={u.book ? `${u.book} · ${u.name}` : u.name} on={u.id === unitId} onPress={() => onPick(u.id)} />)}
        <Chip text="+ New unit" on={false} onPress={newUnit} />
      </Chips>
    </Field>
  );
}

const newestUnit = (groupId: string | null) => {
  if (!groupId) return null;
  const units = listUnits(groupId);
  return units[units.length - 1]?.id ?? null;
};

// ---------- New set ----------

function SetSheet({ title }: { title: string }) {
  const c = useTheme();
  const { groups, groupId, setGroupId } = useCourse();
  const [unitId, setUnitId] = useState(() => newestUnit(groupId));
  const [name, setName] = useState('');
  if (!groupId) return <NoCourse title={title} />;

  const suggested = unitId ? `Set ${listSets(unitId).length + 1}` : '';
  const create = () => {
    if (!unitId) return;
    addSet(unitId, name.trim() || undefined);
    nav.replace(`/group/${groupId}`);
  };
  return (
    <Shell title={title} note="The name is filled in for you."
      button={<GlowButton label="Create set" onPress={create} disabled={!unitId} />}>
      <CoursePicker groups={groups} groupId={groupId} onPick={(id) => { setGroupId(id); setUnitId(newestUnit(id)); }} />
      <UnitPicker groupId={groupId} unitId={unitId} onPick={setUnitId} />
      {unitId && (
        <Field title="Name">
          <TextInput value={name} onChangeText={setName} placeholder={suggested} placeholderTextColor={c.muted}
            style={glassInput(c)} returnKeyType="done" accessibilityLabel="Set name" />
        </Field>
      )}
    </Shell>
  );
}

// ---------- Add quiz ----------

function QuizSheet({ title }: { title: string }) {
  const c = useTheme();
  const { groups, groupId, setGroupId } = useCourse();
  const [draft, setDraft] = useState(() => (groupId ? suggestQuiz(groupId) : null));
  if (!groupId || !draft) return <NoCourse title={title} />;

  const pick = (id: string) => { setGroupId(id); setDraft(suggestQuiz(id)); };
  const toggle = (id: string) =>
    setDraft({ ...draft, unitIds: draft.unitIds.includes(id) ? draft.unitIds.filter((u) => u !== id) : [...draft.unitIds, id] });
  const add = () => {
    const name = draft.name.trim() || suggestQuiz(groupId).name;
    const id = addExam(groupId, { ...draft, name });
    offerUndo(`Added ${name}`, () => deleteExam(id)); // shown on the course page
    nav.replace(`/group/${groupId}`);
  };
  const units = listUnits(groupId);
  return (
    <Shell title={title} note="After the quiz, you'll mark the words you missed. With a time, Home asks right after it; without one, the next morning."
      button={<GlowButton label="Add quiz" onPress={add} />}>
      <CoursePicker groups={groups} groupId={groupId} onPick={pick} />
      <Field title="Name">
        <TextInput value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} placeholderTextColor={c.muted}
          style={glassInput(c)} returnKeyType="done" accessibilityLabel="Quiz name" />
      </Field>
      <Field title="Date">
        <View style={[glassCard(c), { paddingVertical: 10, alignItems: 'flex-start' }]}>
          <Host matchContents>
            <DatePicker selection={new Date(draft.date ?? 0)} displayedComponents={['date']}
              onDateChange={(d) => setDraft({ ...draft, date: dayStart(d.getTime()) })} />
          </Host>
        </View>
        <View style={[glassCard(c), { paddingVertical: 10 }]}>
          <ExamTimeRow value={draft.time ?? null} onChange={(time) => setDraft({ ...draft, time })} />
        </View>
      </Field>
      {units.length > 0 && (
        <Field title="Covers">
          <Chips>
            {units.map((u) => <Chip key={u.id} text={u.book ? `${u.book} · ${u.name}` : u.name} on={draft.unitIds.includes(u.id)} onPress={() => toggle(u.id)} />)}
          </Chips>
          {draft.unitIds.length === 0 && <Text style={{ fontSize: 13, color: c.muted }}>No unit picked = the whole course.</Text>}
        </Field>
      )}
    </Shell>
  );
}

// ---------- New group ----------

function GroupSheet({ title }: { title: string }) {
  const c = useTheme();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<CourseLevel>('중급');
  const create = () => {
    const g = addUserGroup(name);
    setCourseSetting(g.id, 'courseLevel', level);
    nav.replace(`/group/${g.id}`);
  };
  return (
    <Shell title={title} note="You can change course settings later."
      button={<GlowButton label="Create group" onPress={create} disabled={!name.trim()} />}>
      <Field title="Name">
        <TextInput value={name} onChangeText={setName} placeholder="Sogang 4A" placeholderTextColor={c.muted} autoFocus
          style={glassInput(c)} returnKeyType="done" accessibilityLabel="Group name" />
      </Field>
      <Field title="Course level">
        <Chips>{COURSE_LEVELS.map((l) => <Chip key={l} text={l} on={l === level} onPress={() => setLevel(l)} />)}</Chips>
      </Field>
    </Shell>
  );
}

// ---------- Add homework ----------
// Paste tonight's homework words into the unit's set for today (made when you add, if there's none).

function HomeworkSheet({ title }: { title: string }) {
  const c = useTheme();
  const { groups, groupId, setGroupId } = useCourse();
  const [unitId, setUnitId] = useState(() => newestUnit(groupId));
  const [added, setAdded] = useState<{ n: number; groupId: string; key: string; setName: string } | null>(null);
  const [todayStart] = useState(() => dayStart(Date.now()));
  if (!groupId) return <NoCourse title={title} />;

  const today = unitId ? listSets(unitId).find((s) => s.day === todayStart) : undefined;
  const setLine = !unitId ? 'Words go to No unit.'
    : today ? `Adding to ${today.name} · today` : `Adding to a new set: Set ${listSets(unitId).length + 1} · today`;

  if (added) {
    const start = () => {
      const ids = unitWords(added.groupId, added.key).map((w) => w.id);
      const session = startSession(added.groupId, added.key, ids);
      nav.replace(`/review?mode=homework&group=${added.groupId}&unit=${added.key}&session=${session}`);
    };
    return (
      <Shell title={title} button={<>
        <GlowButton label="Start homework now" icon="play.fill" onPress={start} />
        <Pressable onPress={() => nav.back()} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Done</Text>
        </Pressable>
      </>}>
        <View style={[glassCard(c), { alignItems: 'center', paddingVertical: 28, borderColor: c.goodEdge }]}>
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink, textAlign: 'center' }}>
            Added {added.n} {added.n === 1 ? 'word' : 'words'} to {added.setName} ✓
          </Text>
          <Text style={{ fontSize: 14, color: c.textSecondary, textAlign: 'center' }}>Meanings, examples and voices fill in by themselves.</Text>
        </View>
      </Shell>
    );
  }

  const course = getCourseSettings(groupId);
  const resolveTarget = () => {
    if (!unitId) return { groupId, unitId: null };
    return { groupId, unitId, setId: todaysSet(unitId).id };
  };
  const onAdded = (words: { id: string }[], gid: string) => {
    const set = unitId ? todaysSet(unitId) : null;
    setAdded({ n: words.length, groupId: gid, key: set?.id ?? 'none', setName: set?.name ?? 'No unit' });
  };
  return (
    <Shell title={title}>
      <CoursePicker groups={groups} groupId={groupId} onPick={(id) => { setGroupId(id); setUnitId(newestUnit(id)); }} />
      <UnitPicker groupId={groupId} unitId={unitId} onPick={setUnitId} />
      <Text style={{ fontSize: 13, color: c.muted }}>{setLine}</Text>
      <PasteList resolveTarget={resolveTarget} onAdded={onAdded}
        defaultTrack={course.defaultTrack} courseLevel={course.courseLevel} />
      <Text style={{ fontSize: 13, color: c.muted, textAlign: 'center' }}>Meanings, examples and voices fill in by themselves.</Text>
    </Shell>
  );
}
