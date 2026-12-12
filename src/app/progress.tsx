import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, glassCard } from '../components/glass/form';
import { ExamStatusLine } from '../components/exam-chart';
import { Flame } from '../components/home/header-pills';
import { projection } from '../lib/exam-projection';
import { nav } from '../lib/nav';
import { TIER_LABEL, trophies } from '../lib/trophy';
import { TrophyCup } from '../components/trophy-cup';
import { answersByDay, examReadiness, recallLast30, studyStreak, voiceRows, wordCounts } from '../lib/progress';

// Progress (a modal, opened from the avatar on Home): last 14 days, how well you remember, your words, each voice, exam readiness.
// Worked out each time it opens (all on the phone).

function load() {
  return {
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
                  {pr ? <ExamStatusLine p={pr} /> : <Text style={small}>{pct(r.share)} ready on exam day</Text>}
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
                  accessibilityLabel={`${TIER_LABEL[t.tier]}, ${t.exam.name}, ${Math.round(t.share * 100)}% ready on exam day`}
                  style={({ pressed }) => ({ width: 92, alignItems: 'center', gap: 4, opacity: pressed ? 0.7 : 1 })}>
                  <TrophyCup tier={t.tier} size={72} />
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{t.exam.name}</Text>
                  <Text numberOfLines={1} style={small}>
                    {new Date(t.exam.date!).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} · {Math.round(t.share * 100)}%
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
