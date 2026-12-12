import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme, type Theme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { AuroraBackground } from '../glass/aurora-background';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { TRACKS } from '../track-picker';
import { UndoToast } from '../undo-toast';
import { OfflineLine, useOfflineSnapshot, wordsOffline } from '../offline-status';
import { getGroups, originalWord } from '../../lib/groups';
import { variantsFor } from '../../lib/server-audio';
import { finishedHomework, openSession, startSession } from '../../lib/homework';
import { masteredWords } from '../../lib/mastery';
import { nav } from '../../lib/nav';
import { dismissUndo } from '../../lib/undo';
import { isUserGroup, listGroupSets, listUnits } from '../../lib/user-words';
import { moveTo, setMenu, trackMenu, type CourseCtx } from '../../lib/course-menus';

// The words of one homework set, of "No unit", or of the whole group (docs/plans/course-path.md).
// The editing that used to crowd the course page lives here: tap a word to edit it, hold to move it,
// Select → Track… / Move n to…. Opened from a set card on the course path (/set/<id>?group=),
// "Not in a unit" (/set/none?group=) and the All words tile (/set/all?group=). Built-in groups (no
// units) show this as their whole page.

export type WordsScope = string; // a set id, 'none' or 'all'

const rowStyle = (c: Theme) => ({
  borderRadius: 20, borderCurve: 'continuous' as const, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill,
});

