import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, glassCard } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { HaeyoField } from '../components/haeyo-field';
import { typography, useTheme } from '../constants/colors';
import { t } from '../lib/i18n';
import { haeyoByMeaning, searchWord } from '../lib/krdict';
import { nav } from '../lib/nav';
import { saveHaeyo, uncheckedHaeyo } from '../lib/user-words';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Settings → STUDYING → Check 해요체 forms: words that were in the app before it kept the 해요체 form.
// Looks each verb up, you fix what's wrong, one Save for all. Nouns that end in 다 (바다) are ticked off by themselves.
type Row = {
  id: string; word: string; meaning: string;
  status: 'waiting' | 'ready' | 'missing' | 'error'; // missing = not in the dictionary
  form: string; options: string[];
};

const BATCH = 50; // at a time; Save brings the next ones
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nextRows = (): Row[] => uncheckedHaeyo().slice(0, BATCH).map((w) => ({ ...w, status: 'waiting', form: '', options: [] }));

export default function HaeyoFormsScreen() {
  const c = useTheme();
  const [rows, setRows] = useState<Row[]>(nextRows);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0); // +1 = look up the waiting rows again
  const latest = useRef(rows);
  useEffect(() => { latest.current = rows; }, [rows]);

  // One at a time with a short pause: the dictionary drops requests that come too fast
  useEffect(() => {
    let stopped = false;
    const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    void (async () => {
      let failsInARow = 0;
      for (const r of latest.current.filter((x) => x.status === 'waiting')) {
        try {
          let senses = await searchWord(r.word);
          if (!senses.length) { // sometimes it answers with nothing when asked too quickly
            await wait(1200);
            senses = await searchWord(r.word);
          }
          const found = await haeyoByMeaning(senses, r.word, r.meaning);
          if (stopped) return;
          failsInARow = 0;
          if (senses.length && found.form === null) {
            saveHaeyo([{ id: r.id, haeyo: '' }]); // not a verb or adjective
            setRows((rs) => rs.filter((x) => x.id !== r.id));
          } else {
            update(r.id, { status: senses.length ? 'ready' : 'missing', form: found.form ?? '', options: found.options });
          }
        } catch (e) {
          if (stopped) return;
          update(r.id, { status: 'error' });
          if (++failsInARow >= 3) { // most likely offline
            setProblem((e as Error).message);
            setRows((rs) => rs.map((x) => (x.status === 'waiting' ? { ...x, status: 'error' } : x)));
            return;
          }
        }
        await wait(250);
        if (stopped) return;
      }
    })();
    return () => { stopped = true; };
  }, [round]);

  const busy = rows.some((r) => r.status === 'waiting');
  const ready = rows.filter((r) => r.status === 'ready' || r.status === 'missing');
  const failed = rows.some((r) => r.status === 'error');

  function save() {
    saveHaeyo(ready.map((r) => ({ id: r.id, haeyo: r.form })));
    const failedIds = new Set(rows.filter((r) => r.status === 'error').map((r) => r.id));
    const next = nextRows();
    if (!next.some((r) => !failedIds.has(r.id))) { nav.back(); return; } // done, or only ones that couldn't be looked up
    setRows(next);
    setRound((n) => n + 1);
  }
  function tryAgain() {
    setProblem(null);
    setRows((rs) => rs.map((r) => (r.status === 'error' ? { ...r, status: 'waiting' } : r)));
    setRound((n) => n + 1);
  }

  return (
    <AuroraBackground variant="session">
      <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink, flex: 1 }}>
            {t('Check 해요체 forms', '해요체 형태 확인')}
          </Text>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>
          {rows.length
            ? t('From 한국어기초사전. Tap a form to fix it, or leave it empty for none.', '한국어기초사전에서 가져왔어요. 눌러서 고치거나, 없으면 비워 두세요.')
            : t('Nothing left to check ✓', '모두 확인했어요 ✓')}
        </Text>
        {problem && <Text selectable style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
        {rows.map((r) => (
          <View key={r.id} style={[glassCard(c), { gap: 2, padding: 12 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{r.word}</Text>
              <Text numberOfLines={1} style={{ ...textStyle.note, color: c.textSecondary, flex: 1 }}>{r.meaning}</Text>
              {r.status === 'waiting' && <ActivityIndicator size="small" />}
            </View>
            {(r.status === 'ready' || r.status === 'missing') && (
              <HaeyoField value={r.form} options={r.options} onChange={(form) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, form } : x)))} />
            )}
            {r.status === 'missing' && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('Not in 한국어기초사전.', '한국어기초사전에 없어요.')}</Text>}
            {r.status === 'error' && <Text style={{ ...textStyle.note, color: c.amberText }}>{t('Couldn’t look it up. It stays here for later.', '찾지 못했어요. 나중에 다시 확인할 수 있어요.')}</Text>}
          </View>
        ))}
        {failed && !busy && (
          <Pressable onPress={tryAgain} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 10 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Try again', '다시 시도')}</Text>
          </Pressable>
        )}
        {rows.length > 0 && (
          <GlowButton onPress={save} disabled={busy || !ready.length}
            label={busy ? t(`Looking up… ${rows.length - rows.filter((r) => r.status === 'waiting').length} of ${rows.length}`, `찾는 중… ${rows.length}개 중 ${rows.length - rows.filter((r) => r.status === 'waiting').length}개`) : t('Save', '저장')} />
        )}
      </ScrollView>
    </AuroraBackground>
  );
}
