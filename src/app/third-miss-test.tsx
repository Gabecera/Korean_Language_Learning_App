import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { chipStyle, chipText, CloseButton } from '../components/glass/form';
import { TrickyActivity } from '../components/third-miss/activity';
import { ThirdMissQuestion } from '../components/third-miss/question';
import { getGroups } from '../lib/groups';
import { nav } from '../lib/nav';
import { allTricky, type Reason } from '../lib/tricky';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Dev only (Settings → Developer tools → Third miss: try the activities): the question and each activity on one
// of your words (your most-missed tricky word, else the first word). Nothing is saved (`test`).
export default function ThirdMissTest() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [word] = useState(() => {
    const words = getGroups().flatMap((g) => g.words);
    const tricky = [...allTricky().values()].sort((a, b) => b.miss_count - a.miss_count);
    return tricky.map((r) => words.find((w) => w.id === r.word_id)).find((w) => !!w) ?? words[0] ?? null;
  });
  const [step, setStep] = useState<'question' | Reason>('question');
  const [run, setRun] = useState(0);
  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom, paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>Third miss test · nothing is saved</Text>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 }}>
          {(['question', 'hear', 'meaning', 'mixup', 'slow'] as const).map((k) => (
            <Pressable key={k} onPress={() => { setStep(k); setRun((n) => n + 1); }} style={[chipStyle(c, step === k), { paddingHorizontal: 12, paddingVertical: 6 }]}>
              <Text style={chipText(c, step === k)}>{k}</Text>
            </Pressable>
          ))}
        </View>
        {!word ? <Text style={{ color: c.ink }}>Add a word first.</Text> : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            {step === 'question' ? (
              <ThirdMissQuestion word={word} onPick={(r) => { if (r !== 'unsure') { setStep(r); setRun((n) => n + 1); } }} />
            ) : (
              <ScrollView contentContainerStyle={{ paddingVertical: 8 }} keyboardShouldPersistTaps="handled">
                <TrickyActivity key={run} word={word} reason={step} test onDone={() => setStep('question')} />
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        )}
      </View>
    </AuroraBackground>
  );
}
