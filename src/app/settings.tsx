import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, type Href } from 'expo-router';
import { Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { PLACEHOLDER, growthLook } from '../lib/growth';
import { Seedling } from '../components/home/seedling';
import { nav } from '../lib/nav';
import { isDev } from '../lib/dev';
import { REPORT_KIND, markReportsSeen, refreshReports } from '../lib/reports';
import { ReportStatusPill } from '../components/report-status';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, glassCard, glassInput } from '../components/glass/form';
import { WarriorFigure } from '../components/home/warrior-figure';
import { clearReports, hiddenVoiceCount, listReports, restoreHiddenVoices } from '../lib/db';
import { audioStorage } from '../lib/server-audio';
import { ReminderCard } from '../components/reminder-card';
import { AccountCard } from '../components/account-card';
import {
  DEFAULT_REVIEW_LIMIT, DEFAULT_TARGET_RECALL, NEW_PER_DAY_MAX, NEW_PER_DAY_STEP, REVIEW_LIMIT_MAX, REVIEW_LIMIT_STEP,
  TARGET_RECALL_MAX, TARGET_RECALL_MIN, getNewPerDay, getReviewsPerDay, getTargetRecall, setNewPerDay, setReviewsPerDay,
  setTargetRecall, MASTERY_PER_DAY_MAX, MASTERY_REPLAYS_MAX, MASTERY_REPLAYS_MIN, getMasteryPerDay, getMasteryReplays,
  setMasteryPerDay, setMasteryReplays,
  getUserName, getUserNameKo, setUserName, setUserNameKo, getCompanion,
  getDailyGoal, setDailyGoal, DAILY_GOAL_MAX, getStarterWords, setStarterWords,
  USE_TRICKY_MAX, getUseTrickyCount, setUseTrickyCount,
} from '../lib/settings';
import { uncheckedHaeyo } from '../lib/user-words';
import { resetTodayGoals } from '../lib/daily-goal';
import { reloadAppAsync } from 'expo';
import { getUiLanguage, setUiLanguage, type UiLanguage } from '../lib/settings';
import { locale, t } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';


