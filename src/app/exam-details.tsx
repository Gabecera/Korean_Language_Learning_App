import { useCallback, useState, type ReactNode } from 'react';
import { Host, Slider } from '@expo/ui/swift-ui';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { DropMenu } from '../components/drop-menu';
import { ExamChart } from '../components/exam-chart';
import { GearRow } from '../components/exam-gear';
import { GradeCard, ResultCard } from '../components/exam-page/grade-card';
import { Milestones } from '../components/exam-page/milestones';
import { Section } from '../components/fold-section';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { UndoToast } from '../components/undo-toast';
import { getCompanion } from '../lib/settings';
import { fitWith, prepFit, type PrepFit } from '../lib/prep';
import { boostAt, examHeading, gearShare, goalQuestion, needsLine, pct, pctNum, projection, realScore, startBoost, stopBoost, type Point, type Projection } from '../lib/exam-projection';
import { MAX_BOOST_MIN } from '../lib/exam-boost';
import { cramChip, cramOffered } from '../lib/cram';
import { examNewWords } from '../lib/exam-new-words';
import { examFix, type ExamFix } from '../lib/goal-review';
import { forgetExamStatus } from '../lib/exam-status';
import { daysUntil, getExam, relativeDay, scopeLabel, type Exam } from '../lib/exams';
import type { MenuItem } from '../lib/menu-items';
import { nav } from '../lib/nav';
import { today } from '../lib/today';
import { canMarkMisses, markedMisses, missedLinkOpen } from '../lib/quiz-misses';
import { offerUndo } from '../lib/undo';
import { listUnits, listUserGroups } from '../lib/user-words';
import { weakWords, type WeakWord } from '../lib/weak-words';
import { locale, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Exam details, made simple (Dec 18). Opened from the Exams tab, Home's exam pill and a course page:
// 1. name, date, days left; the grade card (components/exam-page/grade-card.tsx); one main button
// 2. rows that open on a tap, empty ones hidden: Why 82%?, Chart and quizzes, Weak words (lib/weak-words.ts)
// 3. small buttons only when they apply (Cram, Mark missed words, Add your Grade); the rest is in the •••
// A past exam shows your result and its trophy at the top, and has no main button.
// "Extra minutes a night" is the old slider, in a closed row until the planner replaces it.
const WEAK_SHOWN = 5;

// The You line's last point shown here, per exam (localStorage, phone only): what's new since then flashes
const seenKey = (id: string) => `examSeen.${id}`;
function sinceLastVisit(p: Projection): { from: Point; times: number } | null {
  const last = p.history.at(-1);
  if (!last || p.days < 0) return null;
  let seen: Point | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(seenKey(p.exam.id)) ?? 'null');
  } catch {}
  localStorage.setItem(seenKey(p.exam.id), JSON.stringify(last));
  if (!seen || pctNum(last.value) <= pctNum(seen.value)) return null;
  // From the point shown last time (or the start of the chart, if that's older)
  return { from: seen.day >= p.start ? seen : { day: p.start, value: seen.value }, times: 3 };
}

type RowKey = 'why' | 'chart' | 'weak' | 'extra';
type NewWords = ReturnType<typeof examNewWords>;

