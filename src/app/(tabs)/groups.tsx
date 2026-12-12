import { useCallback, useState } from 'react';
import { UndoToast } from '../../components/undo-toast';
import { FlatList, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../../constants/colors';
import { groupSummaries } from '../../lib/stats';
import { GroupCard } from '../../components/group-card';
import { groupOffline, useOfflineSnapshot } from '../../components/offline-status';

// The Groups tab (glass Part 4a): every group as a solid glass card, with a glass search field.
// Order: the most recently studied or added first.
export default function AllGroupsScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(() => groupSummaries());
  const refresh = useCallback(() => setGroups(groupSummaries()), []);
  useFocusEffect(refresh);
  const offline = useOfflineSnapshot();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 10, gap: 12 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Groups <Text style={{ color: c.muted }}>{groups.length}</Text></Text>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 22,
          borderCurve: 'continuous', backgroundColor: c.glassFill, boxShadow: c.glassShadow, paddingHorizontal: 14, height: 44,
        }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={c.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder="Search groups" placeholderTextColor={c.muted}
            autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search"
            style={{ flex: 1, height: 44, fontSize: 16, color: c.ink }} />
        </View>
      </View>
      <FlatList
        data={shown}
        keyExtractor={(g) => g.id}
        renderItem={({ item }) => <GroupCard g={item} c={c} offline={groupOffline(item.id, offline)} />}
        extraData={offline}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 24 }}
        ListEmptyComponent={<Text style={{ fontSize: 15, color: c.textSecondary }}>No group matches “{query.trim()}”.</Text>}
      />
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}
