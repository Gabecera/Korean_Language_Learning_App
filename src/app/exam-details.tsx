import { useCallback, useState } from 'react';
import { Host, Slider } from '@expo/ui/swift-ui';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { ExamChart, ExamStatusCard } from '../components/exam-chart';
import { GRADES, gradeColor, gradeOf, letterOf, nextGrade } from '../lib/grades';
import { GearRow, gearLabel } from '../components/exam-gear';
import { getCompanion } from '../lib/settings';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { UndoToast } from '../components/undo-toast';
import { fitWith, prepFit, type PrepFit } from '../lib/prep';
import { CHECKPOINTS, boostAt, goalQuestion, examHeading, examSubtitle, gearShare, needsLine, nextMilestone, pct, pctNum, realPct, realScore, projection, examHeadingShort, startBoost, stopBoost, type Point, type Projection } from '../lib/exam-projection';
import { MAX_BOOST_MIN } from '../lib/exam-boost';
import { cramOffered } from '../lib/cram';
import { forgetExamStatus } from '../lib/exam-status';
import { getExam, relativeDay, type Exam } from '../lib/exams';
import { nav } from '../lib/nav';
import { today } from '../lib/today';
import { markedMisses, missedLinkOpen } from '../lib/quiz-misses';
import { offerUndo } from '../lib/undo';
import { shortDate, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Exam details (docs/design/glass/YourExam.dc.html, screens 25/26): status, the goal-vs-you chart,
// ready now and the still-shaky words. Opened from the Exams tab and Home's exam pill.
// "Add 5 min tonight" (3c-3, docs/plans/exam-boost.md) shows under the status card while short.
// Gear checkpoints (Shield 70 · Helmet 85 · Sword 95, 3c-4) on the Ready now card.
// Batch 6: a 0–30 extra-minutes slider under the chart (live chart, number and diamonds; "+7 min" tags),
// "Add 7 min a night", the Cram button, and the You line's new piece since your last visit flashes white.
const SHAKY_SHOWN = 5;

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

export default function ExamDetails() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [exam, setExam] = useState(() => getExam(id));
  const [p, setP] = useState<Projection | null | undefined>(undefined); // undefined = working it out
  const [allShaky, setAllShaky] = useState(false);
  const [plant] = useState(() => getCompanion() === 'plant'); // plant: plant care instead of gear
  const [minutes, setMinutes] = useState<number | null>(null); // the slider (null = not moved: the saved / offered minutes)
  const [flash, setFlash] = useState<{ from: Point; times: number } | null>(null);
  const [canCram, setCanCram] = useState(false);
  const [fit, setFit] = useState<PrepFit | null>(null); // "380 of 600 words fit before the exam" (Batch 3)

  useFocusEffect(useCallback(() => {
    const e = getExam(id);
    setExam(e);
    const t = setTimeout(() => {
      const pr = e ? projection(e) : null;
      setP(pr);
      setFit(e ? prepFit(e) : null);
      setMinutes(null);
      setFlash(pr ? sinceLastVisit(pr) : null);
      setCanCram(cramOffered(e));
    }, 0);
    return () => clearTimeout(t);
  }, [id]));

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

  const top = (
    <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t('Back', '뒤로')}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      <SymbolView name="chevron.left" size={17} weight="semibold" tintColor={c.ink} />
    </Glass>
  );

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 16 }}>
          {top}
          <Text style={{ ...textStyle.body, color: c.textSecondary }}>{t('This exam was deleted.', '삭제된 시험이에요.')}</Text>
        </View>
      </AuroraBackground>
    );
  }

  const shaky = p?.pool ?? [];
  const shakyNote = !p || p.days <= 0 || !p.hasPrep ? '' : p.prepStart > p.exam.date! - p.days * 86_400_000 // = today
    ? t(`prep starts ${shortDate(p.prepStart)}`, `${shortDate(p.prepStart)}부터 대비`)
    : t("in tonight's words to keep fresh", '오늘 밤 기억 유지에 포함');

  return (
    <AuroraBackground variant="session">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 32, gap: 14 }}>
        {top}
        <View>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{examHeading(exam)}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 3 }}>{examSubtitle(exam)}</Text>
        </View>

        {p === undefined ? (
          <ActivityIndicator color={c.muted} style={{ marginTop: 40 }} />
        ) : p === null ? (
          <Glass style={{ padding: 18 }}>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {exam.date === null
                ? t('Give this exam a date to see a forecast.', '날짜를 정하면 예상 성적을 볼 수 있어요.')
                : t('The forecast starts when you study its words (homework).', '시험 단어를 공부하면(숙제) 예상이 시작돼요.')}
            </Text>
          </Glass>
        ) : (
          <>
            <ExamStatusCard p={p} />
            {/* A past exam with no real Grade yet: one tap to add it (Dec 15) */}
            {p.days < 0 && realScore(exam) === null && (
              <View style={{ flexDirection: 'row' }}>
                <Pill icon="plus" label={t('Add your Grade', '성적 넣기')}
                  onPress={() => nav.push(exam.kind === 'quiz' ? { pathname: '/quiz-misses', params: { exam: exam.id } } : { pathname: '/exam', params: { group: exam.groupId, id: exam.id } })} />
              </View>
            )}
            <BiasLine p={p} />

            <Glass radius={26} style={{ padding: 16, gap: 10 }}>
              <Text style={{ ...typography.label, color: c.muted }}>{t('Exam readiness', '시험 준비도')}</Text>
              {(() => {
                // The big number: the forecast, with the slider's minutes when moved
                const m = minutes ?? (p.boost?.on ? p.boost.minutes : 0);
                const v = p.boost ? boostAt(p, m) : null;
                const shown = v ? v.forecast : p.score;
                const gain = v ? pctNum(v.forecast) - pctNum(p.score) : 0;
                return (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    {/* The line is as tall as the bigger nested letters, else Pretendard's tops get cut */}
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink, lineHeight: textStyle.heading.lineHeight }}>
                      {t('Expected Grade ', '예상 성적 ')}<Text style={{ ...textStyle.heading, color: gradeColor(gradeOf(shown), c) }}>{letterOf(shown)}</Text>
                      <Text style={{ ...textStyle.heading, fontVariant: ['tabular-nums'] }}> · {pct(shown)}</Text>
                      {gain > 0 ? <Text style={{ color: c.goodText }}>{t(` (+${gain} from your minutes)`, ` (추가 시간으로 +${gain})`)}</Text> : null}
                    </Text>
                    <Text style={{ ...textStyle.note, color: c.muted }}>{t(`Goal ${pct(p.goal)}`, `목표 ${pct(p.goal)}`)}</Text>
                  </View>
                );
              })()}
              <ExamChart p={p} flash={flash}
                view={p.boost && (minutes !== null || p.boost.on) ? boostAt(p, minutes ?? p.boost.minutes) : null} />
              {/* The old count, as a detail: words at the prep target or more on exam day */}
              <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
                {t(`${p.ready} of ${p.words} words solid${p.days < 0 ? ' on exam day' : ''}${p.notStudied > 0 ? ` · ${p.notStudied} not studied yet` : ''}`,
                  `${p.days < 0 ? '시험 날 ' : ''}단어 ${p.words}개 중 ${p.ready}개 확실${p.notStudied > 0 ? ` · 아직 안 배운 단어 ${p.notStudied}개` : ''}`)}
              </Text>
            </Glass>

            {/* Extra minutes a night: 0–30 on a slider; the chart, number and diamonds follow it live */}
            {p.boost && (() => {
              const b = p.boost;
              const m = minutes ?? (b.on ? b.minutes : 0);
              const line = needsLine(p);
              // Study schedule Batch 6: the course's target as a question (same text as Home's)
              const night = today().night;
              const ask = !b.on && m === 0 ? goalQuestion(p, night.totalMin, night.baseMin) : null;
              const changed = b.on ? m !== b.minutes : m > 0;
              return (
                <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{t('Extra minutes a night', '매일 밤 추가 시간')}</Text>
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
                </Glass>
              );
            })()}

            {/* Earned so far as letter grades (Dec 15): C 70 · B 80 · A 90 · A+ 95. Solid bar = earned so far in its
                grade's color; lighter = expected by exam day (the forecast) in that Grade's color */}
            {(() => {
              const s = Math.min(1, gearShare(p));
              const e = p.days < 0 ? s : Math.min(1, Math.max(p.score, s));
              const sg = gradeOf(s), eg = gradeOf(e), ng = nextGrade(s);
              const item = (g: string) => gearLabel(CHECKPOINTS.find((cp) => cp.grade === g)!.key, plant);
              const parts = [sg ? t(`${sg} earned (${item(sg)})`, `${sg} 획득 (${item(sg)})`) : t('No Grade yet', '아직 등급 없음')];
              if (eg && eg !== sg) parts.push(t(`${eg} expected by exam day`, `시험 날까지 ${eg} 예상`));
              if (ng) parts.push(t(`next: ${ng.key} (${item(ng.key)}) at ${Math.round(ng.at * 100)}%`, `다음: ${Math.round(ng.at * 100)}%에 ${ng.key} (${item(ng.key)})`));
              return (
                <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{p.days < 0 ? t('On exam day', '시험 날') : t('Earned so far', '지금까지 얻은 점수')}</Text>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink, fontVariant: ['tabular-nums'] }}>
                      {sg ? <Text style={{ color: gradeColor(sg, c), fontWeight: '800' }}>{sg} · </Text> : null}{pct(s)}
                    </Text>
                  </View>
                  <View style={{ height: 10, borderRadius: 5, backgroundColor: c.chartGrid }}
                    accessible accessibilityLabel={t(`Earned ${pct(s)}${sg ? `, grade ${sg}` : ''}. Expected ${pct(e)}${eg ? `, grade ${eg}` : ''}`, `얻은 점수 ${pct(s)}${sg ? `, ${sg}` : ''}. 예상 ${pct(e)}${eg ? `, ${eg}` : ''}`)}>
                    <View style={{ position: 'absolute', width: `${e * 100}%`, height: 10, borderRadius: 5, backgroundColor: gradeColor(eg, c), opacity: 0.35 }} />
                    <View style={{ position: 'absolute', width: `${s * 100}%`, height: 10, borderRadius: 5, backgroundColor: gradeColor(sg, c) }} />
                    {GRADES.map((g) => (
                      <View key={g.key} style={{ position: 'absolute', left: `${g.at * 100}%`, top: -2, width: 2, height: 14, marginLeft: -1, borderRadius: 1, backgroundColor: c.textSecondary }} />
                    ))}
                  </View>
                  <GearRow share={s} plant={plant} />
                  <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
                    {parts.join(' · ')}
                    {t('. Solid = earned so far (today’s memory carried to exam day); light = expected with your reviews.', '. 진한 색 = 지금까지 얻은 점수(지금 기억 그대로 시험 날), 연한 색 = 복습을 하면 예상되는 점수.')}
                    {p.notStudied > 0 ? t(` ${p.notStudied} not studied yet (homework).`, ` 아직 안 배운 단어 ${p.notStudied}개 (숙제).`) : ''}
                  </Text>
                </Glass>
              );
            })()}

            {/* Milestones: the unit quizzes on the way, each with its goal (docs/plans/exam-milestones.md). Dec 13: right
                under the chart, with a "2 of 4 reached" count and the next one highlighted */}
            {p.milestones.length > 0 && (() => {
              const next = nextMilestone(p);
              const done = p.milestones.filter((m) => m.past);
              const reached = done.filter((m) => m.ok).length;
              return (
                <Glass radius={24} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Pressable onPress={() => explainMilestones(p)} accessibilityRole="button" hitSlop={10}
                      accessibilityHint={t('Explains the numbers', '숫자 설명')}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={{ ...typography.label, color: c.muted }}>{t('Milestones', '중간 목표')}</Text>
                      <SymbolView name="info.circle" size={13} tintColor={c.muted} />
                    </Pressable>
                    {done.length > 0 && (
                      <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: reached === done.length ? c.milestoneText : c.textSecondary }}>
                        {t(`${reached} of ${done.length} reached`, `${done.length}개 중 ${reached}개 달성`)}{reached === done.length ? ' ✓' : ''}
                      </Text>
                    )}
                  </View>
                  {p.milestones.map((m) => {
                    const v = m.value ?? 0;
                    const short = Math.max(1, Math.round((m.goal - v) * 100));
                    // A past quiz with a real score: just that score. Otherwise the big exam's numbers, named as such
                    const big = examHeadingShort(p.exam);
                    const goal = t(`${big} Grade ${pct(m.goal)}`, `${big} 성적 ${pct(m.goal)}`);
                    // A marked quiz (Dec 15): the big exam's readiness that day, and R = readiness × score ÷ expected
                    const line = m.adjusted !== null && m.value !== null
                      ? t(`Grade ${letterOf(m.real!)} · ${realPct(m.real!)} · expected readiness ${pct(m.value)} · actual readiness ${pct(m.adjusted)}`, `퀴즈 ${letterOf(m.real!)} · ${realPct(m.real!)} · 예상 준비도 ${pct(m.value)} · 실제 준비도 ${pct(m.adjusted)}`) + (m.ok ? ' ✓' : '')
                      : m.value === null
                      ? goal
                      : m.past
                      ? goal + t(` · you had ${pct(v)}`, ` · 당시 ${pct(v)}`) + (m.ok ? ' ✓' : '')
                      : goal + t(` · forecast ${pct(v)}`, ` · 예상 ${pct(v)}`) + (m.ok ? ' ✓' : t(` · ${short} ${short === 1 ? 'point' : 'points'} short`, ` · ${short}점 부족`));
                    const isNext = next?.exam.id === m.exam.id;
                    const color = m.ok ? c.milestone : c.missLine;
                    return (
                      <Pressable key={m.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: m.exam.id } })}
                        accessibilityRole="button" accessibilityLabel={`${isNext ? t('Next milestone: ', '다음 중간 목표: ') : ''}${m.exam.name}. ${line}`}
                        style={({ pressed }) => ({
                          flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : m.past ? 0.85 : 1,
                          ...(isNext ? { marginHorizontal: -10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 16, backgroundColor: m.ok ? c.milestoneBg : c.missBg, borderWidth: 1, borderColor: m.ok ? c.milestoneEdge : c.missEdge } : {}),
                        })}>
                        <View style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}>
                          <View style={{ position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: color, opacity: 0.22 }} />
                          <View style={{ width: 12, height: 12, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
                        </View>
                        <View style={{ flex: 1, gap: 2 }}>
                          {isNext && <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.6, color: m.ok ? c.milestoneText : c.missText }}>{t('NEXT', '다음')}</Text>}
                          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} numberOfLines={1}>
                            {m.exam.name} · <Text style={{ fontWeight: '400', color: c.textSecondary }}>{m.past ? shortDate(m.day) : relativeDay(m.day)} · {m.scope}</Text>
                          </Text>
                          <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: m.ok ? c.milestoneText : c.missText }}>{line}</Text>
                        </View>
                        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
                      </Pressable>
                    );
                  })}
                </Glass>
              );
            })()}


            {shaky.length > 0 && (
              <Glass radius={24} style={{ overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 13, paddingBottom: 8 }}>
                  <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{t('Still shaky', '아직 불안한 단어')}</Text>
                  <Text style={{ ...textStyle.note, color: c.muted }}>{t(`${shaky.length} ${shaky.length === 1 ? 'word' : 'words'}`, `${shaky.length}개`)}{shakyNote ? ` · ${shakyNote}` : ''}</Text>
                </View>
                {(allShaky ? shaky : shaky.slice(0, SHAKY_SHOWN)).map((w) => (
                  <View key={w.word.id} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.chartGrid }}>
                    <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{w.word.word}</Text>
                    <Text numberOfLines={1} style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>{w.word.meaning}</Text>
                  </View>
                ))}
                {shaky.length > SHAKY_SHOWN && (
                  <Pressable onPress={() => setAllShaky((v) => !v)} accessibilityRole="button"
                    style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: c.chartGrid }}>
                    <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{allShaky ? t('Show fewer', '접기') : t(`Show all ${shaky.length}`, `${shaky.length}개 모두 보기`)}</Text>
                  </Pressable>
                )}
              </Glass>
            )}
          </>
        )}

        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          {canCram && (
            <Pill icon="bolt.fill" label={t('Cram', '벼락치기')} onPress={() => nav.push({ pathname: '/cram', params: { exam: exam.id } })} />
          )}
          {exam.date !== null && (p?.days ?? 0) >= 0 && (
            <Pill icon="play.fill" label={t('Review now', '지금 복습')} onPress={() => nav.push({ pathname: '/exam-start', params: { exam: exam.id } })} />
          )}
          {/* For 7 days after the exam, even if Home's card was closed with "I didn't miss any" */}
          {missedLinkOpen(exam) && (() => {
            const n = markedMisses(exam.id).size;
            return <Pill icon="xmark.circle" label={n ? t(`Missed ${n}`, `틀린 단어 ${n}개`) : t('Mark missed words', '틀린 단어 표시')}
              onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: exam.id } })} />;
          })()}
          <Pill icon="pencil" label={t('Edit exam', '시험 수정')} onPress={() => nav.push({ pathname: '/exam', params: { group: exam.groupId, id: exam.id } })} />
        </View>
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