export default function ExamDetails() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [exam, setExam] = useState(() => getExam(id));
  const [p, setP] = useState<Projection | null | undefined>(undefined); // undefined = working it out
  const [fresh, setFresh] = useState<NewWords>(null);
  const [weak, setWeak] = useState<WeakWord[]>([]);
  const [fix, setFix] = useState<ExamFix | null>(null); // "Fix your weak words": a midterm / final / other with weak words
  const [open, setOpen] = useState<Record<RowKey, boolean>>({ why: false, chart: false, weak: false, extra: false });
  const [allWeak, setAllWeak] = useState(false);
  const [plant] = useState(() => getCompanion() === 'plant'); // plant: plant care instead of gear
  const [minutes, setMinutes] = useState<number | null>(null); // the slider (null = not moved: the saved / offered minutes)
  const [flash, setFlash] = useState<{ from: Point; times: number } | null>(null);
  const [fit, setFit] = useState<PrepFit | null>(null); // "380 of 600 words fit before the exam" (Batch 3)

  useFocusEffect(useCallback(() => {
    const e = getExam(id);
    setExam(e);
    const timer = setTimeout(() => {
      setP(e ? projection(e) : null);
      setFresh(e && e.date !== null && daysUntil(e.date) >= 0 ? examNewWords(e) : null);
      setWeak(e ? weakWords(e) : []);
      setFix(e && e.kind !== 'quiz' && e.date !== null && daysUntil(e.date) >= 0 ? examFix(e) : null);
      setFit(e ? prepFit(e) : null);
      setMinutes(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [id]));

  function toggle(key: RowKey) {
    // What's new on the You line since your last visit flashes when the chart opens
    if (key === 'chart' && !open.chart && p) setFlash(sinceLastVisit(p));
    setOpen({ ...open, [key]: !open[key] });
  }

  // After turning the extra minutes on/off: fresh numbers here and on Home's pill
  function redraw(e: Exam) {
    forgetExamStatus();
    setP(projection(e));
  }
  function addMinutes(e: Exam, minutes: number, before: number | null) {
    // Study schedule Batch 2: if tonight would pass the night's limit (45 min), ask once first
    const plan = today().night;
    const tonightMin = plan.totalMin + Math.max(0, minutes - (before ?? 0));
    if (tonightMin > plan.baseMin) {
      Alert.alert(
        t(`Tonight would be about ${tonightMin} min`, `오늘 밤은 약 ${tonightMin}분이 돼요`),
        t(`That's more than your ${plan.baseMin} minutes. Add ${minutes} min a night anyway?`, `${plan.baseMin}분보다 길어요. 그래도 매일 밤 ${minutes}분 추가할까요?`),
        [{ text: t('Cancel', '취소'), style: 'cancel' }, { text: t('Add', '추가'), onPress: () => applyMinutes(e, minutes, before) }],
      );
      return;
    }
    applyMinutes(e, minutes, before);
  }
  function applyMinutes(e: Exam, minutes: number, before: number | null) {
    startBoost(e, minutes);
    redraw(e);
    setMinutes(null);
    offerUndo(t(`Added ${minutes} min a night`, `매일 밤 ${minutes}분 추가됨`), () => (before ? startBoost(e, before) : stopBoost(e)));
  }
  function turnOff(e: Exam, minutes: number) {
    stopBoost(e);
    redraw(e);
    offerUndo(t('Extra minutes off', '추가 시간 꺼짐'), () => startBoost(e, minutes));
  }

  const back = (
    <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t('Back', '뒤로')}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name="chevron.left" size={17} weight="semibold" tintColor={c.ink} />
    </Glass>
  );

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 16 }}>
          {back}
          <Text style={{ ...textStyle.body, color: c.textSecondary }}>{t('This exam was deleted.', '삭제된 시험이에요.')}</Text>
        </View>
      </AuroraBackground>
    );
  }

  const dated = exam.date !== null;
  const past = dated && daysUntil(exam.date!) < 0;
  const over = dated && canMarkMisses(exam); // also on exam day, once its time has passed
  const canCram = !over && cramOffered(exam);
  const openEdit = () => nav.push({ pathname: '/exam', params: { group: exam.groupId, id: exam.id } });
  const openMisses = () => nav.push({ pathname: '/quiz-misses', params: { exam: exam.id } });
  const openCram = () => nav.push({ pathname: '/cram', params: { exam: exam.id } });

  // Small buttons, only when they apply. Cram: the last 7 days (before that it's in the •••)
  const showCram = canCram && cramChip(exam);
  const showMisses = missedLinkOpen(exam); // for 7 days after the exam
  const missed = canMarkMisses(exam) ? markedMisses(exam.id).size : 0;
  const missedLabel = missed ? t(`Missed ${missed}`, `틀린 단어 ${missed}개`) : t('Mark missed words', '틀린 단어 표시');
  const showAdd = past && realScore(exam) === null && !(exam.kind === 'quiz' && showMisses); // a quiz's Grade comes from its missed words
  const menu: MenuItem[] = [
    { label: t('Edit exam', '시험 수정'), icon: 'pencil', run: openEdit },
    ...(dated && !over && p ? [{ label: t('Review now', '지금 복습'), icon: 'play' as const, run: () => nav.push({ pathname: '/exam-start', params: { exam: exam.id } }) }] : []),
    ...(canCram && !showCram ? [{ label: t('Cram', '벼락치기'), icon: 'bolt' as const, run: openCram }] : []),
    ...(over && !showMisses ? [{ label: missedLabel, icon: 'xmark.circle' as const, run: openMisses }] : []),
  ];

  const fixLine = fix ? t(`${fix.ids.length} ${fix.ids.length === 1 ? 'word' : 'words'} · about ${fix.minutes} min`, `단어 ${fix.ids.length}개 · 약 ${fix.minutes}분`) : '';
  const date = dated
    ? `${new Date(exam.date!).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })} · ${relativeDay(exam.date!)}`
    : t('No date yet', '날짜 없음');

  return (
    <AuroraBackground variant="session">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 72, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {back}
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
            <DropMenu sections={[menu]} accessibilityLabel={t('More options', '더 보기')} />
          </View>
        </View>
        <View>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{examHeading(exam)}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 2 }}>{date}</Text>
        </View>

        {p === undefined ? (
          <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
        ) : (
          <>
            {p === null ? (
              <Glass style={{ padding: 18 }}>
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                  {past ? t('Nothing was saved for this exam.', '이 시험은 저장된 기록이 없어요.')
                    : !dated ? t('Give this exam a date to see a forecast.', '날짜를 정하면 예상 성적을 볼 수 있어요.')
                    : t('The forecast starts when you study its words (homework).', '시험 단어를 공부하면(숙제) 예상이 시작돼요.')}
                </Text>
              </Glass>
            ) : past ? <ResultCard p={p} /> : <GradeCard p={p} />}

            {dated && !over && (fresh ? (
              <GlowButton icon="play.fill" label={t(`Learn ${fresh.count} new ${fresh.count === 1 ? 'word' : 'words'}`, `새 단어 ${fresh.count}개 배우기`)} onPress={() => nav.push(fresh.open())} />
            ) : fix ? (
              <View style={{ gap: 6 }}>
                <GlowButton icon="play.fill" label={t('Fix your weak words', '약한 단어 복습하기')} accessibilityHint={fixLine}
                  onPress={() => nav.push({ pathname: '/review', params: { mode: 'goal', group: exam.groupId, exam: exam.id } })} />
                <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>{fixLine}</Text>
              </View>
            ) : p && p.days > 0 ? (
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, textAlign: 'center', paddingVertical: 6 }}>{t('Keep doing your normal nights', '평소처럼 매일 밤 공부하세요')}</Text>
            ) : null)}

            {(showCram || showMisses || showAdd) && (
              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                {showAdd && <Pill icon="plus" label={t('Add your Grade', '성적 넣기')} onPress={exam.kind === 'quiz' ? openMisses : openEdit} />}
                {showCram && <Pill icon="bolt.fill" label={t('Cram', '벼락치기')} onPress={openCram} />}
                {showMisses && <Pill icon="xmark.circle" label={missedLabel} onPress={openMisses} />}
              </View>
            )}

            {p && p.units.length > 0 && (
              <Section title={past ? t('Units on exam day', '시험 날의 단원별 예상') : t(`Why ${pct(p.score)}?`, `왜 ${pct(p.score)}예요?`)} open={open.why} onToggle={() => toggle('why')}>
                <Why p={p} />
              </Section>
            )}
            {p && (
              <Section title={p.milestones.length ? t('Chart and quizzes', '그래프와 퀴즈') : t('Chart', '그래프')} open={open.chart} onToggle={() => toggle('chart')}>
                <View style={{ gap: 18 }}>
                  <ExamChart p={p} flash={flash} view={p.boost && (minutes !== null || p.boost.on) ? boostAt(p, minutes ?? p.boost.minutes) : null} />
                  <Milestones p={p} />
                  <GearRow share={Math.min(1, gearShare(p))} plant={plant} />
                </View>
              </Section>
            )}
            {weak.length > 0 && (
              <Section title={t(`Weak words · ${weak.length}`, `약한 단어 · ${weak.length}개`)} open={open.weak} onToggle={() => toggle('weak')}>
                <View>
                  {(allWeak ? weak : weak.slice(0, WEAK_SHOWN)).map(({ word, why }, i) => (
                    <Row key={word.id} first={i === 0}>
                      <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{word.word}</Text>
                      <Text numberOfLines={1} style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>{word.meaning}</Text>
                      <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{why === 'missed' ? t('missed on a test', '시험에서 틀림') : t('tricky', '어려움')}</Text>
                    </Row>
                  ))}
                  {weak.length > WEAK_SHOWN && (
                    <Pressable onPress={() => setAllWeak((v) => !v)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', borderTopWidth: 1, borderTopColor: c.chartGrid }}>
                      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{allWeak ? t('Show fewer', '접기') : t(`Show all ${weak.length}`, `${weak.length}개 모두 보기`)}</Text>
                    </Pressable>
                  )}
                </View>
              </Section>
            )}
            {/* Until the planner: the old 0–30 slider, closed */}
            {p?.boost && (() => {
              const b = p.boost!;
              const m = minutes ?? (b.on ? b.minutes : 0);
              const line = needsLine(p);
              // Study schedule Batch 6: the course's target as a question (same text as Home's)
              const night = today().night;
              const ask = !b.on && m === 0 ? goalQuestion(p, night.totalMin, night.baseMin) : null;
              const changed = b.on ? m !== b.minutes : m > 0;
              return (
                <Section title={t('Extra minutes a night', '매일 밤 추가 시간')} open={open.extra} onToggle={() => toggle('extra')}
                  tag={b.on ? t(`+${b.minutes} min a night`, `매일 밤 +${b.minutes}분`) : undefined}>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'] }}>{m === 0 ? t('None', '없음') : t(`+${m} min`, `+${m}분`)}</Text>
                  </View>
                  {ask && <Text style={{ ...textStyle.small, color: c.ink }}>{ask.text}</Text>}
                  {fit && fitWith(fit, m) < fit.studied && (
                    <Text style={{ ...textStyle.note, color: c.ink }}>
                      {t(`${fitWith(fit, m)} of ${fit.studied} words fit before the ${exam.kind === 'quiz' ? 'quiz' : 'exam'}`, `${exam.kind === 'quiz' ? '퀴즈' : '시험'} 전까지 단어 ${fit.studied}개 중 ${fitWith(fit, m)}개를 볼 수 있어요`)}
                    </Text>
                  )}
                  <Host matchContents={{ vertical: true }} style={{ alignSelf: 'stretch' }}>
                    <Slider value={m} min={0} max={MAX_BOOST_MIN} step={1} onValueChange={(x) => setMinutes(Math.round(x))} />
                  </Host>
                  {line && <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: p.short ? c.amberText : c.goodText }}>{line}</Text>}
                  <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
                    {t(`${Math.round((m * 60) / 20)} of your shakiest ${exam.kind === 'quiz' ? 'quiz' : 'exam'} words a night join tonight’s Exam words, until you’re back on track. This raises the forecast; Earned so far climbs as you do them.`,
                      `다시 순조로워질 때까지 매일 밤 가장 불안한 ${exam.kind === 'quiz' ? '퀴즈' : '시험'} 단어 ${Math.round((m * 60) / 20)}개가 시험 단어에 추가돼요. 예상 성적이 올라가고, 단어를 할수록 지금까지 얻은 점수도 올라가요.`)}
                  </Text>
                  {changed && m > 0 && (
                    <GlowButton label={b.on ? t(`Change to ${m} min a night`, `매일 밤 ${m}분으로 변경`) : t(`Add ${m} min a night`, `매일 밤 ${m}분 추가`)} icon="plus"
                      onPress={() => addMinutes(exam, m, b.on ? b.minutes : null)} />
                  )}
                  {b.on && (
                    <View style={{ flexDirection: 'row' }}>
                      <Pill icon="xmark" label={t('Turn off extra minutes', '추가 시간 끄기')} onPress={() => turnOff(exam, b.minutes)} />
                    </View>
                  )}
                </Section>
              );
            })()}
          </>
        )}
      </ScrollView>
      <UndoToast onUndo={() => {
        // Undo of extra minutes or of an exam edit (src/app/exam.tsx): read the exam again
        const e = getExam(id);
        setExam(e);
        if (e) redraw(e);
      }} />
    </AuroraBackground>
  );
}

