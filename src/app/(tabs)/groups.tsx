import { useCallback, useState } from 'react';
import { UndoToast } from '../../components/undo-toast';
import { Pressable, SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../../constants/colors';
import { groupSummaries, type GroupSummary } from '../../lib/stats';
import { searchItems, searchWords, type FoundItem, type FoundWord } from '../../lib/word-search';
import { projection } from '../../lib/exam-projection';
import { nav } from '../../lib/nav';
import { askPauseMany, startAgain, startAgainMany } from '../../lib/pause-course';
import { dismissUndo } from '../../lib/undo';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import { GroupCard, PastCard } from '../../components/group-card';
import { groupOffline, useOfflineSnapshot } from '../../components/offline-status';
import { t } from '../../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The Library tab (glass Part 4a): every group as a solid glass card, with a glass search field.
// Two sections: Studying now (courses = units or exams first, then plain folders, each most recently studied or
// added first) and Past courses (paused: no due number, one button Study again).
// Searching also finds units, homework sets, exams (tap = opens it) and words in every folder (Korean, 해요체 form or
// English meaning; tap = Edit word).
// Select (next to the title): tick courses and folders, then Pause N / Study again N for all of them at once,
// one question about exams coming up, one Undo. Search results for units, homework, exams and words hide meanwhile.
const MAX_WORDS = 50; // more than this = type a little more
type Row = { kind: 'group'; g: GroupSummary } | { kind: 'word'; f: FoundWord } | { kind: 'item'; i: FoundItem };

export default function AllGroupsScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(() => groupSummaries());
  const [query, setQuery] = useState('');
  const [words, setWords] = useState<FoundWord[]>([]);
  const [items, setItems] = useState<FoundItem[]>([]);
  const refresh = useCallback(() => { setGroups(groupSummaries()); setItems(searchItems(query)); setWords(searchWords(query)); }, [query]);
  useFocusEffect(refresh); // also runs when the search changes
  const offline = useOfflineSnapshot();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSelected((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  const q = query.trim().toLowerCase();
  const shown = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;

  const itemSection = (kind: FoundItem['kind'], title: string) => {
    const data = items.filter((i) => i.kind === kind).map((i): Row => ({ kind: 'item', i }));
    return { key: kind as string, title, count: data.length, data };
  };
  const studying = shown.filter((g) => !g.paused);
  const past = shown.filter((g) => g.paused);
  const sections = [
    { key: 'studying', title: t('Studying now', '공부하는 중'), count: studying.length, data: [...studying.filter((g) => g.course), ...studying.filter((g) => !g.course)].map((g): Row => ({ kind: 'group', g })) },
    { key: 'past', title: t('Past courses', '지난 과정'), count: past.length, data: past.map((g): Row => ({ kind: 'group', g })) },
    itemSection('unit', t('Units', '단원')),
    itemSection('set', t('Homework', '숙제')),
    itemSection('exam', t('Exams', '시험')),
    { key: 'words', title: t('Words', '단어'), count: words.length, data: words.slice(0, MAX_WORDS).map((f): Row => ({ kind: 'word', f })) },
  ].filter((s) => s.data.length > 0 && (!selecting || s.key === 'studying' || s.key === 'past'));
  // Only what's still in the list (a search can hide a ticked one: it isn't changed)
  const ticked = shown.filter((g) => selected.has(g.id));
  const toPause = ticked.filter((g) => !g.paused);
  const toWake = ticked.filter((g) => g.paused);

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 10, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink, flex: 1 }}>{t('Library', '보관함')} <Text style={{ color: c.muted }}>{groups.length}</Text></Text>
          {groups.length > 1 && (
            <Pressable onPress={() => { if (selecting) stopSelecting(); else { setSelecting(true); dismissUndo(); } }} hitSlop={8} accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name="checkmark.circle" size={13} tintColor={c.ink} />
              <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{selecting ? t('Done', '완료') : t('Select', '선택')}</Text>
            </Pressable>
          )}
        </View>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 22,
          borderCurve: 'continuous', backgroundColor: c.glassFill, boxShadow: c.glassShadow, paddingHorizontal: 14, height: 44,
        }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={c.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t('Search words, units, homework, exams', '단어, 단원, 숙제, 시험 검색')} placeholderTextColor={c.muted}
            autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search"
            style={{ ...textStyle.small, flex: 1, height: 44, color: c.ink }} />
        </View>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(r) => (r.kind === 'group' ? r.g.id : r.kind === 'item' ? r.i.id : r.f.word.id)}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={{ ...typography.label, color: c.muted, paddingTop: section.key === sections[0]?.key ? 0 : 22, paddingBottom: 10 }}>
            {section.title} · {section.count}
          </Text>
        )}
        renderItem={({ item }) => (item.kind === 'group'
          ? selecting ? <SelectRow g={item.g} on={selected.has(item.g.id)} onPress={() => toggle(item.g.id)} />
          : item.g.paused ? <PastCard g={item.g} c={c} onStudyAgain={() => startAgain(item.g.id, item.g.name, refresh)} />
            : <GroupCard g={item.g} c={c} offline={groupOffline(item.g.id, offline)} />
          : item.kind === 'item' ? <ItemResult i={item.i} /> : <WordResult f={item.f} />)}
        extraData={[offline, selecting, selected]}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: selecting ? 100 : 24 }}
        ListFooterComponent={words.length > MAX_WORDS
          ? <Text style={{ ...textStyle.note, color: c.textSecondary, paddingTop: 12 }}>{t(`${words.length - MAX_WORDS} more. Type a little more to narrow it down.`, `${words.length - MAX_WORDS}개 더 있어요. 조금 더 입력해 보세요.`)}</Text>
          : undefined}
        ListEmptyComponent={<Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`Nothing matches “${query.trim()}”.`, `“${query.trim()}”에 맞는 것이 없어요.`)}</Text>}
      />
      <UndoToast onUndo={refresh} aboveTabBar hidden={selecting} />
      {selecting && (
        <Glass radius={30} style={{ position: 'absolute', left: 12, right: 12, bottom: 8, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={stopSelecting} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Cancel', '취소')}</Text>
          </Pressable>
          {toWake.length > 0 && toPause.length > 0 && (
            <Pressable onPress={() => { startAgainMany(toWake, refresh); setSelected((s) => new Set([...s].filter((id) => !toWake.some((g) => g.id === id)))); }} accessibilityRole="button"
              style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t(`Study again ${toWake.length}`, `${toWake.length}개 다시 공부`)}</Text>
            </Pressable>
          )}
          <View style={{ flex: 1 }}>
            {toPause.length > 0
              ? <GlowButton label={t(`Pause ${toPause.length}`, `${toPause.length}개 쉬기`)} onPress={() => askPauseMany(toPause, refresh, stopSelecting)} />
              : toWake.length > 0
                ? <GlowButton label={t(`Study again ${toWake.length}`, `${toWake.length}개 다시 공부`)} onPress={() => { startAgainMany(toWake, refresh); stopSelecting(); }} />
                : <GlowButton label={t('Tick courses', '과정을 고르세요')} disabled onPress={() => {}} />}
          </View>
        </Glass>
      )}
    </View>
  );
}

