import { useState } from 'react';
import { Pressable, SectionList, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { capsule, CloseButton } from '../components/glass/form';
import { UndoToast } from '../components/undo-toast';
import type { Word } from '../data/words';
import { getExam } from '../lib/exams';
import { quizWordsAt } from '../lib/exam-projection';
import { nav } from '../lib/nav';
import { markedMisses, saveMisses } from '../lib/quiz-misses';
import { pushQueue } from '../lib/sync';
import { offerUndo } from '../lib/undo';
import { t } from '../lib/i18n';
import { listUnits } from '../lib/user-words';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Mark the words I missed (/quiz-misses?exam=): tap the words you got wrong on a paper quiz.
// Save = each becomes tricky and counts as a Repeat (lib/quiz-misses.ts), with Undo.
// Then Practice these now (nothing saved) or Done.

export default function QuizMissesScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam: examId } = useLocalSearchParams<{ exam: string }>();
  const [exam] = useState(() => getExam(examId));
  const [sections] = useState(() => {
    if (!exam) return [];
    const units = new Map(listUnits(exam.groupId).map((u) => [u.id, u] as const));
    const out: { key: string; title: string; data: Word[] }[] = [];
    for (const w of quizWordsAt(exam)) { // the words that were on it (not ones added to its units later)
      const key = w.unitId && units.has(w.unitId) ? w.unitId : 'none';
      let s = out.find((x) => x.key === key);
      if (!s) {
        const u = units.get(key);
        out.push((s = { key, title: u ? [u.book, u.name].filter(Boolean)
          .join(' · ') : t('No unit', '단원 없음'), data: [] }));
      }
      s.data.push(w);
    }
    return out;
  });
  const [saved, setSaved] = useState(() => markedMisses(examId));
  const [picked, setPicked] = useState(() => new Set(saved));
  const [done, setDone] = useState<number | null>(null); // after saving: how many are newly marked

  const changed = picked.size !== saved.size || [...picked].some((id) => !saved.has(id));
  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  function save() {
    const { added, undo } = saveMisses(examId, [...picked]);
    void pushQueue();
    setSaved(new Set(picked));
    setDone(added);
    offerUndo(added ? t(`Marked ${added} word${added === 1 ? '' : 's'} as missed`, `틀린 단어 ${added}개 표시됨`) : t('Saved', '저장됨'), () => {
      undo();
      void pushQueue();
      const back = markedMisses(examId);
      setSaved(back);
      setPicked(new Set(back));
      setDone(null);
    });
  }

  if (!exam) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, padding: 24, paddingTop: insets.top + 24 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This exam was deleted.', '삭제된 시험이에요.')}</Text>
        </View>
      </AuroraBackground>
    );
  }

  const ids = [...saved];
  return (
    <AuroraBackground>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 20, gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Missed words', '틀린 단어')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }} numberOfLines={1}>{exam.name}</Text>
        </View>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>

      {done !== null ? (
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ ...textStyle.heading, color: c.ink }}>{t('Saved ✓', '저장됨 ✓')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {ids.length
              ? t(`${ids.length} word${ids.length === 1 ? ' is' : 's are'} marked for ${exam.name}. They’re tricky now and come back first in Today’s review (wave 1), tonight or tomorrow.`,
                `${exam.name}에서 단어 ${ids.length}개를 표시했어요. 이제 어려운 단어가 되어 오늘 밤이나 내일 오늘의 복습(웨이브 1)에 가장 먼저 나와요.`)
              : t('No words are marked for this quiz.', '이 퀴즈에 표시한 단어가 없어요.')}
          </Text>
          {ids.length > 0 && (
            <GlowButton label={t('Practice these now', '지금 연습')} icon="play.fill"
              onPress={() => nav.replace({ pathname: '/review', params: { mode: 'practice', group: exam.groupId, ids: ids.join(',') } })} />
          )}
          <Pressable onPress={() => nav.back()} accessibilityRole="button" style={capsule(c)}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
          </Pressable>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('Practice doesn’t change anything; the real review is in Today’s review.', '연습은 아무것도 바꾸지 않아요. 진짜 복습은 오늘의 복습에서 해요.')}</Text>
        </View>
      ) : (
        <>
          <Text style={{ ...textStyle.small, color: c.textSecondary, paddingHorizontal: 16, paddingBottom: 8 }}>
            {t('Tap the words you got wrong. They become tricky and count as a Repeat, so they come back first in Today’s review.', '틀린 단어를 누르세요. 어려운 단어가 되고 ‘다시’로 기록돼서 오늘의 복습에 가장 먼저 나와요.')}
          </Text>
          <SectionList
            sections={sections}
            keyExtractor={(w) => w.id}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 100 }}
            stickySectionHeadersEnabled={false}
            renderSectionHeader={({ section }) => (
              <Text style={{ ...typography.label, color: c.muted, marginTop: 14, marginBottom: 6 }}>
                {section.title.toUpperCase()}
              </Text>
            )}
            renderItem={({ item: w }) => {
              const on = picked.has(w.id);
              return (
                <Pressable onPress={() => toggle(w.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={({ pressed }) => ({
                    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 6, borderRadius: 18, borderCurve: 'continuous', borderWidth: 1,
                    borderColor: on ? c.amberEdge : c.glassEdge, backgroundColor: on ? c.amberBg : c.glassFill, opacity: pressed ? 0.6 : 1,
                  })}>
                  <SymbolView name={on ? 'xmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.amberText : c.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ ...textStyle.body, color: c.ink }}>{w.word}</Text>
                    <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
                  </View>
                </Pressable>
              );
            }}
          />
          <Glass radius={32} style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 8, padding: 10 }}>
            <GlowButton onPress={save} disabled={!changed}
              label={changed ? t(`Save (${picked.size} missed)`, `저장 (틀린 단어 ${picked.size}개)`) : picked.size ? t(`Saved ✓ (${picked.size} missed)`, `저장됨 ✓ (틀린 단어 ${picked.size}개)`) : t('Tap the words you missed', '틀린 단어를 누르세요')} />
          </Glass>
        </>
      )}
      <UndoToast at="top" />
    </AuroraBackground>
  );
}
