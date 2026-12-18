import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { nav } from '../lib/nav';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton, capsule, chipStyle, chipText, glassCard, glassInput } from '../components/glass/form';
import { existingWord, getGroups, placeName, type ExistingWord } from '../lib/groups';
import {
  addSet, addUnit, addUserGroup, addUserWord, deleteUserGroup, deleteWord, deleteWordSoon, isUserGroup, latestUnitId, listSets, listUnits,
  moveWordHere, undoDeleteWord, linkCheck, linkWord,
} from '../lib/user-words';
import { AlreadyIn } from '../components/already-in';
import { UndoToast } from '../components/undo-toast';
import { offerUndo } from '../lib/undo';
import type { Track, Word } from '../data/words';
import { examplesFor, haeyoFor, searchWord, senseMeaning, type Sense } from '../lib/krdict';
import { explainWord } from '../lib/explain-word';
import { HaeyoField } from '../components/haeyo-field';
import { PasteList } from '../components/paste-list';
import { groupSummaries, newWordBacklog } from '../lib/stats';
import { t } from '../lib/i18n';
import { COURSE_DEFAULTS, getCourseSettings, suggestTrack } from '../lib/course-settings';
import { TrackPicker } from '../components/track-picker';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

const NEW = '__new__';
// With more groups than this (+2), the rest are behind "More groups" (search)
const CHIP_GROUPS = 5;

