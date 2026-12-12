import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { primaryButton, primaryText, useTheme } from '../../constants/colors';
import { nav } from '../../lib/nav';

// The Add sheets from the + menu (screens 7–10): Set, Homework, Quiz, Group.
// Part 1 stub: the layout every Add sheet shares (Cancel, centered title, one button pinned at the
// bottom with a short note above it). The real fields come in Part 5.
const TITLES: Record<string, { title: string; button: string }> = {
  set: { title: 'New set', button: 'Create set' },
  homework: { title: 'Add homework', button: 'Add homework' },
  quiz: { title: 'Add quiz', button: 'Add quiz' },
  group: { title: 'New group', button: 'Create group' },
};

export default function AddSheet() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const t = TITLES[kind] ?? { title: 'Add', button: 'Add' };
  return (
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: 20, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32 }}>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityRole="button" style={{ zIndex: 1 }}>
          <Text style={{ fontSize: 17, color: c.textSecondary }}>Cancel</Text>
        </Pressable>
        <Text accessibilityRole="header" style={{ position: 'absolute', left: 0, right: 0, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink }}>{t.title}</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 15, color: c.muted, textAlign: 'center' }}>This sheet is coming soon.</Text>
      </View>
      <Text style={{ fontSize: 13, color: c.muted, textAlign: 'center', marginBottom: 12 }}>Not built yet.</Text>
      <Pressable disabled accessibilityRole="button" accessibilityState={{ disabled: true }} style={primaryButton(c, true)}>
        <Text style={primaryText(c)}>{t.button}</Text>
      </Pressable>
    </View>
  );
}
