import { askDetails } from '../lib/report-prompt';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { nav } from '../lib/nav';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../constants/colors';
import { audio } from '../data/audio-manifest';
import { getGroups, originalWord } from '../lib/groups';
import { deleteWordSoon, isUserWord, saveWordEdit, setTrack, undoDeleteWord } from '../lib/user-words';
import { TRACKS, TrackPicker } from '../components/track-picker';
import type { Track } from '../data/words';
import { offerUndo } from '../lib/undo';
import { addReport } from '../lib/db';
import { SUPPORT_EMAIL } from '../lib/settings';
import { examplesFor, searchWord, sentencesWith, type Sense } from '../lib/krdict';
import { pastChecks, type MasteryCheck } from '../lib/mastery';

const RESULT = { got: 'Got it', partly: 'Partly', missed: 'Missed' } as const;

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
  // Keep / Quiz only / Already know: only words you added in the app
  const [userWord] = useState(() => (found ? isUserWord(found.w.id) : false));
  const [track, setTrackChoice] = useState<Track>(found?.w.track ?? 'keep');
  // Real-speech checks (newest first), read again when you come back from one
  const [checks, setChecks] = useState<MasteryCheck[]>(() => (found ? pastChecks(found.w.id) : []));
  useFocusEffect(useCallback(() => { if (found) setChecks(pastChecks(found.w.id)); }, [found]));

  // Dictionary suggestions: meanings and example sentences for the current word
  const [senses, setSenses] = useState<Sense[]>([]);
  const [picked, setPicked] = useState<Sense | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);
  // Dictionary sentences from any entry that use the word (also works for phrases and idioms)
  const [usedIn, setUsedIn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const lookupId = useRef(0); // ignores answers to older lookups after you keep typing
  const lookedUp = useRef<string | null>(null);
  const [lookupNote, setLookupNote] = useState<string | null>(null);

  async function loadExamples(s: Sense) {
    setPicked(s);
    try { setExamples(await examplesFor(s)); } catch { setExamples([]); }
  }

  async function lookUp(q = word) {
    if (!q.trim()) return;
    const id = ++lookupId.current;
    lookedUp.current = q.trim();
    setBusy(true); setLookupNote(null); setSenses([]); setPicked(null); setExamples([]); setUsedIn([]); setShowAll(false);
    try {
      const [found, sentences] = await Promise.all([searchWord(q), sentencesWith(q).catch(() => [])]);
      if (id !== lookupId.current) return;
      setSenses(found);
      setUsedIn(sentences);
      if (!found.length) {
        setLookupNote(sentences.length
          ? 'Not a word in 한국어기초사전, but these dictionary sentences use it.'
          : 'Not in 한국어기초사전, so no suggestions.');
      }
      // Start with the meaning that matches what the card already says, else the first
      const current = meaning.toLowerCase();
      const match = found.find((s) => s.en && current.includes(s.en.toLowerCase().split(/[;,]/)[0].trim())) ?? found[0];
      if (match) await loadExamples(match);
    } catch (e) {
      if (id === lookupId.current) setLookupNote((e as Error).message);
    } finally {
      if (id === lookupId.current) setBusy(false);
    }
  }

  // Look the word up when the screen opens, and again when you pause typing a new word
  useEffect(() => {
    if (!found || !word.trim() || word.trim() === lookedUp.current) return;
    const t = setTimeout(() => lookUp(word), lookedUp.current === null ? 0 : 700);
    return () => clearTimeout(t);
  }, [word]);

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
    if (userWord) setTrack([found!.w.id], track);
    nav.back();
  }

  function remove() {
    Alert.alert('Delete word?', `Delete ${found!.w.word} and its progress from ${found!.groupName}? You can undo it for a few seconds.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        const id = found!.w.id;
        deleteWordSoon(id);
        offerUndo(`Deleted ${found!.w.word}`, () => undoDeleteWord(id));
        nav.back();
      } },
    ]);
  }

  // A suggested sentence: tap to use it, long-press to report it
  const sentenceChip = (ex: string, drop: (update: (list: string[]) => string[]) => void) => (
    <Pressable key={ex} onPress={() => setSentenceKo(ex)}
      onLongPress={() => Alert.alert('Report this suggestion?', ex, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Report', style: 'destructive', onPress: () => {
          addReport({ wordId: found!.w.id, word: word.trim(), kind: 'suggestion', detail: ex });
          drop((list) => list.filter((x) => x !== ex));
        } },
      ])}
      style={{ padding: 10, borderRadius: 12, backgroundColor: c.background, borderWidth: 1.5, borderColor: ex === sentenceKo.trim() ? c.ink : c.border }}>
      <Text style={{ fontSize: 14, color: c.ink }}>{ex}</Text>
    </Pressable>
  );
  const otherSentences = usedIn.filter((ex) => !examples.includes(ex));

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
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>
      <Text style={{ fontSize: 14, color: c.textSecondary }}>
        In {found.groupName}
        {checks[0]?.result === 'got' && <Text style={{ color: c.success, fontWeight: '700' }}>  ·  MASTERED ✓</Text>}
      </Text>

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
        {senses.length > 0 && (
          <>
            <Text style={{ fontSize: 12, color: c.textSecondary }}>Meanings (tap one to use it and see its examples):</Text>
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
        {examples.length > 0 && (
          <>
            <Text style={{ fontSize: 12, color: c.textSecondary, marginTop: 4 }}>Examples{picked?.en ? ` for “${picked.en}”` : ''} (tap to use, long-press to report):</Text>
            {examples.slice(0, 6).map((ex) => sentenceChip(ex, setExamples))}
          </>
        )}
        {otherSentences.length > 0 && (
          <>
            <Text style={{ fontSize: 12, color: c.textSecondary, marginTop: 4 }}>Dictionary sentences that use “{word.trim()}” (any meaning):</Text>
            {otherSentences.slice(0, 6).map((ex) => sentenceChip(ex, setUsedIn))}
          </>
        )}
      </View>
      <Text style={label}>ENGLISH TRANSLATION</Text>
      <TextInput value={sentenceEn} onChangeText={setSentenceEn} multiline placeholder="Optional" placeholderTextColor={c.textSecondary} style={[input, { minHeight: 50 }]} />

      {userWord && (
        <>
          <Text style={label}>TRACK</Text>
          <TrackPicker value={track} onChange={setTrackChoice} />
          <Text style={{ fontSize: 13, color: c.textSecondary }}>{TRACKS.find((t) => t.value === track)!.help}</Text>
        </>
      )}

      {changesAudio && (
        <Text style={{ fontSize: 13, color: c.textSecondary }}>
          The recorded voices say the original word and sentence, so the parts you change will use the phone's voice.
        </Text>
      )}
      {problem && <Text style={{ fontSize: 14, color: c.error }}>{problem}</Text>}

      <Pressable onPress={save} style={{ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 4 }}>
        <Text style={{ color: c.onInk, fontSize: 17, fontWeight: '600' }}>Save changes</Text>
      </Pressable>
      {checks.length > 0 && (
        <>
          <Text style={label}>PAST MASTERY CHECKS</Text>
          {checks.map((k) => (
            <View key={k.id} style={{ gap: 2, padding: 12, borderRadius: 12, backgroundColor: c.surface }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: k.result === 'got' ? c.success : k.result === 'missed' ? c.error : c.ink }}>
                {RESULT[k.result]} · {new Date(k.at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
              </Text>
              <Text selectable style={{ fontSize: 15, color: k.gist ? c.ink : c.textSecondary }}>{k.gist || 'Didn’t catch it'}</Text>
            </View>
          ))}
        </>
      )}
      <Pressable onPress={() => nav.push({ pathname: '/mastery', params: { id: found!.w.id } })}
        style={{ borderWidth: 1.5, borderColor: c.ink, borderRadius: 14, paddingVertical: 14, alignItems: 'center' }}>
        <Text style={{ color: c.ink, fontSize: 16, fontWeight: '600' }}>🎧 Test me in real speech</Text>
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