export default function AddWordsScreen() {
  const c = useTheme();
  // word (+ unit): opened from a writing check's WORDS TO ADD, looked up straight away
  const params = useLocalSearchParams<{ group?: string; unit?: string; word?: string; meaning?: string }>();
  const [groups, setGroups] = useState(() => getGroups());
  // New words go into a new group unless you tap an existing one
  // (or opened this screen from a group's page)
  const [groupId, setGroupId] = useState(params.group ?? NEW);
  // The unit inside that group (null = "No unit"); starts at the group's newest unit
  const [unitId, setUnitId] = useState<string | null>(() => {
    if (!params.group) return null;
    if (params.unit && listUnits(params.group).some((u) => u.id === params.unit)) return params.unit;
    return latestUnitId(params.group);
  });
  // The homework set inside that unit: 'today' = the set started today (made with the first word)
  const [setChoice, setSetChoice] = useState<string>('today');
  function chooseGroup(id: string) {
    setGroupId(id);
    setUnitId(id === NEW ? null : latestUnitId(id));
    setSetChoice('today');
  }
  function chooseUnit(id: string | null) {
    setUnitId(id);
    setSetChoice('today');
  }
  const setIdForAdd = setChoice === 'today' ? undefined : setChoice;
  const [newGroupName, setNewGroupName] = useState('');

  const [query, setQuery] = useState(params.word ?? '');
  // Not in the dictionary: the AI filled in the meaning + example (shown with its note)
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [senses, setSenses] = useState<Sense[]>([]);
  const [picked, setPicked] = useState<Sense | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);

  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [sentenceKo, setSentenceKo] = useState('');
  const [sentenceEn, setSentenceEn] = useState('');
  const [level, setLevel] = useState<string | undefined>();
  // 해요체 form: undefined = not looked up (checked later from Settings), null = not a verb or adjective
  const [haeyo, setHaeyo] = useState<string | null | undefined>();
  const choice = useRef(0); // ignores answers for a meaning or word you've already left
  // The chosen group's settings (a new group: the defaults) and this word's track
  const course = groupId === NEW ? COURSE_DEFAULTS : getCourseSettings(groupId);
  const [trackChoice, setTrackChoice] = useState<Track | null>(null); // null = the course's default
  const track = trackChoice ?? course.defaultTrack;
  const hint = suggestTrack(level, course.courseLevel);
  // Words added on this screen (newest first), so they can be undone
  // undo: set for a word moved here (Undo moves it back instead of deleting it)
  const [added, setAdded] = useState<{ id: string; word: string; groupId: string; moved?: boolean; linked?: boolean; undo?: () => void }[]>([]);
  const [dupe, setDupe] = useState<ExistingWord | null>(null); // the word is already in a group: move or delete?
  // Adding faster than learning? Checked again after each word you add or undo
  const [backlog, setBacklog] = useState(() => newWordBacklog());
  useFocusEffect(useCallback(() => { setBacklog(newWordBacklog()); }, [])); // e.g. back from Settings
  // Groups created on this screen: undoing their last word removes the group too
  const [createdGroups, setCreatedGroups] = useState<{ id: string; name: string }[]>([]);
  const [mode, setMode] = useState<'one' | 'list'>('one');

  const input = { ...glassInput(c), ...textStyle.small };
  const label = { ...typography.label, color: c.muted } as const;

  async function choose(s: Sense, q = word) {
    const mine = ++choice.current;
    setPicked(s);
    setHaeyo(undefined);
    haeyoFor(s, q).then((form) => { if (mine === choice.current) setHaeyo(form); }, () => {});
    const pron = s.pron && s.pron.replace(/\s/g, '') !== query.trim().replace(/\s/g, '') ? `  [${s.pron}]` : '';
    setMeaning(`${senseMeaning(s)}${pron}`);
    setLevel(s.level || undefined);
    try {
      const ex = await examplesFor(s);
      if (mine !== choice.current) return;
      setExamples(ex);
      setSentenceKo(ex[0] ?? '');
    } catch {
      if (mine === choice.current) setExamples([]);
    }
  }

  async function lookUp(word?: string) {
    const q = (word ?? query).trim();
    if (!q) return;
    setProblem(null); setAiNote(null); setSenses([]); setPicked(null); setExamples([]); setShowAll(false); setDupe(null);
    choice.current++; setHaeyo(undefined);
    setWord(q); setMeaning(''); setSentenceKo(''); setSentenceEn(''); setLevel(undefined);
    const ex = existingWord(q);
    if (ex) { setDupe(ex); return; }
    setBusy(true);
    try {
      const found = await searchWord(q);
      if (!found.length) {
        // Phrases and grammar patterns (경력을 쌓다, -(으)ㄹ 일이 없다): ask the AI instead
        const ai = await explainWord(q, course.courseLevel);
        if ('error' in ai) {
          setProblem(t(`Not in 한국어기초사전. ${ai.error} You can still fill it in yourself below.`, `한국어기초사전에 없어요. ${ai.error} 아래에 직접 입력할 수도 있어요.`));
          if (word && params.meaning) setMeaning(params.meaning); // from a writing check's suggestion
        } else {
          setMeaning(ai.meaning);
          setSentenceKo(ai.example);
          setAiNote(t(`Not in 한국어기초사전, so the AI filled this in. Check it before adding.${ai.note ? `\n${ai.note}` : ''}`, `한국어기초사전에 없어서 AI가 채웠어요. 추가하기 전에 확인하세요.${ai.note ? `\n${ai.note}` : ''}`));
        }
      }
      setSenses(found);
      if (found[0]) await choose(found[0], q);
    } catch (e) {
      setProblem(t(`${(e as Error).message} You can still fill it in yourself below.`, `${(e as Error).message} 아래에 직접 입력할 수도 있어요.`));
    } finally {
      setBusy(false);
    }
  }

  // Opened with a word: look it up once
  const lookedUpParam = useRef(false);
  useEffect(() => {
    if (!params.word || lookedUpParam.current) return;
    lookedUpParam.current = true;
    void lookUp(params.word);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.word]);

  function add() {
    if (!word.trim() || !meaning.trim() || !sentenceKo.trim()) {
      setProblem(t('A word, a meaning and an example sentence are needed.', '단어, 뜻, 예문이 필요해요.'));
      return;
    }
    let targetId = groupId;
    if (groupId === NEW) {
      if (!newGroupName.trim()) { setProblem(t('Give the new folder a name first.', '먼저 새 폴더의 이름을 정하세요.')); return; }
      targetId = createGroup();
    }
    const inUnit = targetId === groupId ? unitId : null;
    const w = addUserWord(targetId, { word, meaning, sentenceKo, sentenceEn, level, track, haeyo: haeyo === null ? '' : haeyo }, inUnit, inUnit ? setIdForAdd : undefined);
    setTrackChoice(null);
    setGroups(getGroups());
    setGroupId(targetId);
    setAdded((a) => [{ id: w.id, word: w.word, groupId: targetId }, ...a]);
    setBacklog(newWordBacklog());
    // Clear for the next word
    choice.current++; setHaeyo(undefined);
    setQuery(''); setWord(''); setMeaning(''); setSentenceKo(''); setSentenceEn('');
    setSenses([]); setPicked(null); setExamples([]); setProblem(null); setAiNote(null); setLevel(undefined);
  }

  // "Already in <group>": Move it here keeps the word and its progress (Undo moves it back)
  function moveHere() {
    if (!dupe) return;
    const target = resolveTarget();
    if (!target) return;
    const r = moveWordHere(dupe.word, target.groupId, target.unitId, target.setId);
    const from = dupe.groupName;
    setGroups(getGroups());
    setGroupId(target.groupId);
    setAdded((a) => [{ id: r.id, word: dupe.word.word, groupId: target.groupId, moved: true, undo: r.undo }, ...a]);
    offerUndo(t(`Moved ${dupe.word.word} here from ${from}`, `${from}에서 ${dupe.word.word} 옮김`), () => {
      r.undo();
      setAdded((a) => a.filter((x) => x.id !== r.id));
      setGroups(getGroups());
    });
    setDupe(null); setQuery(''); setWord('');
  }

  // "Add to Unit 5 too": the same word (one card) also goes into the unit you're adding to (Undo takes it out again)
  function linkHere() {
    if (!dupe) return;
    const target = resolveTarget();
    if (!target) return;
    const r = linkWord(dupe.word.id, target.groupId, target.unitId, target.setId);
    if (!r) { setProblem(t(`${dupe.word.word} is already there.`, `${dupe.word.word}은(는) 이미 거기에 있어요.`)); return; }
    const w = dupe.word.word;
    const there = placeName(target.groupId, target.unitId, target.groupId === dupe.groupId);
    setGroups(getGroups());
    setGroupId(target.groupId);
    setAdded((a) => [{ id: r.id, word: w, groupId: target.groupId, linked: true, undo: r.undo }, ...a]);
    offerUndo(t(`Added ${w} to ${there} too`, `${there}에도 ${w} 추가함`), () => {
      r.undo();
      setAdded((a) => a.filter((x) => x.id !== r.id));
      setGroups(getGroups());
    });
    setDupe(null); setQuery(''); setWord('');
  }

  // Delete the original (its progress goes after the Undo time), then look the word up to add it fresh
  function deleteOriginal() {
    if (!dupe) return;
    const { word: w, groupName } = dupe;
    deleteWordSoon(w.id);
    setGroups(getGroups());
    offerUndo(t(`Deleted ${w.word} from ${groupName}`, `${groupName}에서 ${w.word} 삭제됨`), () => { undoDeleteWord(w.id); setGroups(getGroups()); });
    setDupe(null);
    void lookUp(w.word);
  }

  // For list mode: the group and unit to add to (creates the new group if needed)
  function resolveTarget(): { groupId: string; unitId: string | null; setId?: string } | null {
    if (groupId !== NEW) return { groupId, unitId, setId: unitId ? setIdForAdd : undefined };
    if (!newGroupName.trim()) { setProblem(t('Give the new folder a name first.', '먼저 새 폴더의 이름을 정하세요.')); return null; }
    setProblem(null);
    return { groupId: createGroup(), unitId: null };
  }

  // Units of the chosen group (only groups made in the app have units)
  const unitsHere = groupId !== NEW && isUserGroup(groupId) ? listUnits(groupId) : null;
  function newUnitHere() {
    Alert.prompt(t('New unit', '새 단원'), t('For example “Unit 3” or “3과”.', '예: “3과” 또는 “Unit 3”.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Add', '추가'), onPress: (name?: string) => { if (name?.trim()) chooseUnit(addUnit(groupId, name).id); } },
    ], 'plain-text', t(`Unit ${(unitsHere?.length ?? 0) + 1}`, `${(unitsHere?.length ?? 0) + 1}과`));
  }

  // Homework sets of the chosen unit: today's set first, then the others (newest first)
  const setsHere = unitsHere && unitId ? listSets(unitId) : null;
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const todays = setsHere?.find((x) => x.day === todayStart) ?? null;
  const otherSets = (setsHere ?? []).filter((x) => x.id !== todays?.id).reverse();
  const todayLabel = todays ? t(`${todays.name} · today`, `${todays.name} · 오늘`) : t(`Set ${(setsHere?.length ?? 0) + 1} · today`, `세트 ${(setsHere?.length ?? 0) + 1} · 오늘`);
  function newSetHere() {
    if (!unitId) return;
    Alert.prompt(t('New set', '새 세트'), t('For example “Day 3” or “p. 42–45”. Words you add next go into it.', '예: “3일차” 또는 “42–45쪽”. 다음에 추가하는 단어가 여기에 들어가요.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Add', '추가'), onPress: (name?: string) => { setSetChoice(addSet(unitId, name).id); } },
    ], 'plain-text', t(`Set ${(setsHere?.length ?? 0) + 1}`, `세트 ${(setsHere?.length ?? 0) + 1}`));
  }

  function createGroup(): string {
    const g = addUserGroup(newGroupName);
    setCreatedGroups((gs) => [...gs, { id: g.id, name: g.name }]);
    setNewGroupName('');
    return g.id;
  }

  function listAdded(words: Word[], targetId: string) {
    setGroups(getGroups());
    setGroupId(targetId);
    setAdded((a) => [...words.map((w) => ({ id: w.id, word: w.word, groupId: targetId })).reverse(), ...a]);
    setBacklog(newWordBacklog());
  }

  // Removes a word you just added (and its group, if this screen made the group and it's now empty)
  function undo(item: { id: string; groupId: string; undo?: () => void }) {
    if (item.undo) { // moved here: move it back
      item.undo();
      setAdded((a) => a.filter((x) => x.id !== item.id));
      setGroups(getGroups());
      return;
    }
    deleteWord(item.id);
    setAdded((a) => a.filter((x) => x.id !== item.id));
    setBacklog(newWordBacklog());
    const made = createdGroups.find((g) => g.id === item.groupId);
    const left = getGroups().find((g) => g.id === item.groupId)?.words.length ?? 0;
    if (made && left === 0) {
      deleteUserGroup(made.id);
      setCreatedGroups((gs) => gs.filter((g) => g.id !== made.id));
      if (groupId === made.id) {
        setGroupId(NEW);
        setNewGroupName(made.name);
      }
    }
    setGroups(getGroups());
  }

  // Group chips: the selected group first, so you can see where words will go, then the
  // groups you used most recently. With many groups, only a few are chips and "More groups…"
  // opens a search. "+ New group" isn't a chip: it's the button above the row.
  const [recent] = useState(() => {
    const order = groupSummaries().sort((a, b) => b.lastActive - a.lastActive).map((g) => g.id);
    return new Map(order.map((id, i) => [id, i] as const));
  });
  const rank = (id: string) => recent.get(id) ?? -1; // groups made on this screen count as newest
  const chips = groups.map((g) => ({ id: g.id, name: g.name })).sort((a, b) => rank(a.id) - rank(b.id));
  const ordered = [...chips.filter((g) => g.id === groupId), ...chips.filter((g) => g.id !== groupId)];
  const tooMany = chips.length > CHIP_GROUPS + 2;
  const groupChips = tooMany ? ordered.slice(0, CHIP_GROUPS) : ordered;
  const [searching, setSearching] = useState(false);
  const [groupQuery, setGroupQuery] = useState('');
  const gq = groupQuery.trim().toLowerCase();
  const found = chips.filter((g) => !gq || g.name.toLowerCase().includes(gq)).slice(0, 8);
  const newOn = groupId === NEW;
  const chipRow = useRef<ScrollViewInstance>(null);
  // ...and scroll the row back to the start when the choice changes
  useEffect(() => {
    chipRow.current?.scrollTo({ x: 0, animated: true });
  }, [groupId]);


  const visibleSenses = showAll ? senses : senses.slice(0, 3);

  return (
    <AuroraBackground variant="session">
    <ScrollView
      style={{ flex: 1 }}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Add words', '단어 추가')}</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {/* Group */}
      {/* "ADD TO GROUP" on the left, the "+ New group" chip on the right (selected when chosen) */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={label}>{t('ADD TO FOLDER', '추가할 폴더')}</Text>
        <Pressable onPress={() => chooseGroup(NEW)} hitSlop={10} accessibilityLabel={t('Add to a new folder', '새 폴더에 추가')}
          accessibilityState={{ selected: newOn }}
          style={({ pressed }) => [chipStyle(c, newOn), { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, opacity: pressed ? 0.6 : 1 }]}>
          <SymbolView name="plus" size={13} tintColor={newOn ? c.ink : c.textSecondary} />
          <Text style={chipText(c, newOn)}>{t('New folder', '새 폴더')}</Text>
        </Pressable>
      </View>
      <ScrollView ref={chipRow} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {groupChips.map((g) => (
          <Chip key={g.id} text={g.name} on={g.id === groupId} onPress={() => chooseGroup(g.id)} />
        ))}
        {tooMany && (
          <Pressable onPress={() => { setSearching((v) => !v); setGroupQuery(''); }} accessibilityLabel={t('Search all folders', '모든 폴더 검색')}
            style={({ pressed }) => [chipStyle(c, false), { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 8, borderStyle: 'dashed', opacity: pressed ? 0.6 : 1 }]}>
            <SymbolView name="magnifyingglass" size={12} tintColor={c.textSecondary} />
            <Text style={chipText(c, false)}>{searching ? t('Close', '닫기') : t(`More folders (${chips.length})`, `폴더 더 보기 (${chips.length})`)}</Text>
          </Pressable>
        )}
      </ScrollView>
      {/* Search all groups: type part of a name, tap the group */}
      {tooMany && searching && (
        <View style={[glassCard(c), { gap: 4, padding: 10 }]}>
          <TextInput value={groupQuery} onChangeText={setGroupQuery} placeholder={t('Search folders', '폴더 검색')} placeholderTextColor={c.muted}
            autoFocus autoCorrect={false} clearButtonMode="while-editing" style={[input, { paddingVertical: 10 }]} />
          {found.map((g) => (
            <Pressable key={g.id} onPress={() => { chooseGroup(g.id); setSearching(false); setGroupQuery(''); }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }} numberOfLines={1}>{g.name}</Text>
              {g.id === groupId && <SymbolView name="checkmark" size={14} tintColor={c.good} />}
            </Pressable>
          ))}
          {found.length === 0 && <Text style={{ ...textStyle.small, color: c.muted, padding: 6 }}>{t('No folder matches.', '맞는 폴더가 없어요.')}</Text>}
          {!gq && chips.length > found.length && (
            <Text style={{ ...textStyle.note, color: c.muted, paddingHorizontal: 6 }}>{t(`Type to find the other ${chips.length - found.length}.`, `입력해서 나머지 ${chips.length - found.length}개를 찾으세요.`)}</Text>
          )}
        </View>
      )}
      {groupId === NEW && (
        <TextInput value={newGroupName} onChangeText={setNewGroupName} placeholder={t('New folder name, e.g. 여행 표현', '새 폴더 이름, 예: 여행 표현')}
          placeholderTextColor={c.muted} style={input} />
      )}

      {/* Unit inside the chosen group (groups made in the app only) */}
      {unitsHere && (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={label}>{t('UNIT', '단원')}</Text>
            <SmallAdd text={t('New unit', '새 단원')} onPress={newUnitHere} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[...unitsHere.map((u) => ({ id: u.id as string | null, name: u.name })), { id: null, name: t('No unit', '단원 없음') }].map((u) => (
              <Chip key={u.id ?? 'none'} text={u.name} on={u.id === unitId} onPress={() => chooseUnit(u.id)} />
            ))}
          </ScrollView>
        </>
      )}

      {/* Homework set inside the unit: today's set unless you pick another */}
      {setsHere && (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={label}>{t('HOMEWORK SET', '숙제 세트')}</Text>
            <SmallAdd text={t('New set', '새 세트')} onPress={newSetHere} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[{ id: 'today', name: todayLabel }, ...otherSets.map((x) => ({ id: x.id, name: x.name }))].map((x) => (
              <Chip key={x.id} text={x.name} on={x.id === setChoice || (setChoice === todays?.id && x.id === 'today')} onPress={() => setSetChoice(x.id)} />
            ))}
          </ScrollView>
        </>
      )}

      {/* One word at a time, or paste a whole list: a glass segmented pill */}
      <View style={{ flexDirection: 'row', padding: 4, borderRadius: 999, backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
        {([['one', t('One word', '한 단어')], ['list', t('Paste a list', '목록 붙여넣기')]] as const).map(([m, name]) => {
          const on = mode === m;
          return (
            <Pressable key={m} onPress={() => { setMode(m); setProblem(null); }} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center', backgroundColor: on ? c.glassChip : 'transparent', borderWidth: 1, borderColor: on ? c.goodEdge : 'transparent' }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: on ? c.ink : c.textSecondary }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'list' && (
        <>
          {problem && <Text selectable style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
          <PasteList resolveTarget={resolveTarget} target={groupId !== NEW ? { groupId, unitId } : null} onAdded={listAdded} defaultTrack={course.defaultTrack} courseLevel={course.courseLevel} />
        </>
      )}

      {mode === 'one' && (<>

      {/* Word + lookup */}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => lookUp()} returnKeyType="search"
          placeholder="한국어 단어" placeholderTextColor={c.muted} autoCorrect={false} autoCapitalize="none"
          style={[input, { flex: 1, ...textStyle.body }]} />
        <Pressable onPress={() => lookUp()} disabled={busy} accessibilityRole="button" style={capsule(c)}>
          {busy ? <ActivityIndicator color={c.ink} /> : <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Look up', '찾기')}</Text>}
        </Pressable>
      </View>

      {problem && <Text selectable style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
      {dupe && (() => {
        const peek = groupId !== NEW ? { groupId, unitId } : null; // where you're adding (null = a folder not made yet)
        const check = linkCheck(dupe.word.id, peek);
        const linkTo = check !== 'yes' ? null
          : peek ? placeName(peek.groupId, peek.unitId, peek.groupId === dupe.groupId)
          : newGroupName.trim() || t('the new folder', '새 폴더');
        return <AlreadyIn word={dupe.word.word} where={dupe.where} here={check === 'here' && peek ? placeName(peek.groupId, peek.unitId) : null} linkTo={linkTo} onLink={linkHere} onMove={moveHere} onDelete={deleteOriginal} />;
      })()}
      {aiNote && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: 16, borderCurve: 'continuous', backgroundColor: c.amberBg, borderWidth: 1, borderColor: c.amberEdge }}>
          <SymbolView name="sparkles" size={16} tintColor={c.amberText} />
          <Text selectable style={{ ...textStyle.small, flex: 1, color: c.amberText }}>{aiNote}</Text>
        </View>
      )}

      {/* Meanings */}
      {senses.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={label}>{t('CHOOSE A MEANING · 한국어기초사전', '뜻 선택 · 한국어기초사전')}</Text>
          {visibleSenses.map((s) => {
            const on = s === picked;
            return (
              <Pressable key={`${s.code}-${s.order}`} onPress={() => choose(s)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={[glassCard(c), { flexDirection: 'row', gap: 10, padding: 14, backgroundColor: on ? c.glassChip : c.glassFill, borderColor: on ? c.goodEdge : c.glassEdge }]}>
                <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={20} tintColor={on ? c.good : c.muted} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{senseMeaning(s)}</Text>
                  <Text style={{ ...textStyle.note, color: c.textSecondary }}>{s.ko}</Text>
                </View>
              </Pressable>
            );
          })}
          {senses.length > 3 && (
            <Pressable onPress={() => setShowAll((v) => !v)} style={{ paddingVertical: 4 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>
                {showAll ? t('Show fewer meanings', '뜻 접기') : t(`Show ${senses.length - 3} more meanings`, `뜻 ${senses.length - 3}개 더 보기`)}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Card details (all editable) */}
      {(word || problem) && (
        <View style={{ gap: 10 }}>
          <Text style={label}>{t('CARD · TAP TO EDIT', '카드 · 눌러서 편집')}</Text>
          <TextInput value={meaning} onChangeText={setMeaning} placeholder={t('Meaning in English', '영어 뜻')}
            placeholderTextColor={c.muted} style={input} />
          {typeof haeyo === 'string' && <HaeyoField value={haeyo} onChange={setHaeyo} />}
          <TextInput value={sentenceKo} onChangeText={setSentenceKo} placeholder={t('Example sentence (해요체)', '예문 (해요체)')} multiline
            placeholderTextColor={c.muted} style={[input, textStyle.sentenceSmall, { minHeight: 60 }]} />
          {examples.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {examples.slice(0, 6).map((ex) => (
                <Pressable key={ex} onPress={() => setSentenceKo(ex)}
                  style={{ maxWidth: 260, padding: 10, borderRadius: 14, borderCurve: 'continuous', backgroundColor: ex === sentenceKo ? c.glassChip : c.glassFill, borderWidth: 1, borderColor: ex === sentenceKo ? c.goodEdge : c.glassEdge }}>
                  <Text numberOfLines={2} style={{ ...textStyle.note, color: c.ink }}>{ex}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          <TextInput value={sentenceEn} onChangeText={setSentenceEn} placeholder={t('English translation (optional)', '영어 번역 (선택)')}
            placeholderTextColor={c.muted} style={input} />
          <TrackPicker value={track} onChange={setTrackChoice} />
          {hint && hint !== track && (
            <Pressable onPress={() => setTrackChoice(hint)} hitSlop={6}>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {t(`${level} word`, `${level} 단어`)} · <Text style={{ fontWeight: '600', color: c.ink }}>{hint === 'known' ? t('Already know?', '이미 알아요?') : t('Quiz only?', '퀴즈만?')}</Text>
              </Text>
            </Pressable>
          )}
          <Text style={{ ...textStyle.caption, color: c.muted }}>
            {t('New words use the iPhone voice until their recorded voices arrive (a few minutes).', '새 단어는 녹음된 목소리가 올 때까지 (몇 분) iPhone 목소리를 써요.')}
          </Text>
          <GlowButton label={t('Add word', '단어 추가')} onPress={add} />
        </View>
      )}

      </>)}

      {/* Adding faster than learning? */}
      {backlog.message && (
        <Pressable onPress={() => nav.push('/settings')} accessibilityRole="button"
          style={({ pressed }) => [glassCard(c), { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, opacity: pressed ? 0.7 : 1 }]}>
          <SymbolView name="tray.full" size={18} tintColor={c.amberText} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ ...textStyle.small, color: c.ink }}>{backlog.message}</Text>
            <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.textSecondary }}>{t('Change new words a day', '하루 새 단어 수 바꾸기')}</Text>
          </View>
          <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
        </Pressable>
      )}

      {added.length > 0 && (
        <View style={[glassCard(c), { gap: 6 }]}>
          <Text style={label}>{t('ADDED', '추가됨')}</Text>
          {added.map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ ...textStyle.small, flex: 1, color: c.goodText }}>
                ✓ {a.word} {a.moved ? t('moved to', '→ 옮김:') : a.linked ? t('also in', '→ 추가:') : '→'} {groups.find((g) => g.id === a.groupId)?.name}
              </Text>
              <Pressable onPress={() => undo(a)} hitSlop={8} accessibilityLabel={t(`Undo adding ${a.word}`, `${a.word} 추가 취소`)}
                style={({ pressed }) => [chipStyle(c, false), { paddingHorizontal: 12, paddingVertical: 5, opacity: pressed ? 0.6 : 1 }]}>
                <Text style={chipText(c, false)}>{t('Undo', '실행 취소')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
    <UndoToast />
    </AuroraBackground>
  );
}

function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={({ pressed }) => [chipStyle(c, on), { paddingHorizontal: 14, paddingVertical: 8, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={chipText(c, on)}>{text}</Text>
    </Pressable>
  );
}

// "+ New unit" / "+ New set" next to a section label
function SmallAdd({ text, onPress }: { text: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={text}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name="plus" size={13} tintColor={c.textSecondary} />
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{text}</Text>
    </Pressable>
  );
}
