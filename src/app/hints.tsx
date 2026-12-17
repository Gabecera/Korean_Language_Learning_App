import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { nav } from '../lib/nav';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, glassCard } from '../components/glass/form';
import type { Word } from '../data/words';
import { getGroups } from '../lib/groups';
import { hintsFor, loadHints, type Hint } from '../lib/hanja';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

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

  const label = { ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 1, color: c.textSecondary } as const;

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{words.length === 1 ? t('Hint', '힌트') : t('Tricky words', '어려운 단어')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Break words into hanja to remember them', '한자로 나눠서 기억해 보세요')}</Text>
        </View>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {words.map((w, i) => {
        const h = hints[i];
        return (
          <View key={w.id} style={[glassCard(c), { gap: 12 }]}>
            <View style={{ gap: 2 }}>
              <Text selectable style={{ ...textStyle.title, color: c.ink }}>{w.word}</Text>
              <Text selectable style={{ ...textStyle.small, color: c.ink }}>{w.meaning}</Text>
            </View>

            {h.status === 'hanja' && (
              <View style={{ gap: 10 }}>
                <Text style={label}>{t('HANJA', '한자')}</Text>
                <Text selectable style={{ ...textStyle.title, fontFamily: font.regular, color: c.ink, letterSpacing: 4 }}>{h.origin}</Text>
                {h.chars.map((ch) => (
                  <View key={ch.ch} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 52, height: 52, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassChip }}>
                      <Text style={{ ...textStyle.title, fontFamily: font.regular, color: c.ink }}>{ch.ch}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ ...textStyle.button, color: c.ink }}>{ch.reading || '—'}</Text>
                      <Text style={{ ...textStyle.small, color: c.textSecondary }}>{ch.meaning || t('Meaning not in the list', '목록에 뜻이 없어요')}</Text>
                    </View>
                  </View>
                ))}
                {h.related.filter((r) => r.words.length).map((r) => (
                  <View key={r.ch} style={{ gap: 4 }}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{t(`Your other words with ${r.ch}`, `${r.ch} 자가 들어간 다른 단어`)}</Text>
                    <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                      {r.words.map((x) => `${x.word} (${x.meaning})`).join(' · ')}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {h.status === 'loanword' && (
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`Loanword, from “${h.origin}”. Say it like the original word.`, `“${h.origin}”에서 온 외래어예요. 원래 단어처럼 말해 보세요.`)}</Text>
            )}
            {h.status === 'native' && (
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Native Korean word: no hanja to break down. The example below can help.', '고유어라서 나눌 한자가 없어요. 아래 예문이 도움이 될 거예요.')}</Text>
            )}
            {h.status === 'unknown' && loading && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator />
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Looking up hanja…', '한자를 찾고 있어요…')}</Text>
              </View>
            )}
            {h.status === 'unknown' && !loading && (
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>
                {offline ? t('Couldn’t reach the dictionary (offline or slow). Open this again when you’re online.', '사전에 연결할 수 없어요 (오프라인이거나 느려요). 온라인일 때 다시 열어 보세요.') : t('No dictionary entry found.', '사전에 항목이 없어요.')}
              </Text>
            )}

            {!!w.sentenceKo && (
              <View style={{ gap: 4 }}>
                <Text style={label}>{t('EXAMPLE', '예문')}</Text>
                <Text selectable style={{ ...textStyle.sentenceSmall, color: c.ink }}>{w.sentenceKo}</Text>
                {!!w.sentenceEn && <Text selectable style={{ ...textStyle.small, color: c.textSecondary }}>{w.sentenceEn}</Text>}
              </View>
            )}
          </View>
        );
      })}

      {words.length === 0 && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('These words no longer exist.', '이 단어들은 더 이상 없어요.')}</Text>}
    </ScrollView>
    </AuroraBackground>
  );
}
