import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { ReadinessBar } from '../components/readiness-bar';
import { nav } from '../lib/nav';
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
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export default function ProgressScreen() {
  const c = useTheme();
  const [p, setP] = useState(load);
  useFocusEffect(useCallback(() => setP(load()), []));

  const card = { backgroundColor: c.surface, borderRadius: 16, borderCurve: 'continuous', padding: 16, gap: 10 } as const;
  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const big = { fontSize: 26, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] } as const;
  const small = { fontSize: 13, color: c.textSecondary } as const;

  const max = Math.max(1, ...p.days.map((d) => d.answers));
  const total = p.days.reduce((n, d) => n + d.answers, 0);
  const studied = p.days.filter((d) => d.answers > 0).length;
  const weekday = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'narrow' });
  const maxHeard = Math.max(1, ...p.voices.map((v) => v.heard));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Progress</Text>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      {/* Last 14 days */}
      <Text style={label}>LAST 14 DAYS</Text>
      <View style={card}>
        <View style={{ flexDirection: 'row', gap: 24 }}>
          <View>
            <Text style={big}>{p.streak}</Text>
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
                backgroundColor: i === p.days.length - 1 ? c.ink : d.answers ? c.textSecondary : c.border,
              }} />
              <Text style={{ fontSize: 10, color: c.textSecondary }}>{weekday(d.day)}</Text>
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
            <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${Math.round(p.recall.share * 100)}%`, backgroundColor: p.recall.share >= p.recall.target ? c.success : c.warning }} />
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
      <View style={[card, { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }]}>
        {([
          [p.words.learning, 'Learning'],
          [p.words.mastered, 'Mastered'],
          [p.words.tricky, 'Tricky now'],
          [p.words.improving, 'Improving'],
          [p.words.solid, 'Solid again'],
        ] as const).map(([n, name]) => (
          <View key={name} style={{ width: '33%' }}>
            <Text style={[big, { fontSize: 22 }]}>{n}</Text>
            <Text style={small}>{name}</Text>
          </View>
        ))}
      </View>

      {/* Voices */}
      <Text style={label}>VOICES</Text>
      <View style={card}>
        {p.voices.map((v) => {
          const exact = v.guessed ? v.exact / v.guessed : null;
          const repeat = v.heard ? v.repeats / v.heard : null;
          return (
            <View key={v.name} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{v.label}</Text>
                <Text style={[small, { fontVariant: ['tabular-nums'] }]}>
                  {v.heard ? `${v.heard} heard${exact !== null ? ` · ${pct(exact)} exact` : ''} · ${pct(repeat ?? 0)} Repeat` : 'Not heard yet'}
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
                <View style={{ height: '100%', width: `${(v.heard / maxHeard) * 100}%`, backgroundColor: c.ink }} />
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
            {p.exams.map((r) => <ReadinessBar key={r.exam.id} r={r} />)}
          </View>
        </>
      )}
    </ScrollView>
  );
}
