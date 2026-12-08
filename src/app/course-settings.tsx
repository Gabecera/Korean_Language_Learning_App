import { useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { useTheme } from '../constants/colors';
import { getGroups } from '../lib/groups';
import {
  COURSE_DEFAULTS, COURSE_LEVELS, LIMITS, getCourseSettings, setCourseSetting,
  type CourseSettings, type FinalCovers, type TonightCard, type WritingTimer, type WritingWords,
} from '../lib/course-settings';
import { TRACKS, TrackPicker } from '../components/track-picker';
import { UndoToast } from '../components/undo-toast';
import { offerUndo } from '../lib/undo';

// Course settings for one group you made (⋯ on the group page → Course settings).
// Phase 2: the homework rules. Every value has a default; only changed ones are saved.

const TONIGHT: { value: TonightCard; label: string }[] = [
  { value: 'any', label: 'Any unit' },
  { value: 'quiz', label: 'Exam coming up' },
  { value: 'off', label: 'Off' },
];

const WRITING_WORDS: { value: WritingWords; label: string }[] = [
  { value: 'set', label: 'Tonight’s set' },
  { value: 'unit', label: 'Its unit' },
  { value: 'tricky', label: 'Tricky' },
];
const WRITING_STYLE: { value: CourseSettings['writingStyle']; label: string }[] = [
  { value: 'haeyo', label: '해요체' },
  { value: 'handa', label: '한다체' },
];
const WRITING_FORMAT: { value: CourseSettings['writingFormat']; label: string }[] = [
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'sentences', label: 'Sentences' },
];
const WRITING_TIMER: { value: WritingTimer; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'up', label: 'Count up' },
  { value: 'down', label: '10 min' },
];

const FINAL: { value: FinalCovers; label: string }[] = [
  { value: 'all', label: 'All books' },
  { value: 'last', label: 'Last book only' },
];

