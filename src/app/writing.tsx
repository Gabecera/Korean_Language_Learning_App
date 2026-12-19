import { useCallback, useState } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton } from '../components/glass/form';
import { UndoToast } from '../components/undo-toast';
import { getGroups } from '../lib/groups';
import { pileName } from '../lib/homework';
import { usesWord } from '../lib/korean-match';
import { nav } from '../lib/nav';
import { pushQueue } from '../lib/sync';
import { offerUndo } from '../lib/undo';
import { listUnits } from '../lib/user-words';
import { feedbackFor, realLevel } from '../lib/writing-ai';
import { locale, t as tr } from '../lib/i18n';
import { courseWriteHref, deleteEntry, listEntries, writeAgain, writeHref, type WritingEntry } from '../lib/writing';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Your writing pieces for a course (/writing?group=) or one unit (&unit=): drafts first, then
// finished ones, newest first. Tap = continue a draft / read a finished piece; ⋯ = Write again, Delete (with Undo).

function day(t: number) {
  const d = new Date(t);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return tr('Today', '오늘');
  if (d.toDateString() === yesterday.toDateString()) return tr('Yesterday', '어제');
  return d.toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export default function WritingListScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { group: groupId, unit } = useLocalSearchParams<{ group: string; unit?: string }>();
  const [groupName] = useState(() => getGroups().find((g) => g.id === groupId)?.name ?? tr('Course', '과정'));
  const [unitName] = useState(() => (unit ? (unit === 'none' ? tr('No unit', '단원 없음') : listUnits(groupId).find((u) => u.id === unit)?.name ?? null) : null));
  const [entries, setEntries] = useState<WritingEntry[]>(() => listEntries(groupId, unit));
  const [newHref, setNewHref] = useState(() => (unit ? writeHref(groupId, unit) : courseWriteHref(groupId)));

  const refresh = useCallback(() => {
    setEntries(listEntries(groupId, unit));
    setNewHref(unit ? writeHref(groupId, unit) : courseWriteHref(groupId));
  }, [groupId, unit]);
  useFocusEffect(refresh);

  function menu(e: WritingEntry) {
    const finished = e.status !== 'draft';
    const options = finished ? [tr('Write again with these words', '이 단어로 다시 쓰기'), tr('Delete', '삭제'), tr('Cancel', '취소')] : [tr('Delete draft', '임시 저장 삭제'), tr('Cancel', '취소')];
    ActionSheetIOS.showActionSheetWithOptions(
      { options, destructiveButtonIndex: finished ? 1 : 0, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (finished && i === 0) {
          const next = writeAgain(e.id);
          if (next) nav.push({ pathname: '/write', params: { entry: next.id } });
        } else if ((finished && i === 1) || (!finished && i === 0)) {
          const restore = deleteEntry(e.id);
          void pushQueue();
          offerUndo(finished ? tr('Deleted piece', '글 삭제됨') : tr('Deleted draft', '임시 저장 삭제됨'), () => { restore(); void pushQueue(); refresh(); });
          refresh();
        }
      },
    );
  }

  const drafts = entries.filter((e) => e.status === 'draft');
  const done = entries.filter((e) => e.status !== 'draft');

  const row = (e: WritingEntry) => {
    const used = e.words.filter((w) => usesWord(e.text, w.word)).length;
    const notes = e.checks?.notes.filter((n) => n.level === 'error').length ?? 0;
    const firstLine = e.text.trim().split('\n')[0] || tr('(empty)', '(비어 있음)');
    const feedback = e.status === 'checked' ? feedbackFor(e.id) : null;
    const level = feedback && realLevel(feedback)?.topik;
    const details = [
      e.status === 'waiting' ? tr('Waiting for AI check', 'AI 확인 대기 중') : e.status === 'checked' ? tr(`Checked${level ? ` · ${level}` : ''}`, `확인됨${level ? ` · ${level}` : ''}`) : null,
      tr(`${used}/${e.words.length} words`, `단어 ${used}/${e.words.length}개`),
      notes ? tr(`${notes} style note${notes === 1 ? '' : 's'}`, `문체 메모 ${notes}개`) : null,
      tr(`${Math.max(1, Math.round(e.secondsSpent / 60))} min`, `${Math.max(1, Math.round(e.secondsSpent / 60))}분`),
      e.style === 'haeyo' ? '해요체' : '한다체',
    ].filter(Boolean).join(' · ');
    return (
      <Pressable key={e.id} onPress={() => nav.push({ pathname: '/write', params: { entry: e.id } })}
        style={({ pressed }) => ({ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>
            {day(e.updatedAt)} · {pileName(e.groupId, e.scope) ?? tr('Deleted set', '삭제된 세트')}
          </Text>
          <Text style={{ ...textStyle.small, color: c.ink, lineHeight: 22 }} numberOfLines={2}>{firstLine}</Text>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{details}</Text>
        </View>
        <Pressable onPress={() => menu(e)} hitSlop={10} accessibilityLabel={tr('Options: write again, delete', '옵션: 다시 쓰기, 삭제')} style={{ paddingTop: 2 }}>
          <SymbolView name="ellipsis" size={18} tintColor={c.textSecondary} />
        </Pressable>
      </Pressable>
    );
  };

  const label = (t: string) => <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary, marginTop: 8 }}>{t}</Text>;

  return (
    <AuroraBackground variant="session">
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{tr('Writing', '글쓰기')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }} numberOfLines={1}>{[unitName, groupName].filter(Boolean).join(' · ')}</Text>
        </View>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10, paddingBottom: insets.bottom + 80 }}>
        {newHref ? (
          <GlowButton label={tr('Write with your latest words', '최근 단어로 글쓰기')} icon="pencil" onPress={() => nav.push(newHref as Href)} />
        ) : (
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Add some words to this course to start writing.', '이 과정에 단어를 추가하면 글쓰기를 시작할 수 있어요.')}</Text>
        )}
        {drafts.length > 0 && label(tr('DRAFTS', '임시 저장'))}
        {drafts.map(row)}
        {done.length > 0 && label(tr('FINISHED', '완료'))}
        {done.map(row)}
        {!entries.length && (
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 12 }}>
            {tr('Nothing written yet. Each piece uses a few of your words; chips turn green when you’ve used them.', '아직 쓴 글이 없어요. 글마다 내 단어 몇 개를 써요. 단어를 쓰면 칩이 초록색으로 바뀌어요.')}
          </Text>
        )}
      </ScrollView>
      <UndoToast onUndo={refresh} />
    </AuroraBackground>
  );
}