export default function SettingsScreen() {
  const c = useTheme();
  const [reports, setReports] = useState(() => listReports());
  // Fresh report statuses each time Settings shows; ones seen here stop being "New" when you leave
  useFocusEffect(useCallback(() => {
    void refreshReports().then(() => setReports(listReports()));
    return () => markReportsSeen();
  }, []));
  const [hidden, setHidden] = useState(() => hiddenVoiceCount());
  // Measured just after the screen appears, so opening Settings isn't held up
  const [storage, setStorage] = useState<{ words: number; bytes: number } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setStorage(audioStorage()), 0);
    return () => clearTimeout(t);
  }, []);
  const [name, setName] = useState(() => getUserName());
  const [nameKo, setNameKo] = useState(() => getUserNameKo());
  // What grows: re-read when coming back from the chooser
  const [companion, setCompanionState] = useState(() => getCompanion());
  useFocusEffect(useCallback(() => setCompanionState(getCompanion()), []));
  const [newPerDay, setNew] = useState(() => getNewPerDay());
  const [reviewLimit, setReviewLimit] = useState(() => getReviewsPerDay());
  const [starter, setStarter] = useState(() => getStarterWords());
  // Verbs and adjectives without a checked 해요체 form (counted again when you come back from the list)
  const [haeyoLeft, setHaeyoLeft] = useState(() => uncheckedHaeyo().length);
  useFocusEffect(useCallback(() => setHaeyoLeft(uncheckedHaeyo().length), []));
  const [useTricky, setUseTricky] = useState(() => getUseTrickyCount());
  const [targetRecall, setRecall] = useState(() => getTargetRecall());
  function changeRecall(n: number) {
    setTargetRecall(n);
    setRecall(getTargetRecall());
  }
  const [checksPerDay, setChecks] = useState(() => getMasteryPerDay());
  const [replays, setReplays] = useState(() => getMasteryReplays());
  // What's typed in the "Reviews a day" box (saved when you tap Done or leave the box)
  const [reviewText, setReviewText] = useState(() => String(getReviewsPerDay() ?? DEFAULT_REVIEW_LIMIT));

  function changeNew(n: number) {
    setNewPerDay(n);
    setNew(getNewPerDay());
  }
  function changeReviewLimit(n: number | null) {
    setReviewsPerDay(n);
    const saved = getReviewsPerDay();
    setReviewLimit(saved);
    if (saved !== null) setReviewText(String(saved));
  }
  // Use the typed number (1–1000); anything else puts the current limit back in the box
  // STUDYING → Daily goal: empty = Auto
  const [goalText, setGoalText] = useState(() => { const g = getDailyGoal(); return g === null ? '' : String(g); });
  function saveGoal(text = goalText) {
    const t = text.trim().replace(',', '.');
    const n = Number(t);
    const next = t && Number.isFinite(n) && n > 0 ? Math.min(DAILY_GOAL_MAX, Math.round(n * 10) / 10) : null;
    if (next !== getDailyGoal()) { setDailyGoal(next); resetTodayGoals(); }
    setGoalText(next === null ? '' : String(next));
  }

  // LANGUAGE: saved, then the app reloads so every screen switches
  const current = getUiLanguage();
  function pickLanguage(l: UiLanguage) {
    if (l === current) return;
    setUiLanguage(l);
    void reloadAppAsync();
  }

  function saveTypedReviews() {
    const n = Number(reviewText.trim());
    if (reviewText.trim() && Number.isInteger(n) && n >= 1) changeReviewLimit(n);
    else setReviewText(String(reviewLimit ?? DEFAULT_REVIEW_LIMIT));
  }

  // − 15 + : round buttons with the number in between
  const stepButton = (icon: 'minus' | 'plus', onPress: () => void, disabled: boolean, label: string) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip,
        alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : pressed ? 0.6 : 1,
      })}>
      <SymbolView name={icon} size={14} tintColor={c.ink} />
    </Pressable>
  );
  const stepper = (value: number, onChange: (n: number) => void, step: number, min: number, max: number, name: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {stepButton('minus', () => onChange(value - step), value <= min, t(`Fewer ${name}`, `${name} 줄이기`))}
      <Text style={{ ...textStyle.body, fontFamily: font.semibold, minWidth: 36, textAlign: 'center', color: c.ink, fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
      {stepButton('plus', () => onChange(value + step), value >= max, t(`More ${name}`, `${name} 늘리기`))}
    </View>
  );
  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;
  const label = { ...typography.label, color: c.muted } as const;
  const card = { ...glassCard(c), gap: 6 };
  const field = { ...glassInput(c), ...textStyle.small, paddingVertical: 10 };
  // What grows, drawn small: the warrior figure, or the plant's stage
  const { stage: growStage, step: growStep } = growthLook();

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Settings', '설정')}</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {isDev() && (
        <Pressable style={card} onPress={() => nav.push('/dev-tools' as Href)} accessibilityRole="button">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name="hammer.fill" size={16} tintColor={c.textSecondary} />
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>{t('Developer tools', '개발자 도구')}</Text>
            <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
          </View>
        </Pressable>
      )}

      <AccountCard c={c} />

      <Text style={label}>{t('LANGUAGE', '언어')}</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
          {(['en', 'ko'] as const).map((l) => {
            const on = l === current;
            return (
              <Pressable key={l} onPress={() => pickLanguage(l)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                style={({ pressed }) => ({
                  flex: 1, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                  borderWidth: 1, borderColor: on ? c.accent : c.glassEdge, backgroundColor: on ? c.glassChip : 'transparent',
                  opacity: pressed ? 0.6 : 1,
                })}>
                <Text style={{ ...textStyle.small, fontFamily: on ? font.semibold : font.medium, color: c.ink }}>{l === 'en' ? 'English' : '한국어'}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('The app’s buttons and messages. Word meanings and sentence translations stay in English. The app restarts when you switch.',
            '앱의 버튼과 안내 문구에 적용됩니다. 단어 뜻과 예문 번역은 영어로 그대로 표시돼요. 바꾸면 앱이 다시 시작됩니다.')}
        </Text>
      </View>

      <Text style={label}>{t('YOUR NAME', '이름')}</Text>
      <View style={card}>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('For Home’s greeting: “Good evening, Gabe”. The Korean spelling is used when the app is in Korean. Leave empty for no name.', '홈 화면 인사에 쓰여요: “좋은 저녁이에요, 게이브”. 비워 두면 이름 없이 인사합니다.')}</Text>
        <TextInput value={name} onChangeText={setName} onEndEditing={() => setUserName(name)} onSubmitEditing={() => setUserName(name)}
              placeholder="Gabe" placeholderTextColor={c.muted} returnKeyType="done" autoCorrect={false} maxLength={30}
              accessibilityLabel={t('Your name', '이름')}
              style={field} />
        <TextInput value={nameKo} onChangeText={setNameKo} onEndEditing={() => setUserNameKo(nameKo)} onSubmitEditing={() => setUserNameKo(nameKo)}
              placeholder={t('In Hangul (optional), e.g. 게이브', '한글 이름 (선택), 예: 게이브')} placeholderTextColor={c.muted} returnKeyType="done" autoCorrect={false} maxLength={30}
              accessibilityLabel={t('Your name in Hangul', '한글 이름')}
              style={field} />
      </View>

      <Text style={label}>{t('WHAT GROWS', '함께 자라는 친구')}</Text>
      <Pressable style={card} onPress={() => nav.push({ pathname: '/choose-companion', params: { from: 'settings' } })} accessibilityRole="button"
        accessibilityHint={t('Choose the plant or the warrior', '식물이나 전사를 고르세요')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 52, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: c.glassChip }}>
            {companion === 'warrior'
              ? <WarriorFigure stage={growStage} belt={growStep} size={0.42} />
              : growStep !== null ? <Seedling step={growStep} size={0.7} />
              : <Text allowFontScaling={false} style={{ ...textStyle.title, fontFamily: font.regular }}>{PLACEHOLDER.plant[growStage - 1]}</Text>}
          </View>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>{companion === 'warrior' ? t('Warrior', '전사') : t('Plant', '식물')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Change', '변경')}</Text>
          <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
        </View>
      </Pressable>

      <Text style={label}>{t('DAILY LIMITS', '하루 학습량')}</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('New words a day', '하루 새 단어')}</Text>
          {stepper(newPerDay, changeNew, NEW_PER_DAY_STEP, 0, NEW_PER_DAY_MAX, t('new words a day', '하루 새 단어'))}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('How many words you haven’t studied yet are added to each day’s review. Homework words aren’t included.', '아직 공부하지 않은 단어를 하루 복습에 몇 개씩 넣을지 정해요. 숙제 단어는 포함되지 않아요.')}
        </Text>

        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />

        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Limit reviews', '복습 개수 제한')}</Text>
          <Switch value={reviewLimit !== null} accessibilityLabel={t('Limit reviews per day', '하루 복습 개수 제한')}
            onValueChange={(on) => changeReviewLimit(on ? DEFAULT_REVIEW_LIMIT : null)} />
        </View>
        {reviewLimit !== null && (
          <View style={row}>
            <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Reviews a day', '하루 복습')}</Text>
            {stepper(reviewLimit, changeReviewLimit, REVIEW_LIMIT_STEP, REVIEW_LIMIT_STEP, REVIEW_LIMIT_MAX, t('reviews a day', '하루 복습'))}
          </View>
        )}
        {reviewLimit !== null && (
          <View style={row}>
            <Text style={{ ...textStyle.small, color: c.textSecondary, flexShrink: 1 }}>{t(`Or type a number (1–${REVIEW_LIMIT_MAX})`, `직접 입력 (1–${REVIEW_LIMIT_MAX})`)}</Text>
            <TextInput value={reviewText} onChangeText={(t) => setReviewText(t.replace(/[^0-9]/g, ''))}
              onEndEditing={saveTypedReviews} onSubmitEditing={saveTypedReviews}
              keyboardType="number-pad" returnKeyType="done" maxLength={4} selectTextOnFocus
              accessibilityLabel={t('Reviews a day', '하루 복습')}
              style={{
                ...textStyle.body,
                fontFamily: font.semibold,
                width: 90,
                textAlign: 'center',
                color: c.ink,
                fontVariant: ['tabular-nums'],
                borderWidth: 1,
                borderColor: c.glassEdge,
                borderRadius: 14,
                paddingVertical: 8,
                backgroundColor: c.glassFill,
}} />
          </View>
        )}
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {reviewLimit === null
            ? t('No limit: every card that’s due is shown, so reviews never pile up. Recommended.', '제한 없음: 복습할 카드를 모두 보여 줘서 복습이 쌓이지 않아요. 추천합니다.')
            : t('Due cards over the limit wait until tomorrow, and they pile up if this happens often.', '제한을 넘는 카드는 내일로 미뤄지고, 이런 날이 많으면 복습이 쌓여요.')}
        </Text>
      </View>

      <Text style={label}>{t('STUDYING', '학습')}</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Daily goal', '하루 목표')} <Text style={{ color: c.textSecondary }}>{t('· words a day', '· 하루 단어 수')}</Text></Text>
          <TextInput value={goalText} onChangeText={(t) => setGoalText(t.replace(/[^0-9.,]/g, ''))}
            onEndEditing={() => saveGoal()} onSubmitEditing={() => saveGoal()}
            placeholder={t('Auto', '자동')} placeholderTextColor={c.textSecondary}
            keyboardType="decimal-pad" returnKeyType="done" maxLength={4} selectTextOnFocus
            accessibilityLabel={t('Daily goal in words a day. Empty means Auto', '하루 목표 단어 수. 비워 두면 자동')}
            style={{
              ...textStyle.body,
              fontFamily: font.semibold,
              width: 90,
              textAlign: 'center',
              color: c.ink,
              fontVariant: ['tabular-nums'],
              borderWidth: 1,
              borderColor: c.glassEdge,
              borderRadius: 14,
              paddingVertical: 8,
              backgroundColor: c.glassFill,
}} />
        </View>
        {goalText !== '' && (
          <Pressable onPress={() => saveGoal('')} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Back to Auto', '자동으로 되돌리기')}</Text>
          </Pressable>
        )}
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {goalText === ''
            ? t('Auto: what’s left to your next exam’s goal is shared evenly over the weeks, and this week’s part over the study days left. Never more than 1.5× your usual day, never less than 1 word.',
              '자동: 다음 시험 목표까지 남은 양을 주마다 고르게 나누고, 이번 주 몫을 남은 공부 날에 나눕니다. 평소의 1.5배를 넘지 않고, 최소 1단어예요.')
            : t(`${goalText} ${goalText === '1' ? 'word' : 'words'} a day ready for your next exam (words you’d remember on exam day), every study day (Progress → THIS WEEK).`,
              `공부하는 날마다 다음 시험에 대비한 단어(시험 날 기억할 단어) 하루 ${goalText}개 (진도 → 이번 주).`)}
        </Text>

        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />

        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Tricky words to use', '써 볼 어려운 단어')}</Text>
          {stepper(useTricky, (n) => { setUseTrickyCount(n); setUseTricky(getUseTrickyCount()); }, 1, 1, USE_TRICKY_MAX, t('tricky words to use', '써 볼 어려운 단어'))}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('How many of your most-missed words to write sentences with each night. Once tonight’s words are picked, a change starts tomorrow.',
            '가장 많이 틀린 단어 중 매일 밤 문장으로 써 볼 개수예요. 오늘 단어가 이미 정해졌으면 내일부터 바뀌어요.')}
        </Text>

        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />

        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Starter words', '기본 단어')}</Text>
          <Switch value={starter} accessibilityLabel={t('Study the starter words', '기본 단어 공부하기')}
            onValueChange={(on) => { setStarterWords(on); setStarter(on); }} />
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('Practice words that come with the app, for free time. Your progress on them is kept when they’re off.',
            '앱에 들어 있는 연습용 단어예요. 시간 날 때 해 보세요. 꺼 두어도 진도는 남아 있어요.')}
        </Text>

        {haeyoLeft > 0 && (
          <>
            <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
            <Pressable onPress={() => nav.push('/haeyo-forms' as Href)} accessibilityRole="button"
              style={({ pressed }) => [row, { minHeight: 36, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ ...textStyle.small, color: c.ink, flex: 1 }}>
                {t('Check 해요체 forms', '해요체 형태 확인')} <Text style={{ color: c.textSecondary }}>{t(`· ${haeyoLeft} verb${haeyoLeft === 1 ? '' : 's'}`, `· 동사 ${haeyoLeft}개`)}</Text>
              </Text>
              <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
            </Pressable>
          </>
        )}
      </View>

      <Text style={label}>{t('REMINDER', '알림')}</Text>
      <ReminderCard c={c} />

      <Text style={label}>{t('MEMORY', '기억')}</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Target recall', '목표 기억률')}</Text>
          {stepper(targetRecall, changeRecall, 1, TARGET_RECALL_MIN, TARGET_RECALL_MAX, t('target recall', '목표 기억률'))}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t(`${targetRecall}%: a word comes back when you’d still remember it about ${targetRecall} times out of 100.`,
            `${targetRecall}%: 100번 중 ${targetRecall}번 정도는 기억할 수 있을 때 단어가 다시 나와요.`)}
          {targetRecall < DEFAULT_TARGET_RECALL ? t(' Lower means longer gaps and fewer reviews, but you’ll forget more.', ' 낮추면 간격이 길어지고 복습이 줄지만, 더 많이 잊어버려요.')
            : targetRecall > DEFAULT_TARGET_RECALL ? t(' Higher means you forget less, but reviews come much more often.', ' 높이면 덜 잊어버리지만, 복습이 훨씬 자주 나와요.')
            : t(' Recommended.', ' 추천합니다.')}
          {' '}{t('Changes only the next intervals, not words already scheduled. Each course’s exam prep has its own target.', '이미 예정된 단어가 아니라 다음 간격부터 바뀝니다. 과정마다 시험 대비 목표는 따로 있어요.')}
        </Text>
      </View>

      <Text style={label}>{t('REAL-SPEECH CHECKS', '실제 말하기 듣기 확인')}</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Checks a day', '하루 확인 개수')}</Text>
          {stepper(checksPerDay, (n) => { setMasteryPerDay(n); setChecks(getMasteryPerDay()); }, 1, 0, MASTERY_PER_DAY_MAX, t('real-speech checks a day', '하루 확인 개수'))}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {checksPerDay === 0
            ? t('Off: checks only happen when you tap 🎧.', '끔: 🎧를 누를 때만 확인해요.')
            : t(`Up to ${checksPerDay} words a day: tricky words that became solid first, then words that look learned. Checks you start with 🎧 are extra and don’t count.`,
              `하루 최대 ${checksPerDay}단어: 어려웠다가 익숙해진 단어부터, 그다음 다 배운 것 같은 단어를 확인해요. 🎧로 직접 시작한 확인은 따로 세지 않아요.`)}
        </Text>
        <View style={row}>
          <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Replays', '다시 듣기')}</Text>
          {stepper(replays, (n) => { setMasteryReplays(n); setReplays(getMasteryReplays()); }, 1, MASTERY_REPLAYS_MIN, MASTERY_REPLAYS_MAX, t('replays per clip', '클립당 다시 듣기'))}
        </View>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('How many times you can play a clip again after the first time.', '처음 들은 뒤 클립을 다시 들을 수 있는 횟수예요.')}</Text>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={label}>{t('PROBLEM REPORTS', '문제 신고')} ({reports.length})</Text>
        {reports.length > 0 && (
          <Pressable onPress={() => Alert.alert(t('Clear all reports?', '신고를 모두 지울까요?'), t('They’re removed from this list. Reports already sent stay with the developer.', '이 목록에서만 지워집니다. 이미 보낸 신고는 개발자에게 남아 있어요.'), [
            { text: t('Cancel', '취소'), style: 'cancel' },
            { text: t('Clear', '지우기'), style: 'destructive', onPress: () => { clearReports(); setReports([]); } },
          ])}>
            <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.danger }}>{t('Clear', '지우기')}</Text>
          </Pressable>
        )}
      </View>
      {reports.length === 0 && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('No reports yet.', '아직 신고가 없어요.')}</Text>}
      {reports.map((r) => (
        <View key={r.id} style={card}>
          <ReportStatusPill status={r.status} sent={!!r.sent} isNew={r.status !== r.seen_status} />
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{r.word ?? '—'} · {REPORT_KIND[r.kind] ?? r.kind}</Text>
          {!!r.detail && <Text selectable style={{ ...textStyle.small, color: c.ink }}>{r.detail}</Text>}
          <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
            {new Date(r.created_at).toLocaleString(locale())}{r.voice_id ? ` · ${t('voice', '목소리')} ${r.voice_id.slice(r.voice_id.indexOf('-') + 1)}` : ''}
          </Text>
          {!!r.reply && (
            <Text selectable style={{ ...textStyle.small, color: c.ink, marginTop: 2 }}>
              <Text style={{ fontWeight: '600' }}>{t('Reply: ', '답변: ')}</Text>{r.reply}
            </Text>
          )}
        </View>
      ))}

      <Text style={label}>{t('HIDDEN VOICES', '숨긴 목소리')}</Text>
      <View style={card}>
        <Text style={{ ...textStyle.small, color: c.ink }}>{t(`${hidden} voice${hidden === 1 ? '' : 's'} hidden after “Audio sounds wrong”`, `“소리가 이상해요”로 숨긴 목소리 ${hidden}개`)}</Text>
        {hidden > 0 && (
          <Pressable onPress={() => { restoreHiddenVoices(); setHidden(0); }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Bring them all back', '모두 되돌리기')}</Text>
          </Pressable>
        )}
      </View>

      <Text style={label}>{t('RECORDINGS ON THIS PHONE', '이 휴대폰의 녹음')}</Text>
      <View style={card}>
        <Text style={{ ...textStyle.small, color: c.ink, fontVariant: ['tabular-nums'] }}>
          {storage
            ? t(`${storage.words} word${storage.words === 1 ? '' : 's'}`, `단어 ${storage.words}개`) + ` · ${(storage.bytes / 1024 / 1024).toFixed(1)} MB`
            : t('Measuring…', '계산 중…')}
        </Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('Voices for words you added are downloaded when they’re due in the next 3 days, and removed when a word isn’t due for 14 days or more. Built-in words’ voices are part of the app.',
            '직접 추가한 단어의 목소리는 3일 안에 복습할 때 내려받고, 14일 이상 복습이 없으면 지웁니다. 기본 단어의 목소리는 앱에 들어 있어요.')}
        </Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('Dictionary voice: recordings of words from 한국어기초사전, National Institute of Korean Language (CC BY-SA 2.0 KR). Every 4th time a word you added comes up, a real person says it.',
            '사전 목소리: 국립국어원 한국어기초사전의 단어 녹음 (CC BY-SA 2.0 KR). 직접 추가한 단어가 4번째 나올 때마다 실제 사람이 읽어 줘요.')}
        </Text>
      </View>

      <View style={{ paddingHorizontal: 4 }}>
        <Text style={{ ...textStyle.note, color: c.textSecondary }}>
          {t('When you tap Check my writing, that piece (with its word list, style and course level) is sent to an AI service (Claude, by Anthropic) for feedback. Up to 10 checks a day. Nothing is sent if you finish without checking.',
            '‘글 확인’을 누르면 그 글(단어 목록, 문체, 과정 수준 포함)이 피드백을 위해 AI 서비스(Anthropic의 Claude)로 보내집니다. 하루 최대 10번. 확인하지 않고 끝내면 아무것도 보내지 않아요.')}
        </Text>
      </View>
    </ScrollView>
    </AuroraBackground>
  );
}
