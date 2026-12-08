import { useCallback, useState } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { UndoToast } from '../components/undo-toast';
import { getGroups } from '../lib/groups';
import { pileName } from '../lib/homework';
import { usesWord } from '../lib/korean-match';
import { nav } from '../lib/nav';
import { pushQueue } from '../lib/sync';
import { offerUndo } from '../lib/undo';
import { listUnits } from '../lib/user-words';
import { feedbackFor } from '../lib/writing-ai';
import { courseWriteHref, deleteEntry, listEntries, writeAgain, writeHref, type WritingEntry } from '../lib/writing';

// Your writing pieces for a course (/writing?group=) or one unit (&unit=): drafts first, then
// finished ones, newest first. Tap = continue a draft / read a finished piece; ⋯ = Write again, Delete (with Undo).

function day(t: number) {
  const d = new Date(t);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export default function WritingListScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { group: groupId, unit } = useLocalSearchParams<{ group: string; unit?: string }>();
  const [groupName] = useState(() => getGroups().find((g) => g.id === groupId)?.name ?? 'Course');
  const [unitName] = useState(() => (unit ? (unit === 'none' ? 'No unit' : listUnits(groupId).find((u) => u.id === unit)?.name ?? null) : null));
  const [entries, setEntries] = useState<WritingEntry[]>(() => listEntries(groupId, unit));
  const [newHref, setNewHref] = useState(() => (unit ? writeHref(groupId, unit) : courseWriteHref(groupId)));

  const refresh = useCallback(() => {
    setEntries(listEntries(groupId, unit));
    setNewHref(unit ? writeHref(groupId, unit) : courseWriteHref(groupId));
  }, [groupId, unit]);
  useFocusEffect(refresh);

  function menu(e: WritingEntry) {
    const finished = e.status !== 'draft';
    const options = finished ? ['Write again with these words', 'Delete', 'Cancel'] : ['Delete draft', 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { options, destructiveButtonIndex: finished ? 1 : 0, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (finished && i === 0) {
          const next = writeAgain(e.id);
          if (next) nav.push({ pathname: '/write', params: { entry: next.id } });
        } else if ((finished && i === 1) || (!finished && i === 0)) {
          const restore = deleteEntry(e.id);
          void pushQueue();
          offerUndo(finished ? 'Deleted piece' : 'Deleted draft', () => { restore(); void pushQueue(); refresh(); });
          refresh();
        }
      },
    );
  }

  const drafts = entries.filter((e) => e.status === 'draft');
  const done = entries.filter((e) => e.status !== 'draft');

  const row = (e: WritingEntry) => {
    const used = e.words.filter((w) => usesWord(e.text, w.word)).length;
    const notes = e.checks?.notes.filter((n) => n.level === 'error').length ?? 0;
    const firstLine = e.text.trim().split('\n')[0] || '(empty)';
    const level = e.status === 'checked' ? feedbackFor(e.id)?.level.topik : null;
    const details = [
      e.status === 'waiting' ? 'Waiting for AI check' : e.status === 'checked' ? `Checked${level ? ` · ${level}` : ''}` : null,
      `${used}/${e.words.length} words`,
      notes ? `${notes} style note${notes === 1 ? '' : 's'}` : null,
      `${Math.max(1, Math.round(e.secondsSpent / 60))} min`,
      e.style === 'haeyo' ? '해요체' : '한다체',
    ].filter(Boolean).join(' · ');
    return (
      <Pressable key={e.id} onPress={() => nav.push({ pathname: '/write', params: { entry: e.id } })}
        style={({ pressed }) => ({ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>
            {day(e.updatedAt)} · {pileName(e.groupId, e.scope) ?? 'Deleted set'}
          </Text>
          <Text style={{ fontSize: 16, color: c.ink, lineHeight: 22 }} numberOfLines={2}>{firstLine}</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>{details}</Text>
        </View>
        <Pressable onPress={() => menu(e)} hitSlop={10} accessibilityLabel="Options: write again, delete" style={{ paddingTop: 2 }}>
          <SymbolView name="ellipsis" size={18} tintColor={c.textSecondary} />
        </Pressable>
      </Pressable>
    );
  };

  const label = (t: string) => <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: c.textSecondary, marginTop: 8 }}>{t}</Text>;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>Writing</Text>
          <Text style={{ fontSize: 14, color: c.textSecondary }} numberOfLines={1}>{[unitName, groupName].filter(Boolean).join(' · ')}</Text>
        </View>
        <Pressable onPress={() => nav.back()} hitSlop={12} accessibilityLabel="Close">
          <SymbolView name="xmark" size={20} tintColor={c.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10, paddingBottom: insets.bottom + 80 }}>
        {newHref ? (
          <Pressable onPress={() => nav.push(newHref as Href)}
            style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingVertical: 14, borderRadius: 14, backgroundColor: c.ink, opacity: pressed ? 0.8 : 1 })}>
            <SymbolView name="pencil" size={15} tintColor={c.onInk} />
            <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>Write with your latest words</Text>
          </Pressable>
        ) : (
          <Text style={{ fontSize: 15, color: c.textSecondary }}>Add some words to this course to start writing.</Text>
        )}
        {drafts.length > 0 && label('DRAFTS')}
        {drafts.map(row)}
        {done.length > 0 && label('FINISHED')}
        {done.map(row)}
        {!entries.length && (
          <Text style={{ fontSize: 15, color: c.textSecondary, marginTop: 12 }}>
            Nothing written yet. Each piece uses a few of your words; chips turn green when you’ve used them.
          </Text>
        )}
      </ScrollView>
      <UndoToast onUndo={refresh} />
    </View>
  );
}
