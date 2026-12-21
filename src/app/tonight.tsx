import { Fragment, useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { UndoToast } from '../components/undo-toast';
import { GlowButton } from '../components/glass/glow-button';
import { MakeupLine } from '../components/home/makeup-card';
import { GoalSection } from '../components/review/goal-section';
import { UseTrickyButton } from '../components/tonight/use-tricky-button';
import { goalReviews } from '../lib/goal-review';
import { lateHomework, tonight, upcomingHomework, type Tonight } from '../lib/homework';
import { t } from '../lib/i18n';
import { homeMakeupLine } from '../lib/makeup';
import { nav } from '../lib/nav';
import { blockKey, shortNightToday } from '../lib/night';
import { nextBlock, nextHref, nextLabel, skipMock, today } from '../lib/today';
import { trickyToUseTonight } from '../lib/use-tricky';
import { getSet } from '../lib/user-words';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Tonight (opened from the top of Home's Next card or the Done card's "More choices"; it replaced the Review and Homework tabs, Dec 18):
// 1. tonight's blocks (night.ts) with a status circle (✓ done / green ring = now / number = later), an effort
//    bar sized by minutes, and one Continue button: the same step as Home's (`nextHref`)
// 2. To reach your goal (goal-review.ts)
// 3. Coming up (the next homework sets), then Late (late sets; a row opens the set's page)
// 4. the optional extras, with Go over today's again once you're done
// Once you're done, a missed day's line (MakeupLine) is here instead of on Home.
// A section with nothing in it isn't shown.
const load = () => ({ td: today(), hw: tonight(), fixes: goalReviews(), next: upcomingHomework(), late: lateHomework(), short: shortNightToday(), use: trickyToUseTonight(), makeup: homeMakeupLine() });

export default function TonightScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(load);
  useFocusEffect(useCallback(() => { setData(load()); }, []));

  const { td, hw, short } = data;
  const step = td.next;
  const blocks = td.night.blocks;
  const now = nextBlock(step, td.night); // the row Continue opens
  const most = Math.max(1, ...blocks.map((b) => b.minutes));

  function go() {
    const href = nextHref(step);
    if (href) nav.push(href);
  }

  return (
    <AuroraBackground>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 32, gap: 16 }}>
        <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t('Back', '뒤로')} hitSlop={8}
          style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="chevron.left" size={17} weight="semibold" tintColor={c.ink} />
        </Glass>
        <View style={{ gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Tonight', '오늘 밤')}</Text>
          {blocks.length > 0 && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`${td.night.totalMin} min`, `${td.night.totalMin}분`)}</Text>}
        </View>

        {blocks.length > 0 && (
          <Glass style={{ padding: 8, gap: 4 }}>
            {blocks.map((b, i) => {
              const isNow = b === now;
              // Another homework set can wait after one is done tonight: its row is ✓, and Continue opens the next set
              const unit = b.kind === 'homework' ? (b.left === 1 ? t('word', '단어') : t('words', '단어'))
                : b.kind === 'mock' ? (b.left === 1 ? t('question', '문제') : t('questions', '문제'))
                : b.left === 1 ? t('card', '카드') : t('cards', '카드');
              const set = b.kind === 'homework' && !b.done && hw ? hw.title + (hw.examLabel ? ` · ${hw.examLabel}` : '') : null;
              return (
                <Fragment key={blockKey(b)}>
                <View accessible
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 22, borderCurve: 'continuous', borderWidth: 1,
                    borderColor: isNow ? c.goodEdge : 'transparent', backgroundColor: isNow ? c.glassChip : 'transparent' }}
                  accessibilityLabel={t(`${b.name}${set ? `, ${set}` : ''}: ${b.done ? `done, ${b.minutes} minutes` : `${b.left} ${unit}, about ${b.minutes} minutes`}${isNow ? ', next' : ''}`, `${b.name}${set ? `, ${set}` : ''}: ${b.done ? `완료, ${b.minutes}분` : `${unit} ${b.left}개, 약 ${b.minutes}분`}${isNow ? ', 다음' : ''}`)}>
                  {/* status circle */}
                  <View style={{
                    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                    ...(b.done ? { backgroundColor: c.good, boxShadow: `0 0 12px ${c.goodEdge}` }
                      : isNow ? { borderWidth: 2, borderColor: c.good }
                      : { borderWidth: 1.5, borderColor: c.muted }),
                  }}>
                    {b.done
                      ? <SymbolView name="checkmark" size={14} weight="bold" tintColor={c.onGood} />
                      : <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: isNow ? c.good : c.muted }}>{i + 1}</Text>}
                  </View>
                  <View style={{ flex: 1, gap: 6 }}>
                    <View>
                      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: b.done ? c.textSecondary : c.ink }}>{b.name}</Text>
                      {set && <Text numberOfLines={2} style={{ ...textStyle.note, color: c.textSecondary }}>{set}</Text>}
                    </View>
                    {/* effort bar: width by minutes */}
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
                      <View style={{ width: `${(b.minutes / most) * 100}%`, height: 4, borderRadius: 2, backgroundColor: b.done ? c.good : isNow ? c.drop : c.waveIdle }} />
                    </View>
                  </View>
                  <Text style={{ ...textStyle.note, color: b.done ? c.goodText : c.textSecondary, fontVariant: ['tabular-nums'] }}>
                    {b.done ? t(`Done · ${b.minutes} min`, `완료 · ${b.minutes}분`) : t(`${b.left} ${unit} · ${b.minutes} min`, `${unit} ${b.left}개 · ${b.minutes}분`)}
                  </Text>
                </View>
                {b.kind === 'tricky' && data.use && <UseTrickyButton use={data.use} onChange={() => setData(load())} />}
                </Fragment>
              );
            })}
          </Glass>
        )}

        {step.kind === 'done' ? (
          <Text style={{ ...textStyle.button, color: c.goodText, textAlign: 'center' }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
        ) : (
          <View style={{ gap: 10 }}>
            {/* Not one of the blocks (new words, a warm-up, marking missed words): say what it is first */}
            {!now && <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{step.title} · {step.detail}</Text>}
            <GlowButton label={nextLabel(step, td.night)} icon={step.kind === 'quiz' ? undefined : step.kind === 'start' ? 'plus' : 'play.fill'} size="lg" onPress={go} />
            {step.kind === 'mock' && (
              <Pressable onPress={() => { skipMock(step); setData(load()); }} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{step.skip}</Text>
              </Pressable>
            )}
          </View>
        )}
        {/* No tricky cards due tonight, so no Tricky row to put it under: its own small section, optional */}
        {data.use && !blocks.some((b) => b.kind === 'tricky') && (
          <View style={{ gap: 10 }}>
            <Text style={{ ...typography.label, color: c.muted }}>{t('Tricky, if you have time', '어려운 단어 (선택)')}</Text>
            <UseTrickyButton use={data.use} onChange={() => setData(load())} inCard={false} />
          </View>
        )}
        {short && (
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{t('Short night ✓ · the rest moves to the next 2 nights', '짧게 끝낸 날 ✓ · 나머지는 이틀에 나눠서 해요')}</Text>
        )}

        {data.makeup && step.kind === 'done' && <MakeupLine m={data.makeup} onChange={() => setData(load())} />}

        <GoalSection fixes={data.fixes} />

        <HomeworkList title={t('Coming up', '다음 숙제')} items={data.next} />
        <HomeworkList title={t('Late', '늦은 숙제')} items={data.late} />

        {(td.optional.length > 0 || td.goOverAgain) && (
          <View style={{ gap: 10 }}>
            <Text style={{ ...typography.label, color: c.muted }}>{t('Optional, if you have time', '시간이 있으면 해 보세요 (선택)')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {td.optional.map((o) => (
                <Glass key={o.label} radius={20} blur={false} onPress={() => nav.push(o.href)} accessibilityRole="button"
                  accessibilityLabel={t(`${o.label}, about ${o.minutes} minutes`, `${o.label}, 약 ${o.minutes}분`) + (o.question ? `, ${o.question}` : '')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, minHeight: 40, maxWidth: '100%' }}>
                  <SymbolView name={o.icon} size={13} tintColor={c.ink} />
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, flexShrink: 1, color: c.ink }}>{o.label} · {t(`${o.minutes} min`, `${o.minutes}분`)}{o.question ? ` · ${o.question}` : ''}</Text>
                </Glass>
              ))}
              {td.goOverAgain && (
                <Glass radius={20} blur={false} onPress={() => nav.push(td.goOverAgain!)} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, minHeight: 40, maxWidth: '100%' }}>
                  <SymbolView name="arrow.counterclockwise" size={13} tintColor={c.ink} />
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, flexShrink: 1, color: c.ink }}>{t('Go over today’s again', '오늘 단어 다시 보기')}</Text>
                </Glass>
              )}
            </View>
          </View>
        )}
      </ScrollView>
      <UndoToast onUndo={() => setData(load())} />
    </AuroraBackground>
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
