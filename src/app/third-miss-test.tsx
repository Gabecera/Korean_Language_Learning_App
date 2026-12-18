import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { chipStyle, chipText, CloseButton, glassInput } from '../components/glass/form';
import { TrickyActivity } from '../components/third-miss/activity';
import { ThirdMissQuestion } from '../components/third-miss/question';
import { allWords } from '../lib/groups';
import { nav } from '../lib/nav';
import { allTricky, type Reason } from '../lib/tricky';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Dev only (Settings → Developer tools → Third miss: try the activities): the question and each activity on one
// of your words (type which one; it starts with your most-missed tricky word). Nothing is saved (`test`), except the
// word's "Make it stick" hint (word_hooks), which is only ever asked for once.
export default function ThirdMissTest() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [word, setWord] = useState(() => {
    const words = allWords();
    const tricky = [...allTricky().values()].sort((a, b) => b.miss_count - a.miss_count);
    return tricky.map((r) => words.find((w) => w.id === r.word_id)).find((w) => !!w) ?? words[0] ?? null;
  });
  const [step, setStep] = useState<'question' | Reason>('question');
  const [run, setRun] = useState(0);
  const [others, setOthers] = useState<Record<string, string>>({}); // the word each one was mixed up with, until you leave
  const [query, setQuery] = useState('');
  const q = query.trim();
  const found = q ? allWords().filter((w) => w.word.includes(q)).sort((a, b) => a.word.length - b.word.length).slice(0, 6) : [];
  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom, paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>Third miss test · only the word’s hint is saved</Text>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 }}>
          {(['question', 'hear', 'meaning', 'mixup', 'slow'] as const).map((k) => (
            <Pressable key={k} onPress={() => { setStep(k); setRun((n) => n + 1); }} style={[chipStyle(c, step === k), { paddingHorizontal: 12, paddingVertical: 6 }]}>
              <Text style={chipText(c, step === k)}>{k}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput value={query} onChangeText={setQuery} placeholder={`Testing ${word?.word ?? 'nothing'} · type another word`} placeholderTextColor={c.muted}
          autoCorrect={false} style={[glassInput(c), { marginBottom: 10 }]} accessibilityLabel="Word to test" />
        {!!q && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {found.map((w) => (
              <Pressable key={w.id} onPress={() => { setWord(w); setQuery(''); setRun((n) => n + 1); Keyboard.dismiss(); }} style={[chipStyle(c, w.id === word?.id), { paddingHorizontal: 12, paddingVertical: 6 }]}>
                <Text style={chipText(c, w.id === word?.id)}>{w.word}</Text>
              </Pressable>
            ))}
            {!found.length && <Text style={{ ...textStyle.note, color: c.textSecondary }}>None of your words has that in it.</Text>}
          </View>
        )}
        {!word ? <Text style={{ color: c.ink }}>Add a word first.</Text> : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            {step === 'question' ? (
              <ThirdMissQuestion word={word} onPick={(r) => { if (r !== 'unsure') { setStep(r); setRun((n) => n + 1); } }} />
            ) : (
              <ScrollView contentContainerStyle={{ paddingVertical: 8 }} keyboardShouldPersistTaps="handled">
                <TrickyActivity key={run} word={word} reason={step} test testOther={others[word.id]} onTestOther={(id) => setOthers((o) => ({ ...o, [word.id]: id }))} onDone={() => setStep('question')} />
              </ScrollView>
            )}
          </KeyboardAvoidingView>
        )}
      </View>
    </AuroraBackground>
  );
}
