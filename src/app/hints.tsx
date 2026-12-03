import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { useTheme } from '../constants/colors';
import type { Word } from '../data/words';
import { getGroups } from '../lib/groups';
import { hintsFor, loadHints, type Hint } from '../lib/hanja';

// Hints for tricky words: /hints?ids=<id>,<id>…
// Each word: meaning, its hanja split into characters (reading + meaning), your other words
// that share a character, and the example sentence.

export default function HintsScreen() {
  const c = useTheme();
  const { ids } = useLocalSearchParams<{ ids?: string }>();
  const [words] = useState<Word[]>(() => {
    const byId = new Map(getGroups().flatMap((g) => g.words).map((w) => [w.id, w] as const));
    return (ids ?? '').split(',').map((id) => byId.get(id)).filter((w): w is Word => !!w);
  });
  const [hints, setHints] = useState<Hint[]>(() => hintsFor(words));
  const [loading, setLoading] = useState(() => hints.some((h) => h.status === 'unknown'));
  const [offline, setOffline] = useState(false);

  // Words not looked up yet: ask the dictionary now, all at once (needs internet).
  // Words already looked up show straight away.
  useEffect(() => {
    if (!loading) return;
    let alive = true;
    void loadHints(words).then((ok) => {
      if (!alive) return;
      setHints(hintsFor(words));
      setOffline(!ok);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [words, loading]);

  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>{words.length === 1 ? 'Hint' : 'Tricky words'}</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>Break words into hanja to remember them</Text>
        </View>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      {words.map((w, i) => {
        const h = hints[i];
        return (
          <View key={w.id} style={{ backgroundColor: c.surface, borderRadius: 16, borderCurve: 'continuous', padding: 16, gap: 12 }}>
            <View style={{ gap: 2 }}>
              <Text selectable style={{ fontSize: 30, fontWeight: '700', color: c.ink }}>{w.word}</Text>
              <Text selectable style={{ fontSize: 16, color: c.ink }}>{w.meaning}</Text>
            </View>

            {h.status === 'hanja' && (
              <View style={{ gap: 10 }}>
                <Text style={label}>HANJA</Text>
                <Text selectable style={{ fontSize: 34, color: c.ink, letterSpacing: 4 }}>{h.origin}</Text>
                {h.chars.map((ch) => (
                  <View key={ch.ch} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 52, height: 52, borderRadius: 12, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
                      <Text style={{ fontSize: 28, color: c.ink }}>{ch.ch}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>{ch.reading || '—'}</Text>
                      <Text style={{ fontSize: 14, color: c.textSecondary }}>{ch.meaning || 'Meaning not in the list'}</Text>
                    </View>
                  </View>
                ))}
                {h.related.filter((r) => r.words.length).map((r) => (
                  <View key={r.ch} style={{ gap: 4 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Your other words with {r.ch}</Text>
                    <Text style={{ fontSize: 14, color: c.textSecondary }}>
                      {r.words.map((x) => `${x.word} (${x.meaning})`).join(' · ')}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {h.status === 'loanword' && (
              <Text style={{ fontSize: 14, color: c.textSecondary }}>Loanword, from “{h.origin}”. Say it like the original word.</Text>
            )}
            {h.status === 'native' && (
              <Text style={{ fontSize: 14, color: c.textSecondary }}>Native Korean word: no hanja to break down. The example below can help.</Text>
            )}
            {h.status === 'unknown' && loading && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator />
                <Text style={{ fontSize: 14, color: c.textSecondary }}>Looking up hanja…</Text>
              </View>
            )}
            {h.status === 'unknown' && !loading && (
              <Text style={{ fontSize: 14, color: c.textSecondary }}>
                {offline ? 'Couldn’t reach the dictionary (offline or slow). Open this again when you’re online.' : 'No dictionary entry found.'}
              </Text>
            )}

            {!!w.sentenceKo && (
              <View style={{ gap: 4 }}>
                <Text style={label}>EXAMPLE</Text>
                <Text selectable style={{ fontSize: 16, color: c.ink }}>{w.sentenceKo}</Text>
                {!!w.sentenceEn && <Text selectable style={{ fontSize: 14, color: c.textSecondary }}>{w.sentenceEn}</Text>}
              </View>
            )}
          </View>
        );
      })}

      {words.length === 0 && <Text style={{ fontSize: 15, color: c.textSecondary }}>These words no longer exist.</Text>}
    </ScrollView>
  );
}
