import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, type Href } from 'expo-router';
import { Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { PLACEHOLDER, getPreviewStage } from '../lib/growth';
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
import { AccountCard } from '../components/account-card';
import {
  DEFAULT_REVIEW_LIMIT, DEFAULT_TARGET_RECALL, NEW_PER_DAY_MAX, NEW_PER_DAY_STEP, REVIEW_LIMIT_MAX, REVIEW_LIMIT_STEP,
  TARGET_RECALL_MAX, TARGET_RECALL_MIN, getNewPerDay, getReviewsPerDay, getTargetRecall, setNewPerDay, setReviewsPerDay,
  setTargetRecall, MASTERY_PER_DAY_MAX, MASTERY_REPLAYS_MAX, MASTERY_REPLAYS_MIN, getMasteryPerDay, getMasteryReplays,
  setMasteryPerDay, setMasteryReplays,
  getUserName, getUserNameKo, setUserName, setUserNameKo, getCompanion, getMaxStage,
  getDailyGoal, setDailyGoal, DAILY_GOAL_MAX,
} from '../lib/settings';
import { resetTodayGoals } from '../lib/daily-goal';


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
      {stepButton('minus', () => onChange(value - step), value <= min, `Fewer ${name}`)}
      <Text style={{ minWidth: 36, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
      {stepButton('plus', () => onChange(value + step), value >= max, `More ${name}`)}
    </View>
  );
  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;
  const label = { ...typography.label, color: c.muted } as const;
  const card = { ...glassCard(c), gap: 6 };
  const field = { ...glassInput(c), fontSize: 16, paddingVertical: 10 };
  // What grows, drawn small: the warrior figure, or the plant's stage
  const growStage = getPreviewStage() ?? getMaxStage();

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Settings</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      <AccountCard c={c} />

      <Text style={label}>YOUR NAME</Text>
      <View style={card}>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>For Home’s greeting: “좋은 저녁이에요, 게이브 · Good evening, Gabe.” Leave empty for no name.</Text>
        <TextInput value={name} onChangeText={setName} onEndEditing={() => setUserName(name)} onSubmitEditing={() => setUserName(name)}
              placeholder="Gabe" placeholderTextColor={c.muted} returnKeyType="done" autoCorrect={false} maxLength={30}
              accessibilityLabel="Your name"
              style={field} />
        <TextInput value={nameKo} onChangeText={setNameKo} onEndEditing={() => setUserNameKo(nameKo)} onSubmitEditing={() => setUserNameKo(nameKo)}
              placeholder="In Hangul (optional), e.g. 게이브" placeholderTextColor={c.muted} returnKeyType="done" autoCorrect={false} maxLength={30}
              accessibilityLabel="Your name in Hangul"
              style={field} />
      </View>

      <Text style={label}>WHAT GROWS</Text>
      <Pressable style={card} onPress={() => nav.push({ pathname: '/choose-companion', params: { from: 'settings' } })} accessibilityRole="button"
        accessibilityHint="Choose the plant or the warrior">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 52, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: c.glassChip }}>
            {companion === 'warrior'
              ? <WarriorFigure stage={growStage} size={0.42} />
              : <Text style={{ fontSize: 34 }}>{PLACEHOLDER.plant[growStage - 1]}</Text>}
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: c.ink }}>{companion === 'warrior' ? 'Warrior' : 'Plant'}</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>Change</Text>
          <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
        </View>
      </Pressable>

      <Text style={label}>DAILY LIMITS</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>New words a day</Text>
          {stepper(newPerDay, changeNew, NEW_PER_DAY_STEP, 0, NEW_PER_DAY_MAX, 'new words a day')}
        </View>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          How many words you haven’t studied yet are added to each day’s review.
        </Text>

        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />

        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Limit reviews</Text>
          <Switch value={reviewLimit !== null} accessibilityLabel="Limit reviews per day"
            onValueChange={(on) => changeReviewLimit(on ? DEFAULT_REVIEW_LIMIT : null)} />
        </View>
        {reviewLimit !== null && (
          <View style={row}>
            <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Reviews a day</Text>
            {stepper(reviewLimit, changeReviewLimit, REVIEW_LIMIT_STEP, REVIEW_LIMIT_STEP, REVIEW_LIMIT_MAX, 'reviews a day')}
          </View>
        )}
        {reviewLimit !== null && (
          <View style={row}>
            <Text style={{ fontSize: 14, color: c.textSecondary, flexShrink: 1 }}>Or type a number (1–{REVIEW_LIMIT_MAX})</Text>
            <TextInput value={reviewText} onChangeText={(t) => setReviewText(t.replace(/[^0-9]/g, ''))}
              onEndEditing={saveTypedReviews} onSubmitEditing={saveTypedReviews}
              keyboardType="number-pad" returnKeyType="done" maxLength={4} selectTextOnFocus
              accessibilityLabel="Reviews a day"
              style={{ width: 90, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'],
                borderWidth: 1, borderColor: c.glassEdge, borderRadius: 14, paddingVertical: 8, backgroundColor: c.glassFill }} />
          </View>
        )}
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          {reviewLimit === null
            ? 'No limit: every card that’s due is shown, so reviews never pile up. Recommended.'
            : 'Due cards over the limit wait until tomorrow, and they pile up if this happens often.'}
        </Text>
      </View>

      <Text style={label}>STUDYING</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Daily goal <Text style={{ color: c.textSecondary }}>· words a day</Text></Text>
          <TextInput value={goalText} onChangeText={(t) => setGoalText(t.replace(/[^0-9.,]/g, ''))}
            onEndEditing={() => saveGoal()} onSubmitEditing={() => saveGoal()}
            placeholder="Auto" placeholderTextColor={c.textSecondary}
            keyboardType="decimal-pad" returnKeyType="done" maxLength={4} selectTextOnFocus
            accessibilityLabel="Daily goal in words a day. Empty means Auto"
            style={{ width: 90, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'],
              borderWidth: 1, borderColor: c.glassEdge, borderRadius: 14, paddingVertical: 8, backgroundColor: c.glassFill }} />
        </View>
        {goalText !== '' && (
          <Pressable onPress={() => saveGoal('')} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Back to Auto</Text>
          </Pressable>
        )}
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          {goalText === ''
            ? 'Auto: what’s left to your next exam’s goal is shared evenly over the weeks, and this week’s part over the study days left. Never more than 1.5× your usual day, never less than 1 word.'
            : `${goalText} ${goalText === '1' ? 'word' : 'words'} a day ready for your next exam (words you’d remember on exam day), every study day (Progress → THIS WEEK).`}
        </Text>
      </View>

      <Text style={label}>MEMORY</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Target recall</Text>
          {stepper(targetRecall, changeRecall, 1, TARGET_RECALL_MIN, TARGET_RECALL_MAX, 'target recall')}
        </View>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          {targetRecall}%: a word comes back when you’d still remember it about {targetRecall} times out of 100.
          {targetRecall < DEFAULT_TARGET_RECALL ? ' Lower means longer gaps and fewer reviews, but you’ll forget more.'
            : targetRecall > DEFAULT_TARGET_RECALL ? ' Higher means you forget less, but reviews come much more often.'
            : ' Recommended.'}
          {' '}Changes only the next intervals, not words already scheduled. Each course’s exam prep has its own target.
        </Text>
      </View>

      <Text style={label}>REAL-SPEECH CHECKS</Text>
      <View style={[card, { gap: 10 }]}>
        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Checks a day</Text>
          {stepper(checksPerDay, (n) => { setMasteryPerDay(n); setChecks(getMasteryPerDay()); }, 1, 0, MASTERY_PER_DAY_MAX, 'real-speech checks a day')}
        </View>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          {checksPerDay === 0
            ? 'Off: checks only happen when you tap 🎧.'
            : `Up to ${checksPerDay} words a day: tricky words that became solid first, then words that look learned. Checks you start with 🎧 are extra and don’t count.`}
        </Text>
        <View style={row}>
          <Text style={{ fontSize: 16, color: c.ink, flexShrink: 1 }}>Replays</Text>
          {stepper(replays, (n) => { setMasteryReplays(n); setReplays(getMasteryReplays()); }, 1, MASTERY_REPLAYS_MIN, MASTERY_REPLAYS_MAX, 'replays per clip')}
        </View>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>How many times you can play a clip again after the first time.</Text>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={label}>PROBLEM REPORTS ({reports.length})</Text>
        {reports.length > 0 && (
          <Pressable onPress={() => Alert.alert('Clear all reports?', 'They’re removed from this list. Reports already sent stay with the developer.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Clear', style: 'destructive', onPress: () => { clearReports(); setReports([]); } },
          ])}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.amberText }}>Clear</Text>
          </Pressable>
        )}
      </View>
      {reports.length === 0 && <Text style={{ fontSize: 14, color: c.textSecondary }}>No reports yet.</Text>}
      {reports.map((r) => (
        <View key={r.id} style={card}>
          <ReportStatusPill status={r.status} sent={!!r.sent} isNew={r.status !== r.seen_status} />
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{r.word ?? '—'} · {REPORT_KIND[r.kind] ?? r.kind}</Text>
          {!!r.detail && <Text selectable style={{ fontSize: 14, color: c.ink }}>{r.detail}</Text>}
          <Text style={{ fontSize: 12, color: c.textSecondary }}>
            {new Date(r.created_at).toLocaleString()}{r.voice_id ? ` · voice ${r.voice_id.slice(r.voice_id.indexOf('-') + 1)}` : ''}
          </Text>
          {!!r.reply && (
            <Text selectable style={{ fontSize: 14, color: c.ink, marginTop: 2 }}>
              <Text style={{ fontWeight: '600' }}>Reply: </Text>{r.reply}
            </Text>
          )}
        </View>
      ))}

      <Text style={label}>HIDDEN VOICES</Text>
      <View style={card}>
        <Text style={{ fontSize: 16, color: c.ink }}>{hidden} voice{hidden === 1 ? '' : 's'} hidden after “Audio sounds wrong”</Text>
        {hidden > 0 && (
          <Pressable onPress={() => { restoreHiddenVoices(); setHidden(0); }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Bring them all back</Text>
          </Pressable>
        )}
      </View>

      <Text style={label}>RECORDINGS ON THIS PHONE</Text>
      <View style={card}>
        <Text style={{ fontSize: 16, color: c.ink, fontVariant: ['tabular-nums'] }}>
          {storage
            ? `${storage.words} word${storage.words === 1 ? '' : 's'} · ${(storage.bytes / 1024 / 1024).toFixed(1)} MB`
            : 'Measuring…'}
        </Text>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          Voices for words you added are downloaded when they’re due in the next 3 days, and removed when a word isn’t due for 14 days or more. Built-in words’ voices are part of the app.
        </Text>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          Dictionary voice: recordings of words from 한국어기초사전, National Institute of Korean Language (CC BY-SA 2.0 KR). Every 4th time a word you added comes up, a real person says it.
        </Text>
      </View>

      {isDev() && (
        <Pressable style={card} onPress={() => nav.push('/dev-tools' as Href)} accessibilityRole="button">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <SymbolView name="hammer.fill" size={16} tintColor={c.textSecondary} />
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: c.ink }}>Developer tools</Text>
            <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
          </View>
        </Pressable>
      )}

      <View style={{ paddingHorizontal: 4 }}>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          When you tap Check my writing, that piece (with its word list, style and course level) is sent to an AI service (Claude, by Anthropic) for feedback. Up to 10 checks a day. Nothing is sent if you finish without checking.
        </Text>
      </View>
    </ScrollView>
    </AuroraBackground>
  );
}
