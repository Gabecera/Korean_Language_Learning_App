import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { ExamStatusLine } from '../components/exam-chart';
import { Flame } from '../components/home/header-pills';
import { pct as examPct, projection } from '../lib/exam-projection';
import { nav } from '../lib/nav';
import { TIER_LABEL, trophies, trophyBasisLine } from '../lib/trophy';
import { TrophyCup } from '../components/trophy-cup';
import { answersByDay, examReadiness, recallLast30, studyStreak, voiceRows, wordCounts } from '../lib/progress';
import { noteGain, pickWeekExam, thisWeek, wordsLabel, type WeekColumn } from '../lib/daily-goal';
import { makeupFor } from '../lib/makeup';
import { makeupSheet } from '../components/home/makeup-card';
import { WeekChart } from '../components/progress/week-chart';
import { studyDay } from '../lib/day';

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
  const big = { fontSize: 26, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] } as const;
  const small = { fontSize: 13, color: c.textSecondary } as const;

  const max = Math.max(1, ...p.days.map((d) => d.answers));
  const total = p.days.reduce((n, d) => n + d.answers, 0);
  const studied = p.days.filter((d) => d.answers > 0).length;
  const weekday = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'narrow' });
  const maxHeard = Math.max(1, ...p.voices.map((v) => v.heard));

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }}
      contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Progress</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {/* This week: what each day's actions added toward the next exam (Batch 6c) */}
      <Text style={label}>THIS WEEK</Text>
      <View style={card}>
        {p.week.exams.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {p.week.exams.map((e) => {
              const on = e.id === p.week.exam?.id;
              return (
                <Pressable key={e.id} accessibilityRole="button" accessibilityState={{ selected: on }}
                  onPress={() => { pickWeekExam(e.id); setP(load()); }}
                  style={{ ...chipStyle(c, on), paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text maxFontSizeMultiplier={1.3} style={chipText(c, on)}>{e.name} · {new Date(e.date!).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {p.week.exam && (
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 13, color: c.textSecondary }}>{p.week.chain}</Text>
            {p.week.earnedWords !== null && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                {[
                  ['Now', `${Math.floor(p.week.earnedWords)} of ${p.week.size} words`],
                  ['Goal', `${Math.ceil(p.week.goalWords)} words`],
                  ['A day', p.week.needPerDay ? wordsLabel(p.week.needPerDay) : 'Reached ✓'],
                ].map(([k, v]) => (
                  <View key={k} style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill, paddingVertical: 8, paddingHorizontal: 10 }}>
                    <Text maxFontSizeMultiplier={1.3} style={{ fontSize: 11, color: c.textSecondary }}>{k}</Text>
                    <Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 20, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{v}</Text>
                  </View>
                ))}
              </View>
            )}
            {p.week.earnedWords !== null && p.week.needPerDay !== null && p.week.needPerDay > 0 && p.week.daysLeft !== null && (
              <Text style={{ fontSize: 13, color: c.textSecondary }}>
                {wordsLabel(Math.max(0, p.week.goalWords - p.week.earnedWords))} to go over {p.week.daysLeft} study {p.week.daysLeft === 1 ? 'day' : 'days'} before {p.week.exam.name}.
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
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{p.week.todayLine}</Text>
        {p.week.behindLine && <Text style={{ fontSize: 13, color: c.amberText }}>{p.week.behindLine}</Text>}
        {p.week.exam && (
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.textSecondary }}>Two words you’re 50% sure of count as one.</Text>
        )}
        {p.week.exam && (
          <Text style={small}>
            Each column is the words that day made ready for {p.week.exam.name}: words you’d remember on exam day, by what you did. The day’s goal is what you still need, spread over the days left, so it goes up after a missed day. Tap a day for its numbers.
          </Text>
        )}
      </View>

      {/* Last 14 days */}
      <Text style={label}>LAST 14 DAYS</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 24 }}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Flame size={24} />
              <Text style={big}>{p.streak}</Text>
            </View>
            <Text style={small}>day streak</Text>
          </View>
          <View>
            <Text style={big}>{total}</Text>
            <Text style={small}>answers · {studied} of 14 days</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 90 }}
          accessibilityLabel={`Answers a day for the last 14 days: ${p.days.map((d) => d.answers).join(', ')}`}>
          {p.days.map((d, i) => (
            <View key={d.day} style={{ flex: 1, alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
              <View style={{
                width: '100%', borderRadius: 3, minHeight: d.answers ? 3 : 1,
                height: `${(d.answers / max) * 75}%`,
                backgroundColor: i === p.days.length - 1 ? c.drop : d.answers ? c.good : c.glassEdge,
              }} />
              <Text style={{ fontSize: 10, color: c.muted }}>{weekday(d.day)}</Text>
            </View>
          ))}
        </View>
        <Text style={small}>Every answer counts: Today’s review, homework, exam review and prep.</Text>
      </View>

      {/* How well you remember */}
      <Text style={label}>HOW WELL YOU REMEMBER</Text>
      <View style={card}>
        {p.recall.share === null ? (
          <Text style={small}>Once you’ve done some reviews, this shows how often you remember a word when it comes back.</Text>
        ) : (
          <>
            <Text style={big}>{pct(p.recall.share)}</Text>
            {/* Green bar (amber under target) with a mark at your target */}
            <View style={{ height: 14, justifyContent: 'center' }}>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.glassEdge, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${Math.round(p.recall.share * 100)}%`, borderRadius: 4, backgroundColor: p.recall.share >= p.recall.target ? c.good : c.amberLine }} />
              </View>
              <View accessibilityLabel={`Target ${pct(p.recall.target)}`}
                style={{ position: 'absolute', left: `${Math.round(p.recall.target * 100)}%`, width: 2, height: 14, marginLeft: -1, borderRadius: 1, backgroundColor: c.ink }} />
            </View>
            <Text style={small}>
              Remembered in Today’s review (not Repeat), last 30 days · {p.recall.answers} answers. Your target is {pct(p.recall.target)}
              {p.recall.share >= p.recall.target ? ' ✓' : ': tricky words and the at-risk wave help close the gap.'}
            </Text>
          </>
        )}
      </View>

      {/* Words */}
      <Text style={label}>YOUR WORDS</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {([
          [p.words.learning, 'Learning'],
          [p.words.mastered, 'Mastered'],
          [p.words.tricky, 'Tricky now'],
          [p.words.improving, 'Improving'],
          [p.words.solid, 'Solid again'],
        ] as const).map(([n, name]) => (
          <View key={name} style={tile}>
            <Text style={[big, { fontSize: 22 }]}>{n}</Text>
            <Text style={small}>{name}</Text>
          </View>
        ))}
      </View>

      {/* Voices */}
      <Text style={label}>VOICES</Text>
      <View style={{ gap: 8 }}>
        {p.voices.map((v) => {
          const exact = v.guessed ? v.exact / v.guessed : null;
          const repeat = v.heard ? v.repeats / v.heard : null;
          return (
            <View key={v.name} style={[card, { gap: 6, padding: 14 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{v.label}</Text>
                <Text style={[small, { fontVariant: ['tabular-nums'] }]}>
                  {v.heard ? `${v.heard} heard${exact !== null ? ` · ${pct(exact)} exact` : ''} · ${pct(repeat ?? 0)} Repeat` : 'Not heard yet'}
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.glassEdge, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${(v.heard / maxHeard) * 100}%`, borderRadius: 3, backgroundColor: c.good }} />
              </View>
            </View>
          );
        })}
        <Text style={small}>Exact = your typed guess matched the word exactly. A voice with more Repeats is harder for you to catch.</Text>
      </View>

      {/* Exams */}
      {p.exams.length > 0 && (
        <>
          <Text style={label}>EXAMS</Text>
          <View style={card}>
            {p.exams.map((r) => {
              const pr = projection(r.exam);
              return (
                <Pressable key={r.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: r.exam.id } })} accessibilityRole="button"
                  style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink, flexShrink: 1 }} numberOfLines={1}>{r.exam.name}</Text>
                    <Text style={small}>{r.days === 0 ? 'today' : r.days === 1 ? 'tomorrow' : `in ${r.days} days`}</Text>
                  </View>
                  {pr ? <ExamStatusLine p={pr} /> : <Text style={small}>Its words aren’t studied yet</Text>}
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {/* Trophies: one per finished midterm / final / other exam, newest first (docs/plans/warrior-trophy.md) */}
      {p.trophies.length > 0 && (
        <>
          <Text style={label}>TROPHIES</Text>
          <View style={[card, { paddingHorizontal: 0 }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingHorizontal: 16 }}>
              {p.trophies.map((t) => (
                <Pressable key={t.exam.id} onPress={() => nav.push({ pathname: '/exam-details', params: { id: t.exam.id } })} accessibilityRole="button"
                  accessibilityLabel={`${TIER_LABEL[t.tier]}, ${t.exam.name}, ${trophyBasisLine(t)}`}
                  style={({ pressed }) => ({ width: 92, alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}>
                  <TrophyCup tier={t.tier} size={72} />
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{t.exam.name}</Text>
                  <Text numberOfLines={1} style={small}>
                    {new Date(t.exam.date!).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} · {t.basis === 'score' ? `${Math.round(t.value * 100)}%` : examPct(t.value)}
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