// "Why 82%?": what the number is made of. Each unit's words on exam day, then the correction from your real
// results (scoreBias): together they give the number at the top
function Why({ p }: { p: Projection }) {
  const c = useTheme();
  const points = p.days < 0 ? 0 : Math.round(p.bias * 100);
  const course = listUserGroups().find((g) => g.id === p.exam.groupId)?.name;
  const n = Math.abs(points) === 1 ? 'point' : 'points';
  return (
    <View>
      <Text style={{ ...textStyle.note, color: c.textSecondary, paddingBottom: 6 }}>
        {[course, scopeLabel(p.exam, listUnits(p.exam.groupId))].filter(Boolean).join(' · ')}{'\n'}
        {t('How much of each unit you should remember on exam day:', '시험 날 단원마다 기억할 것으로 예상되는 정도예요:')}
      </Text>
      {p.units.map((u, i) => (
        <Row key={u.id || 'none'} first={i === 0}>
          <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>{u.name}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`${u.words} ${u.words === 1 ? 'word' : 'words'}`, `단어 ${u.words}개`)}</Text>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, minWidth: 40, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{pct(u.share)}</Text>
        </Row>
      ))}
      {p.notStudied > 0 && (
        <Row>
          <Text style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>{t(`${p.notStudied} ${p.notStudied === 1 ? 'word isn’t' : 'words aren’t'} studied yet and count as 0%.`, `아직 안 배운 단어 ${p.notStudied}개는 0%로 계산돼요.`)}</Text>
        </Row>
      )}
      {points !== 0 && (
        <Row>
          <Text style={{ ...textStyle.note, flex: 1, color: c.ink }}>{t(`Past quizzes and tests: ${points > 0 ? '+' : '-'}${Math.abs(points)} ${n}. This changes after your next result.`, `지난 퀴즈와 시험: ${points > 0 ? '+' : '-'}${Math.abs(points)}점. 다음 결과가 나오면 바뀌어요.`)}</Text>
        </Row>
      )}
    </View>
  );
}

function Row({ first = false, children }: { first?: boolean; children: ReactNode }) {
  const c = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingVertical: 10, borderTopWidth: first ? 0 : 1, borderTopColor: c.chartGrid }}>{children}</View>;
}

function Pill({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ minHeight: 40, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <SymbolView name={icon} size={14} tintColor={c.ink} />
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{label}</Text>
    </Glass>
  );
}
