import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, ScrollView, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import type { Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import type { Word } from '../data/words';
import { CHECKPOINTS, earnedGear } from '../lib/exam-projection';
import { examStatus } from '../lib/exam-status';
import { daysUntil, examWhen, examWords, nextExamFor } from '../lib/exams';
import { growth, growthLabel } from '../lib/growth';
import { finishedHomework } from '../lib/homework';
import { nav } from '../lib/nav';
import { streak } from '../lib/streak';
import { nightFinished } from '../lib/tonight-summary';
import { nextHref, today } from '../lib/today';
import { getSet, listUnits } from '../lib/user-words';
import { writeHref } from '../lib/writing';
import { t as tr } from '../lib/i18n';
import { AuroraBackground } from './glass/aurora-background';
import { Glass } from './glass/glass';
import { GlowButton } from './glass/glow-button';
import { Flame } from './home/header-pills';
import { TonightSummary } from './tonight-summary';
import { StepLine, useStepMoment } from './home/step-moment';
import { Training } from './home/training';
import { PlantWatering } from './home/watering';
import { Text, AnimatedText } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The homework done screen (a real homework set, not a tricky-words or exam session):
// 1. the homework hit: the warrior lands it on the dummy's gold segment (or the gold drop falls into
//    the pot); if it was tonight's last task, the dummy falls right here.
// 2. what it earned, as gains: words done, minutes, tricky words caught, and for an exam within a
//    week "Quiz Fri: 8 of 12 words practised".
// 3. one next step: "Next: Tricky words" (tonight's next task) or "All done tonight ✓" + the streak.

export function HomeworkMoment({ groupId, pileKey, title, wordsDone, minutes, tricky, onAgain }: {
  groupId: string;
  pileKey: string;        // the set id (or unit / none) this homework was for
  title: string;          // "Set 2 · Unit 5"
  wordsDone: number;
  minutes: number;
  tricky: Word[];
  onAgain: () => void;    // go through the tricky words again
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  // Worked out once, when the screen appears (the session is already saved as finished)
  const [data] = useState(() => {
    const t = today();
    const g = growth();
    const ex = examStatus();
    const buds = ex ? earnedGear(ex.earned) : null;
    // The nearest exam within a week that covers this set's unit
    const set = getSet(pileKey);
    const unit = set ? listUnits(groupId).find((u) => u.id === set.unitId) ?? null
      : listUnits(groupId).find((u) => u.id === pileKey) ?? null;
    const exam = unit ? nextExamFor(groupId, unit) : null;
    let examLine: string | null = null;
    if (exam && exam.date !== null && daysUntil(exam.date) <= 7) {
      const words = examWords(exam);
      const done = finishedHomework();
      const n = words.filter((w) => done.has(w.id)).length;
      if (words.length) examLine = tr(`${examWhen(exam)}: ${n} of ${words.length} words practised`, `${examWhen(exam)}: 단어 ${words.length}개 중 ${n}개 연습`);
    }
    return { t, g, buds, examLine, summary: nightFinished(), streakDays: t.finished ? streak().days : 0 };
  });
  const { t, g, buds } = data;
  const warrior = g.companion === 'warrior';
  const gear = buds ? CHECKPOINTS.filter((_, i) => buds[i]).map((cp) => cp.key) : [];
  const [pop] = useState(() => new Animated.Value(1));
  const [landed, setLanded] = useState(false);
  const [flame] = useState(() => new Animated.Value(0));

  // Tonight's last task: a growth step reached in stage 1 plays after the hit / drop (or after 2.5 s when
  // there was nothing left to land)
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(timer);
  }, []);
  const stepMoment = useStepMoment(g, data.summary && (landed || waited), pop, { delay: 500 });

  // The title springs in with a success tap; the streak chip pops once the hit / drop has landed
  const [titleIn] = useState(() => new Animated.Value(0.85));
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { titleIn.setValue(1); return; }
      Animated.spring(titleIn, { toValue: 1, useNativeDriver: true, damping: 10, stiffness: 180 }).start();
    });
  }, [titleIn]);
  useEffect(() => {
    if (!landed || !data.streakDays) return;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { flame.setValue(1); return; }
      Animated.spring(flame, { toValue: 1, useNativeDriver: true, damping: 8, stiffness: 200 }).start();
    });
  }, [landed, data.streakDays, flame]);

  const next = t.next;
  const allDone = t.finished;
  const [writeLink] = useState(() => writeHref(groupId, pileKey));
  function goNext() {
    const href = nextHref(next); // the same step as Home's Continue
    if (href) nav.replace(href);
    else nav.back();
  }
  const nextLabel = next.kind === 'done' ? (allDone ? tr('All done tonight ✓', '오늘 밤 할 일 끝 ✓') : tr('Done', '완료'))
    : next.kind === 'wave' ? `${next.title} · ${next.detail.split(' · ').pop()}`
    : next.title;

  const chip = (text: string, good = false) => (
    <View key={text} style={{
      paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: 1,
      backgroundColor: good ? c.goodBg : c.glassFill, borderColor: good ? c.goodEdge : c.glassEdge,
    }}>
      <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: good ? c.goodText : c.textSecondary }}>{text}</Text>
    </View>
  );

  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
        <ScrollView contentContainerStyle={{ alignItems: 'center', gap: 8, paddingBottom: 16 }}>
          <AnimatedText accessibilityRole="header" style={{
            ...textStyle.title, letterSpacing: -0.5, color: c.ink, textAlign: 'center', transform: [{ scale: titleIn }],
          }}>{tr('Homework done ✓', '숙제 끝 ✓')}</AnimatedText>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {title} · {allDone
              ? (warrior ? tr('that was the last hit tonight.', '오늘 밤 마지막 한 방이었어요.') : tr('the sun is out and everything’s watered.', '해가 뜨고 물도 다 줬어요.'))
              : (warrior ? tr('a big hit landed.', '큰 한 방이 들어갔어요.') : tr('the sun came out for your plant.', '식물에 해가 떴어요.'))}
          </Text>

          {/* 1. The homework hit / drop */}
          <Glass radius={36} style={{ marginTop: 10, width: 320, height: 250, alignItems: 'center', justifyContent: 'center' }}>
            <View accessible accessibilityLabel={growthLabel({ ...g, step: stepMoment.step })}>
            {warrior ? (
              <Training parts={t.scene} done={t.sceneDone} stage={g.stage} belt={stepMoment.step} pop={pop} scale={1.1}
                boss={!!buds} gear={gear} finished={t.finished} onLanded={() => setLanded(true)} />
            ) : (
              <PlantWatering parts={t.scene} done={t.sceneDone} art={g.art} step={stepMoment.step} tree={g.stage === 5} pop={pop} scale={1.1}
                buds={buds} budKind={g.stage <= 2 ? 'dew' : 'bud'} onLanded={() => setLanded(true)} />
            )}
            </View>
          </Glass>
          {data.summary && <StepLine line={stepMoment.line} on={stepMoment.on} />}

          {/* 2. What it earned (tonight's last task: the What tonight did card instead of "N words done") */}
          {data.summary && <View style={{ alignSelf: 'stretch', marginTop: 10 }}><TonightSummary /></View>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 }}>
            {!data.summary && chip(tr(`${wordsDone} ${wordsDone === 1 ? 'word' : 'words'} done`, `단어 ${wordsDone}개 끝`), true)}
            {chip(tr(`${minutes} min`, `${minutes}분`))}
            {tricky.length > 0 && chip(tr(`${tricky.length} tricky ${tricky.length === 1 ? 'word' : 'words'} caught`, `어려운 단어 ${tricky.length}개 찾음`))}
            {data.examLine && chip(data.examLine)}
          </View>
          {data.streakDays > 0 && (
            <Animated.View style={{
              flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingHorizontal: 12, paddingVertical: 6,
              borderRadius: 14, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip,
              opacity: flame, transform: [{ scale: flame.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
            }}>
              <Flame size={18} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr(`${data.streakDays}-day streak`, `${data.streakDays}일 연속`)}</Text>
            </Animated.View>
          )}

          {/* Tricky words, with hanja hints */}
          {tricky.length > 0 && (
            <Glass radius={22} blur={false} style={{ alignSelf: 'stretch', padding: 14, gap: 10, marginTop: 12 }}>
              <Text style={{ ...typography.label, color: c.muted }}>{tr('Tricky words', '어려운 단어')} ({tricky.length})</Text>
              {tricky.map((w) => (
                <Pressable key={w.id} onPress={() => nav.push({ pathname: '/hints', params: { ids: w.id } })}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{w.word}</Text>
                  <Text style={{ ...textStyle.small, color: c.textSecondary, flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>{w.meaning}</Text>
                  <SymbolView name="lightbulb" size={15} tintColor={c.textSecondary} />
                </Pressable>
              ))}
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr('You pressed Repeat or Hard on these at least twice.', '이 단어들에서 다시나 어려움을 두 번 이상 눌렀어요.')}</Text>
            </Glass>
          )}
        </ScrollView>

        {/* 3. One next step */}
        <View style={{ gap: 8 }}>
          <GlowButton label={nextLabel} size="lg" onPress={goNext} />
          {tricky.length > 0 && (
            <Pressable onPress={onAgain} accessibilityRole="button"
              style={({ pressed }) => ({ alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Go through tricky words again', '어려운 단어 다시 하기')}</Text>
            </Pressable>
          )}
          {/* Write a few sentences with tonight's words (course setting Write words from) */}
          {writeLink && (
            <Pressable onPress={() => nav.replace(writeLink as Href)} accessibilityRole="button" hitSlop={8}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 4 }}>
              <SymbolView name="pencil" size={13} tintColor={c.textSecondary} />
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Write with these words', '이 단어로 글쓰기')}</Text>
            </Pressable>
          )}
          {next.kind !== 'done' && (
            <Pressable onPress={() => nav.back()} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Done for now', '여기까지 할게요')}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </AuroraBackground>
  );
}