export function WordsScreen({ groupId, scope }: { groupId: string; scope: WordsScope }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(() => getGroups());
  const [units, setUnits] = useState(() => listUnits(groupId));
  const [sets, setSets] = useState(() => listGroupSets(groupId));
  const [finished, setFinished] = useState(() => finishedHomework());
  const [mastered, setMastered] = useState(() => masteredWords());
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pastTitle, setPastTitle] = useState(false);
  const offline = useOfflineSnapshot();
  const refresh = useCallback(() => {
    setGroups(getGroups()); setUnits(listUnits(groupId)); setSets(listGroupSets(groupId)); setFinished(finishedHomework()); setMastered(masteredWords());
  }, [groupId]);
  useFocusEffect(refresh);

  const group = groups.find((g) => g.id === groupId);
  const set = sets.find((x) => x.id === scope) ?? null;
  if (!group || (scope !== 'all' && scope !== 'none' && !set)) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ color: c.ink, fontSize: 17 }}>This list no longer exists.</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>Back</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }

  const userGroup = isUserGroup(group.id);
  const ctx: CourseCtx = { group, units, sets, refresh };
  const unit = set ? units.find((u) => u.id === set.unitId) ?? null : null;
  const words: Word[] = set ? group.words.filter((w) => w.setId === set.id)
    : scope === 'none' ? group.words.filter((w) => !w.unitId || !units.some((u) => u.id === w.unitId))
    : group.words;
  const homeworkWords = words.filter((w) => w.track !== 'known');
  const doneCount = homeworkWords.filter((w) => finished.has(w.id)).length;
  const hwDone = homeworkWords.length > 0 && doneCount === homeworkWords.length;
  const key = set ? set.id : 'none';
  const open = scope !== 'all' ? openSession(group.id, key) : null;
  const resume = !!open && open.state.queue.length > 0;

  const title = set ? set.name : scope === 'none' ? 'Not in a unit' : scope === 'all' && units.length ? 'All words' : group.name;
  const back = set && unit ? unit.name : scope === 'all' && !units.length ? 'Back' : group.name;
  const subtitle = set
    ? `${new Date(set.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${words.length} word${words.length === 1 ? '' : 's'}`
      + (homeworkWords.length ? ` · ${doneCount} of ${homeworkWords.length} through homework` : '')
    : `${words.length} word${words.length === 1 ? '' : 's'}${scope === 'all' && units.length ? ` · ${group.name}` : ''}`;

  // Homework for this set ('none' = words with no unit): resume, or start fresh
  function homework() {
    const go = (session: string) => nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session } });
    const fresh = () => go(startSession(group!.id, key, homeworkWords.map((w) => w.id)));
    if (!resume) return fresh();
    go(open!.id);
  }
  function homeworkAgain() {
    Alert.alert(`${title} homework again?`, 'Goes through every word once more, the way homework does.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start', onPress: () => nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session: startSession(group!.id, key, homeworkWords.map((w) => w.id)) } }) },
    ]);
  }

  // The one main button
  const main = scope === 'all'
    ? <GlowButton label={units.length ? 'Study all words' : 'Study this group'} icon="play.fill" size="lg" disabled={words.length === 0}
        onPress={() => nav.push({ pathname: '/review', params: { group: group.id } })} />
    : homeworkWords.length === 0 ? null
    : resume
      ? <GlowButton label={`Resume homework · ${open!.state.done.length} of ${open!.state.words.length}`} icon="arrow.clockwise" size="lg" onPress={homework} />
      : hwDone
        ? <GlowButton label="Homework done ✓ · do it again" icon="checkmark" size="lg" onPress={homeworkAgain} />
        : <GlowButton label={doneCount ? `Homework · ${homeworkWords.length - doneCount} to go` : 'Start homework'} icon="checklist" size="lg" onPress={homework} />;

  const voiceLabel = (w: Word) => {
    const o = originalWord(w.id);
    const voices = variantsFor(w.id).length;
    if (voices === 0) return 'Phone voice';
    if (o && (o.word !== w.word || o.sentenceKo !== w.sentenceKo)) return 'Edited · some parts use phone voice';
    return `${voices} voices`;
  };
  // In All words: where the word lives ("Unit 2 · Set 3")
  const placeOf = (w: Word) => {
    if (scope !== 'all' || !units.length) return null;
    const u = units.find((x) => x.id === w.unitId);
    if (!u) return 'Not in a unit';
    const s = sets.find((x) => x.id === w.setId);
    return s ? `${u.name} · ${s.name}` : u.name;
  };

  const toggle = (id: string) => setSelected((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const allTicked = words.length > 0 && words.every((w) => selected.has(w.id));
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };

  const wordRow = (w: Word) => {
    const on = selected.has(w.id);
    const place = placeOf(w);
    return (
      <Pressable
        onPress={() => (selecting ? toggle(w.id) : nav.push({ pathname: '/edit-word', params: { id: w.id } }))}
        onLongPress={userGroup && !selecting ? () => moveTo(ctx, [w.id], `Move ${w.word} to…`) : undefined}
        accessibilityHint={selecting ? undefined : userGroup ? 'Tap to edit, hold to move' : 'Tap to edit'}
        style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, opacity: pressed ? 0.7 : 1,
          ...(on ? { borderColor: c.goodEdge, backgroundColor: c.goodBg } : null) })}>
        {selecting && <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{w.word}</Text>
            {w.track && w.track !== 'keep' && (
              <View style={{ borderRadius: 6, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, paddingHorizontal: 6, paddingVertical: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: c.textSecondary }}>{TRACKS.find((t) => t.value === w.track)?.short}</Text>
              </View>
            )}
            {finished.has(w.id) && set && <SymbolView name="checkmark" size={11} weight="bold" tintColor={c.good} accessibilityLabel="Through homework" />}
            {mastered.has(w.id) && <Text style={{ fontSize: 11, fontWeight: '700', color: c.goodText }}>MASTERED ✓</Text>}
          </View>
          <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
          <Text style={{ fontSize: 11, color: c.textSecondary }}>{place ? `${place} · ` : ''}{voiceLabel(w)}</Text>
        </View>
        {!selecting && <SymbolView name="pencil" size={15} tintColor={c.muted} />}
      </Pressable>
    );
  };

  return (
    <AuroraBackground>
      {/* Top bar: glass back (with where you came from), a small title once scrolled, ⋯ for a set */}
      <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={`Back to ${back}`} hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 12, paddingRight: 14, maxWidth: 200 }}>
          <SymbolView name="chevron.left" size={15} weight="semibold" tintColor={c.ink} />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, fontSize: 15, fontWeight: '600', color: c.ink }}>{back}</Text>
        </Glass>
        <Text numberOfLines={1} pointerEvents="none" style={{ flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: c.ink, opacity: pastTitle ? 1 : 0 }}>
          {title}
        </Text>
        {set && userGroup ? (
          <Glass radius={20} onPress={() => setMenu(ctx, set, () => nav.back())} accessibilityRole="button" accessibilityLabel={`${set.name} options`} hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="ellipsis" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
        ) : (
          <Glass radius={20} onPress={() => nav.push({ pathname: '/add-words', params: { group: group.id, ...(unit ? { unit: unit.id } : {}) } })}
            accessibilityRole="button" accessibilityLabel="Add words" hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="plus" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
        )}
      </View>

      <FlatList
        data={words}
        keyExtractor={(w) => w.id}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: (selecting ? 110 : 48) + insets.bottom }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        scrollEventThrottle={16}
        onScroll={(e) => setPastTitle(e.nativeEvent.contentOffset.y > 44)}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 14 }}>
            <View style={{ gap: 3 }}>
              <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{title}</Text>
              <Text style={{ fontSize: 14, color: c.textSecondary }}>{subtitle}</Text>
              {!selecting && <OfflineLine status={wordsOffline(words.map((w) => w.id), offline)} c={c} />}
            </View>
            {!selecting && main}
            {userGroup && words.length > 0 && (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Pressable onPress={() => {
                  if (selecting) setSelected(allTicked ? new Set() : new Set(words.map((w) => w.id)));
                  else { setSelecting(true); dismissUndo(); }
                }} hitSlop={8} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name="checkmark.circle" size={13} tintColor={c.ink} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>
                    {!selecting ? 'Select' : allTicked ? 'Deselect all' : `Select all ${words.length}`}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => wordRow(item)}
        ListEmptyComponent={<Text style={{ color: c.textSecondary, fontSize: 15 }}>No words here yet. Tap + to add some.</Text>}
      />

      <UndoToast onUndo={refresh} hidden={selecting} />

      {/* Select mode: change the track of, or move, the ticked words */}
      {selecting && (
        <Glass radius={30} style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 8, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={stopSelecting} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Cancel</Text>
          </Pressable>
          <Pressable disabled={selected.size === 0} accessibilityRole="button"
            onPress={() => trackMenu(ctx, [...selected], `${selected.size} word${selected.size === 1 ? '' : 's'}: which track?`, stopSelecting)}
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: selected.size === 0 ? 0.4 : pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Track…</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <GlowButton label={selected.size === 0 ? 'Tick words' : `Move ${selected.size} to…`} disabled={selected.size === 0}
              onPress={() => moveTo(ctx, [...selected], `Move ${selected.size} word${selected.size === 1 ? '' : 's'} to…`, stopSelecting)} />
          </View>
        </Glass>
      )}
    </AuroraBackground>
  );
}