// The ⓘ by MILESTONES: what the numbers in each row mean, in plain words
function explainMilestones(p: Projection) {
  const big = examHeadingShort(p.exam);
  const goal = pct(p.goal);
  Alert.alert(
    t('Quizzes on the way', '가는 길의 퀴즈'),
    t(`Each quiz is a checkpoint on the way to your ${big}.\n\n`
      + `${big} Grade: how much of the ${big} you should know by that day. Only some of its words have been taught by then, so early goals are low and climb to ${goal}.\n\n`
      + `You had / forecast: how much of the ${big} the app thinks you know that day.\n\n`
      + `Actual readiness: once you mark a quiz's missed words, the app adjusts that day's readiness by how you did: readiness × your quiz score ÷ the quiz score it expected. Scored 60% where it expected 92%: 15% readiness becomes 10%. That number decides reached or not.`,
      `퀴즈 하나하나가 ${big}까지 가는 중간 목표예요.\n\n`
      + `${big} 성적: 그날까지 ${big} 단어를 얼마나 알아야 하는지예요. 그때까지 배운 단어가 일부라서, 처음엔 낮고 점점 ${goal}까지 올라가요.\n\n`
      + `당시 / 예상: 그날 ${big} 단어를 얼마나 알고 있다고 앱이 보는지예요.\n\n`
      + `실제 준비도: 퀴즈에서 틀린 단어를 표시하면, 결과에 맞춰 그날 준비도를 고쳐요: 준비도 × 내 퀴즈 점수 ÷ 앱이 예상한 퀴즈 점수. 92%를 예상했는데 60%였다면 준비도 15%가 10%가 돼요. 달성 여부는 이 숫자로 정해요.`),
  );
}

