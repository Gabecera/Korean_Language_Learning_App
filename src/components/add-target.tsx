import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from './glass/aurora-background';
import { GlowButton } from './glass/glow-button';
import { CloseButton, chipStyle, chipText, glassCard, glassInput } from './glass/form';
import { getGroups } from '../lib/groups';
import { groupSummaries } from '../lib/stats';
import { addSet, addUnit, addUserGroup, deleteUserGroup, isUserGroup, latestUnitId, listSets, listUnits } from '../lib/user-words';
import { t } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Where new words go (Add words): the line "Adding to: 4A · Unit 5 · today" and the sheet behind it with the
// folder, unit and set choices. A new folder is only made with its first word.

const CHIP_FOLDERS = 8; // more folders than this: the rest are found by searching

// Everything read from the database for one folder and unit, read again after a change
const read = (groupId: string | null, unitId: string | null) => ({
  folders: getGroups().map((g) => ({ id: g.id, name: g.name })),
  units: groupId && isUserGroup(groupId) ? listUnits(groupId) : null, // only folders made in the app have units
  sets: unitId ? listSets(unitId) : null,
});

export function useAddTarget(params: { group?: string; unit?: string }) {
  // Most recently used first; paused ones last, and never picked for you
  const [summaries] = useState(() => groupSummaries().sort((a, b) => Number(a.paused) - Number(b.paused)));
  const [recent] = useState(() => new Map(summaries.map((g, i) => [g.id, i] as const)));
  const [pick, setPick] = useState(() => {
    const groupId = params.group ?? summaries.find((g) => !g.paused && isUserGroup(g.id))?.id ?? null;
    const unitId = !groupId ? null : params.unit && listUnits(groupId).some((u) => u.id === params.unit) ? params.unit : latestUnitId(groupId);
    return { groupId, unitId, set: 'today' }; // set 'today' = the set started today (made with the first word)
  });
  const [data, setData] = useState(() => read(pick.groupId, pick.unitId));
  const [newName, setNewName] = useState<string | null>(null); // a new folder's name while it isn't made yet
  const [made, setMade] = useState<{ id: string; name: string }[]>([]); // folders made on this screen
  const [open, setOpen] = useState(false);

  const go = (groupId: string | null, unitId: string | null, set = 'today') => {
    setPick({ groupId, unitId, set });
    setData(read(groupId, unitId));
  };
  const refresh = () => setData(read(pick.groupId, pick.unitId));

  const { groupId, unitId, set } = pick;
  const today = new Date().setHours(0, 0, 0, 0);
  const todays = data.sets?.find((x) => x.day === today) ?? null;
  const setId = set === 'today' || set === todays?.id ? null : set;
  const naming = newName !== null;

  const folderName = data.folders.find((g) => g.id === groupId)?.name;
  const unit = data.units?.find((u) => u.id === unitId);
  const line = naming && newName.trim() ? t(`${newName.trim()} (new folder)`, `${newName.trim()} (새 폴더)`)
    : naming || !folderName ? null
    : [folderName, unit ? unit.name : data.units?.length ? t('No unit', '단원 없음') : null,
      unit ? (setId ? data.sets?.find((x) => x.id === setId)?.name : t('today', '오늘')) : null].filter(Boolean).join(' · ');

  return {
    groupId: naming ? null : groupId, unitId: naming ? null : unitId, setId, todays, line, data, recent, naming, newName, open, setOpen, refresh,
    chooseFolder: (id: string) => { setNewName(null); go(id, latestUnitId(id)); },
    chooseUnit: (id: string | null) => go(groupId, id),
    chooseSet: (id: string) => go(groupId, unitId, id),
    setNewName,
    // Where to add now (makes the new folder); null = nothing chosen yet, and the sheet opens
    resolve: (): { groupId: string; unitId: string | null; setId?: string } | null => {
      if (naming && newName.trim()) {
        const g = addUserGroup(newName);
        setMade((m) => [...m, { id: g.id, name: g.name }]);
        setNewName(null);
        go(g.id, null);
        return { groupId: g.id, unitId: null };
      }
      if (naming || !groupId) { setOpen(true); return null; }
      return { groupId, unitId, setId: unitId && setId ? setId : undefined };
    },
    // After an Undo: a folder made on this screen that's empty again goes away too
    dropIfEmpty: (id: string) => {
      const m = made.find((x) => x.id === id);
      if (m && !getGroups().find((g) => g.id === id)?.words.length && listUnits(id).length === 0) {
        deleteUserGroup(id);
        setMade((all) => all.filter((x) => x.id !== id));
        if (groupId === id) { setNewName(m.name); go(null, null); return; }
      }
      refresh();
    },
  };
}
type AddTarget = ReturnType<typeof useAddTarget>;

