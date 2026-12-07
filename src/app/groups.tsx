import { useCallback, useState } from 'react';
import { UndoToast } from '../components/undo-toast';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { useTheme } from '../constants/colors';
import { groupSummaries } from '../lib/stats';
import { GroupCard } from '../components/group-card';

// Every group, with search (Home only shows the top few). Same order as Home:
// groups with due words first, then the most recently studied or added.
export default function AllGroupsScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(() => groupSummaries());
  const refresh = useCallback(() => setGroups(groupSummaries()), []);
  useFocusEffect(refresh);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 10, gap: 12, backgroundColor: c.background }}>
        <Pressable onPress={() => nav.back()} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <SymbolView name="chevron.left" size={16} tintColor={c.ink} />
          <Text style={{ color: c.ink, fontSize: 16 }}>Home</Text>
        </Pressable>
        <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>All groups ({groups.length})</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderColor: c.border, borderRadius: 12, paddingHorizontal: 12 }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={c.textSecondary} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search groups" placeholderTextColor={c.textSecondary}
            autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search"
            style={{ flex: 1, paddingVertical: 11, fontSize: 16, color: c.ink }} />
        </View>
      </View>
      <FlatList
        data={shown}
        keyExtractor={(g) => g.id}
        renderItem={({ item }) => <GroupCard g={item} c={c} />}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 24 + insets.bottom }}
        ListEmptyComponent={<Text style={{ fontSize: 15, color: c.textSecondary }}>No group matches “{query.trim()}”.</Text>}
      />
      <UndoToast onUndo={refresh} />
    </View>
  );
}
