import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import { useTheme } from '../constants/colors';
import { chipStyle, chipText, glassCard } from './glass/form';
import { isDev } from '../lib/dev';
import { closeBotPhone, listBotPhones, openBotPhone, phoneDay, timeZoneNote, viewerInfo, type SavedPhone } from '../lib/viewer';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Developer tools → Open bot's phone (development builds only): a simulator bot's phone at the end of a
// saved day, from the Mac's phone server (node scripts/sim/phone-server.mjs). See lib/viewer.
export function BotPhoneCard() {
  const c = useTheme();
  const [phones, setPhones] = useState<SavedPhone[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!(isDev() && __DEV__)) return null;
  const card = { ...glassCard(c), gap: 6 };
  const open = viewerInfo();

  if (open) {
    return (
      <View style={card}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Viewing {open.name}’s phone</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
          {phoneDay(open.date)} · run {open.run}. Sync is off and nothing is saved. {timeZoneNote(open) ?? ''}
        </Text>
        <Pressable onPress={() => void closeBotPhone()} accessibilityRole="button" style={[chipStyle(c, true), { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 7, marginTop: 4 }]}>
          <Text style={chipText(c, true)}>Close and go back to my phone</Text>
        </Pressable>
      </View>
    );
  }

  async function load() {
    setProblem(null);
    setBusy('list');
    try {
      setPhones(await listBotPhones());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function pick(p: SavedPhone) {
    const tz = timeZoneNote(p);
    Alert.alert(`Open ${p.name}’s phone?`, `${phoneDay(p.date)}, the evening of that study day. The app restarts on a copy of ${p.name}’s phone with sync off. Your own data isn’t touched; Close brings it back.${tz ? `\n\n${tz}` : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Open',
        onPress: async () => {
          setBusy(`${p.run}/${p.id}`);
          try {
            await openBotPhone(p);
          } catch (e) {
            setProblem(`Couldn’t open it: ${e instanceof Error ? e.message : String(e)}`);
            setBusy(null);
          }
        },
      },
    ]);
  }

  return (
    <View style={card}>
      <Pressable onPress={() => void load()} accessibilityRole="button" accessibilityHint="Lists the bot phones saved by the simulator on the Mac">
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Open bot’s phone</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>
          A simulator bot’s phone on a saved day (sim.mjs --save-phone). Needs node scripts/sim/phone-server.mjs on the Mac. {phones ? 'Tap to refresh.' : 'Tap to list them.'}
        </Text>
      </Pressable>
      {busy === 'list' && <ActivityIndicator style={{ alignSelf: 'flex-start' }} />}
      {problem && <Text style={{ ...textStyle.note, color: c.amberText }}>{problem}</Text>}
      {phones?.length === 0 && <Text style={{ ...textStyle.note, color: c.textSecondary }}>No saved phones yet.</Text>}
      {phones?.map((p) => {
        const key = `${p.run}/${p.id}`;
        return (
          <Pressable key={key} onPress={() => pick(p)} disabled={!!busy} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.glassEdge }}>
            <View style={{ flex: 1 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{p.name} · {phoneDay(p.date)}</Text>
              <Text style={{ ...textStyle.caption, color: c.textSecondary }}>run {p.run} · {p.tz} · {(p.size / 1e6).toFixed(1)} MB</Text>
            </View>
            {busy === key ? <ActivityIndicator /> : <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText }}>Open</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}
