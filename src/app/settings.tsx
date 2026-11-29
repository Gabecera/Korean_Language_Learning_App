import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../constants/colors';
import { clearReports, hiddenVoiceCount, listReports, restoreHiddenVoices } from '../lib/db';
import { NEW_PER_DAY, REVIEWS_PER_DAY } from '../lib/settings';

const KIND: Record<string, string> = {
  audio: 'Audio sounds wrong',
  sentence: 'Example sentence is wrong',
  meaning: 'Meaning is wrong',
  suggestion: 'Bad dictionary suggestion',
};

export default function SettingsScreen() {
  const c = useTheme();
  const [reports, setReports] = useState(() => listReports());
  const [hidden, setHidden] = useState(() => hiddenVoiceCount());
  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 6 } as const;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 28, fontWeight: '700', color: c.ink }}>Settings</Text>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Close">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      <Text style={label}>DAILY LIMITS</Text>
      <View style={card}>
        <Text style={{ fontSize: 16, color: c.ink }}>{NEW_PER_DAY} new words · {REVIEWS_PER_DAY} reviews a day</Text>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>Change these in src/lib/settings.ts for now.</Text>
      </View>

      <Text style={label}>HIDDEN VOICES</Text>
      <View style={card}>
        <Text style={{ fontSize: 16, color: c.ink }}>{hidden} voice{hidden === 1 ? '' : 's'} hidden after “Audio sounds wrong”</Text>
        {hidden > 0 && (
          <Pressable onPress={() => { restoreHiddenVoices(); setHidden(0); }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>Bring them all back</Text>
          </Pressable>
        )}
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={label}>PROBLEM REPORTS ({reports.length})</Text>
        {reports.length > 0 && (
          <Pressable onPress={() => Alert.alert('Clear all reports?', '', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Clear', style: 'destructive', onPress: () => { clearReports(); setReports([]); } },
          ])}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.error }}>Clear</Text>
          </Pressable>
        )}
      </View>
      {reports.length === 0 && <Text style={{ fontSize: 14, color: c.textSecondary }}>No reports yet.</Text>}
      {reports.map((r) => (
        <View key={r.id} style={card}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{r.word ?? '—'} · {KIND[r.kind] ?? r.kind}</Text>
          {!!r.detail && <Text selectable style={{ fontSize: 14, color: c.ink }}>{r.detail}</Text>}
          <Text style={{ fontSize: 12, color: c.textSecondary }}>
            {new Date(r.created_at).toLocaleString()}{r.voice_id ? ` · voice ${r.voice_id.slice(r.voice_id.indexOf('-') + 1)}` : ''}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
