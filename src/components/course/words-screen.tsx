import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { typography, useTheme, type Theme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { AuroraBackground } from '../glass/aurora-background';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { TRACKS } from '../track-picker';
import { DropMenu } from '../drop-menu';
import { UndoToast } from '../undo-toast';
import { OfflineLine, useOfflineSnapshot, wordsOffline } from '../offline-status';
import { getGroups, inNoUnit, inSet, originalWord } from '../../lib/groups';
import { variantsFor } from '../../lib/server-audio';
import { finishedHomework, openSession, startSession } from '../../lib/homework';
import { masteredWords } from '../../lib/mastery';
import { nav } from '../../lib/nav';
import { courseState } from '../../lib/course-state';
import { askPause, startAgain } from '../../lib/pause-course';
import { dismissUndo } from '../../lib/undo';
import { isUserGroup, listGroupSets, listUnits, listWordLinks } from '../../lib/user-words';
import { moveTo, otherPlaces, setMenu, trackMenu, wordMenu, type CourseCtx } from '../../lib/course-menus';
import { locale, t } from '../../lib/i18n';
import { isKept } from '../../data/words';
import { memoryStages, type MemoryStage } from '../../lib/growth';
import { MemoryStrip, stageLabel, stageMeaning } from './memory-strip';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The words of one homework set, of "No unit", or of the whole group (docs/plans/course-path.md).
// The editing that used to crowd the course page lives here: tap a word to edit it, hold to move it,
// Select → Track… / Move n to…. Opened from a set card on the course path (/set/<id>?group=),
// "Not in a unit" (/set/none?group=) and the All words tile (/set/all?group=). Built-in groups (no
// units) show this as their whole page.

export type WordsScope = string; // a set id, 'none' or 'all'

const rowStyle = (c: Theme) => ({
  borderRadius: 20, borderCurve: 'continuous' as const, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill,
});

// Memory stage of every Keep word in the group
const keptStages = (groupId: string) =>
  memoryStages(getGroups().find((g) => g.id === groupId)?.words.filter(isKept).map((w) => w.id) ?? []);

export function WordsScreen({ groupId, scope }: { groupId: string; scope: WordsScope }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [groups, setGroups] = useState(() => getGroups());
  const [units, setUnits] = useState(() => listUnits(groupId));
  const [sets, setSets] = useState(() => listGroupSets(groupId));
  const [finished, setFinished] = useState(() => finishedHomework());
  const [paused, setPaused] = useState(() => courseState(groupId) === 'stop'); // Pause course (course-state.ts)
  const [mastered, setMastered] = useState(() => masteredWords());
  const [linked, setLinked] = useState(() => new Set(listWordLinks().map((l) => l.wordId))); // words in more than one unit
  // New · Learning · Remembered for the Keep words, and the bucket picked as a filter (null = all words)
  const [memory, setMemory] = useState(() => keptStages(groupId));
  const [filter, setFilter] = useState<MemoryStage | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pastTitle, setPastTitle] = useState(false);
  const offline = useOfflineSnapshot();
  const refresh = useCallback(() => {
    setGroups(getGroups()); setUnits(listUnits(groupId)); setSets(listGroupSets(groupId)); setFinished(finishedHomework()); setMastered(masteredWords());
    setLinked(new Set(listWordLinks().map((l) => l.wordId)));
    setMemory(keptStages(groupId));
    setPaused(courseState(groupId) === 'stop');
  }, [groupId]);
  useFocusEffect(refresh);

  const group = groups.find((g) => g.id === groupId);
  const set = sets.find((x) => x.id === scope) ?? null;
  if (!group || (scope !== 'all' && scope !== 'none' && !set)) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This list no longer exists.', '이 목록은 더 이상 없어요.')}</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>{t('Back', '뒤로')}</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }

  const userGroup = isUserGroup(group.id);
  const ctx: CourseCtx = { group, units, sets, refresh, here: set ? set.id : scope === 'none' ? 'none' : undefined };
  const unit = set ? units.find((u) => u.id === set.unitId) ?? null : null;
  const words: Word[] = set ? group.words.filter((w) => inSet(w, set.id))
    : scope === 'none' ? group.words.filter((w) => inNoUnit(w, new Set(units.map((u) => u.id))))
    : group.words;
  const homeworkWords = words.filter((w) => w.track !== 'known');
  // The memory strip counts Keep words only (quiz-only and already-known words aren't scheduled)
  const kept = words.filter((w) => memory.has(w.id));
  const counts: Record<MemoryStage, number> = { new: 0, learning: 0, remembered: 0 };
  for (const w of kept) counts[memory.get(w.id)!]++;
  const shown = filter ? kept.filter((w) => memory.get(w.id) === filter) : words;
  const notCounted = words.length - kept.length;
  const doneCount = homeworkWords.filter((w) => finished.has(w.id)).length;
  const hwDone = homeworkWords.length > 0 && doneCount === homeworkWords.length;
  const key = set ? set.id : 'none';
  const open = scope !== 'all' ? openSession(group.id, key) : null;
  const resume = !!open && open.state.queue.length > 0;

  const title = set ? set.name : scope === 'none' ? t('Not in a unit', '단원 없음') : scope === 'all' && units.length ? t('All words', '전체 단어') : group.name;
  const back = set && unit ? unit.name : scope === 'all' && !units.length ? t('Back', '뒤로') : group.name;
  const count = t(`${words.length} word${words.length === 1 ? '' : 's'}`, `단어 ${words.length}개`);
  const subtitle = set
    ? `${new Date(set.day).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })} · ${count}`
      + (homeworkWords.length ? t(` · ${doneCount} of ${homeworkWords.length} through homework`, ` · 숙제 ${homeworkWords.length}개 중 ${doneCount}개 완료`) : '')
    : `${count}${scope === 'all' && units.length ? ` · ${group.name}` : ''}`;

  // Homework for this set ('none' = words with no unit): resume, or start fresh
  function homework() {
    const go = (session: string) => nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session } });
    const fresh = () => go(startSession(group!.id, key, homeworkWords.map((w) => w.id)));
    if (!resume) return fresh();
    go(open!.id);
  }
  function homeworkAgain() {
    Alert.alert(t(`${title} homework again?`, `${title} 숙제를 다시 할까요?`), t('Goes through every word once more, the way homework does.', '숙제처럼 모든 단어를 한 번 더 해요.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Start', '시작'), onPress: () => nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session: startSession(group!.id, key, homeworkWords.map((w) => w.id)) } }) },
    ]);
  }

  // The one main button
  const main = paused
    ? <GlowButton label={t('Study again', '다시 공부하기')} icon="play.fill" size="lg" onPress={() => startAgain(group.id, group.name, refresh)} />
    : scope === 'all'
    ? <GlowButton label={units.length ? t('Study all words', '전체 단어 공부') : t('Study this folder', '이 폴더 공부')} icon="play.fill" size="lg" disabled={words.length === 0}
        onPress={() => nav.push({ pathname: '/review', params: { group: group.id } })} />
    : homeworkWords.length === 0 ? null
    : resume
      ? <GlowButton label={t(`Resume homework · ${open!.state.done.length} of ${open!.state.words.length}`, `숙제 이어서 · ${open!.state.words.length}개 중 ${open!.state.done.length}개`)} icon="arrow.clockwise" size="lg" onPress={homework} />
      : hwDone
        ? <GlowButton label={t('Homework done ✓ · do it again', '숙제 완료 ✓ · 다시 하기')} icon="checkmark" size="lg" onPress={homeworkAgain} />
        : <GlowButton label={doneCount ? t(`Homework · ${homeworkWords.length - doneCount} to go`, `숙제 · ${homeworkWords.length - doneCount}개 남음`) : t('Start homework', '숙제 시작')} icon="checklist" size="lg" onPress={homework} />;

  const voiceLabel = (w: Word) => {
    const o = originalWord(w.id);
    const voices = variantsFor(w.id).length;
    if (voices === 0) return t('Phone voice', '휴대폰 음성');
    if (o && (o.word !== w.word || o.sentenceKo !== w.sentenceKo)) return t('Edited · some parts use phone voice', '수정됨 · 일부는 휴대폰 음성');
    return t(`${voices} voices`, `음성 ${voices}개`);
  };
  // In All words: where the word lives ("Unit 2 · Set 3")
  const placeOf = (w: Word) => {
    if (scope !== 'all' || !units.length) return null;
    const u = units.find((x) => x.id === w.unitId);
    if (!u) return t('Not in a unit', '단원 없음');
    const s = sets.find((x) => x.id === w.setId);
    return s ? `${u.name} · ${s.name}` : u.name;
  };

  const toggle = (id: string) => setSelected((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const allTicked = shown.length > 0 && shown.every((w) => selected.has(w.id));
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };

  const wordRow = (w: Word) => {
    const on = selected.has(w.id);
    const place = placeOf(w);
    const also = otherPlaces(ctx, w, linked); // one word in two units
    return (
      <Pressable
        onPress={() => (selecting ? toggle(w.id) : nav.push({ pathname: '/edit-word', params: { id: w.id } }))}
        onLongPress={userGroup && !selecting ? () => wordMenu(ctx, w, linked) : undefined}
        accessibilityHint={selecting ? undefined : userGroup ? t('Tap to edit, hold to move', '누르면 수정, 길게 누르면 옮기기') : t('Tap to edit', '누르면 수정')}
        style={({ pressed }) => ({ ...rowStyle(c), flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, opacity: pressed ? 0.7 : 1,
          ...(on ? { borderColor: c.goodEdge, backgroundColor: c.goodBg } : null) })}>
        {selecting && <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{w.word}</Text>
            {w.track && w.track !== 'keep' && (
              <View style={{ borderRadius: 6, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, paddingHorizontal: 6, paddingVertical: 1 }}>
                <Text style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.textSecondary }}>{TRACKS.find((t) => t.value === w.track)?.short}</Text>
              </View>
            )}
            {finished.has(w.id) && set && <SymbolView name="checkmark" size={11} weight="bold" tintColor={c.good} accessibilityLabel={t('Through homework', '숙제 완료')} />}
            {mastered.has(w.id) && <Text style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.goodText }}>{t('MASTERED ✓', '마스터 ✓')}</Text>}
          </View>
          <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
          {also.length > 0 && (
            <Text style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.textSecondary }} numberOfLines={2}>
              {t(`Also in ${also.join(', ')}`, `${also.join(', ')}에도 있어요`)}
            </Text>
          )}
          <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{place ? `${place} · ` : ''}{voiceLabel(w)}</Text>
        </View>
        {!selecting && <SymbolView name="pencil" size={15} tintColor={c.muted} />}
      </Pressable>
    );
  };

  return (
    <AuroraBackground>
      {/* Top bar: glass back (with where you came from), a small title once scrolled, ⋯ for a set */}
      <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t(`Back to ${back}`, `${back}(으)로 돌아가기`)} hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 12, paddingRight: 14, maxWidth: 200 }}>
          <SymbolView name="chevron.left" size={15} weight="semibold" tintColor={c.ink} />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, flexShrink: 1, color: c.ink }}>{back}</Text>
        </Glass>
        <Text numberOfLines={1} pointerEvents="none" style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, textAlign: 'center', color: c.ink, opacity: pastTitle ? 1 : 0 }}>
          {title}
        </Text>
        {set && userGroup ? (
          <Glass radius={20} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <DropMenu sections={setMenu(ctx, set, () => nav.back())} accessibilityLabel={t(`${set.name} options`, `${set.name} 옵션`)} />
          </Glass>
        ) : (
          <Glass radius={20} onPress={() => nav.push({ pathname: '/add-words', params: { group: group.id, ...(unit ? { unit: unit.id } : {}) } })}
            accessibilityRole="button" accessibilityLabel={t('Add words', '단어 추가')} hitSlop={8}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name="plus" size={16} weight="semibold" tintColor={c.ink} />
          </Glass>
        )}
        {/* A built-in list: this is its whole page, so Pause is here */}
        {!userGroup && !paused && (
          <Glass radius={20} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <DropMenu sections={[[{ label: t('Pause folder', '폴더 쉬기'), icon: 'pause.circle', run: () => askPause(group.id, group.name, refresh) }]]} accessibilityLabel={t(`${group.name} options`, `${group.name} 옵션`)} />
          </Glass>
        )}
      </View>

      <FlatList
        data={shown}
        keyExtractor={(w) => w.id}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: (selecting ? 110 : 48) + insets.bottom }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        scrollEventThrottle={16}
        onScroll={(e) => setPastTitle(e.nativeEvent.contentOffset.y > 44)}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 14 }}>
            <View style={{ gap: 3 }}>
              <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{title}</Text>
              <Text style={{ ...textStyle.small, color: c.textSecondary }}>{subtitle}</Text>
              {paused && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Paused · progress saved', '쉬는 중 · 진도 저장됨')}</Text>}
              {!selecting && <OfflineLine status={wordsOffline(words.map((w) => w.id), offline)} c={c} />}
            </View>
            {!selecting && main}
            {!selecting && kept.length > 0 && (
              <View style={{ gap: 6 }}>
                <MemoryStrip counts={counts} total={kept.length} picked={filter} onPick={setFilter} />
                {filter && (
                  <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                    {stageMeaning(filter)}
                    {notCounted > 0 ? t(` Quiz-only and already-known words aren’t counted (${notCounted}).`, ` 퀴즈만·이미 아는 단어는 세지 않아요 (${notCounted}개).`) : ''}{' '}
                    <Text onPress={() => setFilter(null)} accessibilityRole="button" style={{ fontWeight: '600', color: c.ink }}>{t('Show all', '모두 보기')}</Text>
                  </Text>
                )}
              </View>
            )}
            {userGroup && words.length > 0 && (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Pressable onPress={() => {
                  if (selecting) setSelected(allTicked ? new Set() : new Set(shown.map((w) => w.id)));
                  else { setSelecting(true); dismissUndo(); }
                }} hitSlop={8} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name="checkmark.circle" size={13} tintColor={c.ink} />
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
                    {!selecting ? t('Select', '선택') : allTicked ? t('Deselect all', '모두 해제') : t(`Select all ${shown.length}`, `${shown.length}개 모두 선택`)}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => wordRow(item)}
        ListEmptyComponent={<Text style={{ ...textStyle.small, color: c.textSecondary }}>{filter ? t(`No ${stageLabel(filter).toLowerCase()} words in this list.`, `이 목록에 ${stageLabel(filter)}에 해당하는 단어가 없어요.`) : t('No words here yet. Tap + to add some.', '아직 단어가 없어요. +를 눌러 추가하세요.')}</Text>}
      />

      <UndoToast onUndo={refresh} hidden={selecting} />

      {/* Select mode: change the track of, or move, the ticked words */}
      {selecting && (
        <Glass radius={30} style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 8, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={stopSelecting} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Cancel', '취소')}</Text>
          </Pressable>
          <Pressable disabled={selected.size === 0} accessibilityRole="button"
            onPress={() => trackMenu(ctx, [...selected], t(`${selected.size} word${selected.size === 1 ? '' : 's'}: which track?`, `단어 ${selected.size}개: 어떻게 할까요?`), stopSelecting)}
            style={({ pressed }) => ({ paddingHorizontal: 16, height: 48, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: selected.size === 0 ? 0.4 : pressed ? 0.6 : 1 })}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Track…', '분류…')}</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <GlowButton label={selected.size === 0 ? t('Tick words', '단어를 고르세요') : t(`Move ${selected.size} to…`, `${selected.size}개 옮기기…`)} disabled={selected.size === 0}
              onPress={() => moveTo(ctx, [...selected], t(`Move ${selected.size} word${selected.size === 1 ? '' : 's'} to…`, `단어 ${selected.size}개 옮기기…`), stopSelecting)} />
          </View>
        </Glass>
      )}
    </AuroraBackground>
  );
}
