import { useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { useLeaveGuard } from '../components/leave-guard';
import { chipStyle, chipText, CloseButton, glassCard } from '../components/glass/form';
import { getGroups } from '../lib/groups';
import {
  COURSE_DEFAULTS, COURSE_LEVELS, GOAL_GRADES, LIMITS, getCourseSettings, setCourseSetting,
  type CourseSettings, type FinalCovers, type TonightCard, type WritingTimer, type WritingWords,
} from '../lib/course-settings';
import { TRACKS, TrackPicker } from '../components/track-picker';
import { UndoToast } from '../components/undo-toast';
import { offerUndo } from '../lib/undo';
import { textbookStatus } from '../lib/textbook';
import { shareOf } from '../lib/grades';
import { t as tr } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Course settings for one group you made (⋯ on the group page → Course settings).
// Phase 2: the homework rules. Every value has a default; only changed ones are saved.

const TONIGHT: { value: TonightCard; label: string }[] = [
  { value: 'any', label: tr('Any unit', '모든 단원') },
  { value: 'quiz', label: tr('Exam coming up', '시험 앞둔 단원') },
  { value: 'off', label: tr('Off', '끔') },
];

const WRITING_WORDS: { value: WritingWords; label: string }[] = [
  { value: 'set', label: tr('Tonight’s set', '오늘 밤 세트') },
  { value: 'unit', label: tr('Its unit', '그 단원') },
  { value: 'tricky', label: tr('Tricky', '어려운 단어') },
];
const WRITING_STYLE: { value: CourseSettings['writingStyle']; label: string }[] = [
  { value: 'haeyo', label: '해요체' },
  { value: 'handa', label: '한다체' },
];
const WRITING_FORMAT: { value: CourseSettings['writingFormat']; label: string }[] = [
  { value: 'paragraph', label: tr('Paragraph', '문단') },
  { value: 'sentences', label: tr('Sentences', '문장') },
];
const WRITING_TIMER: { value: WritingTimer; label: string }[] = [
  { value: 'off', label: tr('Off', '끔') },
  { value: 'up', label: tr('Count up', '스톱워치') },
  { value: 'down', label: tr('10 min', '10분') },
];

const FINAL: { value: FinalCovers; label: string }[] = [
  { value: 'all', label: tr('All books', '모든 교재') },
  { value: 'last', label: tr('Last book only', '마지막 교재만') },
];

export default function CourseSettingsScreen() {
  const c = useTheme();
  const { group: groupId } = useLocalSearchParams<{ group: string }>();
  const [groupName] = useState(() => getGroups().find((g) => g.id === groupId)?.name ?? tr('Course', '과정'));
  // Changes stay on this screen until Save settings (s = what's shown, saved = what's stored)
  const [saved, setSaved] = useState(() => getCourseSettings(groupId));
  const [s, setS] = useState(saved);
  const [textbook] = useState(() => textbookStatus(groupId) !== null);
  const keys = Object.keys(COURSE_DEFAULTS) as (keyof CourseSettings)[];
  const dirty = keys.some((k) => s[k] !== saved[k]);

  function change<K extends keyof CourseSettings>(key: K, value: CourseSettings[K]) {
    setS((prev) => ({ ...prev, [key]: value }));
  }

  function save() {
    const before = saved;
    const changed = keys.filter((k) => s[k] !== before[k]);
    for (const k of changed) setCourseSetting(groupId, k, s[k]);
    reload();
    // Undo (8 s): put back the values from before this save
    offerUndo(tr(`Saved ${changed.length} setting${changed.length === 1 ? '' : 's'}`, `설정 ${changed.length}개 저장됨`), () => {
      for (const k of changed) setCourseSetting(groupId, k, before[k]);
    });
  }

  // Show what's stored (after Save or Undo)
  function reload() {
    const fresh = getCourseSettings(groupId);
    setSaved(fresh);
    setS(fresh);
  }

  // Leaving with unsaved changes (✕ or swiping the screen down): ask first
  const { close } = useLeaveGuard(dirty, (leave) => {
    Alert.alert(tr('Save your changes?', '변경 내용을 저장할까요?'), tr('You changed some settings for this course.', '이 과정의 설정을 바꿨어요.'), [
      { text: tr('Keep editing', '계속 편집'), style: 'cancel' },
      { text: tr('Discard', '취소'), style: 'destructive', onPress: leave },
      { text: tr('Save', '저장'), onPress: () => { save(); leave(); } },
    ]);
  });

  // A row of choice chips for one setting
  function choices<K extends keyof CourseSettings>(key: K, options: { value: CourseSettings[K]; label: string }[]) {
    return (
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {options.map((t) => {
          const on = s[key] === t.value;
          return (
            <Pressable key={String(t.value)} onPress={() => change(key, t.value)} accessibilityState={{ selected: on }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 38, ...chipStyle(c, on) }}>
              <Text style={{ ...chipText(c, on), ...textStyle.label, fontFamily: font.semibold }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const isDefault = (Object.keys(COURSE_DEFAULTS) as (keyof CourseSettings)[]).every((k) => k === 'afterEnd' || k === 'afterEndExam' || s[k] === COURSE_DEFAULTS[k]);

  // − 2 + : round buttons with the number in between
  const stepButton = (icon: 'minus' | 'plus', onPress: () => void, disabled: boolean, label: string) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip,
        alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1,
      })}>
      <SymbolView name={icon} size={14} tintColor={c.ink} />
    </Pressable>
  );
  const stepper = (key: keyof typeof LIMITS, name: string, unit = '', show?: (v: number) => string) => {
    const { min, max, step } = LIMITS[key];
    const value = s[key];
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {stepButton('minus', () => change(key, value - step), value <= min, tr(`Less: ${name}`, `줄이기: ${name}`))}
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, minWidth: 44, textAlign: 'center', color: c.ink, fontVariant: ['tabular-nums'] }}>
          {show ? show(value) : `${value}${unit}`}
        </Text>
        {stepButton('plus', () => change(key, value + step), value >= max, tr(`More: ${name}`, `늘리기: ${name}`))}
      </View>
    );
  };

  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;
  const label = { ...typography.label, color: c.muted } as const;
  const card = glassCard(c);
  const name = { ...textStyle.small, color: c.ink, flexShrink: 1 } as const;
  const note = { ...textStyle.note, color: c.textSecondary } as const;
  const line = <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 2 }} />;

  return (
    <AuroraBackground>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 120 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{tr('Course settings', '과정 설정')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }} numberOfLines={1}>{groupName}</Text>
        </View>
        <CloseButton c={c} onPress={close} />
      </View>

      {textbook && (
        <>
          <Text style={label}>{tr('OTHER LISTS', '다른 목록')}</Text>
          <View style={card}>
            <View style={row}>
              <Text style={name}>{tr('No new words from other lists', '다른 목록의 새 단어 쉬기')}</Text>
              <Switch value={s.pauseOthers} onValueChange={(v) => change('pauseOthers', v)} accessibilityLabel={tr('No new words from other lists', '다른 목록의 새 단어 쉬기')} />
            </View>
            <Text style={note}>{tr('While this course is on, only its words are new. Reviews from your other lists go on, and their new words come back after the final.', '이 과정 동안에는 이 과정의 단어만 새로 나와요. 다른 목록의 복습은 계속 나오고, 새 단어는 기말고사가 끝나면 다시 나와요.')}</Text>
          </View>
        </>
      )}

      <Text style={label}>{tr('HOMEWORK', '숙제')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Right in a row to finish a word', '연속으로 맞혀야 끝나는 횟수')}</Text>
          {stepper('correctInARow', tr('right answers in a row', '연속 정답 수'))}
        </View>
        <Text style={note}>{tr('Okay and Easy count as right. Repeat or Hard starts the count again.', '좋음과 쉬움은 맞힌 것으로 쳐요. 다시나 어려움을 누르면 처음부터 다시 세요.')}</Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Easy the first time finishes the word', '처음에 쉬움이면 바로 끝내기')}</Text>
          <Switch value={s.easyFirstFinishes} onValueChange={(v) => change('easyFirstFinishes', v)}
            accessibilityLabel={tr('Easy the first time finishes the word', '처음에 쉬움이면 바로 끝내기')} />
        </View>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Repeat comes back after', '다시를 누른 카드가 돌아오는 간격')}</Text>
          {stepper('repeatAfter', tr('cards before Repeat comes back', '다시 카드가 돌아오기 전 카드 수'))}
        </View>
        <View style={row}>
          <Text style={name}>{tr('Hard comes back after', '어려움을 누른 카드가 돌아오는 간격')}</Text>
          {stepper('hardAfter', tr('cards before Hard comes back', '어려움 카드가 돌아오기 전 카드 수'))}
        </View>
        <Text style={note}>{tr('Number of other cards in between.', '사이에 들어가는 다른 카드 수예요.')}</Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Time per word', '단어당 시간')}</Text>
          {stepper('secondsPerWord', tr('seconds per word', '단어당 초'), 's')}
        </View>
        <Text style={note}>{tr('Used for Home’s “about N min” estimate.', '홈의 “약 N분” 계산에 쓰여요.')}</Text>
      </View>

      <Text style={label}>{tr('TARGET GRADE', '목표 성적')}</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {GOAL_GRADES.map((g) => {
            const on = s.goalGrade === g;
            return (
              <Pressable key={g} onPress={() => change('goalGrade', g)} accessibilityState={{ selected: on }} accessibilityLabel={tr(`Target grade ${g}`, `목표 성적 ${g}`)}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 38, ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on) }}>{g}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>{tr(`Every exam in this course aims at ${s.goalGrade} (${Math.round(shareOf(s.goalGrade) * 100)}%). A real grade under it brings words back a little sooner.`, `이 과정의 모든 시험이 ${s.goalGrade} (${Math.round(shareOf(s.goalGrade) * 100)}%)를 목표로 해요. 실제 성적이 그보다 낮으면 단어가 조금 더 자주 나와요.`)}</Text>
      </View>

      <Text style={label}>{tr('ADDING WORDS', '단어 추가')}</Text>
      <View style={card}>
        <Text style={name}>{tr('New words start as', '새 단어의 기본 분류')}</Text>
        <TrackPicker value={s.defaultTrack} onChange={(t) => change('defaultTrack', t)} />
        <Text style={note}>{TRACKS.find((t) => t.value === s.defaultTrack)!.help} You can change it for each word when adding.</Text>
        {line}
        <Text style={name}>{tr('Course level', '과정 수준')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {COURSE_LEVELS.map((lv) => {
            const on = s.courseLevel === lv;
            return (
              <Pressable key={lv} onPress={() => change('courseLevel', lv)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 38, ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on), ...textStyle.label, fontFamily: font.semibold }}>{lv}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>{tr('Words the dictionary marks easier than this get an “Already know?” hint when you add them; harder ones get “Quiz only?”.', '사전에서 이 수준보다 쉬운 단어는 추가할 때 “이미 알아요?”, 어려운 단어는 “퀴즈만?” 힌트가 나와요.')}</Text>
      </View>

      <Text style={label}>{tr('VOCAB TIME', '단어 공부 시간')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Vocab time a day', '하루 단어 공부 시간')}</Text>
          {stepper('vocabBudget', tr('minutes of vocab a day', '하루 단어 공부 분'), '', (v) => tr(`${v} min`, `${v}분`))}
        </View>
        <Text style={note}>{tr('Covers tonight’s homework and the required review (waves 1–3). Tricky-now words always fit; at-risk words that don’t are offered first in the bonus, or come back tomorrow. Times are based on how fast you really go.', '오늘 밤 숙제와 필수 복습(웨이브 1–3)을 포함해요. 지금 어려운 단어는 항상 들어가고, 시간이 모자라면 잊기 쉬운 단어는 보너스에 먼저 나오거나 내일 다시 나와요. 시간은 실제 속도를 기준으로 계산해요.')}</Text>
      </View>

      <Text style={label}>{tr('BUSY NIGHTS', '바쁜 밤')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Nights before a project or presentation', '프로젝트나 발표 전 바쁜 밤 수')}</Text>
          {stepper('busyNights', tr('busy nights before a project or presentation', '프로젝트나 발표 전 바쁜 밤 수'), '', (v) => (v === 0 ? tr('Off', '끔') : String(v)))}
        </View>
        <View style={row}>
          <Text style={name}>{tr('Vocab time on a busy night', '바쁜 밤 단어 공부 시간')}</Text>
          {stepper('busyBudget', tr('minutes of vocab on a busy night', '바쁜 밤 단어 공부 분'), '', (v) => tr(`${v} min`, `${v}분`))}
        </View>
        <Text style={note}>{tr('Add projects and presentations on the course page (+ Add exam or event). On the nights before one, only tricky-now words are required and there’s no writing; the rest waits.', '프로젝트와 발표는 과정 페이지에서 추가하세요(시험이나 일정 추가). 그 전날 밤들은 지금 어려운 단어만 필수이고 글쓰기는 없어요. 나머지는 기다려요.')}</Text>
        <View style={row}>
          <Text style={name}>{tr('Weekend catch-up', '주말 따라잡기')}</Text>
          <Switch value={s.weekendCatchUp} onValueChange={(v) => change('weekendCatchUp', v)} accessibilityLabel={tr('Weekend catch-up', '주말 따라잡기')} />
        </View>
        {s.weekendCatchUp && (
          <View style={row}>
            <Text style={name}>{tr('Catch-up length', '따라잡기 시간')}</Text>
            {stepper('catchUpMin', tr('minutes of catch-up', '따라잡기 분'), '', (v) => tr(`${v} min`, `${v}분`))}
          </View>
        )}
        <Text style={note}>{tr('The Saturday or Sunday after a busy night, Home offers an optional catch-up: the words that waited, then easy ones.', '바쁜 밤 뒤 토요일이나 일요일에 홈에서 선택 따라잡기를 제안해요: 기다린 단어 먼저, 그다음 쉬운 단어.')}</Text>
      </View>

      <Text style={label}>{tr('TONIGHT CARD ON HOME', '홈의 오늘 밤 숙제 카드')}</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {TONIGHT.map((t) => {
            const on = s.tonightCard === t.value;
            return (
              <Pressable key={t.value} onPress={() => change('tonightCard', t.value)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 38, ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on), ...textStyle.label, fontFamily: font.semibold }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>
          {s.tonightCard === 'any'
            ? tr('Shows homework for a unit with words you haven’t studied yet.', '아직 공부하지 않은 단어가 있는 단원의 숙제를 보여 줘요.')
            : s.tonightCard === 'quiz'
              ? tr('Shows homework only for units with an exam coming up (a quiz, midterm…).', '시험(퀴즈, 중간고사…)을 앞둔 단원의 숙제만 보여 줘요.')
              : tr('Never shows homework from this course on Home. The Homework buttons still work.', '이 과정의 숙제는 홈에 안 나와요. 숙제 버튼은 그대로 쓸 수 있어요.')}
        </Text>
      </View>

      <Text style={label}>{tr('EXAMS', '시험')}</Text>
      <View style={card}>
        <Text style={name}>{tr('A new Final covers', '새 기말고사 범위')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {FINAL.map((t) => {
            const on = s.finalCovers === t.value;
            return (
              <Pressable key={t.value} onPress={() => change('finalCovers', t.value)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 38, ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on), ...textStyle.label, fontFamily: font.semibold }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>{tr('What + Add exam → Final picks to start with. A new Midterm starts with the first book. You can change the units of any exam.', '시험 추가 → 기말고사를 고를 때 처음 정해지는 범위예요. 새 중간고사는 첫 교재로 시작해요. 어떤 시험이든 단원은 바꿀 수 있어요.')}</Text>
      </View>

      {/* Mock test Part 3 (lib/mock-plan.ts) */}
      <Text style={label}>{tr('MOCK TESTS FOR', '모의시험')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Midterm & final', '중간고사와 기말고사')}</Text>
          <Switch value={s.mockBig} onValueChange={(v) => change('mockBig', v)} accessibilityLabel={tr('Mock tests for midterms and finals', '중간고사와 기말고사 모의시험')} />
        </View>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Unit quizzes', '단원 퀴즈')}</Text>
          <Switch value={s.mockQuizzes} onValueChange={(v) => change('mockQuizzes', v)} accessibilityLabel={tr('Mock tests for unit quizzes', '단원 퀴즈 모의시험')} />
        </View>
        {(s.mockBig || s.mockQuizzes) && (
          <>
            {line}
            <Text style={name}>{tr('Length', '시간')}</Text>
            {choices('mockMinutes', [5, 10, 15].map((m) => ({ value: m, label: tr(`${m} min`, `${m}분`) })))}
          </>
        )}
        <Text style={note}>
          {tr(`A practice test comes in tonight's plan a week before (4 nights before a quiz), in place of that night's Exam words. A 5-minute retest 2 nights before goes over what you missed. Not tonight moves either to the next night.`,
            `시험 일주일 전(퀴즈는 4일 전)에 오늘 밤 할 일에 모의시험이 들어가요. 그날은 시험 단어 대신이에요. 시험 이틀 전에는 틀린 단어를 다시 보는 5분 재시험이 있어요. "오늘은 말고"를 누르면 다음 날로 넘어가요.`)}
        </Text>
      </View>

      <Text style={label}>{tr('EXAM REVIEW', '시험 복습')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Right in a row to finish a word', '연속으로 맞혀야 끝나는 횟수')}</Text>
          {stepper('examCorrectInARow', tr('right answers in a row in exam review', '시험 복습 연속 정답 수'), '', (v) => (v === 0 ? tr('Same', '같음') : String(v)))}
        </View>
        <Text style={note}>
          {s.examCorrectInARow === 0
            ? tr(`Same as homework (${s.correctInARow}). Repeat and Hard come back like in homework.`, `숙제와 같아요 (${s.correctInARow}). 다시와 어려움은 숙제처럼 다시 나와요.`)
            : tr('Repeat and Hard come back like in homework.', '다시와 어려움은 숙제처럼 다시 나와요.')}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Small batch', '작은 묶음')}</Text>
          {stepper('examBatchSmall', tr('words in the small batch', '작은 묶음 단어 수'))}
        </View>
        <View style={row}>
          <Text style={name}>{tr('Big batch', '큰 묶음')}</Text>
          {stepper('examBatchLarge', tr('words in the big batch', '큰 묶음 단어 수'))}
        </View>
        <Text style={note}>{tr('The sizes offered when you start an exam review, next to “All”.', '시험 복습을 시작할 때 “전체” 옆에 나오는 분량이에요.')}</Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Weakest words first', '약한 단어 먼저')}</Text>
          <Switch value={s.examWeakestFirst} onValueChange={(v) => change('examWeakestFirst', v)} accessibilityLabel={tr('Weakest words first', '약한 단어 먼저')} />
        </View>
        <Text style={note}>
          {s.examWeakestFirst
            ? tr('Words you’re likely to have forgotten or often miss come first; words you’ve never studied come last.', '잊었을 것 같거나 자주 틀리는 단어가 먼저, 한 번도 안 배운 단어는 마지막에 나와요.')
            : tr('Words come in unit order.', '단원 순서대로 나와요.')}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Exam answers change review dates', '시험 답으로 복습 날짜 바꾸기')}</Text>
          <Switch value={s.examChangesSchedule} onValueChange={(v) => change('examChangesSchedule', v)}
            accessibilityLabel={tr('Exam answers change review dates', '시험 답으로 복습 날짜 바꾸기')} />
        </View>
        <Text style={note}>
          {s.examChangesSchedule
            ? tr('Exam answers also count as reviews and move each word’s next review date.', '시험 답도 복습으로 쳐서 각 단어의 다음 복습 날짜가 바뀌어요.')
            : tr('Off: exam review is extra practice. Your Today’s review dates stay the same.', '끔: 시험 복습은 추가 연습이에요. 오늘의 복습 날짜는 그대로예요.')}
        </Text>
      </View>

      <Text style={label}>{tr('REAL-SPEECH CHECKS', '실제 말하기 듣기')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Check words that look learned', '다 배운 것 같은 단어 확인')}</Text>
          <Switch value={s.masteryLearned} onValueChange={(v) => change('masteryLearned', v)} accessibilityLabel={tr('Check words that look learned', '다 배운 것 같은 단어 확인')} />
        </View>
        <Text style={note}>{tr('A word with a 3-week gap and 3 right answers in a row gets one check. Tricky words that became solid always do.', '3주 간격을 두고 3번 연속 맞힌 단어는 한 번 확인해요. 어려웠다가 확실해진 단어는 항상 확인해요.')}</Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Add checks during exam prep', '시험 대비 중에도 확인')}</Text>
          <Switch value={s.masteryPrep} onValueChange={(v) => change('masteryPrep', v)} accessibilityLabel={tr('Add checks during exam prep', '시험 대비 중에도 확인')} />
        </View>
        <Text style={note}>{tr('While an exam is in its prep window, its ever-tricky words get a check too. How many a day is in Settings.', '시험 대비 기간에는 어려웠던 단어도 확인해요. 하루 몇 개인지는 설정에서 정해요.')}</Text>
      </View>

      <Text style={label}>{tr('WRITING PRACTICE', '글쓰기 연습')}</Text>
      <View style={card}>
        <Text style={name}>{tr('Words come from', '단어 출처')}</Text>
        {choices('writingWords', WRITING_WORDS)}
        <Text style={note}>
          {s.writingWords === 'set'
            ? tr('Home’s Write button uses the homework set you just studied.', '홈의 글쓰기 버튼은 방금 공부한 숙제 세트를 써요.')
            : s.writingWords === 'unit'
              ? tr('Home’s Write button uses the whole unit of the set you just studied.', '홈의 글쓰기 버튼은 방금 공부한 세트의 단원 전체를 써요.')
              : tr('Home’s Write button uses this course’s tricky words.', '홈의 글쓰기 버튼은 이 과정의 어려운 단어를 써요.')}
          {tr(' The course page and Tricky words screen have their own Write buttons.', ' 과정 페이지와 어려운 단어 화면에는 각자 글쓰기 버튼이 있어요.')}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Word chips', '단어 칩')}</Text>
          {stepper('writingChips', tr('word chips', '단어 칩 수'))}
        </View>
        {line}
        <Text style={name}>{tr('Style', '문체')}</Text>
        {choices('writingStyle', WRITING_STYLE)}
        <Text style={note}>{tr('What a new piece starts in. You can switch it while writing.', '새 글을 시작할 때의 문체예요. 쓰는 중에 바꿀 수 있어요.')}</Text>
        {line}
        <Text style={name}>{tr('Length', '길이')}</Text>
        {choices('writingFormat', WRITING_FORMAT)}
        <Text style={note}>{s.writingFormat === 'paragraph' ? tr('One paragraph of 3–5 sentences.', '3–5문장으로 된 문단 하나.') : tr('One sentence for each word.', '단어마다 한 문장.')}</Text>
        {line}
        <Text style={name}>{tr('Timer', '타이머')}</Text>
        {choices('writingTimer', WRITING_TIMER)}
        {line}
        <View style={row}>
          <Text style={name}>{tr('Wrong words → tricky words', '틀리게 쓴 단어 → 어려운 단어')}</Text>
          <Switch value={s.writingTricky} onValueChange={(v) => change('writingTricky', v)} accessibilityLabel={tr('Words used wrongly become tricky words', '틀리게 쓴 단어는 어려운 단어가 돼요')} />
        </View>
        <Text style={note}>{tr('When the AI check says you used a word wrongly, it joins your tricky words (wave 1 of Today’s review). Its review schedule doesn’t change.', 'AI 확인에서 단어를 틀리게 썼다고 하면 어려운 단어(오늘의 복습 웨이브 1)에 들어가요. 복습 일정은 바뀌지 않아요.')}</Text>
      </View>

      <Text style={label}>{tr('EXAM PREP', '시험 대비')}</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>{tr('Start prep before an exam', '시험 전 대비 시작')}</Text>
          {stepper('prepDays', tr('days of prep before an exam', '시험 전 대비 일수'), '', (v) => (v === 0 ? tr('Off', '끔') : tr(`${v}d`, `${v}일`)))}
        </View>
        <Text style={note}>
          {s.prepDays === 0
            ? tr('Off: no daily prep. Exam review still works.', '끔: 매일 대비는 없어요. 시험 복습은 그대로 쓸 수 있어요.')
            : tr(`Every studied word of a dated exam comes up at least once, a few a night, starting ${s.prepDays} days before it, instead of a cram.`, `날짜가 있는 시험 ${s.prepDays}일 전부터 배운 단어가 모두 한 번 이상 나와요. 벼락치기 대신 매일 조금씩 해요.`)}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Safe on exam day at', '시험 날 안전 기준')}</Text>
          {stepper('prepTarget', tr('target recall on exam day', '시험 날 목표 기억률'), '%')}
        </View>
        <Text style={note}>{tr('Words predicted below this on the exam date come up twice. Ever-tricky words always do.', '시험 날 예상이 이보다 낮은 단어는 두 번 나와요. 어려웠던 단어는 항상 그래요.')}</Text>
        {line}
        <View style={row}>
          <Text style={name}>{tr('Prep for quizzes too', '퀴즈도 대비')}</Text>
          <Switch value={s.prepQuizzes} onValueChange={(v) => change('prepQuizzes', v)} accessibilityLabel={tr('Prep for quizzes too', '퀴즈도 대비')} />
        </View>
        <Text style={note}>{tr('Midterms, finals and other exams always get prep.', '중간고사, 기말고사, 기타 시험은 항상 대비해요.')}</Text>
        {s.prepQuizzes && (
          <>
            {line}
            <View style={row}>
              <Text style={name}>{tr('Start prep before a quiz', '퀴즈 전 대비 시작')}</Text>
              {stepper('quizPrepDays', tr('days of prep before a quiz', '퀴즈 전 대비 일수'), '', (v) => (v === 0 ? tr('Off', '끔') : tr(`${v}d`, `${v}일`)))}
            </View>
          </>
        )}
        {line}
        <View style={row}>
          <Text style={name}>{tr('Last words the night before', '전날 밤 마지막 단어')}</Text>
          <Switch value={s.prepNightBefore} onValueChange={(v) => change('prepNightBefore', v)} accessibilityLabel={tr('Last words the night before', '전날 밤 마지막 단어')} />
        </View>
        <Text style={note}>{tr('The night before a test, Exam words come first: words you learned in the last 4 days, then the ones you haven’t seen longest.', '시험 전날 밤에는 시험 단어가 먼저 나와요. 최근 4일 동안 배운 단어, 그다음 가장 오래 안 본 단어예요.')}</Text>
      </View>

      <Pressable disabled={isDefault} style={{ alignItems: 'center', paddingVertical: 12, opacity: isDefault ? 0.4 : 1 }}
        onPress={() => Alert.alert(tr('Reset to defaults?', '기본값으로 되돌릴까요?'), tr('All of this course’s settings go back to the defaults (tap Save settings to keep them).', '이 과정의 모든 설정이 기본값으로 돌아가요 (유지하려면 설정 저장을 누르세요).'), [
          { text: tr('Cancel', '취소'), style: 'cancel' },
          { text: tr('Reset', '되돌리기'), style: 'destructive', onPress: () => setS((prev) => ({ ...COURSE_DEFAULTS, afterEnd: prev.afterEnd, afterEndExam: prev.afterEndExam })) },
        ])}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.amberText }}>{tr('Reset to defaults', '기본값으로 되돌리기')}</Text>
      </Pressable>
    </ScrollView>

    {/* Save bar, floating glass at the bottom: Discard changes | Save settings */}
    <Glass radius={32} style={{ position: 'absolute', left: 12, right: 12, bottom: 24, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {dirty && (
        <Pressable onPress={() => setS(saved)} accessibilityLabel={tr('Discard changes', '변경 취소')} accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', height: 54, borderRadius: 27, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Discard', '취소')}</Text>
        </Pressable>
      )}
      <View style={{ flex: dirty ? 1.4 : 1 }}>
        <GlowButton label={dirty ? tr('Save settings', '설정 저장') : tr('Saved ✓', '저장됨 ✓')} onPress={save} disabled={!dirty} />
      </View>
    </Glass>
    <UndoToast onUndo={reload} />
    </AuroraBackground>
  );
}
