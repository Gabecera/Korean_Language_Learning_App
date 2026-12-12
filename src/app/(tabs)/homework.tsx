import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { primaryButton, primaryText, radius, useTheme } from '../../constants/colors';
import { startSession, tonight, unitWords } from '../../lib/homework';
import { nav } from '../../lib/nav';

// The Homework tab (screen 3). Part 1 stub: tonight's homework with one button.
// The full design (due day badge, progress, Coming up list) comes in Part 4.
export default function HomeworkTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [hw, setHw] = useState(() => tonight());
  useFocusEffect(useCallback(() => setHw(tonight()), []));

  // Same as Home's Tonight card: resume, or start the set
  function start() {
    if (!hw) return;
    const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
    nav.push({ pathname: '/review', params: { mode: 'homework', group: hw.groupId, unit: hw.unitId, session } });
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top + 12, paddingHorizontal: 16, gap: 20 }}>
      <Text style={{ fontSize: 32, fontWeight: '700', color: c.ink }}>Homework</Text>
      <View style={{ backgroundColor: c.surface, borderRadius: radius.card, borderCurve: 'continuous', borderWidth: 1, borderColor: c.border, padding: 24, gap: 8 }}>
        {hw ? (
          <>
            {hw.examLabel && <Text style={{ fontSize: 13, fontWeight: '600', color: c.accent }}>{hw.examLabel}</Text>}
            <Text style={{ fontSize: 24, fontWeight: '700', color: c.ink }}>{hw.title}</Text>
            <Text style={{ fontSize: 15, color: c.textSecondary, marginBottom: 16 }}>
              {hw.sessionId ? `${hw.words} words left` : `${hw.words} new words`} · about {hw.minutes} min
            </Text>
            <Pressable onPress={start} accessibilityRole="button" style={primaryButton(c)}>
              <Text style={primaryText(c)}>{hw.sessionId ? 'Continue homework' : 'Start homework'}</Text>
            </Pressable>
          </>
        ) : (
          <Text style={{ fontSize: 17, color: c.textSecondary }}>No homework tonight.</Text>
        )}
      </View>
    </View>
  );
}
