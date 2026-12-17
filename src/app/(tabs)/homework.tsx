import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import { lateHomework, startSession, tonight, unitWords, upcomingHomework, type Tonight } from '../../lib/homework';
import { getSet } from '../../lib/user-words';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The Homework tab (screen 3 of docs/plans/simple-home-and-add.md; glass Part 4a): tonight's homework in a
// glass card (exam badge, set name, words and minutes, progress when resuming, one GlowButton), then
// "Coming up": up to 5 next sets with homework to do, nearest exam first (`upcomingHomework`), then "Late":
// sets whose quiz has passed and aren't finished (`lateHomework`, bot findings Batch 1; tap = the set's page).
export default function HomeworkTab() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [hw, setHw] = useState(() => tonight());
  const [next, setNext] = useState(() => upcomingHomework());
  const [late, setLate] = useState(() => lateHomework());
  useFocusEffect(useCallback(() => { setHw(tonight()); setNext(upcomingHomework()); setLate(lateHomework()); }, []));

  // Same as Home's homework step: resume, or start the set
  function start() {
    if (!hw) return;
    const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
    nav.push({ pathname: '/review', params: { mode: 'homework', group: hw.groupId, unit: hw.unitId, session } });
  }

  const total = hw ? hw.doneCount + hw.words : 0;

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Homework', '숙제')}</Text>

      <Glass style={{ padding: 20, gap: 6 }}>
        <Text style={{ ...typography.label, color: c.muted }}>{t('Tonight', '오늘 밤')}</Text>
        {hw ? (
          <>
            {hw.examLabel && (
              <View style={{ alignSelf: 'flex-start', backgroundColor: c.goodBg, borderWidth: 1, borderColor: c.goodEdge, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, marginTop: 2 }}>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText }}>{hw.examLabel}</Text>
              </View>
            )}
            <Text style={{ ...textStyle.heading, color: c.ink }}>{hw.title}</Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {hw.sessionId ? t(`${hw.words} words left`, `남은 단어 ${hw.words}개`) : t(`${hw.words} new words`, `새 단어 ${hw.words}개`)} · {t(`about ${hw.minutes} min`, `약 ${hw.minutes}분`)}
            </Text>
            {hw.sessionId && total > 0 && (
              <View style={{ gap: 6, marginTop: 6 }}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
                  <View style={{ height: 6, width: `${(hw.doneCount / total) * 100}%`, backgroundColor: c.good }} />
                </View>
                <Text style={{ ...textStyle.note, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{t(`${hw.doneCount} of ${total} done`, `${total}개 중 ${hw.doneCount}개 완료`)}</Text>
              </View>
            )}
            <View style={{ height: 10 }} />
            <GlowButton label={hw.sessionId ? t('Continue homework', '숙제 계속하기') : t('Start homework', '숙제 시작')} icon="play.fill" onPress={start} />
          </>
        ) : (
          <>
            <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{t('No homework tonight ✓', '오늘 밤 숙제 없음 ✓')}</Text>
            <Glass radius={20} blur={false} onPress={() => nav.push('/add-words')} accessibilityRole="button"
              style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 40, marginTop: 8 }}>
              <SymbolView name="plus" size={13} weight="semibold" tintColor={c.ink} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Add words', '단어 추가')}</Text>
            </Glass>
          </>
        )}
      </Glass>

      <HomeworkList title={t('Coming up', '다음 숙제')} items={next} />
      <HomeworkList title={t('Late', '늦은 숙제')} items={late} />
    </ScrollView>
  );
}

// "Coming up" or "Late": rows with the set's name, words and minutes (and its exam). A set opens its
// page (Start homework is there); old whole-unit homework opens the course.
function HomeworkList({ title, items }: { title: string; items: Tonight[] }) {
  const c = useTheme();
  if (!items.length) return null;
  const open = (n: Tonight) => getSet(n.unitId)
    ? nav.push({ pathname: '/set/[id]', params: { id: n.unitId, group: n.groupId } })
    : nav.push({ pathname: '/group/[id]', params: { id: n.groupId } });
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ ...typography.label, color: c.muted }}>{title}</Text>
      <Glass style={{ paddingVertical: 4 }}>
        {items.map((n, i) => (
          <Pressable key={n.unitId} onPress={() => open(n)}
            accessibilityRole="button" accessibilityLabel={t(`${n.title}, ${n.words} words`, `${n.title}, 단어 ${n.words}개`) + (n.examLabel ? `, ${n.examLabel}` : '')}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 14, opacity: pressed ? 0.6 : 1,
              borderTopWidth: i ? 1 : 0, borderTopColor: c.glassEdge,
            })}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} numberOfLines={1}>{n.title}</Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>
                {n.sessionId ? t(`${n.words} left`, `${n.words}개 남음`) : t(`${n.words} words`, `단어 ${n.words}개`)} · {t(`about ${n.minutes} min`, `약 ${n.minutes}분`)}{n.examLabel ? ` · ${n.examLabel}` : ''}
              </Text>
            </View>
            <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
          </Pressable>
        ))}
      </Glass>
    </View>
  );
}
