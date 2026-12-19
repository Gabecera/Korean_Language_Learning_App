import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { AuroraBackground } from '@/components/glass/aurora-background';
import { Glass } from '@/components/glass/glass';
import { GlowButton } from '@/components/glass/glow-button';
import { upNextTitle } from '@/components/home/next-card';
import { TonightSummary } from '@/components/tonight-summary';
import { Text } from '@/components/ui/text';
import { UndoToast } from '@/components/undo-toast';
import { typography, useTheme } from '@/constants/colors';
import { font, textStyle } from '@/constants/typography';
import { tonightWords } from '@/lib/course-state';
import { allWords } from '@/lib/groups';
import { tonight } from '@/lib/homework';
import { t } from '@/lib/i18n';
import { masteryOffer } from '@/lib/mastery';
import { nav } from '@/lib/nav';
import { formatInterval } from '@/lib/scheduler';
import { nextBlock, nextHref, today, type NextStep } from '@/lib/today';
import { practisedTonight } from '@/lib/tonight-summary';
import { newWordsSession } from '@/lib/waves';

// The finish screen after New words (Dec 18). Two versions:
//   something left tonight: "Left tonight" (Home's next step and minutes) + Continue, quiet Back to home
//   night finished:         What tonight did + one quiet real-speech row + Back to home
// Only the main buttons stay fixed at the bottom; everything else scrolls, and the Undo bar takes its own space
// at the top, so nothing overlaps with large text.

type Left = { step: Exclude<NextStep, { kind: 'done' }>; title: string; detail: string };

// What Home's Next card would open now; null = the night is finished. The exam-day warm-up is optional: when it's
// the only thing left, the night is finished.
function leftTonight(): Left | null {
  const now = today();
  const step = now.next;
  if (step.kind === 'done' || step.kind === 'start') return null;
  if (step.kind === 'warmup' && now.night.blocks.every((b) => b.done) && !tonight()
    && newWordsSession(tonightWords(allWords())).length === 0) return null;
  const block = nextBlock(step, now.night); // Home lists blocks with these minutes
  return block
    ? { step, title: block.name, detail: t(`about ${block.minutes} min`, `약 ${block.minutes}분`) }
    : { step, title: upNextTitle(step.title), detail: step.detail };
}

