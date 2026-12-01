import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { nav } from '../../lib/nav';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../../constants/colors';
import { variantsFor } from '../../lib/server-audio';
import { getGroups, originalWord } from '../../lib/groups';
import { deleteUserGroup, isUserGroup } from '../../lib/user-words';

export default function GroupScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [groups, setGroups] = useState(() => getGroups());
  useFocusEffect(useCallback(() => { setGroups(getGroups()); }, []));
  const group = groups.find((g) => g.id === id);
  // Scroll position, for the top bar's line and small title
  const [scrolled, setScrolled] = useState(false);
  const [pastTitle, setPastTitle] = useState(false);

  if (!group) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: c.background }}>
        <Text style={{ color: c.ink, fontSize: 17 }}>This group no longer exists.</Text>
        <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>Back</Text></Pressable>
      </View>
    );
  }

  // Recorded voices only match if the word and sentence haven't been edited
  const voiceLabel = (w: (typeof group.words)[number]) => {
    const o = originalWord(w.id);
    const voices = variantsFor(w.id).length;
    const recorded = voices > 0;
    if (!recorded) return 'Phone voice';
    if (o && (o.word !== w.word || o.sentenceKo !== w.sentenceKo)) return 'Edited · some parts use phone voice';
    return `${voices} voices`;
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

      <FlatList
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 8, paddingBottom: 48 + insets.bottom }}
        data={group.words}
        keyExtractor={(w) => w.id}
        scrollEventThrottle={16}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          setScrolled(y > 2);
          setPastTitle(y > 44); // the big title is about this tall
        }}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 8 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>{group.name}</Text>
              <Text style={{ fontSize: 14, color: c.textSecondary }}>{group.words.length} words · tap a word to edit or delete it</Text>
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
          </View>
        }
        renderItem={({ item: w }) => (
          <Pressable onPress={() => nav.push({ pathname: '/edit-word', params: { id: w.id } })}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{w.word}</Text>
              <Text style={{ fontSize: 13, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
              <Text style={{ fontSize: 11, color: c.textSecondary }}>{voiceLabel(w)}</Text>
            </View>
            <SymbolView name="pencil" size={16} tintColor={c.textSecondary} />
          </Pressable>
        )}
        ListEmptyComponent={<Text style={{ color: c.textSecondary, fontSize: 15 }}>No words yet. Tap Add words.</Text>}
        ListFooterComponent={
          isUserGroup(group.id) ? (
            <Pressable style={{ alignItems: 'center', paddingVertical: 20 }} onPress={() =>
              Alert.alert('Delete group?', `Delete ${group.name}, its ${group.words.length} words and their progress? This can't be undone.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => { deleteUserGroup(group.id); nav.back(); } },
              ])}>
              <Text style={{ color: c.error, fontWeight: '600' }}>Delete this group</Text>
            </Pressable>
          ) : undefined
        }
      />
    </View>
  );
}
