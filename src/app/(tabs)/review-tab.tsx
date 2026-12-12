import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { primaryButton, primaryText, useTheme } from '../../constants/colors';
import { nav } from '../../lib/nav';

// The Review tab (screen 18). Part 1 stub: the real wave list comes in Part 4.
// For now its one button starts Today's review (review.tsx), same as Home.
export default function ReviewTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 6 }}>
      <Text style={{ fontSize: 32, fontWeight: '700', color: c.ink }}>Review</Text>
      <Text style={{ fontSize: 15, color: c.textSecondary, marginBottom: 20 }}>Tonight · hardest first</Text>
      <Pressable onPress={() => nav.push('/review')} accessibilityRole="button" style={primaryButton(c)}>
        <Text style={primaryText(c)}>Continue</Text>
      </Pressable>
    </View>
  );
}
