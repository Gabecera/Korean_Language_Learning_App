import { askDetails } from '../lib/report-prompt';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../constants/colors';
import { audio } from '../data/audio-manifest';
import { getGroups, originalWord } from '../lib/groups';
import { deleteWord, saveWordEdit } from '../lib/user-words';
import { addReport } from '../lib/db';
import { SUPPORT_EMAIL } from '../lib/settings';
import { examplesFor, searchWord, type Sense } from '../lib/krdict';

export default function EditWordScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [found] = useState(() => {
    for (const g of getGroups()) {
      const w = g.words.find((x) => x.id === id);
      if (w) return { w, groupName: g.name };
    }
    return null;
  });
  const [word, setWord] = useState(found?.w.word ?? '');
  const [meaning, setMeaning] = useState(found?.w.meaning ?? '');
  const [sentenceKo, setSentenceKo] = useState(found?.w.sentenceKo ?? '');
  const [sentenceEn, setSentenceEn] = useState(found?.w.sentenceEn ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  // Dictionary suggestions: meanings and example sentences for the current word
  const [senses, setSenses] = useState<Sense[]>([]);
  const [picked, setPicked] = useState<Sense | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [lookupNote, setLookupNote] = useState<string | null>(null);

  async function loadExamples(s: Sense) {
    setPicked(s);
    try { setExamples(await examplesFor(s)); } catch { setExamples([]); }
  }

  async function lookUp(q = word) {
    if (!q.trim()) return;
    setBusy(true); setLookupNote(null); setSenses([]); setPicked(null); setExamples([]); setShowAll(false);
    try {
      const found = await searchWord(q);
      setSenses(found);
      if (!found.length) setLookupNote('Not in 한국어기초사전, so no suggestions.');
      // Start with the meaning that matches what the card already says, else the first
      const current = meaning.toLowerCase();
      const match = found.find((s) => s.en && current.includes(s.en.toLowerCase().split(/[;,]/)[0].trim())) ?? found[0];
      if (match) await loadExamples(match);
    } catch (e) {
      setLookupNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Look the word up as soon as the screen opens
  useEffect(() => { if (found) lookUp(found.w.word); }, []);

  function applyMeaning(s: Sense) {
    const pron = s.pron && s.pron.replace(/\s/g, '') !== word.trim().replace(/\s/g, '') ? `  [${s.pron}]` : '';
    setMeaning(`${s.en || s.enDef}${pron}`);
    loadExamples(s);
  }

  if (!found) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
        <Text style={{ color: c.ink }}>This word no longer exists.</Text>
      </View>
    );
  }

  const recorded = (audio[found.w.id]?.length ?? 0) > 0;
  const original = originalWord(found.w.id);
  const input = { borderWidth: 1.5, borderColor: c.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: c.ink } as const;
  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;

  // Report a problem with this word (saved on the phone; optionally emailed)
  function report() {
    const send = (kind: string, detail: string) => {
      addReport({ wordId: found!.w.id, word: found!.w.word, kind, detail });
      const email = () => Linking.openURL(
        `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Report: ${found!.w.word}`)}&body=${encodeURIComponent(
          `Word: ${found!.w.word}\nProblem: ${detail}\nSentence: ${found!.w.sentenceKo}\n\nMore details:\n`)}`);
      Alert.alert('Thanks for reporting', 'Saved. You can see your reports in Settings.',
        SUPPORT_EMAIL ? [{ text: 'OK' }, { text: 'Email it', onPress: email }] : undefined);
    };
    Alert.alert('Report a problem', `What's wrong with ${found!.w.word}?`, [
      { text: 'Example sentence is wrong or unnatural', onPress: () => send('sentence', 'Example sentence is wrong or unnatural') },
      { text: 'Meaning is wrong', onPress: () => send('meaning', 'Meaning is wrong') },
      { text: 'English translation is wrong', onPress: () => send('translation', 'English translation is wrong') },
      { text: 'Something else', onPress: () => askDetails((text) => send('other', text)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function save() {
    if (!word.trim() || !meaning.trim() || !sentenceKo.trim()) {
      setProblem('The word, meaning and example sentence can’t be empty.');
      return;
    }
    saveWordEdit(found!.w.id, { word, meaning, sentenceKo, sentenceEn });
    router.back();
  }

  function remove() {
    Alert.alert('Delete word?', `Delete ${found!.w.word} and its progress from ${found!.groupName}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteWord(found!.w.id); router.back(); } },
    ]);
  }

  const changesAudio = recorded && original && (word.trim() !== original.word || sentenceKo.trim() !== original.sentenceKo);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Edit word</Text>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>
      <Text style={{ fontSize: 14, color: c.textSecondary }}>In {found.groupName}</Text>

      <Text style={label}>WORD</Text>
      <TextInput value={word} onChangeText={setWord} onSubmitEditing={() => lookUp()} returnKeyType="search"
        autoCorrect={false} autoCapitalize="none" style={[input, { fontSize: 20, fontWeight: '600' }]} />
      <Text style={label}>MEANING</Text>
      <TextInput value={meaning} onChangeText={setMeaning} style={input} />
      <Text style={label}>EXAMPLE SENTENCE (해요체)</Text>
      <TextInput value={sentenceKo} onChangeText={setSentenceKo} multiline style={[input, { minHeight: 60 }]} />

      {/* Dictionary suggestions */}
      <View style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: c.surface }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={label}>SUGGESTIONS · 한국어기초사전</Text>
          <Pressable onPress={() => lookUp()} hitSlop={8} disabled={busy}>
            {busy ? <ActivityIndicator /> : <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Look up again</Text>}
          </Pressable>
        </View>
        {lookupNote && <Text style={{ fontSize: 13, color: c.textSecondary }}>{lookupNote}</Text>}
        {examples.length > 0 && (
          <>
            <Text style={{ fontSize: 12, color: c.textSecondary }}>Tap an example to use it, long-press to report it{picked?.en ? ` (meaning: ${picked.en})` : ''}:</Text>
            {examples.slice(0, 6).map((ex) => (
              <Pressable key={ex} onPress={() => setSentenceKo(ex)}
                onLongPress={() => Alert.alert('Report this suggestion?', ex, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Report', style: 'destructive', onPress: () => {
                    addReport({ wordId: found!.w.id, word: word.trim(), kind: 'suggestion', detail: ex });
                    setExamples((list) => list.filter((x) => x !== ex));
                  } },
                ])}
                style={{ padding: 10, borderRadius: 12, backgroundColor: c.background, borderWidth: 1.5, borderColor: ex === sentenceKo.trim() ? c.ink : c.border }}>
                <Text style={{ fontSize: 14, color: c.ink }}>{ex}</Text>
              </Pressable>
            ))}
          </>
        )}
        {senses.length > 1 && (
          <>
            <Text style={{ fontSize: 12, color: c.textSecondary, marginTop: 4 }}>Other meanings (tap to use it and see its examples):</Text>
            {(showAll ? senses : senses.slice(0, 3)).map((s) => (
              <Pressable key={`${s.code}-${s.order}`} onPress={() => applyMeaning(s)}
                style={{ paddingVertical: 6, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <SymbolView name={s === picked ? 'largecircle.fill.circle' : 'circle'} size={16} tintColor={s === picked ? c.ink : c.textSecondary} />
                <Text style={{ flex: 1, fontSize: 14, color: c.ink }}>{s.en || s.enDef} <Text style={{ color: c.textSecondary }}>· {s.ko}</Text></Text>
              </Pressable>
            ))}
            {senses.length > 3 && (
              <Pressable onPress={() => setShowAll((v) => !v)}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{showAll ? 'Show fewer' : `Show ${senses.length - 3} more meanings`}</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
      <Text style={label}>ENGLISH TRANSLATION</Text>
      <TextInput value={sentenceEn} onChangeText={setSentenceEn} multiline placeholder="Optional" placeholderTextColor={c.textSecondary} style={[input, { minHeight: 50 }]} />

      {changesAudio && (
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          The recorded voices say the original word and sentence, so the parts you change will use the phone's voice.
        </Text>
      )}
      {problem && <Text style={{ fontSize: 14, color: c.error }}>{problem}</Text>}

      <Pressable onPress={save} style={{ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 4 }}>
        <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Save changes</Text>
      </Pressable>
      <Pressable onPress={report} style={{ alignItems: 'center', paddingVertical: 10 }}>
        <Text style={{ color: c.textSecondary, fontSize: 15, fontWeight: '600' }}>⚑ Report a problem</Text>
      </Pressable>
      <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 14 }}>
        <Text style={{ color: c.error, fontSize: 16, fontWeight: '600' }}>Delete word</Text>
      </Pressable>
    </ScrollView>
  );
}
