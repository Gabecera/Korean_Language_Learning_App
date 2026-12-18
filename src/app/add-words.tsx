import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { nav } from '../lib/nav';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { AddTargetLine, AddTargetSheet, useAddTarget } from '../components/add-target';
import { useLeaveGuard } from '../components/leave-guard';
import { FooterScroll } from '../components/footer-scroll';
import { WordBox, WordListButton, WordRows, useNewWordList } from '../components/paste-list';
import { unsavedWords, useWordList } from '../components/word-list/store';
import { deleteWord } from '../lib/user-words';
import { newWordBacklog } from '../lib/stats';
import { COURSE_DEFAULTS, getCourseSettings } from '../lib/course-settings';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Add words, kept calm (Dec 18): one line says where words go (its sheet has the folder, unit and set choices),
// one box takes a word or a whole list, each looked-up word is one compact line, and one button at the bottom.

type Added = { id: string; word: string; groupId: string; folder: string; how?: 'moved' | 'linked'; undo?: () => void };

export default function AddWordsScreen() {
  const c = useTheme();
  // word (+ meaning, unit): opened from a writing check's WORDS TO ADD, looked up straight away
  const params = useLocalSearchParams<{ group?: string; unit?: string; word?: string; meaning?: string }>();
  const target = useAddTarget(params);
  const course = target.groupId ? getCourseSettings(target.groupId) : COURSE_DEFAULTS;
  // Words added on this screen (newest first), so they can be undone
  const [added, setAdded] = useState<Added[]>([]);
  // Adding faster than learning? Checked again after each word you add or undo
  const [backlog, setBacklog] = useState(() => newWordBacklog());
  useFocusEffect(useCallback(() => { setBacklog(newWordBacklog()); }, [])); // e.g. back from Settings

  const folderName = (id: string) => target.data.folders.find((g) => g.id === id)?.name ?? target.newName?.trim() ?? '';
  const list = useNewWordList({
    resolveTarget: target.resolve,
    onAdded: (words, groupId) => {
      setAdded((a) => [...words.map((w) => ({ id: w.id, word: w.word, groupId, folder: folderName(groupId) })).reverse(), ...a]);
      setBacklog(newWordBacklog());
    },
    onPlaced: (p) => setAdded((a) => [{ ...p, folder: folderName(p.groupId) }, ...a]),
    onUnplaced: (id) => setAdded((a) => a.filter((x) => x.id !== id)),
    onChanged: () => setBacklog(newWordBacklog()),
    defaultTrack: course.defaultTrack,
    courseLevel: course.courseLevel,
  });

  // Opened with a word: look it up once
  const lookedUpParam = useRef(false);
  useEffect(() => {
    if (!params.word || lookedUpParam.current) return;
    lookedUpParam.current = true;
    list.setText(params.word);
    list.lookUp({ fallback: params.meaning });
  }, [params.word, params.meaning, list]);

  // Leaving with words that aren't added yet (✕ or swiping the screen down): ask first
  const unsaved = useWordList(list, unsavedWords);
  const { close } = useLeaveGuard(unsaved > 0, (leave) => {
    Alert.alert(t('Leave without adding?', '추가하지 않고 나갈까요?'),
      t(`${unsaved} ${unsaved === 1 ? 'word isn’t' : 'words aren’t'} added yet.`, `아직 추가하지 않은 단어가 ${unsaved}개 있어요.`), [
        { text: t('Keep editing', '계속 편집'), style: 'cancel' },
        { text: t('Leave', '나가기'), style: 'destructive', onPress: leave },
      ]);
  });

  // Takes back a word you just added (and its folder, if this screen made it and it's now empty)
  function undo(item: Added) {
    if (item.undo) item.undo(); // moved or added here too: back to how it was
    else deleteWord(item.id);
    setAdded((a) => a.filter((x) => x.id !== item.id));
    setBacklog(newWordBacklog());
    target.dropIfEmpty(item.groupId);
  }

  return (
    <AuroraBackground variant="session">
      <FooterScroll footer={<WordListButton list={list} />} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 32 }}>
        <View style={{ gap: 2 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, flex: 1, color: c.ink }}>{t('Add words', '단어 추가')}</Text>
            <CloseButton c={c} onPress={close} />
          </View>
          <AddTargetLine target={target} />
        </View>

        <WordBox list={list} />
        <WordRows list={list} peek={target.groupId ? { groupId: target.groupId, unitId: target.unitId } : null} newFolder={target.newName?.trim()}
          defaultTrack={course.defaultTrack} courseLevel={course.courseLevel}
          voiceNote={
            <Text style={{ ...textStyle.caption, color: c.muted }}>
              {t('New words use the iPhone voice until their recorded voices arrive (a few minutes).', '새 단어는 녹음된 목소리가 올 때까지 (몇 분) iPhone 목소리를 써요.')}
            </Text>
          } />

        {/* Adding faster than learning? */}
        {backlog.message && (
          <Pressable onPress={() => nav.push('/settings')} accessibilityRole="button"
            style={({ pressed }) => [glassCard(c), { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, opacity: pressed ? 0.7 : 1 }]}>
            <SymbolView name="tray.full" size={18} tintColor={c.amberText} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ ...textStyle.small, color: c.ink }}>{backlog.message}</Text>
              <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.textSecondary }}>{t('Change new words a day', '하루 새 단어 수 바꾸기')}</Text>
            </View>
            <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
          </Pressable>
        )}

        {added.length > 0 && (
          <View style={[glassCard(c), { gap: 6 }]}>
            <Text style={{ ...typography.label, color: c.muted }}>{t('ADDED', '추가됨')}</Text>
            {added.map((a) => (
              <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ ...textStyle.small, flex: 1, color: c.goodText }}>
                  ✓ {a.word} {a.how === 'moved' ? t('moved to', '→ 옮김:') : a.how === 'linked' ? t('also in', '→ 추가:') : '→'} {a.folder}
                </Text>
                <Pressable onPress={() => undo(a)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t(`Undo adding ${a.word}`, `${a.word} 추가 취소`)}
                  style={({ pressed }) => [chipStyle(c, false), { paddingHorizontal: 12, paddingVertical: 5, opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={chipText(c, false)}>{t('Undo', '실행 취소')}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </FooterScroll>
      <AddTargetSheet target={target} />
    </AuroraBackground>
  );
}
