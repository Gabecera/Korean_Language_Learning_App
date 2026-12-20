import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { typography, useTheme, type Theme } from '../../constants/colors';
import { AuroraBackground } from '../../components/glass/aurora-background';
import { GlowButton } from '../../components/glass/glow-button';
import { capsule, chipStyle, chipText, glassCard, glassInput } from '../../components/glass/form';
import { ExamTimeRow } from '../../components/exam-time';
import { FooterScroll } from '../../components/footer-scroll';
import { WordBox, WordListButton, WordRows, useNewWordList } from '../../components/paste-list';
import { COURSE_LEVELS, getCourseSettings, setCourseSetting, type CourseLevel } from '../../lib/course-settings';
import { addExam, dayStart, deleteExam, suggestQuiz } from '../../lib/exams';
import { offerUndo } from '../../lib/undo';
import { UndoToast } from '../../components/undo-toast';
import { startSession, unitWords } from '../../lib/homework';
import { nav } from '../../lib/nav';
import { groupSummaries } from '../../lib/stats';
import { addSet, addUnit, addUserGroup, listSets, listUnits, listUserGroups, todaysSet } from '../../lib/user-words';

import { t } from '../../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The Add sheets from the + menu (glass Part 5a): New set, Add homework, Add quiz, New group.
// They share one layout: Cancel + centered title, glass chips and fields over the aurora, a short
// muted note and one GlowButton at the bottom. The course you used last is picked for you.

const TITLES: Record<string, string> = { set: t('New set', '새 세트'), homework: t('Add homework', '숙제 추가'), quiz: t('Add quiz', '퀴즈 추가'), group: t('New folder', '새 폴더') };

export default function AddSheet() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const title = TITLES[kind] ?? t('Add', '추가');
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

function Shell({ title, children, note, button, sticky = false }: { title: string; children: ReactNode; note?: string; button?: ReactNode; sticky?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32, marginBottom: 6 }}>
      <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityRole="button" style={{ width: 70 }}>
        <Text style={{ ...textStyle.body, color: c.textSecondary }}>{t('Cancel', '취소')}</Text>
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, textAlign: 'center', color: c.ink }}>{title}</Text>
      <View style={{ width: 70 }} />
    </View>
  );
  // sticky: the button stays above the keyboard (Add homework's word list)
  if (sticky) {
    return (
      <FooterScroll footer={button} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 20, gap: 18 }}>
        {header}
        {children}
      </FooterScroll>
    );
  }
  return (
    <View style={{ flex: 1, paddingBottom: Math.max(insets.bottom, 16) }}>
      {/* The header scrolls with the fields, in normal flow (nothing absolute), so the course chips
          can never slide under Cancel */}
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 20, gap: 18 }}>
        {header}
        {children}
      </ScrollView>
      {(note || button) && (
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          {note && <Text style={{ ...textStyle.note, color: c.muted, textAlign: 'center' }}>{note}</Text>}
          {button}
        </View>
      )}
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

