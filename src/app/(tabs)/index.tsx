import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { AvatarButton } from '../../components/avatar-button';
import { UndoToast } from '../../components/undo-toast';
import { GrowthSection } from '../../components/home/growth-section';
import { DoneCard, NextCard } from '../../components/home/next-card';
import { growth } from '../../lib/growth';
import { prefetchHanja } from '../../lib/hanja';
import { prepareMasteryClips } from '../../lib/mastery';
import { nav } from '../../lib/nav';
import { homeOptional, nextHref, skipMock, skipQuizMisses, skipWarmup, today, type Today } from '../../lib/today';
import { tomorrowMinutes } from '../../lib/tonight-summary';
import { earnedGear, examHeadingShort } from '../../lib/exam-projection';
import { examStatus } from '../../lib/exam-status';
import { welcomeBack } from '../../lib/events';
import { getCompanionChosen, getUserName, getUserNameKo } from '../../lib/settings';
import { streak } from '../../lib/streak';
import { ExamPill, StreakPill } from '../../components/home/header-pills';
import { trophyToShow } from '../../lib/trophy';
import { MakeupLine } from '../../components/home/makeup-card';
import { GoalQuestion } from '../../components/home/goal-question';
import { PauseCard } from '../../components/home/pause-card';
import { NewCourseCard } from '../../components/course/new-course-card';
import { CourseEndCard } from '../../components/home/course-end-card';
import { ReminderQuestion } from '../../components/home/reminder-question';
import { reminderOffer } from '../../lib/reminder-plan';
import { rebuildReminders } from '../../lib/reminder';
import { homeMakeupLine, settleMakeups } from '../../lib/makeup';
import { pauseNews } from '../../lib/course-pause';
import { newCourseQuestion } from '../../lib/new-course';
import { noteGain } from '../../lib/daily-goal';
import { cramBelow, cramChip, cramToday, cramWords, settleCrams } from '../../lib/cram';
import { SymbolView } from 'expo-symbols';
import { daysUntil } from '../../lib/exams';
import { Glass } from '../../components/glass/glass';
import { isKo, t as tr } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The Done card's "Tomorrow: about 6 min"; worked out only when that card shows
const tomorrowFor = (t: Today) => (t.next.kind === 'done' ? tomorrowMinutes() : null);

const GAP = 12; // between the lines under the scene, the Next card and the tab bar (the scene keeps its own above it)

