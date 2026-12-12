import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../constants/colors';
import { AvatarButton } from '../../components/avatar-button';
import { UndoToast } from '../../components/undo-toast';
import { GrowthSection } from '../../components/home/growth-section';
import { TodayMeter } from '../../components/home/today-meter';
import { DoneCard, NextCard } from '../../components/home/next-card';
import { growth } from '../../lib/growth';
import { prefetchHanja } from '../../lib/hanja';
import { prepareMasteryClips } from '../../lib/mastery';
import { nav } from '../../lib/nav';
import { skipQuizMisses, startHomeworkHref, today } from '../../lib/today';

// Home (screen 14, docs/plans/simple-home-and-add.md): progress and what to do, nothing else.
// Date + avatar, the growing companion, today's waves as water drops, and the one Next thing.
// Groups are on the Groups tab, adding is under +, stats are in Progress (avatar).
export default function HomeScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [g, setG] = useState(() => growth());
  const [t, setT] = useState(() => today());

  // Fresh numbers every time Home appears (e.g. after a review)
  const refresh = useCallback(() => { setG(growth()); setT(today()); }, []);
  useFocusEffect(useCallback(() => { refresh(); void prefetchHanja(); void prepareMasteryClips(); }, [refresh]));

  const date = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const next = t.next;

  function go() {
    if (next.kind === 'done') return;
    if (next.kind === 'homework') {
      const href = startHomeworkHref();
      if (href) nav.push(href);
    } else nav.push(next.href);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 16, gap: 16, flexGrow: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.textSecondary }}>{date}</Text>
          <AvatarButton />
        </View>

        <GrowthSection g={g} />

        <View style={{ flex: 1, justifyContent: 'flex-end', gap: 16 }}>
          <TodayMeter parts={t.meter} done={t.wavesDone} />
          {next.kind === 'done' ? (
            <DoneCard optional={t.optional} onOpen={(o) => nav.push(o.href)}
              goOverAgain={t.goOverAgain ? () => nav.push(t.goOverAgain!) : null} />
          ) : (
            <NextCard step={next} onGo={go}
              onSkipQuiz={() => { if (next.kind === 'quiz') { skipQuizMisses(next.examId); refresh(); } }} />
          )}
        </View>
      </ScrollView>
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}