export function AddTargetLine({ target }: { target: AddTarget }) {
  const c = useTheme();
  const text = target.line ? t(`Adding to: ${target.line}`, `추가할 곳: ${target.line}`) : t('Choose a folder', '폴더를 고르세요');
  return (
    <Pressable onPress={() => target.setOpen(true)} accessibilityRole="button" accessibilityLabel={text} accessibilityHint={t('Opens the folder, unit and set choices', '폴더, 단원, 세트 선택 열기')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
      <Text numberOfLines={2} style={{ ...textStyle.small, fontWeight: '600', flexShrink: 1, color: target.line ? c.ink : c.amberText }}>{text}</Text>
      <SymbolView name="chevron.down" size={12} weight="semibold" tintColor={c.textSecondary} />
    </Pressable>
  );
}

export function AddTargetSheet({ target }: { target: AddTarget }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const { data, groupId, unitId, setId, todays, naming } = target;
  const label = { ...typography.label, color: c.muted } as const;
  const close = () => { setQuery(''); target.setOpen(false); };

  const rank = (id: string) => target.recent.get(id) ?? -1; // folders made on this screen count as newest
  const folders = [...data.folders].sort((a, b) => Number(b.id === groupId) - Number(a.id === groupId) || rank(a.id) - rank(b.id));
  const many = folders.length > CHIP_FOLDERS;
  const q = query.trim().toLowerCase();
  const matches = q ? folders.filter((g) => g.name.toLowerCase().includes(q)) : folders;
  const shown = matches.slice(0, CHIP_FOLDERS);

  const unitsN = data.units?.length ?? 0;
  const setsN = data.sets?.length ?? 0;
  const otherSets = (data.sets ?? []).filter((x) => x.id !== todays?.id).reverse(); // newest first
  const newUnit = () => Alert.prompt(t('New unit', '새 단원'), t('For example “Unit 3” or “3과”.', '예: “3과” 또는 “Unit 3”.'), [
    { text: t('Cancel', '취소'), style: 'cancel' },
    { text: t('Add', '추가'), onPress: (name?: string) => { if (name?.trim() && groupId) target.chooseUnit(addUnit(groupId, name).id); } },
  ], 'plain-text', t(`Unit ${unitsN + 1}`, `${unitsN + 1}과`));
  const newSet = () => Alert.prompt(t('New set', '새 세트'), t('For example “Day 3” or “p. 42–45”. Words you add next go into it.', '예: “3일차” 또는 “42–45쪽”. 다음에 추가하는 단어가 여기에 들어가요.'), [
    { text: t('Cancel', '취소'), style: 'cancel' },
    { text: t('Add', '추가'), onPress: (name?: string) => { if (unitId) target.chooseSet(addSet(unitId, name).id); } },
  ], 'plain-text', t(`Set ${setsN + 1}`, `세트 ${setsN + 1}`));

  return (
    <Modal visible={target.open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={close}>
      <AuroraBackground variant="session">
        <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="never" automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          contentContainerStyle={{ padding: 20, gap: 14 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ ...typography.title, flex: 1, color: c.ink }}>{t('Add to', '추가할 곳')}</Text>
            <CloseButton c={c} onPress={close} />
          </View>

          <Text style={label}>{t('FOLDER', '폴더')}</Text>
          {many && (
            <TextInput value={query} onChangeText={setQuery} placeholder={t('Search folders', '폴더 검색')} placeholderTextColor={c.muted} autoCorrect={false} clearButtonMode="while-editing"
              accessibilityLabel={t('Search folders', '폴더 검색')} style={[glassInput(c), { ...textStyle.small, paddingVertical: 10 }]} />
          )}
          <Chips>
            {shown.map((g) => <Chip key={g.id} text={g.name} on={!naming && g.id === groupId} onPress={() => { target.chooseFolder(g.id); setQuery(''); }} />)}
            <Chip plus text={t('New folder', '새 폴더')} on={naming} onPress={() => target.setNewName(target.newName ?? '')} />
          </Chips>
          {q && !matches.length ? <Text style={{ ...textStyle.small, color: c.muted }}>{t('No folder matches.', '맞는 폴더가 없어요.')}</Text> : null}
          {matches.length > shown.length && (
            <Text style={{ ...textStyle.note, color: c.muted }}>{t(`Search to find the other ${matches.length - shown.length}.`, `검색해서 나머지 ${matches.length - shown.length}개를 찾으세요.`)}</Text>
          )}
          {naming && (
            <View style={[glassCard(c), { padding: 12 }]}>
              <TextInput value={target.newName ?? ''} onChangeText={target.setNewName} autoFocus returnKeyType="done" onSubmitEditing={() => { if (target.newName?.trim()) close(); }}
                placeholder={t('New folder name, e.g. 여행 표현', '새 폴더 이름, 예: 여행 표현')} placeholderTextColor={c.muted} accessibilityLabel={t('New folder name', '새 폴더 이름')} style={[glassInput(c), textStyle.small]} />
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('It’s made when you add the first word.', '첫 단어를 추가할 때 만들어져요.')}</Text>
            </View>
          )}

          {!naming && data.units && (
            <>
              <Text style={label}>{t('UNIT', '단원')}</Text>
              <Chips>
                {data.units.map((u) => <Chip key={u.id} text={u.book ? `${u.book} · ${u.name}` : u.name} on={u.id === unitId} onPress={() => target.chooseUnit(u.id)} />)}
                <Chip text={t('No unit', '단원 없음')} on={unitId === null} onPress={() => target.chooseUnit(null)} />
                <Chip plus text={t('New unit', '새 단원')} on={false} onPress={newUnit} />
              </Chips>
            </>
          )}

          {!naming && data.sets && (
            <>
              <Text style={label}>{t('HOMEWORK SET', '숙제 세트')}</Text>
              <Chips>
                <Chip text={todays ? t(`${todays.name} · today`, `${todays.name} · 오늘`) : t(`Set ${setsN + 1} · today`, `세트 ${setsN + 1} · 오늘`)} on={!setId} onPress={() => target.chooseSet('today')} />
                {otherSets.map((x) => <Chip key={x.id} text={x.name} on={x.id === setId} onPress={() => target.chooseSet(x.id)} />)}
                <Chip plus text={t('New set', '새 세트')} on={false} onPress={newSet} />
              </Chips>
            </>
          )}
        </ScrollView>
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16) }}>
          <GlowButton label={t('Done', '완료')} onPress={close} disabled={!target.line} />
        </View>
      </AuroraBackground>
    </Modal>
  );
}

const Chips = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;

function Chip({ text, on, onPress, plus = false }: { text: string; on: boolean; onPress: () => void; plus?: boolean }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={({ pressed }) => [chipStyle(c, on), { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, minHeight: 40, opacity: pressed ? 0.7 : 1, ...(plus && !on ? { borderStyle: 'dashed' } : null) }]}>
      {plus && <SymbolView name="plus" size={12} tintColor={on ? c.ink : c.textSecondary} />}
      <Text style={{ ...chipText(c, on), flexShrink: 1 }}>{text}</Text>
    </Pressable>
  );
}