// A course or folder in Select mode: tap = tick
function SelectRow({ g, on, onPress }: { g: GroupSummary; on: boolean; onPress: () => void }) {
  const c = useTheme();
  const state = g.paused ? t('Paused', '쉬는 중') : g.course ? t('Course', '과정') : t('Folder', '폴더');
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${g.name}, ${state}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderCurve: 'continuous', borderWidth: 1, borderColor: on ? c.goodEdge : c.glassEdge, backgroundColor: on ? c.glassChip : c.glassFill, opacity: pressed ? 0.7 : 1 })}>
      <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
      <SymbolView name={g.course ? 'graduationcap.fill' : 'folder.fill'} size={16} tintColor={c.textSecondary} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }} numberOfLines={2}>{g.name}</Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{state}</Text>
      </View>
    </Pressable>
  );
}

// A word found by the search: word (+ its 해요체 form), meaning, where it lives
function WordResult({ f }: { f: FoundWord }) {
  const c = useTheme();
  const { word, meaning, haeyo, id } = f.word;
  return (
    <Pressable onPress={() => nav.push({ pathname: '/edit-word', params: { id } })} accessibilityRole="button"
      accessibilityLabel={`${word}, ${haeyo ? `${haeyo}, ` : ''}${meaning}, ${f.place}`} accessibilityHint={t('Tap to edit', '누르면 수정')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 20, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>
          {word}{haeyo ? <Text style={{ ...textStyle.small, color: c.haeyoText }}>{`  ${haeyo}`}</Text> : null}
        </Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{meaning}</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }} numberOfLines={2}>{f.place}</Text>
      </View>
      <SymbolView name="pencil" size={15} tintColor={c.muted} />
    </Pressable>
  );
}

const ITEM_ICON = { unit: 'book.closed.fill', set: 'checklist', exam: 'graduationcap.fill' } as const;

// A unit, homework set or exam found by the search: tap = opens it
function ItemResult({ i }: { i: FoundItem }) {
  const c = useTheme();
  const open = () => {
    if (i.kind === 'unit') nav.push({ pathname: '/group/[id]', params: { id: i.groupId, unit: i.id } });
    else if (i.kind === 'set') nav.push({ pathname: '/set/[id]', params: { id: i.id, group: i.groupId } });
    // Like the flags on the course page: an exam with no date or no studied words yet opens its edit screen
    else if (i.exam && projection(i.exam)) nav.push({ pathname: '/exam-details', params: { id: i.id } });
    else nav.push({ pathname: '/exam', params: { group: i.groupId, id: i.id } });
  };
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${i.name}, ${i.place}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill, opacity: pressed ? 0.7 : 1 })}>
      <SymbolView name={ITEM_ICON[i.kind]} size={18} tintColor={c.textSecondary} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }} numberOfLines={2}>{i.name}</Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={2}>{i.place}</Text>
      </View>
      <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
    </Pressable>
  );
}