// Your courses, most recently used first (paused ones last), with the first one picked
function useCourse() {
  const [groups] = useState(() => {
    const all = listUserGroups();
    const order = new Map(groupSummaries().sort((a, b) => Number(a.paused) - Number(b.paused)).map((s, i) => [s.id, i]));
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
    <Field title={t('Course', '과정')}>
      <Chips>
        {chips.map((g) => <Chip key={g.id} text={g.name} on={g.id === groupId} onPress={() => choose(g.id)} />)}
        {hidden > 0 && <Chip text={searching ? t('Close', '닫기') : t(`More (${hidden})`, `더 보기 (${hidden})`)} on={false} onPress={() => setSearching(!searching)} />}
      </Chips>
      {searching && (
        <View style={[glassCard(c), { padding: 10, gap: 4 }]}>
          <TextInput value={query} onChangeText={setQuery} placeholder={t('Search courses', '과정 검색')} placeholderTextColor={c.muted} autoFocus
            style={[glassInput(c), { ...textStyle.small, paddingVertical: 10 }]} returnKeyType="search" accessibilityLabel={t('Search courses', '과정 검색')} />
          {found.map((g) => (
            <Pressable key={g.id} onPress={() => choose(g.id)} accessibilityRole="button"
              style={({ pressed }) => ({ paddingVertical: 11, paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ ...textStyle.small, color: c.ink }} numberOfLines={1}>{g.name}</Text>
            </Pressable>
          ))}
          {found.length === 0 && <Text style={{ ...textStyle.small, color: c.muted, padding: 8 }}>{t('No course matches.', '맞는 과정이 없어요.')}</Text>}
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
        <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{t('Make a folder for your class first.', '먼저 수업용 폴더를 만드세요.')}</Text>
        <Pressable onPress={() => nav.replace('/add/group')} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('New folder', '새 폴더')}</Text>
        </Pressable>
      </View>
    </Shell>
  );
}

// Unit chips + "+ New unit" (asks for a name)
function UnitPicker({ groupId, unitId, onPick }: { groupId: string; unitId: string | null; onPick: (id: string) => void }) {
  const units = listUnits(groupId);
  const newUnit = () =>
    Alert.prompt(t('New unit', '새 단원'), t('What is it called?', '이름이 뭐예요?'), (name) => {
      if (name?.trim()) onPick(addUnit(groupId, name.trim()).id);
    }, 'plain-text', t(`Unit ${units.length + 1}`, `${units.length + 1}과`));
  return (
    <Field title={t('Unit', '단원')}>
      <Chips>
        {units.map((u) => <Chip key={u.id} text={u.book ? `${u.book} · ${u.name}` : u.name} on={u.id === unitId} onPress={() => onPick(u.id)} />)}
        <Chip text={t('+ New unit', '+ 새 단원')} on={false} onPress={newUnit} />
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

  const suggested = unitId ? t(`Set ${listSets(unitId).length + 1}`, `세트 ${listSets(unitId).length + 1}`) : '';
  const create = () => {
    if (!unitId) return;
    addSet(unitId, name.trim() || undefined);
    nav.replace(`/group/${groupId}`);
  };
  return (
    <Shell title={title} note={t('The name is filled in for you.', '이름은 자동으로 채워져요.')}
      button={<GlowButton label={t('Create set', '세트 만들기')} onPress={create} disabled={!unitId} />}>
      <CoursePicker groups={groups} groupId={groupId} onPick={(id) => { setGroupId(id); setUnitId(newestUnit(id)); }} />
      <UnitPicker groupId={groupId} unitId={unitId} onPick={setUnitId} />
      {unitId && (
        <Field title={t('Name', '이름')}>
          <TextInput value={name} onChangeText={setName} placeholder={suggested} placeholderTextColor={c.muted}
            style={glassInput(c)} returnKeyType="done" accessibilityLabel={t('Set name', '세트 이름')} />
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
    offerUndo(t(`Added ${name}`, `${name} 추가됨`), () => deleteExam(id)); // shown on the course page
    nav.replace(`/group/${groupId}`);
  };
  const units = listUnits(groupId);
  return (
    <Shell title={title} note={t("After the quiz, you'll mark the words you missed. With a time, Home asks right after it; without one, the next morning.", '퀴즈가 끝나면 틀린 단어를 표시해요. 시간을 정하면 끝난 직후에, 정하지 않으면 다음 날 아침에 홈에서 물어봐요.')}
      button={<GlowButton label={t('Add quiz', '퀴즈 추가')} onPress={add} />}>
      <CoursePicker groups={groups} groupId={groupId} onPick={pick} />
      <Field title={t('Name', '이름')}>
        <TextInput value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} placeholderTextColor={c.muted}
          style={glassInput(c)} returnKeyType="done" accessibilityLabel={t('Quiz name', '퀴즈 이름')} />
      </Field>
      <Field title={t('Date', '날짜')}>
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
        <Field title={t('Covers', '범위')}>
          <Chips>
            {units.map((u) => <Chip key={u.id} text={u.book ? `${u.book} · ${u.name}` : u.name} on={draft.unitIds.includes(u.id)} onPress={() => toggle(u.id)} />)}
          </Chips>
          {draft.unitIds.length === 0 && <Text style={{ ...textStyle.note, color: c.muted }}>{t('No unit picked = the whole course.', '단원을 고르지 않으면 과정 전체예요.')}</Text>}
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
    <Shell title={title} note={t('You can change course settings later.', '과정 설정은 나중에 바꿀 수 있어요.')}
      button={<GlowButton label={t('Create folder', '폴더 만들기')} onPress={create} disabled={!name.trim()} />}>
      <Field title={t('Name', '이름')}>
        <TextInput value={name} onChangeText={setName} placeholder={t('Sogang 4A', '서강 4A')} placeholderTextColor={c.muted} autoFocus
          style={glassInput(c)} returnKeyType="done" accessibilityLabel={t('Folder name', '폴더 이름')} />
      </Field>
      <Field title={t('Course level', '과정 수준')}>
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
  const course = getCourseSettings(groupId ?? '');
  const list = useNewWordList({
    resolveTarget: () => (!groupId ? null : !unitId ? { groupId, unitId: null } : { groupId, unitId, setId: todaysSet(unitId).id }),
    onAdded: (words, gid) => {
      const set = unitId ? todaysSet(unitId) : null;
      setAdded({ n: words.length, groupId: gid, key: set?.id ?? 'none', setName: set?.name ?? t('No unit', '단원 없음') });
    },
    defaultTrack: course.defaultTrack,
    courseLevel: course.courseLevel,
  });
  if (!groupId) return <NoCourse title={title} />;

  const today = unitId ? listSets(unitId).find((s) => s.day === todayStart) : undefined;
  const setLine = !unitId ? t('Words go to No unit.', '단어는 단원 없음에 들어가요.')
    : today ? t(`Adding to ${today.name} · today`, `${today.name}에 추가 · 오늘`) : t(`Adding to a new set: Set ${listSets(unitId).length + 1} · today`, `새 세트에 추가: 세트 ${listSets(unitId).length + 1} · 오늘`);

  if (added) {
    const start = () => {
      const ids = unitWords(added.groupId, added.key).map((w) => w.id);
      const session = startSession(added.groupId, added.key, ids);
      nav.replace(`/review?mode=homework&group=${added.groupId}&unit=${added.key}&session=${session}`);
    };
    return (
      <Shell title={title} button={<>
        <GlowButton label={t('Start homework now', '지금 숙제 시작')} icon="play.fill" onPress={start} />
        <Pressable onPress={() => nav.back()} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
        </Pressable>
      </>}>
        <View style={[glassCard(c), { alignItems: 'center', paddingVertical: 28, borderColor: c.goodEdge }]}>
          <Text style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>
            {t(`Added ${added.n} ${added.n === 1 ? 'word' : 'words'} to ${added.setName} ✓`, `${added.setName}에 단어 ${added.n}개 추가 ✓`)}
          </Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{t('Meanings, examples and voices fill in by themselves.', '뜻, 예문, 목소리는 자동으로 채워져요.')}</Text>
        </View>
      </Shell>
    );
  }

  return (
    <Shell title={title} sticky button={<WordListButton list={list} />}>
      <CoursePicker groups={groups} groupId={groupId} onPick={(id) => { setGroupId(id); setUnitId(newestUnit(id)); }} />
      <UnitPicker groupId={groupId} unitId={unitId} onPick={setUnitId} />
      <Text style={{ ...textStyle.note, color: c.muted }}>{setLine}</Text>
      <WordBox list={list} />
      <WordRows list={list} peek={{ groupId, unitId: unitId ?? null }} defaultTrack={course.defaultTrack} courseLevel={course.courseLevel} />
      <Text style={{ ...textStyle.note, color: c.muted, textAlign: 'center' }}>{t('Meanings, examples and voices fill in by themselves.', '뜻, 예문, 목소리는 자동으로 채워져요.')}</Text>
    </Shell>
  );
}