function Pill({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Glass radius={20} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ height: 40, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <SymbolView name={icon} size={14} tintColor={c.ink} />
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{label}</Text>
    </Glass>
  );
}

// "Adjusted −12 points from your last 3 results": the forecast correction (scoreBias), only when it moves
// the numbers by a point or more. Tap = what it means.
function BiasLine({ p }: { p: Projection }) {
  const c = useTheme();
  const points = Math.round(p.bias * 100);
  if (!points || !p.biasFrom) return null;
  const sign = points > 0 ? '+' : '−';
  const from = p.biasFrom === 1 ? 'your last result' : `your last ${p.biasFrom} results`;
  const explain = () => Alert.alert(
    t('Adjusted from your real results', '실제 결과로 조정했어요'),
    t(`Your real Grades have come in ${points < 0 ? 'lower' : 'higher'} than the app expected, so its numbers are now ${Math.abs(points)} points ${points < 0 ? 'lower' : 'higher'}. Enter your Grade after each exam (and mark missed quiz words) to keep it accurate.`,
      `실제 점수가 앱의 예상보다 ${points < 0 ? '낮게' : '높게'} 나와서, 앱의 숫자를 ${Math.abs(points)}점 ${points < 0 ? '낮췄어요' : '높였어요'}. 시험이 끝날 때마다 점수를 입력하면(퀴즈는 틀린 단어 표시) 더 정확해져요.`),
  );
  return (
    <Pressable onPress={explain} accessibilityRole="button" accessibilityHint={t('Explains the adjustment', '조정 설명')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, marginTop: -4 }}>
      <SymbolView name="slider.horizontal.3" size={13} tintColor={c.textSecondary} />
      <Text style={{ ...textStyle.note, color: c.textSecondary, flexShrink: 1 }}>
        {t(`Adjusted ${sign}${Math.abs(points)} points from ${from}`, `최근 결과 ${p.biasFrom}개로 ${sign}${Math.abs(points)}점 조정`)}
      </Text>
      <SymbolView name="info.circle" size={13} tintColor={c.textSecondary} />
    </Pressable>
  );
}