export function NewWordsDone({ learned, knew, limit, practiceCount, nextIn, backLabel, onUndo, onGoOver, onLearnMore, onPractice }: {
  learned: number; // words rated in this session
  knew: number;    // words marked "I know it"
  limit: { more: number; unlock: number } | null; // daily limit reached: how many more to offer, how many open tomorrow
  practiceCount: number; // words in the course or unit it was opened from; 0 = no button
  nextIn: number | null; // ms until these words' next review
  backLabel: string;
  onUndo: () => void;
  onGoOver: () => void;
  onLearnMore: () => void;
  onPractice: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  // Worked out once, when the screen appears (an Undo goes back to the card, so it's worked out again after it)
  const [{ left, speech, summary }] = useState(() => {
    const l = leftTonight();
    return { left: l, speech: l ? null : masteryOffer(), summary: !l && practisedTonight() > 0 };
  });

  const goNext = () => {
    const href = left && nextHref(left.step); // the same step as Home's Continue
    if (href) nav.replace(href);
    else nav.back();
  };

  return (
    <AuroraBackground variant="session">
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
        <UndoToast at="inline" onUndo={onUndo} />
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 20 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word"
            style={{ ...textStyle.word, color: c.ink, textAlign: 'center' }}>{t('Great work!', '수고했어요!')}</Text>
          <View style={{ gap: 4, marginBottom: 8 }}>
            {learned > 0 && (
              <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink, textAlign: 'center' }}>
                {t(`${learned} new ${learned === 1 ? 'word' : 'words'} learned`, `새 단어 ${learned}개를 배웠어요`)}
              </Text>
            )}
            {knew > 0 && (
              <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
                {t(`${knew} you already knew`, `이미 아는 단어 ${knew}개`)}
              </Text>
            )}
          </View>

          {left ? (
            <Glass radius={24} blur={false} style={{ alignSelf: 'stretch', padding: 16 }}>
              <View accessible style={{ gap: 4 }}>
                <Text style={{ ...typography.label, color: c.muted }}>{t('Left tonight', '오늘 밤 남은 일')}</Text>
                <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{left.title}</Text>
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{left.detail}</Text>
              </View>
            </Glass>
          ) : (
            <>
              {summary && <TonightSummary always />}
              {speech && (
                <Glass radius={20} blur={false} accessibilityRole="button"
                  accessibilityLabel={t(`Real-speech check, optional, about ${speech.minutes} minutes`, `실제 말하기 듣기, 선택, 약 ${speech.minutes}분`)}
                  onPress={() => nav.replace({ pathname: '/mastery', params: { ids: speech.ids.join(','), from: 'queue' } })}
                  style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 }}>
                  <SymbolView name="headphones" size={17} tintColor={c.good} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Real-speech check', '실제 말하기 듣기')}</Text>
                    <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`Optional · about ${speech.minutes} min`, `선택 · 약 ${speech.minutes}분`)}</Text>
                  </View>
                  <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={c.muted} />
                </Glass>
              )}
              {!summary && <NextReview nextIn={nextIn} />}
            </>
          )}

          {learned >= 3 && <QuietLink label={t(`Go over today’s ${learned} again`, `오늘의 단어 ${learned}개 다시 하기`)} onPress={onGoOver} />}
          {limit && (
            <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 4 }}>
              <Text style={{ ...textStyle.note, color: c.textSecondary, textAlign: 'center' }}>
                {limit.unlock > 0
                  ? t(`Daily limit reached · ${limit.unlock} new ${limit.unlock === 1 ? 'word unlocks' : 'words unlock'} tomorrow`, `하루 한도를 채웠어요 · 새 단어 ${limit.unlock}개는 내일 열려요`)
                  : t('Daily limit reached', '하루 한도를 채웠어요')}
              </Text>
              <QuietButton onPress={onLearnMore}>{t(`Learn ${limit.more} more new ${limit.more === 1 ? 'word' : 'words'} today`, `오늘 새 단어 ${limit.more}개 더 배우기`)}</QuietButton>
            </View>
          )}
          {practiceCount > 0 && <QuietButton onPress={onPractice}>{t(`Practice all ${practiceCount} anyway`, `그래도 ${practiceCount}개 모두 연습하기`)}</QuietButton>}
        </ScrollView>

        <View style={{ gap: 4, paddingHorizontal: 20, paddingTop: 8 }}>
          {left
            ? <GlowButton label={left.step.kind === 'quiz' ? left.step.button : t('Continue', '계속하기')} onPress={goNext} />
            : <GlowButton label={backLabel} onPress={() => nav.back()} />}
          {left && <QuietLink label={backLabel} onPress={() => nav.back()} />}
        </View>
      </View>
    </AuroraBackground>
  );
}

// "Next review in 3 days": only when nothing is left tonight, and never "ready now"
export function NextReview({ nextIn }: { nextIn: number | null }) {
  const c = useTheme();
  const [show] = useState(() => nextIn !== null && nextIn > 0 && leftTonight() === null);
  if (!show || nextIn === null || nextIn <= 0) return null;
  return (
    <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
      {t(`Next review in ${formatInterval(nextIn)}`, `다음 복습: ${formatInterval(nextIn)} 후`)}
    </Text>
  );
}

function QuietLink({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => ({ minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 18, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

function QuietButton({ children, onPress }: { children: ReactNode; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => ({
        alignSelf: 'stretch', minHeight: 48, borderRadius: 24, borderCurve: 'continuous', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassFill,
        alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 8, opacity: pressed ? 0.7 : 1,
      })}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink, textAlign: 'center' }}>{children}</Text>
    </Pressable>
  );
}
