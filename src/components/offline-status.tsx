import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { getGroups } from '../lib/groups';
import { offlineSnapshot, offlineStatus, onAudioChange, type OfflineSnapshot, type OfflineStatus } from '../lib/server-audio';
import { downloadVoices } from '../lib/sync';

// "Ready offline ✓" (offline rule 4): does the phone have recorded voices for every word you'll
// study soon from this group or unit? Worked out after the screen appears (not in its first
// render), again each time it shows, and when recordings arrive or are removed.
export function useOfflineSnapshot(): OfflineSnapshot | null {
  const [snap, setSnap] = useState<OfflineSnapshot | null>(null);
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const load = () => setSnap(offlineSnapshot());
      const first = setTimeout(load, 0);
      // Downloads finish one word at a time: wait for a quiet moment before counting again
      const off = onAudioChange(() => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(load, 400);
      });
      return () => {
        clearTimeout(first);
        if (timer) clearTimeout(timer);
        off();
      };
    }, []),
  );
  return snap;
}

// A whole group's status (for group cards)
export function groupOffline(groupId: string, snap: OfflineSnapshot | null): OfflineStatus | null {
  if (!snap) return null;
  const g = getGroups().find((x) => x.id === groupId);
  return g ? offlineStatus(g.words.map((w) => w.id), snap) : null;
}

export function wordsOffline(wordIds: string[], snap: OfflineSnapshot | null): OfflineStatus | null {
  return snap ? offlineStatus(wordIds, snap) : null;
}

// One line: ✓ Ready offline / n voices to download (tap = download now) / n still getting voices.
// Nothing when no word of it comes up in the next few days. `compact` = no Download button (cards).
export function OfflineLine({ status, c, compact = false }: { status: OfflineStatus | null; c: Theme; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  if (!status || status.soon === 0) return null;
  const { missing, waiting } = status;
  const size = compact ? 12 : 13;
  const text = { fontSize: size, color: c.textSecondary } as const;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  if (missing.length === 0 && waiting === 0) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }} accessibilityLabel="Ready offline">
        <SymbolView name="checkmark.circle.fill" size={size} tintColor={c.goodText} />
        <Text style={[text, { color: c.goodText, fontWeight: '600' }]}>Ready offline</Text>
      </View>
    );
  }

  const waitingText = waiting > 0 ? plural(waiting, 'word still getting voices', 'words still getting voices') : '';
  if (missing.length === 0) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <SymbolView name="clock" size={size} tintColor={c.textSecondary} />
        <Text style={text} numberOfLines={1}>{waitingText}{compact ? '' : ' · iPhone voice for now'}</Text>
      </View>
    );
  }

  const label = `${plural(missing.length, 'voice', 'voices')} to download${waiting > 0 ? ` · ${waitingText}` : ''}`;
  const download = async () => {
    setBusy(true);
    const ok = await downloadVoices(missing);
    setBusy(false);
    if (!ok) Alert.alert('Couldn’t download', 'Connect to the internet and try again. Until then these words use the iPhone voice.');
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
        <SymbolView name="arrow.down.circle" size={size} tintColor={c.textSecondary} />
        <Text style={text} numberOfLines={1}>{label}</Text>
      </View>
      {!compact && (
        <Pressable onPress={download} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel="Download voices now"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 32, borderRadius: 999, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
          {busy && <ActivityIndicator size="small" color={c.ink} />}
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{busy ? 'Downloading…' : 'Download now'}</Text>
        </Pressable>
      )}
    </View>
  );
}
