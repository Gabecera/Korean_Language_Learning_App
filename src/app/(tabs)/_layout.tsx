import { Tabs } from 'expo-router';

import { AuroraBackground } from '../../components/glass/aurora-background';
import { PillTabBar } from '../../components/tab-bar';

// The tab bar: Home · Review · Homework · Exams · Groups, plus a round + (components/tab-bar.tsx).
// A custom bar instead of NativeTabs: the design's pill + separate + button can't be drawn with the
// system tab bar, and the + opens a menu rather than a tab.
// Other screens (review session, add words, settings, progress, a group's page…) open on top from the root stack.
// Glass redesign Part 2: one aurora behind every tab and the bar (screens are transparent), so the bar floats.
export default function TabsLayout() {
  return (
    <AuroraBackground>
    <Tabs tabBar={(props) => <PillTabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="review-tab" options={{ title: 'Review' }} />
      <Tabs.Screen name="homework" options={{ title: 'Homework' }} />
      <Tabs.Screen name="exams" options={{ title: 'Exams' }} />
      <Tabs.Screen name="groups" options={{ title: 'Groups' }} />
    </Tabs>
    </AuroraBackground>
  );
}