export default function CourseSettingsScreen() {
  const c = useTheme();
  const { group: groupId } = useLocalSearchParams<{ group: string }>();
  const [groupName] = useState(() => getGroups().find((g) => g.id === groupId)?.name ?? 'Course');
  // Changes stay on this screen until Save settings (s = what's shown, saved = what's stored)
  const [saved, setSaved] = useState(() => getCourseSettings(groupId));
  const [s, setS] = useState(saved);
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
    offerUndo(`Saved ${changed.length} setting${changed.length === 1 ? '' : 's'}`, () => {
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
  const navigation = useNavigation();
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert('Save your changes?', 'You changed some settings for this course.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      { text: 'Save', onPress: () => { save(); navigation.dispatch(data.action); } },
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
              style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1.5,
                borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: on ? c.onInk : c.ink }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const isDefault = (Object.keys(COURSE_DEFAULTS) as (keyof CourseSettings)[]).every((k) => s[k] === COURSE_DEFAULTS[k]);

  // − 2 + : round buttons with the number in between
  const stepButton = (icon: 'minus' | 'plus', onPress: () => void, disabled: boolean, label: string) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: c.border,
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
        {stepButton('minus', () => change(key, value - step), value <= min, `Less: ${name}`)}
        <Text style={{ minWidth: 44, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'] }}>
          {show ? show(value) : `${value}${unit}`}
        </Text>
        {stepButton('plus', () => change(key, value + step), value >= max, `More: ${name}`)}
      </View>
    );
  };

  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;
  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 10 } as const;
  const name = { fontSize: 16, color: c.ink, flexShrink: 1 } as const;
  const note = { fontSize: 13, color: c.textSecondary } as const;
  const line = <View style={{ height: 1, backgroundColor: c.border, marginVertical: 2 }} />;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Course settings</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }} numberOfLines={1}>{groupName}</Text>
        </View>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      <Text style={label}>HOMEWORK</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Right in a row to finish a word</Text>
          {stepper('correctInARow', 'right answers in a row')}
        </View>
        <Text style={note}>Okay and Easy count as right. Repeat or Hard starts the count again.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Easy the first time finishes the word</Text>
          <Switch value={s.easyFirstFinishes} onValueChange={(v) => change('easyFirstFinishes', v)}
            accessibilityLabel="Easy the first time finishes the word" />
        </View>
        {line}
        <View style={row}>
          <Text style={name}>Repeat comes back after</Text>
          {stepper('repeatAfter', 'cards before Repeat comes back')}
        </View>
        <View style={row}>
          <Text style={name}>Hard comes back after</Text>
          {stepper('hardAfter', 'cards before Hard comes back')}
        </View>
        <Text style={note}>Number of other cards in between.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Time per word</Text>
          {stepper('secondsPerWord', 'seconds per word', 's')}
        </View>
        <Text style={note}>Used for Home’s “about N min” estimate.</Text>
      </View>

      <Text style={label}>ADDING WORDS</Text>
      <View style={card}>
        <Text style={name}>New words start as</Text>
        <TrackPicker value={s.defaultTrack} onChange={(t) => change('defaultTrack', t)} />
        <Text style={note}>{TRACKS.find((t) => t.value === s.defaultTrack)!.help} You can change it for each word when adding.</Text>
        {line}
        <Text style={name}>Course level</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {COURSE_LEVELS.map((lv) => {
            const on = s.courseLevel === lv;
            return (
              <Pressable key={lv} onPress={() => change('courseLevel', lv)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1.5,
                  borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: on ? c.onInk : c.ink }}>{lv}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>Words the dictionary marks easier than this get an “Already know?” hint when you add them; harder ones get “Quiz only?”.</Text>
      </View>

      <Text style={label}>VOCAB TIME</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Vocab time a day</Text>
          {stepper('vocabBudget', 'minutes of vocab a day', '', (v) => `${v} min`)}
        </View>
        <Text style={note}>Covers tonight’s homework and the required review (waves 1–3). Tricky-now words always fit; at-risk words that don’t are offered first in the bonus, or come back tomorrow. Times are based on how fast you really go.</Text>
      </View>

      <Text style={label}>BUSY NIGHTS</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Nights before a project or presentation</Text>
          {stepper('busyNights', 'busy nights before a project or presentation', '', (v) => (v === 0 ? 'Off' : String(v)))}
        </View>
        <View style={row}>
          <Text style={name}>Vocab time on a busy night</Text>
          {stepper('busyBudget', 'minutes of vocab on a busy night', '', (v) => `${v} min`)}
        </View>
        <Text style={note}>Add projects and presentations on the course page (+ Add exam or event). On the nights before one, only tricky-now words are required and there’s no writing; the rest waits.</Text>
        <View style={row}>
          <Text style={name}>Weekend catch-up</Text>
          <Switch value={s.weekendCatchUp} onValueChange={(v) => change('weekendCatchUp', v)} accessibilityLabel="Weekend catch-up" />
        </View>
        {s.weekendCatchUp && (
          <View style={row}>
            <Text style={name}>Catch-up length</Text>
            {stepper('catchUpMin', 'minutes of catch-up', '', (v) => `${v} min`)}
          </View>
        )}
        <Text style={note}>The Saturday or Sunday after a busy night, Home offers an optional catch-up: the words that waited, then easy ones.</Text>
      </View>

      <Text style={label}>TONIGHT CARD ON HOME</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {TONIGHT.map((t) => {
            const on = s.tonightCard === t.value;
            return (
              <Pressable key={t.value} onPress={() => change('tonightCard', t.value)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1.5,
                  borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: on ? c.onInk : c.ink }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>
          {s.tonightCard === 'any'
            ? 'Shows homework for a unit with words you haven’t studied yet.'
            : s.tonightCard === 'quiz'
              ? 'Shows homework only for units with an exam coming up (a quiz, midterm…).'
              : 'Never shows homework from this course on Home. The Homework buttons still work.'}
        </Text>
      </View>

      <Text style={label}>EXAMS</Text>
      <View style={card}>
        <Text style={name}>A new Final covers</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {FINAL.map((t) => {
            const on = s.finalCovers === t.value;
            return (
              <Pressable key={t.value} onPress={() => change('finalCovers', t.value)} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1.5,
                  borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: on ? c.onInk : c.ink }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={note}>What + Add exam → Final picks to start with. A new Midterm starts with the first book. You can change the units of any exam.</Text>
      </View>

      <Text style={label}>EXAM REVIEW</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Right in a row to finish a word</Text>
          {stepper('examCorrectInARow', 'right answers in a row in exam review', '', (v) => (v === 0 ? 'Same' : String(v)))}
        </View>
        <Text style={note}>
          {s.examCorrectInARow === 0
            ? `Same as homework (${s.correctInARow}). Repeat and Hard come back like in homework.`
            : 'Repeat and Hard come back like in homework.'}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>Small batch</Text>
          {stepper('examBatchSmall', 'words in the small batch')}
        </View>
        <View style={row}>
          <Text style={name}>Big batch</Text>
          {stepper('examBatchLarge', 'words in the big batch')}
        </View>
        <Text style={note}>The sizes offered when you start an exam review, next to “All”.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Weakest words first</Text>
          <Switch value={s.examWeakestFirst} onValueChange={(v) => change('examWeakestFirst', v)} accessibilityLabel="Weakest words first" />
        </View>
        <Text style={note}>
          {s.examWeakestFirst
            ? 'Words you’re likely to have forgotten or often miss come first; words you’ve never studied come last.'
            : 'Words come in unit order.'}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>Exam answers change review dates</Text>
          <Switch value={s.examChangesSchedule} onValueChange={(v) => change('examChangesSchedule', v)}
            accessibilityLabel="Exam answers change review dates" />
        </View>
        <Text style={note}>
          {s.examChangesSchedule
            ? 'Exam answers also count as reviews and move each word’s next review date.'
            : 'Off: exam review is extra practice. Your Today’s review dates stay the same.'}
        </Text>
      </View>

      <Text style={label}>REAL-SPEECH CHECKS</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Check words that look learned</Text>
          <Switch value={s.masteryLearned} onValueChange={(v) => change('masteryLearned', v)} accessibilityLabel="Check words that look learned" />
        </View>
        <Text style={note}>A word with a 3-week gap and 3 right answers in a row gets one check. Tricky words that became solid always do.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Add checks during exam prep</Text>
          <Switch value={s.masteryPrep} onValueChange={(v) => change('masteryPrep', v)} accessibilityLabel="Add checks during exam prep" />
        </View>
        <Text style={note}>While an exam is in its prep window, its ever-tricky words get a check too. How many a day is in Settings.</Text>
      </View>

      <Text style={label}>WRITING PRACTICE</Text>
      <View style={card}>
        <Text style={name}>Words come from</Text>
        {choices('writingWords', WRITING_WORDS)}
        <Text style={note}>
          {s.writingWords === 'set'
            ? 'Home’s Write button uses the homework set you just studied.'
            : s.writingWords === 'unit'
              ? 'Home’s Write button uses the whole unit of the set you just studied.'
              : 'Home’s Write button uses this course’s tricky words.'}
          {' '}The group page and Tricky words screen have their own Write buttons.
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>Word chips</Text>
          {stepper('writingChips', 'word chips')}
        </View>
        {line}
        <Text style={name}>Style</Text>
        {choices('writingStyle', WRITING_STYLE)}
        <Text style={note}>What a new piece starts in. You can switch it while writing.</Text>
        {line}
        <Text style={name}>Length</Text>
        {choices('writingFormat', WRITING_FORMAT)}
        <Text style={note}>{s.writingFormat === 'paragraph' ? 'One paragraph of 3–5 sentences.' : 'One sentence for each word.'}</Text>
        {line}
        <Text style={name}>Timer</Text>
        {choices('writingTimer', WRITING_TIMER)}
        {line}
        <View style={row}>
          <Text style={name}>Wrong words → tricky words</Text>
          <Switch value={s.writingTricky} onValueChange={(v) => change('writingTricky', v)} accessibilityLabel="Words used wrongly become tricky words" />
        </View>
        <Text style={note}>When the AI check says you used a word wrongly, it joins your tricky words (wave 1 of Today’s review). Its review schedule doesn’t change.</Text>
      </View>

      <Text style={label}>EXAM PREP</Text>
      <View style={card}>
        <View style={row}>
          <Text style={name}>Start prep before an exam</Text>
          {stepper('prepDays', 'days of prep before an exam', '', (v) => (v === 0 ? 'Off' : `${v}d`))}
        </View>
        <Text style={note}>
          {s.prepDays === 0
            ? 'Off: no daily prep. Exam review still works.'
            : `A few at-risk words a day, starting ${s.prepDays} days before a dated exam, instead of a cram.`}
        </Text>
        {line}
        <View style={row}>
          <Text style={name}>Safe on exam day at</Text>
          {stepper('prepTarget', 'target recall on exam day', '%')}
        </View>
        <Text style={note}>Words predicted below this on the exam date get prep. Ever-tricky words always do.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Prep for quizzes too</Text>
          <Switch value={s.prepQuizzes} onValueChange={(v) => change('prepQuizzes', v)} accessibilityLabel="Prep for quizzes too" />
        </View>
        <Text style={note}>Midterms, finals and other exams always get prep. Quiz words are usually fresh from homework.</Text>
        {line}
        <View style={row}>
          <Text style={name}>Night before: tricky words</Text>
          <Switch value={s.prepNightBefore} onValueChange={(v) => change('prepNightBefore', v)} accessibilityLabel="Night before: tricky words" />
        </View>
        <Text style={note}>The day before the exam, Home offers a short pass over its tricky words.</Text>
      </View>

      <Pressable disabled={isDefault} style={{ alignItems: 'center', paddingVertical: 12, opacity: isDefault ? 0.4 : 1 }}
        onPress={() => Alert.alert('Reset to defaults?', 'All of this course’s settings go back to the defaults (tap Save settings to keep them).', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset', style: 'destructive', onPress: () => setS({ ...COURSE_DEFAULTS }) },
        ])}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.error }}>Reset to defaults</Text>
      </Pressable>
    </ScrollView>

    {/* Save bar, always visible at the bottom: Discard changes | Save settings */}
    <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.background }}>
      {dirty && (
        <Pressable onPress={() => setS(saved)} accessibilityLabel="Discard changes"
          style={({ pressed }) => ({ flex: 1, alignItems: 'center', paddingVertical: 15, borderRadius: 14, borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>Discard changes</Text>
        </Pressable>
      )}
      <Pressable onPress={save} disabled={!dirty} accessibilityLabel="Save settings"
        style={({ pressed }) => ({ flex: 1, alignItems: 'center', paddingVertical: 15, borderRadius: 14, backgroundColor: c.ink, opacity: !dirty ? 0.35 : pressed ? 0.8 : 1 })}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>{dirty ? 'Save settings' : 'Saved ✓'}</Text>
      </Pressable>
    </View>
    <UndoToast onUndo={reload} />
    </View>
  );
}