// Home (screen 14, docs/plans/simple-home-and-add.md): progress and what to do, nothing else.
// Date + avatar, the growing companion, today's waves as water drops, and the one Next thing.
// The top of the Next card and the Done card's "More choices" open the Tonight screen (app/tonight.tsx).
// Groups are on the Library tab, adding is under +, stats are in Progress (avatar).
// Glass look (Part 2, YourHome2.dc.html): the tabs' aurora behind, greeting, bigger plant, Next card at the bottom.
export default function HomeScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [g, setG] = useState(() => growth());
  const [t, setT] = useState(() => today());
  const [tomorrowMin, setTomorrowMin] = useState(() => tomorrowFor(t));
  const [exam, setExam] = useState(() => examStatus());
  const [st, setSt] = useState(() => streak()); // after today(), which marks a finished day
  const [name, setName] = useState(() => ({ en: getUserName(), ko: getUserNameKo() }));
  const [back, setBack] = useState(() => !!welcomeBack()); // the first day after away days
  const [makeup, setMakeup] = useState(() => homeMakeupLine()); // a missed day spread over 3 nights (study schedule Batch 5)

  const [newCourse, setNewCourse] = useState(() => newCourseQuestion()); // a course just started: "Pause your other courses?", once
  const [pause, setPause] = useState(() => pauseNews()); // a textbook course holds the other lists' new words back: said once

  const [offer, setOffer] = useState(() => reminderOffer()); // "Remind you every day at 7:30 PM?", asked once

  const [play, setPlay] = useState(false); // Home is on screen with nothing opening over it: a growth step may play

  // Fresh numbers every time Home appears (e.g. after a review, or a name typed in Settings)
  const refresh = useCallback(() => {
    settleMakeups(); // a lone missed day is spread; a finished make-up fills its day in, before the streak is read
    settleCrams(); // words crammed for an exam that's over come back within 3 days
    const now = today();
    setG(growth()); setT(now); setTomorrowMin(tomorrowFor(now)); setExam(examStatus()); setSt(streak()); setBack(!!welcomeBack()); setMakeup(homeMakeupLine()); setOffer(reminderOffer()); setPause(pauseNews()); setNewCourse(newCourseQuestion());
    setName({ en: getUserName(), ko: getUserNameKo() });
  }, []);
  useFocusEffect(useCallback(() => {
    refresh(); void prefetchHanja(); void prepareMasteryClips();
    setTimeout(rebuildReminders, 1000); // the next 7 days' reminders, once Home has settled
    setTimeout(() => noteGain(), 0); // today's exam points (Progress's THIS WEEK), after the screen appears
    // "Choose what grows", once, until a choice is saved
    if (!getCompanionChosen()) nav.push('/choose-companion');
    // An exam just finished: its trophy, once (docs/plans/warrior-trophy.md)
    else {
      const tr = trophyToShow();
      if (tr) nav.push({ pathname: '/trophy', params: { exam: tr.exam.id } });
      else setPlay(true);
    }
    // Back in the app with Home showing: it may be a new day (tonight's homework, the date, the greeting)
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => { back.remove(); setPlay(false); };
  }, [refresh]));

  const date = new Date().toLocaleDateString(isKo() ? 'ko-KR' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const next = t.next;
  const cram = cramToday();
  const cramName = cram ? (cram.kind === 'quiz' ? cram.name : examHeadingShort(cram)) : '';
  // How many words to study: the shaky ones (under 80% on exam day), else all its studied words
  const cramN = cram ? cramBelow(cram) || cramWords(cram).length : 0;
  const cramLabel = cram ? (daysUntil(cram.date!) === 0 ? tr(`Cram for ${cramName} · today`, `${cramName} 벼락치기 · 오늘`) : tr(`Cram for ${cramName} · tomorrow`, `${cramName} 벼락치기 · 내일`)) : '';
  const cramSub = cram ? (cramBelow(cram) ? tr(`${cramN} shaky ${cramN === 1 ? 'word' : 'words'} to study`, `공부할 불안한 단어 ${cramN}개`) : tr(`${cramN} ${cramN === 1 ? 'word' : 'words'} to go over`, `복습할 단어 ${cramN}개`)) : '';
  const hello = greeting(name.en, name.ko, next.kind === 'done', t.left, g.companion, back);

  // short = Only 5 minutes (study schedule Batch 5): the same session, stopped after 5 minutes
  function go(short = false) {
    const href = nextHref(next, short);
    if (href) nav.push(href);
  }
  const openTonight = () => nav.push('/tonight');
  const openFreePlay = () => nav.push('/free-play');
  const openListen = () => nav.push('/listen');
  function skip() {
    if (next.kind === 'quiz') skipQuizMisses(next.examId);
    if (next.kind === 'warmup') skipWarmup(next.examId);
    skipMock(next);
    refresh();
  }

  // One screen, no scrolling: the scene gets the height the rest leaves over (growth-section.tsx shrinks it).
  // Measured before anything is painted, so nothing jumps when Home opens; onLayout catches a change of text size.
  const pageRef = useRef<ComponentRef<typeof View>>(null);
  const topRef = useRef<ComponentRef<typeof View>>(null);
  const textRef = useRef<ComponentRef<typeof View>>(null);
  const cardsRef = useRef<ComponentRef<typeof View>>(null);
  const [room, setRoom] = useState<number | null>(null);
  const measure = useCallback(() => {
    const [page, ...rest] = [pageRef, topRef, textRef, cardsRef].map((r) => r.current?.getBoundingClientRect().height ?? 0);
    if (page > 0 && rest.every((h) => h > 0)) setRoom(Math.floor(page - rest.reduce((n, h) => n + h, 0) - GAP * 2));
  }, []);
  useLayoutEffect(measure);

  return (
    <View ref={pageRef} onLayout={measure} style={{ flex: 1 }}>
      <ScrollView alwaysBounceVertical={false} contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: GAP }}>
        <View ref={topRef} onLayout={measure} style={{ paddingTop: insets.top + 8 }}>
        {/* Date (or the exam pill inside an exam's window) · streak · avatar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {exam ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
              <ExamPill s={exam} onPress={() => nav.push({ pathname: '/exam-details', params: { id: exam.exam.id } })} />
              {/* The last 7 days before an exam: a small Cram chip (Batch 6) */}
              {cramChip(exam.exam) && !cram && (
                <Glass radius={14} onPress={() => nav.push({ pathname: '/cram', params: { exam: exam.exam.id } })} accessibilityRole="button"
                  accessibilityLabel={tr(`Cram for ${exam.exam.name}`, `${exam.exam.name} 벼락치기`)} style={{ height: 28, paddingHorizontal: 10, justifyContent: 'center' }}>
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{tr('Cram', '벼락치기')}</Text>
                </Glass>
              )}
            </View>
          ) : <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary, flexShrink: 1 }}>{date}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <StreakPill s={st} />
            <AvatarButton name={name.en} />
          </View>
        </View>

        {/* Greeting by time of day, in the app's language: "Good evening, Gabe" + "Your garden is waiting." */}
        <View style={{ marginTop: 10 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.greeting, color: c.ink }}>{hello.title}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 2 }}>{hello.line}</Text>
        </View>
        </View>

        <GrowthSection g={g} meter={t.scene} wavesDone={t.sceneDone} finished={t.finished} play={play} room={room} textRef={textRef} onTextLayout={measure}
          buds={exam ? earnedGear(exam.earned) : null} />

        {/* The Next card sits at the bottom, just above the tab bar (scrolls only when the smallest scene still doesn't fit) */}
        <View style={{ flexGrow: 1, minHeight: GAP }} />
        <View ref={cardsRef} onLayout={measure} style={{ gap: 16 }}>
          {/* The day before an exam and exam day: a Cram button (Dec 15) */}
          {cram && (
            <Glass radius={26} onPress={() => nav.push({ pathname: '/cram', params: { exam: cram.id } })} accessibilityRole="button"
              accessibilityLabel={`${cramLabel}. ${cramSub}`} style={{ minHeight: 56, paddingHorizontal: 18, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <SymbolView name="bolt.fill" size={18} tintColor={c.goalLine} />
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{cramLabel}</Text>
                <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.note, color: c.textSecondary }}>{cramSub}</Text>
              </View>
              <SymbolView name="chevron.right" size={14} tintColor={c.muted} />
            </Glass>
          )}
          {next.kind === 'done' ? (
            <DoneCard question={offer !== null ? <ReminderQuestion time={offer} /> : null} onOpenTonight={openTonight} tomorrowMin={tomorrowMin} optional={homeOptional(t.optional)} onOpen={(o) => nav.push(o.href)} onFreePlay={openFreePlay} onListen={openListen} note={t.note} comeback={t.comeback} shortNight={t.shortNight} planLine={t.planLine} />
          ) : (
            <NextCard step={next} onOpenTonight={openTonight} onGo={() => go()} onSkip={skip} onShort={() => go(true)} onFreePlay={openFreePlay} onListen={openListen} note={t.note} comeback={t.comeback} night={t.night} planLine={t.planLine} />
          )}
          {/* Once you're done it's on the Tonight screen instead */}
          {makeup && next.kind !== 'done' && <MakeupLine m={makeup} onChange={refresh} />}
          {t.goalAsk && <GoalQuestion q={t.goalAsk} onChange={refresh} />}
          {t.courseEnd && <CourseEndCard q={t.courseEnd} onChange={refresh} />}
          {newCourse && <NewCourseCard q={newCourse} onChange={refresh} />}
          {pause && !newCourse && <PauseCard q={pause} onChange={refresh} />}
          {t.restLine && <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{t.restLine}</Text>}
        </View>
      </ScrollView>
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}

