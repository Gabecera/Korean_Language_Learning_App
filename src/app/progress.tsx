import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { ExamStatusLine } from '../components/exam-chart';
import { Flame } from '../components/home/header-pills';
import { pct as examPct, projection, realPct } from '../lib/exam-projection';
import { nav } from '../lib/nav';
import { TIER_LABEL, trophies, trophyBasisLine } from '../lib/trophy';
import { TrophyCup } from '../components/trophy-cup';
import { answersByDay, examReadiness, recallLast30, studyStreak, voiceRows, wordCounts } from '../lib/progress';
import { noteGain, pickWeekExam, thisWeek, wordsLabel, type WeekColumn } from '../lib/daily-goal';
import { makeupFor } from '../lib/makeup';
import { makeupSheet } from '../components/home/makeup-card';
import { WeekChart } from '../components/progress/week-chart';
import { locale, t as tr, voiceName } from '../lib/i18n';
import { studyDay } from '../lib/day';
import { listeningMinutes } from '../lib/listen';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Progress (a modal, opened from the avatar on Home): last 14 days, how well you remember, your words, each voice, exam readiness.
// Worked out each time it opens (all on the phone).

// The THIS WEEK flash: only for points not seen here yet (localStorage, phone only)
const SEEN_KEY = 'progress.pointsSeen';
function unseenToday(value: number): boolean {
  let seen: { day: number; value: number } | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null');
  } catch {}
  const today = studyDay();
  localStorage.setItem(SEEN_KEY, JSON.stringify({ day: today, value }));
  return value > 0 && (!seen || seen.day !== today || value > seen.value);
}

