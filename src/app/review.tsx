import { useEffect, useMemo, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack } from 'expo-router';
import * as Speech from 'expo-speech';
import { group, type Word } from '../data/words';
import { useTheme } from '../constants/colors';
import { SrsButton } from '../components/SrsButton';

type Side = 'audio' | 'written';
type Rating = 'repeat' | 'hard' | 'okay' | 'easy';

// Temporary stand-in for the real voice files: the phone's own Korean voice.
function speak(text: string, slow = false) {
  Speech.stop();
  Speech.speak(text, { language: 'ko-KR', rate: slow ? 0.75 : 1.0 });
}

// How many letters (syllables) apart the guess is from the answer
function lettersOff(a: string, b: string): number {
  const x = [...a.trim()], y = [...b.trim()];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
}

export default function ReviewScreen() {
  const theme = useTheme();
  const words = group.words;
  const total = words.length;

  const [queue, setQueue] = useState<Word[]>(words);
  const [side, setSide] = useState<Side>('audio');
  const [guess, setGuess] = useState('');
  const [slow, setSlow] = useState(false);
  const [doneCount, setDoneCount] = useState(0);

  const card = queue[0];

  // Track the keyboard so the audio side can shrink and keep the input visible
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const ios = process.env.EXPO_OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  function flip() {
    Keyboard.dismiss();
    setSide('written');
  }

  // Play the word automatically when a new card appears
  useEffect(() => {
    if (card && side === 'audio') speak(card.word, slow);
  }, [card?.id]);

  const result = useMemo(() => {
    if (!card || !guess.trim()) return null;
    const off = lettersOff(guess, card.word);
    return off === 0 ? 'Correct' : `${off} letter${off > 1 ? 's' : ''} off`;
  }, [guess, card]);

  function rate(r: Rating) {
    // v0.1 rules (real spaced repetition comes later):
    // Repeat → see it again in 2 cards · Hard → end of today's queue · Okay/Easy → done for now
    const [current, ...rest] = queue;
    let next = rest;
    if (r === 'repeat') next = [...rest.slice(0, 2), current, ...rest.slice(2)];
    if (r === 'hard') next = [...rest, current];
    if (r === 'okay' || r === 'easy') setDoneCount((n) => n + 1);
    setQueue(next);
    setSide('audio');
    setGuess('');
  }

  const c = theme;

  // ---------- Finished ----------
  if (!card) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.center}>
          <Text style={[styles.word, { color: c.ink }]}>수고했어요!</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>You reviewed all {total} words.</Text>
        </View>
        <Pressable style={[styles.primary, { backgroundColor: c.ink }]} onPress={() => { setQueue(words); setDoneCount(0); }}>
          <Text style={[styles.primaryText, { color: c.onInk }]}>Start again</Text>
        </Pressable>
        <Pressable style={styles.textButton} onPress={() => router.back()}>
          <Text style={{ color: c.ink, fontWeight: '600' }}>Back to home</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Nav bar: home on the left */}
      <View style={styles.nav}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={{ color: c.ink, fontSize: 15, fontWeight: '600' }}>✕ Close</Text>
        </Pressable>
      </View>

      {/* Deck header: group name + progress */}
      <View style={styles.header}>
        <Text style={[styles.groupLabel, { color: c.textSecondary }]}>GROUP</Text>
        <View style={[styles.pill, { borderColor: c.ink }]}>
          <Text style={{ color: c.ink, fontSize: 15, fontWeight: '500' }}>{group.name}</Text>
        </View>
        <View style={styles.progressRow}>
          <View style={[styles.track, { backgroundColor: c.border }]}>
            <View style={[styles.fill, { backgroundColor: c.ink, width: `${(doneCount / total) * 100}%` }]} />
          </View>
          <Text style={{ color: c.textSecondary, fontSize: 13 }}>{doneCount} / {total}</Text>
        </View>
      </View>

      {side === 'audio' ? (
        // ---------- 01 · Audio side ----------
        <KeyboardAvoidingView style={styles.body} behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.center}>
            <Pressable onPress={() => speak(card.word, slow)}
              style={[styles.playButton, keyboardUp && styles.playButtonSmall, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ fontSize: keyboardUp ? 32 : 64 }}>🔊</Text>
            </Pressable>
            {!keyboardUp && <Text style={[styles.hint, { color: c.textSecondary }]}>Tap to play again</Text>}
            {!keyboardUp && <View style={styles.row}>
              {[false, true].map((isSlow) => (
                <Pressable key={String(isSlow)} onPress={() => { setSlow(isSlow); speak(card.word, isSlow); }}
                  style={[styles.chip, { borderColor: slow === isSlow ? c.ink : c.border, backgroundColor: slow === isSlow ? c.ink : 'transparent' }]}>
                  <Text style={{ color: slow === isSlow ? c.onInk : c.ink, fontWeight: '600', fontSize: 13 }}>
                    {isSlow ? '0.75×' : '1×'}
                  </Text>
                </Pressable>
              ))}
            </View>}
          </View>

          <View style={{ gap: 12 }}>
            <Text style={{ color: c.ink, fontSize: 15, fontWeight: '600' }}>Guess the written form</Text>
            <TextInput
              value={guess}
              onChangeText={setGuess}
              placeholder="들은 단어를 써 보세요"
              placeholderTextColor={c.textSecondary}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={flip}
              style={[styles.input, { borderColor: c.ink, color: c.ink }]}
            />
            <Pressable style={[styles.primary, { backgroundColor: c.ink }]} onPress={flip}>
              <Text style={[styles.primaryText, { color: c.onInk }]}>Flip</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : (
        // ---------- 02 · Written side ----------
        <View style={styles.body}>
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Text style={[styles.word, { color: c.ink }]}>{card.word}</Text>
            <Pressable onPress={() => speak(card.word, slow)} style={[styles.chip, { backgroundColor: c.surface, borderColor: c.surface }]}>
              <Text style={{ color: c.ink, fontWeight: '600', fontSize: 13 }}>🔊 Replay</Text>
            </Pressable>
            <Text style={{ color: c.ink, fontSize: 17, textAlign: 'center' }}>{card.meaning}</Text>

            {result && (
              <View style={[styles.answerRow, { borderColor: c.border }]}>
                <Text style={{ color: c.textSecondary, fontSize: 13 }}>
                  Your answer  <Text style={{ color: c.ink, fontSize: 15 }}>{guess.trim()}</Text>
                </Text>
                <Text style={{ color: result === 'Correct' ? c.success : c.error, fontWeight: '600', fontSize: 13 }}>{result}</Text>
              </View>
            )}

            <View style={[styles.example, { backgroundColor: c.surface }]}>
              <View style={styles.exampleHead}>
                <Text style={[styles.groupLabel, { color: c.textSecondary }]}>EXAMPLE</Text>
                <Pressable onPress={() => speak(card.sentenceKo, slow)} hitSlop={8}>
                  <Text style={{ color: c.ink, fontWeight: '600', fontSize: 13 }}>🔊 Play sentence</Text>
                </Pressable>
              </View>
              <Text style={{ color: c.ink, fontSize: 17 }}>{card.sentenceKo}</Text>
              <Text style={{ color: c.textSecondary, fontSize: 15 }}>{card.sentenceEn}</Text>
            </View>
          </View>

          <View style={styles.row}>
            <SrsButton label="Repeat" interval="<1m" onPress={() => rate('repeat')} theme={c} />
            <SrsButton label="Hard" interval="later" onPress={() => rate('hard')} theme={c} />
            <SrsButton label="Okay" interval="done" onPress={() => rate('okay')} theme={c} />
            <SrsButton label="Easy" interval="done" onPress={() => rate('easy')} theme={c} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 24 },
  nav: { flexDirection: 'row', paddingVertical: 10 },
  header: { alignItems: 'center', gap: 10, paddingBottom: 8 },
  groupLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 1 },
  pill: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  body: { flex: 1, justifyContent: 'space-between', paddingVertical: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  playButton: { width: 176, height: 176, borderRadius: 88, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  playButtonSmall: { width: 88, height: 88, borderRadius: 44 },
  hint: { fontSize: 15 },
  row: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  input: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 15, fontSize: 17 },
  primary: { borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  primaryText: { fontSize: 17, fontWeight: '600' },
  textButton: { alignItems: 'center', paddingVertical: 16 },
  word: { fontSize: 52, fontWeight: '700' },
  answerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', alignSelf: 'stretch', borderWidth: 1, borderStyle: 'dashed', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  example: { alignSelf: 'stretch', borderRadius: 14, padding: 16, gap: 8 },
  exampleHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
