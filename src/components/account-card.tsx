import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Theme } from '../constants/colors';
import { confirmCode, getAccount, sendCode, type Account } from '../lib/account';
import { backupState, pushQueue } from '../lib/sync';

// Settings → ACCOUNT: add your email so your backups belong to you (sign-in Part 2).
// anonymous → type email → Send code → type the 6-digit code → Confirm → "Backed up to … ✓"
export function AccountCard({ c }: { c: Theme }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [backup, setBackup] = useState(() => backupState());
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null); // waiting for the code
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void getAccount().then(setAccount);
    const t = setInterval(() => setBackup(backupState()), 30_000);
    return () => clearInterval(t);
  }, []);

  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 10 } as const;
  const small = { fontSize: 13, color: c.textSecondary } as const;
  const input = { borderWidth: 1.5, borderColor: c.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, color: c.ink } as const;
  const button = (text: string, onPress: () => void, disabled = false) => (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, backgroundColor: c.ink, borderRadius: 12,
        paddingVertical: 12, opacity: disabled ? 0.4 : pressed || busy ? 0.7 : 1,
      })}>
      {busy && <ActivityIndicator size="small" color={c.onInk} />}
      <Text style={{ color: c.onInk, fontSize: 16, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
  const link = (text: string, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={busy} hitSlop={8} accessibilityRole="button">
      <Text style={{ fontSize: 14, fontWeight: '600', color: c.ink }}>{text}</Text>
    </Pressable>
  );

  async function send(address: string) {
    setBusy(true);
    setProblem(null);
    const r = await sendCode(address);
    setBusy(false);
    if (r.ok) {
      setSentTo(address.trim().toLowerCase());
      setCode('');
    } else setProblem(r.message);
  }
  async function confirm() {
    if (!sentTo) return;
    setBusy(true);
    setProblem(null);
    const r = await confirmCode(sentTo, code);
    if (r.ok) {
      setAccount(await getAccount());
      setSentTo(null);
      await pushQueue();
      setBackup(backupState());
    } else setProblem(r.message);
    setBusy(false);
  }
  async function backUpNow() {
    setBusy(true);
    await pushQueue();
    setBackup(backupState());
    setBusy(false);
  }

  if (!account || account.kind === 'none') return null;
  const backupLine = backup.at
    ? `Last backup ${ago(backup.at)}${backup.waiting ? ` · ${backup.waiting} change${backup.waiting === 1 ? '' : 's'} waiting` : ''}`
    : 'Not backed up yet';

  return (
    <>
      <Text style={label}>ACCOUNT</Text>
      <View style={card}>
        {account.kind === 'email' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SymbolView name="checkmark.circle.fill" size={18} tintColor={c.success} />
              <Text style={{ flex: 1, fontSize: 16, color: c.ink }} numberOfLines={1}>Backed up to {account.email}</Text>
            </View>
            <Text style={small}>Your words, study progress and settings are saved to your account.</Text>
          </>
        ) : sentTo ? (
          <>
            <Text style={{ fontSize: 16, color: c.ink }}>Enter the 6-digit code sent to {sentTo}</Text>
            <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={c.textSecondary}
              keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6}
              style={[input, { fontSize: 22, letterSpacing: 6, textAlign: 'center', fontVariant: ['tabular-nums'] }]} />
            {button('Confirm', () => void confirm(), code.replace(/\s/g, '').length !== 6)}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {link('Send a new code', () => void send(sentTo))}
              {link('Change email', () => { setSentTo(null); setProblem(null); })}
            </View>
          </>
        ) : (
          <>
            <Text style={{ fontSize: 16, color: c.ink }}>Keep your backups</Text>
            <Text style={small}>
              Your words and progress are backed up, but only to this phone’s login. If Expo Go is deleted or you change phones, they can’t be found again. Add your email to keep them. No password: you get a code by email.
            </Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.textSecondary}
              keyboardType="email-address" textContentType="emailAddress" autoComplete="email" autoCapitalize="none" autoCorrect={false}
              returnKeyType="send" onSubmitEditing={() => void send(email)} style={input} />
            {button('Send code', () => void send(email), !email.trim())}
          </>
        )}
        {problem && <Text style={{ fontSize: 13, color: c.error }}>{problem}</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Text style={[small, { flex: 1 }]}>{backupLine}</Text>
          {!sentTo && link('Back up now', () => void backUpNow())}
        </View>
      </View>
    </>
  );
}

function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString();
}