function load() {
  noteGain(true);
  const week = thisWeek();
  return {
    week,
    flash: unseenToday(week.today.total),
    days: answersByDay(14),
    streak: studyStreak(),
    recall: recallLast30(),
    words: wordCounts(),
    voices: voiceRows(),
    exams: examReadiness(),
    trophies: trophies(),
    listenMin: listeningMinutes(14),
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export default function ProgressScreen() {
  const c = useTheme();
  const [p, setP] = useState(load);
  useFocusEffect(useCallback(() => setP(load()), []));

  const card = glassCard(c);
  const label = { ...typography.label, color: c.muted } as const;
  const tile = { flexGrow: 1, flexBasis: '30%', padding: 12, gap: 2, borderRadius: 18, borderCurve: 'continuous', backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge } as const;
  const big = { ...textStyle.title, color: c.ink, fontVariant: ['tabular-nums'] } as const;
  const small = { ...textStyle.note, color: c.textSecondary } as const;

  const max = Math.max(1, ...p.days.map((d) => d.answers));
  const total = p.days.reduce((n, d) => n + d.answers, 0);
  const studied = p.days.filter((d) => d.answers > 0).length;
  const weekday = (t: number) => new Date(t).toLocaleDateString(locale(), { weekday: 'narrow' });
  const maxHeard = Math.max(1, ...p.voices.map((v) => v.heard));

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }}
      contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{tr('Progress', '진도')}</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {/* This week: what each day's actions added toward the next exam (Batch 6c) */}
      <Text style={label}>{tr('THIS WEEK', '이번 주')}</Text>
      <View style={card}>
        {p.week.exams.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {p.week.exams.map((e) => {
              const on = e.id === p.week.exam?.id;
              return (
                <Pressable key={e.id} accessibilityRole="button" accessibilityState={{ selected: on }}
                  onPress={() => { pickWeekExam(e.id); setP(load()); }}
                  style={{ ...chipStyle(c, on), paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text maxFontSizeMultiplier={1.3} style={chipText(c, on)}>{e.name} · {new Date(e.date!).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {p.week.exam && (
          <View style={{ gap: 2 }}>
            <Text style={{ ...textStyle.note, color: c.textSecondary }}>{p.week.chain}</Text>
            {p.week.earnedWords !== null && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                {[
                  [tr('Now', '지금'), tr(`${Math.floor(p.week.earnedWords)} of ${p.week.size} words`, `${p.week.size}개 중 ${Math.floor(p.week.earnedWords)}개`)],
                  [tr('Goal', '목표'), tr(`${Math.ceil(p.week.goalWords)} words`, `${Math.ceil(p.week.goalWords)}단어`)],
                  [tr('A day', '하루'), p.week.needPerDay ? wordsLabel(p.week.needPerDay) : tr('Reached ✓', '달성 ✓')],
                ].map(([k, v]) => (
                  <View key={k} style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill, paddingVertical: 8, paddingHorizontal: 10 }}>
                    <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.caption, color: c.textSecondary }}>{k}</Text>
                    <Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit style={{ ...textStyle.heading, color: c.ink, fontVariant: ['tabular-nums'] }}>{v}</Text>
                  </View>
                ))}
              </View>
            )}
            {p.week.earnedWords !== null && p.week.needPerDay !== null && p.week.needPerDay > 0 && p.week.daysLeft !== null && (
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {tr(`${wordsLabel(Math.max(0, p.week.goalWords - p.week.earnedWords))} to go over ${p.week.daysLeft} study ${p.week.daysLeft === 1 ? 'day' : 'days'} before ${p.week.exam.name}.`, `${p.week.exam.name}까지 공부하는 날 ${p.week.daysLeft}일 동안 ${wordsLabel(Math.max(0, p.week.goalWords - p.week.earnedWords))} 남았어요.`)}
              </Text>
            )}
          </View>
        )}
        {p.week.exam && (
          <WeekChart week={p.week} flash={p.flash} onMissed={(col: WeekColumn) => {
            const m = makeupFor(col.day);
            if (m) makeupSheet(m, () => setP(load()));
          }} />
        )}
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{p.week.todayLine}</Text>
        {p.week.behindLine && <Text style={{ ...textStyle.note, color: c.amberText }}>{p.week.behindLine}</Text>}
        {p.week.exam && (
          <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.textSecondary }}>{tr('Two words you’re 50% sure of count as one.', '50% 확실한 단어 두 개는 한 단어로 쳐요.')}</Text>
        )}
        {p.week.exam && (
          <Text style={small}>
            {tr(`Each column is the words that day made ready for ${p.week.exam.name}: words you’d remember on exam day, by what you did. The day’s goal is what you still need, spread over the days left, so it goes up after a missed day. Tap a day for its numbers.`, `막대 하나는 그날 ${p.week.exam.name}에 대비한 단어예요. 시험 날 기억할 단어를 한 일별로 보여 줘요. 하루 목표는 아직 필요한 만큼을 남은 날로 나눈 것이라, 하루 빠지면 올라가요. 날짜를 누르면 숫자가 보여요.`)}
          </Text>
        )}
      </View>

      {/* Last 14 days */}
      <Text style={label}>{tr('LAST 14 DAYS', '최근 14일')}</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 24 }}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Flame size={24} />
              <Text style={big}>{p.streak}</Text>
            </View>
            <Text style={small}>{tr('day streak', '일 연속')}</Text>
          </View>
          <View>
            <Text style={big}>{total}</Text>
            <Text style={small}>{tr(`answers · ${studied} of 14 days`, `답 · 14일 중 ${studied}일`)}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 90 }}
          accessibilityLabel={tr(`Answers a day for the last 14 days: ${p.days.map((d) => d.answers).join(', ')}`, `최근 14일 하루 답 수: ${p.days.map((d) => d.answers).join(', ')}`)}>
          {p.days.map((d, i) => (
            <View key={d.day} style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
              <View style={{
                width: '100%', borderRadius: 3, minHeight: d.answers ? 3 : 1,
                height: `${(d.answers / max) * 75}%`,
                backgroundColor: i === p.days.length - 1 ? c.drop : d.answers ? c.good : c.glassEdge,
              }} />
              <Text style={{ ...textStyle.caption, color: c.muted }}>{weekday(d.day)}</Text>
            </View>
          ))}
        </View>
        <Text style={small}>{tr('Every answer counts: Today’s review, homework, exam review and prep.', '모든 답이 들어가요: 오늘의 복습, 숙제, 시험 복습, 시험 준비.')}</Text>
        {/* Listen (docs/plans/free-play.md Part 3): kept apart, since nothing is answered there */}
        {p.listenMin > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SymbolView name="headphones" size={14} tintColor={c.textSecondary} />
            <Text style={small}>{tr(`Listening: ${p.listenMin} min`, `듣기: ${p.listenMin}분`)}</Text>
          </View>
        )}
      </View>

      {/* How well you remember */}
      <Text style={label}>{tr('HOW WELL YOU REMEMBER', '기억하는 정도')}</Text>
      <View style={card}>
        {p.recall.share === null ? (
          <Text style={small}>{tr('Once you’ve done some reviews, this shows how often you remember a word when it comes back.', '복습을 좀 하면, 단어가 다시 나올 때 얼마나 자주 기억하는지 여기에 보여요.')}</Text>
        ) : (
          <>
            <Text style={big}>{pct(p.recall.share)}</Text>
            {/* Green bar (amber under target) with a mark at your target */}
            <View style={{ height: 14, justifyContent: 'center' }}>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.glassEdge, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${Math.round(p.recall.share * 100)}%`, borderRadius: 4, backgroundColor: p.recall.share >= p.recall.target ? c.good : c.amberLine }} />
              </View>
              <View accessibilityLabel={tr(`Target ${pct(p.recall.target)}`, `목표 ${pct(p.recall.target)}`)}
                style={{ position: 'absolute', left: `${Math.round(p.recall.target * 100)}%`, width: 2, height: 14, marginLeft: -1, borderRadius: 1, backgroundColor: c.ink }} />
            </View>
            <Text style={small}>
              {tr(`Remembered in Today’s review (not Repeat), last 30 days · ${p.recall.answers} answers. Your target is ${pct(p.recall.target)}`, `최근 30일 오늘의 복습에서 기억한 비율 (다시 제외) · 답 ${p.recall.answers}개. 목표는 ${pct(p.recall.target)}`)}
              {p.recall.share >= p.recall.target ? ' ✓' : tr(': tricky words and the at-risk wave help close the gap.', '예요. 어려운 단어와 기억 유지 웨이브가 차이를 줄여 줘요.')}
            </Text>
          </>
        )}
      </View>

      {/* Words */}
      <Text style={label}>{tr('YOUR WORDS', '내 단어')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {([
          [p.words.learning, tr('Learning', '학습 중')],
          [p.words.mastered, tr('Mastered', '마스터')],
          [p.words.tricky, tr('Tricky now', '지금 어려움')],
          [p.words.improving, tr('Improving', '나아지는 중')],
          [p.words.solid, tr('Solid again', '다시 탄탄')],
        ] as const).map(([n, name]) => (
          <View key={name} style={tile}>
            <Text style={[big, textStyle.heading]}>{n}</Text>
            <Text style={small}>{name}</Text>
          </View>
        ))}
      </View>

      {/* Voices */}
      <Text style={label}>{tr('VOICES', '목소리')}</Text>
      <View style={{ gap: 8 }}>
        {p.voices.map((v) => {
          const exact = v.guessed ? v.exact / v.guessed : null;
          const repeat = v.heard ? v.repeats / v.heard : null;
          return (
            <View key={v.name} style={[card, { gap: 6, padding: 14 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{voiceName(v.label)}</Text>
                <Text style={[small, { fontVariant: ['tabular-nums'] }]}>
                  {v.heard ? tr(`${v.heard} heard${exact !== null ? ` · ${pct(exact)} exact` : ''} · ${pct(repeat ?? 0)} Repeat`, `${v.heard}번 들음${exact !== null ? ` · 정확 ${pct(exact)}` : ''} · 다시 ${pct(repeat ?? 0)}`) : tr('Not heard yet', '아직 안 들음')}
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.glassEdge, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${(v.heard / maxHeard) * 100}%`, borderRadius: 3, backgroundColor: c.good }} />
              </View>
            </View>
          );
        })}
        <Text style={small}>{tr('Exact = your typed guess matched the word exactly. A voice with more Repeats is harder for you to catch.', '정확 = 입력한 답이 단어와 똑같았어요. 다시가 많은 목소리일수록 알아듣기 어려운 목소리예요.')}</Text>
      </View>

      {/* Exams */}
      {p.exams.length > 0 && (
        <>
          <Text style={label}>{tr('EXAMS', '시험')}</Text>
          <View style={card}>
            {p.exams.map((r) => {
              const pr = projection(r.exam);
              return (
                <Pressable key={r.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: r.exam.id } })} accessibilityRole="button"
                  style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, flexShrink: 1 }} numberOfLines={1}>{r.exam.name}</Text>
                    <Text style={small}>{r.days === 0 ? tr('today', '오늘') : r.days === 1 ? tr('tomorrow', '내일') : tr(`in ${r.days} days`, `${r.days}일 후`)}</Text>
                  </View>
                  {pr ? <ExamStatusLine p={pr} /> : <Text style={small}>{tr('Its words aren’t studied yet', '아직 이 시험의 단어를 공부하지 않았어요')}</Text>}
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {/* Trophies: one per finished midterm / final / other exam, newest first (docs/plans/warrior-trophy.md) */}
      {p.trophies.length > 0 && (
        <>
          <Text style={label}>{tr('TROPHIES', '트로피')}</Text>
          <View style={[card, { paddingHorizontal: 0 }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingHorizontal: 16 }}>
              {p.trophies.map((t) => (
                <Pressable key={t.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: t.exam.id } })} accessibilityRole="button"
                  accessibilityLabel={`${TIER_LABEL[t.tier]}, ${t.exam.name}, ${trophyBasisLine(t)}`}
                  style={({ pressed }) => ({ width: 92, alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}>
                  <TrophyCup tier={t.tier} size={72} />
                  <Text numberOfLines={1} style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{t.exam.name}</Text>
                  <Text numberOfLines={1} style={small}>
                    {new Date(t.exam.date!).toLocaleDateString(locale(), { month: 'short', year: 'numeric' })} · {t.basis === 'score' ? realPct(t.value) : examPct(t.value)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </>
      )}
    </ScrollView>
    </AuroraBackground>
  );
}
