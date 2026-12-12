import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../constants/colors';
import { AvatarButton } from '../../components/avatar-button';
import { UndoToast } from '../../components/undo-toast';
import { GrowthSection } from '../../components/home/growth-section';
import { DoneCard, NextCard } from '../../components/home/next-card';
import { growth } from '../../lib/growth';
import { prefetchHanja } from '../../lib/hanja';
import { prepareMasteryClips } from '../../lib/mastery';
import { nav } from '../../lib/nav';
import { skipQuizMisses, skipWarmup, startHomeworkHref, startWarmupHref, today } from '../../lib/today';
import { earnedGear } from '../../lib/exam-projection';
import { examStatus } from '../../lib/exam-status';
import { streak } from '../../lib/streak';
import { ExamPill, StreakPill } from '../../components/home/header-pills';

// Home (screen 14, docs/plans/simple-home-and-add.md): progress and what to do, nothing else.
// Date + avatar, the growing companion, today's waves as water drops, and the one Next thing.
// Groups are on the Groups tab, adding is under +, stats are in Progress (avatar).
export default function HomeScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [g, setG] = useState(() => growth());
  const [t, setT] = useState(() => today());
  const [exam, setExam] = useState(() => examStatus());
  const [st, setSt] = useState(() => streak()); // after today(), which marks a finished day

  // Fresh numbers every time Home appears (e.g. after a review)
  const refresh = useCallback(() => { setG(growth()); setT(today()); setExam(examStatus()); setSt(streak()); }, []);
  useFocusEffect(useCallback(() => { refresh(); void prefetchHanja(); void prepareMasteryClips(); }, [refresh]));

  const date = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const next = t.next;

  function go() {
    if (next.kind === 'done') return;
    if (next.kind === 'homework') {
      const href = startHomeworkHref();
      if (href) nav.push(href);
    } else if (next.kind === 'warmup') {
      const href = startWarmupHref(next.examId);
      if (href) nav.push(href);
    } else nav.push(next.href);
  }
  function skip() {
    if (next.kind === 'quiz') skipQuizMisses(next.examId);
    if (next.kind === 'warmup') skipWarmup(next.examId);
    refresh();
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 16, gap: 16 }}>
        {/* Date (or the exam pill inside an exam's window) · streak · avatar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {exam
            ? <ExamPill s={exam} onPress={() => nav.push({ pathname: '/exam-details', params: { id: exam.exam.id } })} />
            : <Text style={{ fontSize: 17, fontWeight: '600', color: c.textSecondary }}>{date}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <StreakPill s={st} />
            <AvatarButton />
          </View>
        </View>

        <GrowthSection g={g} meter={t.meter} wavesDone={t.wavesDone}
          buds={exam && exam.total > 0 ? earnedGear(exam.ready / exam.total) : null} />

        {/* Hugs the plant: no big empty gap (plan doc, Light mode). Today's waves are the can's drops above. */}
        <View style={{ gap: 16 }}>
          {next.kind === 'done' ? (
            <DoneCard optional={t.optional} onOpen={(o) => nav.push(o.href)} note={t.note}
              goOverAgain={t.goOverAgain ? () => nav.push(t.goOverAgain!) : null} />
          ) : (
            <NextCard step={next} onGo={go} onSkip={skip} note={t.note} />
          )}
        </View>
      </ScrollView>
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}