// In the app's language only: "Good evening, Gabe" + "Your garden is waiting." / "좋은 저녁이에요, 게이브" +
// "정원이 기다리고 있어요." Waves done but something left: what it is, "Just 2 new words left." (today().left). (no name = no comma part). The day you come back from away days: "Welcome back, Gabe"
function greeting(en: string, ko: string, done: boolean, left: string | null, companion: 'plant' | 'warrior', back = false) {
  const name = isKo() ? ko || en : en;
  const withName = (hello: string) => (name ? `${hello}, ${name}` : hello);
  if (back) return { title: withName(tr('Welcome back', '다시 만나서 반가워요')), line: tr('Take it easy today.', '오늘은 천천히 해요.') };
  const h = new Date().getHours();
  const hello = h >= 5 && h < 12 ? tr('Good morning', '좋은 아침이에요')
    : h >= 12 && h < 17 ? tr('Good afternoon', '좋은 오후예요')
    : tr('Good evening', '좋은 저녁이에요');
  const line = left ? left : companion === 'warrior'
    ? (done ? tr('Training done for today.', '오늘 훈련 끝!') : tr('Your training is waiting.', '훈련이 기다리고 있어요.'))
    : (done ? tr('Your garden is watered for today.', '오늘 정원에 물을 다 줬어요.') : tr('Your garden is waiting.', '정원이 기다리고 있어요.'));
  return { title: withName(hello), line };
}
