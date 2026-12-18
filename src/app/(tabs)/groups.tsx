import { useCallback, useState } from 'react';
import { UndoToast } from '../../components/undo-toast';
import { SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../../constants/colors';
import { groupSummaries } from '../../lib/stats';
import { GroupCard } from '../../components/group-card';
import { groupOffline, useOfflineSnapshot } from '../../components/offline-status';
import { t } from '../../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// The Library tab (glass Part 4a): every group as a solid glass card, with a glass search field.
// Courses (units or exams) first, then plain word groups, each most recently studied or added first.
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
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Library', '보관함')} <Text style={{ color: c.muted }}>{groups.length}</Text></Text>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 22,
          borderCurve: 'continuous', backgroundColor: c.glassFill, boxShadow: c.glassShadow, paddingHorizontal: 14, height: 44,
        }}>
          <SymbolView name="magnifyingglass" size={16} tintColor={c.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t('Search your library', '보관함 검색')} placeholderTextColor={c.muted}
            autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search"
            style={{ ...textStyle.small, flex: 1, height: 44, color: c.ink }} />
        </View>
      </View>
      <SectionList
        sections={[
          { key: 'courses', title: t('Courses', '과정'), data: shown.filter((g) => g.course) },
          { key: 'groups', title: t('Folders', '폴더'), data: shown.filter((g) => !g.course) },
        ].filter((s) => s.data.length > 0)}
        keyExtractor={(g) => g.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text style={{ ...typography.label, color: c.muted, paddingTop: section.key === 'courses' ? 0 : 22, paddingBottom: 10 }}>
            {section.title} · {section.data.length}
          </Text>
        )}
        renderItem={({ item }) => <GroupCard g={item} c={c} offline={groupOffline(item.id, offline)} />}
        extraData={offline}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 24 }}
        ListEmptyComponent={<Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`Nothing matches “${query.trim()}”.`, `“${query.trim()}”에 맞는 것이 없어요.`)}</Text>}
      />
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}
