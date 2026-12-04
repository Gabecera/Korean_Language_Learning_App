import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { useTheme } from '../constants/colors';
import { getCourseSettings } from '../lib/course-settings';
import { listUnits } from '../lib/user-words';
import { openSession, startSession } from '../lib/homework';
import {
  coversAll, examProgress, examUnits, examWhen, examWords, getExam, pickBatch, scopeLabel, shakyForExam, trickyInExam, type BatchSize,
} from '../lib/exams';

// Start an exam review: /exam-start?exam=<id> (&size=today to pick today's batch).
// The exam's units can be unticked for this session only; the exam itself doesn't change.

export default function ExamStartScreen() {
  const c = useTheme();
  const { exam: examId, size: startSize } = useLocalSearchParams<{ exam: string; size?: string }>();
  const [exam] = useState(() => getExam(examId));
  const [units] = useState(() => (exam ? examUnits(exam, listUnits(exam.groupId)) : []));
  const [allWords] = useState(() => (exam ? examWords(exam) : []));
  const [settings] = useState(() => getCourseSettings(exam?.groupId ?? ''));
  const [open] = useState(() => {
    const s = exam ? openSession(exam.groupId, exam.id) : null;
    return s && s.state.queue.length > 0 ? s : null;
  });
  const [unitKeys] = useState(() => new Set(units.map((u) => u.id)));
  const hasNoUnit = !!exam && coversAll(exam) && allWords.some((w) => !w.unitId || !unitKeys.has(w.unitId));
  // Units ticked for this session ('none' = words with no unit)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set([...units.map((u) => u.id), 'none']));

  const words = useMemo(
    () => allWords.filter((w) => chosen.has(w.unitId && unitKeys.has(w.unitId) ? w.unitId : 'none')),
    [allWords, chosen, unitKeys],
  );
  const progress = useMemo(() => (exam ? examProgress(exam, words) : null), [exam, words]);

  // Sizes on offer; "today's batch" only when the exam has a date and words are left
  const weakest = settings.examWeakestFirst ? 'Weakest' : 'First';
  const sizes: { value: BatchSize; label: string; note: string }[] = [];
  const [shakyIds] = useState(() => new Set(exam ? shakyForExam(exam.id) : []));
  const shakyCount = words.filter((w) => shakyIds.has(w.id)).length;
  // Tricky word history in these units (homework, Today's review and exam misses all count)
  const [tricky] = useState(() => {
    const t = exam ? trickyInExam(exam) : { now: [], ever: [] };
    return { now: new Set(t.now), ever: new Set(t.ever) };
  });
  const trickyNow = words.filter((w) => tricky.now.has(w.id)).length;
  const trickyEver = words.filter((w) => tricky.ever.has(w.id)).length;
  if (progress?.perDay && progress.left > 0 && progress.perDay < words.length) {
    sizes.push({
      value: 'today', label: `Today’s ${progress.perDay}`,
      note: `Suggested: ${progress.left} words not reviewed yet for this exam ÷ ${progress.daysLeft} day${progress.daysLeft === 1 ? '' : 's'} left`,
    });
  }
  if (words.length > settings.examBatchSmall) sizes.push({ value: 'small', label: `${weakest} ${settings.examBatchSmall}`, note: '' });
  if (words.length > settings.examBatchLarge) sizes.push({ value: 'large', label: `${weakest} ${settings.examBatchLarge}`, note: '' });
  sizes.push({ value: 'all', label: `All ${words.length}`, note: '' });
  // Until you pick one: the first size on offer (today's batch when there is one, else the small batch)
  const [pickedSize, setSize] = useState<BatchSize | null>(
    startSize === 'today' || startSize === 'shaky' || startSize === 'tricky-now' ? startSize : null);
  const size = pickedSize && (sizes.some((s) => s.value === pickedSize)
    || (pickedSize === 'shaky' && shakyCount > 0) || (pickedSize === 'tricky-now' && trickyNow > 0)
    || (pickedSize === 'tricky-ever' && trickyEver > 0))
    ? pickedSize
    : sizes[0].value;
  // Tricky and shaky words go at the top of the list (not picked unless you tap them)
  if (trickyEver > trickyNow) {
    sizes.unshift({ value: 'tricky-ever', label: `Ever tricky (${trickyEver})`, note: 'Every word that was ever tricky, including ones that are improving or solid now' });
  }
  if (trickyNow > 0) {
    sizes.unshift({ value: 'tricky-now', label: `Tricky now (${trickyNow})`, note: 'Missed in homework, Today’s review or an exam review, and not solid yet' });
  }
  if (shakyCount > 0) {
    sizes.unshift({ value: 'shaky', label: `Shaky words (${shakyCount})`, note: 'Repeat or Hard in this exam’s earlier reviews, not right since' });
  }

  const batch = useMemo(() => (exam ? pickBatch(exam, words, size) : []), [exam, words, size]);
  const minutes = Math.max(1, Math.round((batch.length * settings.secondsPerWord) / 60));

  if (!exam) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: c.background }}>
        <Text style={{ color: c.ink, fontSize: 17 }}>This exam no longer exists.</Text>
        <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>Back</Text></Pressable>
      </View>
    );
  }

  const go = (session: string) =>
    nav.replace({ pathname: '/review', params: { mode: 'exam', group: exam.groupId, exam: exam.id, session } });
  const start = () => go(startSession(exam.groupId, exam.id, batch.map((w) => w.id), size === 'shaky' || size === 'tricky-now' || size === 'tricky-ever' ? 'exam-shaky' : 'exam'));

  function toggle(key: string) {
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 6 } as const;
  const note = { fontSize: 13, color: c.textSecondary } as const;
  const check = (key: string, name: string, count: number) => {
    const on = chosen.has(key);
    return (
      <Pressable key={key} onPress={() => toggle(key)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
        <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.ink : c.textSecondary} />
        <Text style={{ flex: 1, fontSize: 16, color: c.ink }} numberOfLines={1}>{name}</Text>
        <Text style={note}>{count}</Text>
      </Pressable>
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }} numberOfLines={2}>Review {exam.name}</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>
            {exam.date !== null ? `${examWhen(exam)} · ` : ''}{scopeLabel(exam, listUnits(exam.groupId))}
          </Text>
        </View>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      {open && (
        <View style={[card, { borderWidth: 1.5, borderColor: c.ink, backgroundColor: 'transparent', gap: 10 }]}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>
            {open.kind === 'exam-shaky' ? 'Shaky words' : 'Review'} in progress: {open.state.done.length} of {open.state.words.length} done
          </Text>
          <Pressable onPress={() => go(open.id)}
            style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>Resume</Text>
          </Pressable>
          <Text style={note}>Starting a new review below replaces it.</Text>
        </View>
      )}

      <Text style={label}>UNITS FOR THIS REVIEW</Text>
      <View style={card}>
        {units.map((u) => check(u.id, u.book ? `${u.name} · ${u.book}` : u.name, allWords.filter((w) => w.unitId === u.id).length))}
        {hasNoUnit && check('none', 'No unit', allWords.filter((w) => !w.unitId || !unitKeys.has(w.unitId)).length)}
        {units.length === 0 && !hasNoUnit && <Text style={note}>This exam has no units with words yet.</Text>}
        <Text style={note}>Unticking a unit only changes this review, not the exam.</Text>
      </View>

      <Text style={label}>HOW MANY</Text>
      <View style={card}>
        {sizes.map((s) => {
          const on = size === s.value;
          return (
            <Pressable key={s.value} onPress={() => setSize(s.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name={on ? 'largecircle.fill.circle' : 'circle'} size={22} tintColor={on ? c.ink : c.textSecondary} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 16, color: c.ink, fontWeight: on ? '600' : '400' }}>{s.label}</Text>
                {!!s.note && <Text style={note}>{s.note}</Text>}
              </View>
            </Pressable>
          );
        })}
        <Text style={note}>
          {settings.examWeakestFirst
            ? 'Weakest first: words you’ve likely forgotten or often miss come first; words you’ve never studied come last.'
            : 'In unit order (Weakest first is off in Course settings).'}
          {progress ? ` Reviewed for this exam so far: ${progress.total - progress.left} of ${progress.total}.` : ''}
        </Text>
      </View>

      <Pressable onPress={start} disabled={batch.length === 0}
        style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center', opacity: batch.length === 0 ? 0.4 : pressed ? 0.8 : 1 })}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>
          {batch.length === 0 ? 'No words to review' : `Start · ${batch.length} word${batch.length === 1 ? '' : 's'} · about ${minutes} min`}
        </Text>
      </Pressable>
      <Text style={[note, { textAlign: 'center' }]}>
        {settings.examChangesSchedule
          ? 'Your answers also count as reviews (Course settings).'
          : 'Extra practice: your Today’s review dates don’t change.'}
      </Text>
    </ScrollView>
  );
}
