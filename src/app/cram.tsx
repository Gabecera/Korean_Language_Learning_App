import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { chipStyle, chipText } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { CRAM_BELOW, CRAM_DEFAULT_MIN, CRAM_MINUTES, cramBelow } from '../lib/cram';
import { examTitle } from '../lib/exam-status';
import { getExam } from '../lib/exams';
import { nav } from '../lib/nav';

// Cram sheet (Batch 6, docs/plans/progress-minutes-cram.md §4): "How long?" 10 / 20 / 30 min, then the
// cram session (/review?mode=cram). Opened from the exam page's Cram button and Home's Cram chip.
export default function CramSheet() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam: examId } = useLocalSearchParams<{ exam: string }>();
  const [exam] = useState(() => getExam(examId));
  const [below] = useState(() => (exam ? cramBelow(exam) : 0));
  const [min, setMin] = useState<number>(CRAM_DEFAULT_MIN);
  const name = exam ? examTitle(exam).toLowerCase() : 'exam';

  return (
    <AuroraBackground variant="session" style={{ flex: 1 }}>
      <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 24, paddingBottom: Math.max(insets.bottom, 16), gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 32 }}>
          <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityRole="button" style={{ width: 70 }}>
            <Text style={{ fontSize: 17, color: c.textSecondary }}>Cancel</Text>
          </Pressable>
          <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: c.ink }}>
            Cram{exam ? ` · ${exam.name}` : ''}
          </Text>
          <View style={{ width: 70 }} />
        </View>
        {!exam ? (
          <Text style={{ fontSize: 15, color: c.textSecondary }}>This exam was deleted.</Text>
        ) : (
          <>
            <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>How long?</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {CRAM_MINUTES.map((m) => (
                <Pressable key={m} onPress={() => setMin(m)} accessibilityRole="button" accessibilityState={{ selected: m === min }}
                  style={[chipStyle(c, m === min), { flex: 1, alignItems: 'center' }]}>
                  <Text style={chipText(c, m === min)}>{m} min</Text>
                </Pressable>
              ))}
            </View>
            <Text style={{ fontSize: 15, color: c.textSecondary }}>
              {below > 0 ? `${below} ${name} ${below === 1 ? 'word' : 'words'} below ${Math.round(CRAM_BELOW * 100)}% first. ` : 'Your shakiest words first. '}
              Missed words come back until you get them. Doesn’t use your daily limit.
            </Text>
            <View style={{ flex: 1 }} />
            <GlowButton label={`Start · ${min} min`} icon="bolt.fill"
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'cram', exam: exam.id, min: String(min) } })} />
          </>
        )}
      </View>
    </AuroraBackground>
  );
}
