import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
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
import { locale, t } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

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
  const small = { ...textStyle.note, color: c.textSecondary } as const;
  const input = { ...glassInput(c), ...textStyle.small, paddingVertical: 11 };
  // One glowing button per step ("…" while it works)
  const button = (text: string, onPress: () => void, disabled = false) => (
    <GlowButton label={busy ? t('One moment…', '잠시만요…') : text} onPress={onPress} disabled={disabled || busy} />
  );
  const link = (text: string, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={busy} hitSlop={8} accessibilityRole="button">
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{text}</Text>
    </Pressable>
  );
  // Restore from backup / Undo restore: quiet glass capsules
  const pill = (text: string, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button"
      style={(st) => [capsule(c)(st), { minHeight: 40, paddingHorizontal: 14 }]}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{text}</Text>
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
    Alert.alert(t('Undo restore?', '복원을 되돌릴까요?'), t('This puts the words and progress that were on this phone before the restore back, and backs them up to your account.', '복원 전에 이 휴대폰에 있던 단어와 진도를 되돌리고 계정에 백업합니다.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Undo restore', '복원 되돌리기'), style: 'destructive', onPress: () => {
        const r = undoRestore();
        if (!r.ok) setProblem(r.message);
        setUndoable(canUndoRestore());
        setRestore(null);
        setBackup(backupState());
        Alert.alert(t('Back as it was', '되돌렸어요'), t('This phone’s words and progress are back to how they were before the restore.', '이 휴대폰의 단어와 진도가 복원 전 상태로 돌아갔어요.'));
      } },
    ]);
  }

  if (!account || account.kind === 'none') return null;

  if (restore) {
    const n = (k: number, one: string, ko: string, many = `${one}s`) => t(`${k} ${k === 1 ? one : many}`, `${ko} ${k}개`);
    return (
      <>
        <Text style={label}>{t('ACCOUNT · RESTORE', '계정 · 복원')}</Text>
        <View style={card}>
          {restore.step === 'email' && (
            <>
              <Text style={{ ...textStyle.small, color: c.ink }}>{t('Restore from backup', '백업에서 복원')}</Text>
              <Text style={small}>{t('Type the email of your account. You’ll see what’s in the backup before anything on this phone changes.', '계정 이메일을 입력하세요. 이 휴대폰의 데이터가 바뀌기 전에 백업 내용을 먼저 보여 드려요.')}</Text>
              <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.muted}
                keyboardType="email-address" textContentType="emailAddress" autoComplete="email" autoCapitalize="none" autoCorrect={false}
                returnKeyType="send" onSubmitEditing={() => void sendRestore(email)} style={input} />
              {button(t('Send code', '코드 보내기'), () => void sendRestore(email), !email.trim())}
            </>
          )}
          {restore.step === 'code' && (
            <>
              <Text style={{ ...textStyle.small, color: c.ink }}>{t(`Enter the 6-digit code sent to ${restore.email}`, `${restore.email}(으)로 보낸 6자리 코드를 입력하세요`)}</Text>
              <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={c.muted}
                keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6}
                style={[input, { ...textStyle.heading, fontFamily: font.regular, letterSpacing: 6, textAlign: 'center', fontVariant: ['tabular-nums'] }]} />
              {button(t('Continue', '계속'), () => void confirmRestore(restore.email), code.replace(/\s/g, '').length !== 6)}
              {link(t('Send a new code', '새 코드 보내기'), () => void sendRestore(restore.email))}
            </>
          )}
          {restore.step === 'summary' && (() => {
            const b = restore.backup;
            const s = b.summary;
            return (
              <>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('In your backup', '백업 내용')}</Text>
                <Text style={{ ...textStyle.small, color: c.ink, lineHeight: 22 }}>
                  {t(`${n(s.words, 'word', '단어')} in ${n(s.groups, 'folder', '폴더')}`, `폴더 ${s.groups}개, 단어 ${s.words}개`)}{'\n'}
                  {t(`${n(s.studied, 'word', '단어')} studied`, `공부한 단어 ${s.studied}개`)} · {n(s.answers, 'answer', '답')}{'\n'}
                  {n(s.exams, 'exam', '시험')} · {n(s.writing, 'writing piece', '글')}
                </Text>
                <Text style={small}>
                  {!b.sameAccount && b.phoneWords > 0
                    ? t(`This phone has ${n(b.phoneWords, 'word', '단어')} from a different account. Restoring replaces them with the backup. `, `이 휴대폰에는 다른 계정의 단어 ${b.phoneWords}개가 있어요. 복원하면 백업으로 바뀝니다. `)
                    : t('Restoring replaces what’s on this phone with the backup. ', '복원하면 이 휴대폰의 데이터가 백업으로 바뀝니다. ')}
                  {t('A copy of this phone’s data is kept first, so you can undo.', '먼저 이 휴대폰의 데이터를 복사해 두니 되돌릴 수 있어요.')}
                </Text>
                {button(t('Restore', '복원'), () => void doRestore())}
              </>
            );
          })()}
          {restore.step === 'done' && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <SymbolView name="checkmark.circle.fill" size={18} tintColor={c.good} />
                <Text style={{ ...textStyle.small, color: c.ink }}>{t('Restored', '복원했어요')}</Text>
              </View>
              <Text style={small}>{t('Your words and progress are back. Voices and hanja hints download again in the background.', '단어와 진도를 되찾았어요. 목소리와 한자 힌트는 뒤에서 다시 내려받습니다.')}</Text>
              {button(t('Go to Home', '홈으로'), () => { setRestore(null); nav.back(); })}
            </>
          )}
          {problem && <Text style={{ ...textStyle.note, color: c.amberText }}>{problem}</Text>}
          {restore.step !== 'done' && link(t('Cancel', '취소'), () => void stopRestore())}
        </View>
      </>
    );
  }

  const backupLine = backup.at
    ? t(`Last backup ${ago(backup.at)}`, `마지막 백업 ${ago(backup.at)}`)
      + (backup.waiting ? t(` · ${backup.waiting} change${backup.waiting === 1 ? '' : 's'} waiting`, ` · 변경 ${backup.waiting}개 대기 중`) : '')
    : t('Not backed up yet', '아직 백업 안 됨');

  return (
    <>
      <Text style={label}>{t('ACCOUNT', '계정')}</Text>
      <View style={card}>
        {account.kind === 'email' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SymbolView name="checkmark.circle.fill" size={18} tintColor={c.good} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.goodText }} numberOfLines={1}>{t(`Backed up to ${account.email}`, `${account.email}에 백업 중`)}</Text>
            </View>
            <Text style={small}>{t('Your words, study progress and settings are saved to your account.', '단어, 학습 진도, 설정이 계정에 저장돼요.')}</Text>
          </>
        ) : sentTo ? (
          <>
            <Text style={{ ...textStyle.small, color: c.ink }}>{t(`Enter the 6-digit code sent to ${sentTo}`, `${sentTo}(으)로 보낸 6자리 코드를 입력하세요`)}</Text>
            <TextInput value={code} onChangeText={setCode} placeholder="123456" placeholderTextColor={c.muted}
              keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6}
              style={[input, { ...textStyle.heading, fontFamily: font.regular, letterSpacing: 6, textAlign: 'center', fontVariant: ['tabular-nums'] }]} />
            {button(t('Confirm', '확인'), () => void confirm(), code.replace(/\s/g, '').length !== 6)}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {link(t('Send a new code', '새 코드 보내기'), () => void send(sentTo))}
              {link(t('Change email', '이메일 변경'), () => { setSentTo(null); setProblem(null); })}
            </View>
          </>
        ) : (
          <>
            <Text style={{ ...textStyle.small, color: c.ink }}>{t('Keep your backups', '백업 지키기')}</Text>
            <Text style={small}>
              {t('Your words and progress are backed up, but only to this phone’s login. If Expo Go is deleted or you change phones, they can’t be found again. Add your email to keep them. No password: you get a code by email.',
                '단어와 진도는 백업되지만 이 휴대폰의 로그인에만 연결돼 있어요. Expo Go를 지우거나 휴대폰을 바꾸면 다시 찾을 수 없어요. 이메일을 추가해 지켜 두세요. 비밀번호 없이 이메일로 코드를 받습니다.')}
            </Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.muted}
              keyboardType="email-address" textContentType="emailAddress" autoComplete="email" autoCapitalize="none" autoCorrect={false}
              returnKeyType="send" onSubmitEditing={() => void send(email)} style={input} />
            {button(t('Send code', '코드 보내기'), () => void send(email), !email.trim())}
          </>
        )}
        {problem && <Text style={{ ...textStyle.note, color: c.amberText }}>{problem}</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Text style={[small, { flex: 1 }]}>{backupLine}</Text>
          {!sentTo && link(t('Back up now', '지금 백업'), () => void backUpNow())}
        </View>
        {!sentTo && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, borderTopWidth: 1, borderTopColor: c.glassEdge, paddingTop: 12 }}>
            {pill(account.kind === 'email' ? t('Restore from backup', '백업에서 복원') : t('Already have an account? Restore it', '계정이 있나요? 복원하기'), startRestore)}
            {undoable && pill(t('Undo restore', '복원 되돌리기'), confirmUndo)}
          </View>
        )}
      </View>
    </>
  );
}

function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60_000);
  if (min < 1) return t('just now', '방금');
  if (min < 60) return t(`${min} min ago`, `${min}분 전`);
  const h = Math.round(min / 60);
  if (h < 24) return t(`${h} h ago`, `${h}시간 전`);
  return new Date(at).toLocaleDateString(locale());
}
