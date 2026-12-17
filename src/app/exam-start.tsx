import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton, glassCard } from '../components/glass/form';
import { getCourseSettings } from '../lib/course-settings';
import { t } from '../lib/i18n';
import { listUnits } from '../lib/user-words';
import { openSession, startSession } from '../lib/homework';
import {
  coversAll, examProgress, examUnits, examWhen, examWords, getExam, pickBatch, scopeLabel, shakyForExam, trickyInExam, type BatchSize,
} from '../lib/exams';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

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
  const weakest = settings.examWeakestFirst ? t('Weakest', '약한 순') : t('First', '처음부터');
  const sizes: { value: BatchSize; label: string; note: string }[] = [];
  const [shakyIds] = useState(() => new Set(exam ? shakyForExam(exam.id) : []));
  const shakyCount = words.filter((w) => shakyIds.has(w.id)).length;
  // Tricky word history in these units (homework, Today's review and exam misses all count)
  const [tricky] = useState(() => {
    const tk = exam ? trickyInExam(exam) : { now: [], ever: [] };
    return { now: new Set(tk.now), ever: new Set(tk.ever) };
  });
  const trickyNow = words.filter((w) => tricky.now.has(w.id)).length;
  const trickyEver = words.filter((w) => tricky.ever.has(w.id)).length;
  if (progress?.perDay && progress.left > 0 && progress.perDay < words.length) {
    sizes.push({
      value: 'today', label: t(`Today’s ${progress.perDay}`, `오늘 분량 ${progress.perDay}개`),
      note: t(`Suggested: ${progress.left} words not reviewed yet for this exam ÷ ${progress.daysLeft} day${progress.daysLeft === 1 ? '' : 's'} left`,
        `추천: 이 시험에서 아직 복습 안 한 단어 ${progress.left}개 ÷ 남은 ${progress.daysLeft}일`),
    });
  }
  if (words.length > settings.examBatchSmall) sizes.push({ value: 'small', label: t(`${weakest} ${settings.examBatchSmall}`, `${weakest} ${settings.examBatchSmall}개`), note: '' });
  if (words.length > settings.examBatchLarge) sizes.push({ value: 'large', label: t(`${weakest} ${settings.examBatchLarge}`, `${weakest} ${settings.examBatchLarge}개`), note: '' });
  sizes.push({ value: 'all', label: t(`All ${words.length}`, `전체 ${words.length}개`), note: '' });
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
    sizes.unshift({ value: 'tricky-ever', label: t(`Ever tricky (${trickyEver})`, `어려웠던 단어 (${trickyEver})`), note: t('Every word that was ever tricky, including ones that are improving or solid now', '한 번이라도 어려웠던 모든 단어 (지금 나아지는 중이거나 확실한 단어 포함)') });
  }
  if (trickyNow > 0) {
    sizes.unshift({ value: 'tricky-now', label: t(`Tricky now (${trickyNow})`, `지금 어려운 단어 (${trickyNow})`), note: t('Missed in homework, Today’s review or an exam review, and not solid yet', '숙제, 오늘의 복습, 시험 복습에서 틀렸고 아직 확실하지 않은 단어') });
  }
  if (shakyCount > 0) {
    sizes.unshift({ value: 'shaky', label: t(`Shaky words (${shakyCount})`, `불안한 단어 (${shakyCount})`), note: t('Repeat or Hard in this exam’s earlier reviews, not right since', '이 시험의 이전 복습에서 다시/어려움을 눌렀고 그 뒤로 아직 못 맞힌 단어') });
  }

  const batch = useMemo(() => (exam ? pickBatch(exam, words, size) : []), [exam, words, size]);
  const minutes = Math.max(1, Math.round((batch.length * settings.secondsPerWord) / 60));

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This exam no longer exists.', '이 시험은 더 이상 없어요.')}</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>{t('Back', '뒤로')}</Text></Pressable>
        </View>
      </AuroraBackground>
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

  const label = { ...typography.label, color: c.muted } as const;
  const card = { ...glassCard(c), gap: 6 };
  const note = { ...textStyle.note, color: c.textSecondary } as const;
  const check = (key: string, name: string, count: number) => {
    const on = chosen.has(key);
    return (
      <Pressable key={key} onPress={() => toggle(key)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
        <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
        <Text style={{ ...textStyle.small, flex: 1, color: c.ink }} numberOfLines={1}>{name}</Text>
        <Text style={note}>{count}</Text>
      </Pressable>
    );
  };

  return (
    <AuroraBackground>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }} numberOfLines={2}>{t(`Review ${exam.name}`, `${exam.name} 복습`)}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {exam.date !== null ? `${examWhen(exam)} · ` : ''}{scopeLabel(exam, listUnits(exam.groupId))}
          </Text>
        </View>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {open && (
        <View style={[card, { borderColor: c.goodEdge, gap: 10 }]}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
            {t(`${open.kind === 'exam-shaky' ? 'Shaky words' : 'Review'} in progress: ${open.state.done.length} of ${open.state.words.length} done`,
              `${open.kind === 'exam-shaky' ? '불안한 단어' : '복습'} 진행 중: ${open.state.words.length}개 중 ${open.state.done.length}개 완료`)}
          </Text>
          <Pressable onPress={() => go(open.id)} accessibilityRole="button"
            style={({ pressed }) => ({ minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.goodEdge, backgroundColor: c.goodBg, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{t('Resume', '이어서 하기')}</Text>
          </Pressable>
          <Text style={note}>{t('Starting a new review below replaces it.', '아래에서 새 복습을 시작하면 이 복습은 바뀌어요.')}</Text>
        </View>
      )}

      <Text style={label}>{t('UNITS FOR THIS REVIEW', '이번 복습 단원')}</Text>
      <View style={card}>
        {units.map((u) => check(u.id, u.book ? `${u.name} · ${u.book}` : u.name, allWords.filter((w) => w.unitId === u.id).length))}
        {hasNoUnit && check('none', t('No unit', '단원 없음'), allWords.filter((w) => !w.unitId || !unitKeys.has(w.unitId)).length)}
        {units.length === 0 && !hasNoUnit && <Text style={note}>{t('This exam has no units with words yet.', '이 시험에는 아직 단어가 있는 단원이 없어요.')}</Text>}
        <Text style={note}>{t('Unticking a unit only changes this review, not the exam.', '단원 선택을 빼도 이번 복습만 바뀌고 시험은 그대로예요.')}</Text>
      </View>

      <Text style={label}>{t('HOW MANY', '분량')}</Text>
      <View style={card}>
        {sizes.map((s) => {
          const on = size === s.value;
          return (
            <Pressable key={s.value} onPress={() => setSize(s.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name={on ? 'largecircle.fill.circle' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ ...textStyle.small, fontFamily: on ? font.semibold : font.regular, color: c.ink }}>{s.label}</Text>
                {!!s.note && <Text style={note}>{s.note}</Text>}
              </View>
            </Pressable>
          );
        })}
        <Text style={note}>
          {settings.examWeakestFirst
            ? t('Weakest first: words you’ve likely forgotten or often miss come first; words you’ve never studied come last.', '약한 순: 잊었을 것 같거나 자주 틀리는 단어가 먼저, 한 번도 안 배운 단어는 마지막에 나와요.')
            : t('In unit order (Weakest first is off in Course settings).', '단원 순서대로 (과정 설정에서 약한 순이 꺼져 있어요).')}
          {progress ? t(` Reviewed for this exam so far: ${progress.total - progress.left} of ${progress.total}.`, ` 지금까지 이 시험 복습: ${progress.total}개 중 ${progress.total - progress.left}개.`) : ''}
        </Text>
      </View>

      <GlowButton icon={batch.length ? 'play.fill' : undefined} disabled={batch.length === 0} onPress={start}
        label={batch.length === 0 ? t('No words to review', '복습할 단어 없음') : t(`Start · ${batch.length} word${batch.length === 1 ? '' : 's'} · about ${minutes} min`, `시작 · 단어 ${batch.length}개 · 약 ${minutes}분`)} />
      <Text style={[note, { textAlign: 'center' }]}>
        {settings.examChangesSchedule
          ? t('Your answers also count as reviews (Course settings).', '답이 복습으로도 기록돼요 (과정 설정).')
          : t('Extra practice: your Today’s review dates don’t change.', '추가 연습: 오늘의 복습 날짜는 바뀌지 않아요.')}
      </Text>
    </ScrollView>
    </AuroraBackground>
  );
}
