import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { typography, type Theme } from '../constants/colors';
import { GlowButton } from './glass/glow-button';
import { capsule, glassCard, glassInput } from './glass/form';
import { confirmCode, getAccount, sendCode, type Account } from '../lib/account';
import { backupState, pushQueue } from '../lib/sync';
import {
  applyRestore, canUndoRestore, cancelRestore, confirmRestoreCode, sendRestoreCode, undoRestore, type Backup,
} from '../lib/restore';
import { nav } from '../lib/nav';

// Restore from backup (Part 3): email → code → summary → Restore → done
type RestoreStep = { step: 'email' } | { step: 'code'; email: string } | { step: 'summary'; backup: Backup } | { step: 'done' };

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
  const [restore, setRestore] = useState<RestoreStep | null>(null);
  const [undoable, setUndoable] = useState(() => canUndoRestore());

  useEffect(() => {
    void getAccount().then(setAccount);
    const t = setInterval(() => setBackup(backupState()), 30_000);
    return () => clearInterval(t);
  }, []);

  const label = { ...typography.label, color: c.muted } as const;
  const card = glassCard(c);
  const small = { fontSize: 13, color: c.textSecondary } as const;
  const input = { ...glassInput(c), fontSize: 16, paddingVertical: 11 };
  // One glowing button per step ("…" while it works)
  const button = (text: string, onPress: () => void, disabled = false) => (
    <GlowButton label={busy ? 'One moment…' : text} onPress={onPress} disabled={disabled || busy} />
  );
  const link = (text: string, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={busy} hitSlop={8} accessibilityRole="button">
      <Text style={{ fontSize: 14, fontWeight: '600', color: c.textSecondary }}>{text}</Text>
    </Pressable>
  );
  // Restore from backup / Undo restore: quiet glass capsules
  const pill = (text: string, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button"
      style={(st) => [capsule(c)(st), { minHeight: 40, paddingHorizontal: 14 }]}>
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

  // ---------- Restore ----------
  function startRestore() {
    setProblem(null);
    setCode('');
    setRestore({ step: 'email' });
  }
  async function sendRestore(address: string) {
    setBusy(true);
    setProblem(null);
    const r = await sendRestoreCode(address);
    setBusy(false);
    if (r.ok) {
      setCode('');
      setRestore({ step: 'code', email: address.trim().toLowerCase() });
    } else setProblem(r.message);
  }
  async function confirmRestore(address: string) {
    setBusy(true);
    setProblem(null);
    const r = await confirmRestoreCode(address, code);
    setBusy(false);
    if (r.ok) setRestore({ step: 'summary', backup: r.value });
    else setProblem(r.message);
  }
  async function doRestore() {
    setBusy(true);
    setProblem(null);
    const r = await applyRestore();
    setBusy(false);
    if (r.ok) {
      setRestore({ step: 'done' });
      setAccount(await getAccount());
      setBackup(backupState());
      setUndoable(canUndoRestore());
    } else {
      setRestore(null);
      setProblem(r.message);
    }
  }
  async function stopRestore() {
    if (restore?.step === 'summary') {
      setBusy(true);
      await cancelRestore();
      setBusy(false);
    }
    setRestore(null);
    setProblem(null);
  }
  function confirmUndo() {
    Alert.alert('Undo restore?', 'This puts the words and progress that were on this phone before the restore back, and backs them up to your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Undo restore', style: 'destructive', onPress: () => {
        const r = undoRestore();
        if (!r.ok) setProblem(r.message);
        setUndoable(canUndoRestore());
        setRestore(null);
        setBackup(backupState());
        Alert.alert('Back as it was', 'This phone’s words and progress are back to how they were before the restore.');
      } },
    ]);
  }

  if (!account || account.kind === 'none') return null;

  if (restore) {
    const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
    return (
      <>
        <Text style={label}>ACCOUNT · RESTORE</Text>
        <View style={card}>
          {restore.step === 'email' && (
            <>
              <Text style={{ fontSize: 16, color: c.ink }}>Restore from backup</Text>
              <Text style={small}>Type the email of your account. You’ll see what’s in the backup before anything on this phone changes.</Text>
              <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.muted}
                keyboardType="email-address" textContentType="emailAddress" autoComplete="email" autoCapitalize="none" autoCorrect={false}
                returnKeyType="send" onSubmitEditing={() => void sendRestore(email)} style={input} />
              {button('Send code', () => void sendRestore(email), !email.trim())}
            </>
          )}
          {restore.step === 'code' && (
            <>
              <Text style={{ fontSize: 16, color: c.ink }}>Enter the 6-digit code sent to {restore.email}</Text>
              <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={c.muted}
                keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6}
                style={[input, { fontSize: 22, letterSpacing: 6, textAlign: 'center', fontVariant: ['tabular-nums'] }]} />
              {button('Continue', () => void confirmRestore(restore.email), code.replace(/\s/g, '').length !== 6)}
              {link('Send a new code', () => void sendRestore(restore.email))}
            </>
          )}
          {restore.step === 'summary' && (() => {
            const b = restore.backup;
            const s = b.summary;
            return (
              <>
                <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>In your backup</Text>
                <Text style={{ fontSize: 15, color: c.ink, lineHeight: 22 }}>
                  {n(s.words, 'word')} in {n(s.groups, 'group')}{'\n'}
                  {n(s.studied, 'word')} studied · {n(s.answers, 'answer')}{'\n'}
                  {n(s.exams, 'exam')} · {n(s.writing, 'writing piece')}
                </Text>
                <Text style={small}>
                  {!b.sameAccount && b.phoneWords > 0
                    ? `This phone has ${n(b.phoneWords, 'word')} from a different account. Restoring replaces them with the backup. `
                    : 'Restoring replaces what’s on this phone with the backup. '}
                  A copy of this phone’s data is kept first, so you can undo.
                </Text>
                {button('Restore', () => void doRestore())}
              </>
            );
          })()}
          {restore.step === 'done' && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <SymbolView name="checkmark.circle.fill" size={18} tintColor={c.good} />
                <Text style={{ fontSize: 16, color: c.ink }}>Restored</Text>
              </View>
              <Text style={small}>Your words and progress are back. Voices and hanja hints download again in the background.</Text>
              {button('Go to Home', () => { setRestore(null); nav.back(); })}
            </>
          )}
          {problem && <Text style={{ fontSize: 13, color: c.amberText }}>{problem}</Text>}
          {restore.step !== 'done' && link('Cancel', () => void stopRestore())}
        </View>
      </>
    );
  }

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
              <SymbolView name="checkmark.circle.fill" size={18} tintColor={c.good} />
              <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: c.goodText }} numberOfLines={1}>Backed up to {account.email}</Text>
            </View>
            <Text style={small}>Your words, study progress and settings are saved to your account.</Text>
          </>
        ) : sentTo ? (
          <>
            <Text style={{ fontSize: 16, color: c.ink }}>Enter the 6-digit code sent to {sentTo}</Text>
            <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={c.muted}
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
            <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.muted}
              keyboardType="email-address" textContentType="emailAddress" autoComplete="email" autoCapitalize="none" autoCorrect={false}
              returnKeyType="send" onSubmitEditing={() => void send(email)} style={input} />
            {button('Send code', () => void send(email), !email.trim())}
          </>
        )}
        {problem && <Text style={{ fontSize: 13, color: c.amberText }}>{problem}</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Text style={[small, { flex: 1 }]}>{backupLine}</Text>
          {!sentTo && link('Back up now', () => void backUpNow())}
        </View>
        {!sentTo && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, borderTopWidth: 1, borderTopColor: c.glassEdge, paddingTop: 12 }}>
            {pill(account.kind === 'email' ? 'Restore from backup' : 'Already have an account? Restore it', startRestore)}
            {undoable && pill('Undo restore', confirmUndo)}
          </View>
        )}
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
