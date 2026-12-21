import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Href } from 'expo-router';

import { typography, useTheme } from '../../constants/colors';
import { nextBlock, nextLabel, type Optional, type NextStep } from '../../lib/today';
import { blockKey, type NightPlan } from '../../lib/night';
import { Glass } from '../glass/glass';
import { chipStyle, chipText } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Home's Next card (screen 14; glass look from YourHome2.dc.html): "UP NEXT", the single next thing
// and one glowing Continue button. Done state: DoneCard below.
// Study schedule Batch 2: when the next thing is tonight's homework or a review block, the card lists
// tonight's blocks with their minutes ("TONIGHT · 14 min"; done = ✓ + the real minutes) above the button.
// The top of the Next card opens the Tonight screen (app/tonight.tsx); a small chevron says so.
export function NextCard({ step, onOpenTonight, onGo, onSkip, onShort, onFreePlay, onListen, note, comeback = null, night = null, planLine = null }: { step: Exclude<NextStep, { kind: 'done' }>; onOpenTonight: () => void; onGo: () => void; onSkip: () => void; onShort?: () => void; onFreePlay?: () => void; onListen?: () => void; note: string | null; comeback?: string | null; night?: NightPlan | null; planLine?: string | null }) {
  const c = useTheme();
  const block = step.kind === 'homework' || step.kind === 'wave' || step.kind === 'catchup' || step.kind === 'early' || step.kind === 'extra' || step.kind === 'mock';
  const list = night && block && night.blocks.some((b) => !b.done) ? night : null;
  const current = list ? nextBlock(step, list) : null; // the row the button opens
  const also = 'also' in step ? step.also : undefined;
  return (
    <Glass style={{ padding: 18, gap: 4 }}>
      {/* The rows open it too, but VoiceOver gets the heading as the button and still reads each row */}
      {list ? (
        <Pressable accessible={false} onPress={onOpenTonight} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
          <CardTop label={t(`Tonight · ${list.totalMin} min`, `오늘 밤 · ${list.totalMin}분`)} onPress={onOpenTonight} />
          <View style={{ gap: 2, marginTop: 4, marginBottom: 12 }}>
            {list.blocks.map((b, i) => {
              const isNow = b === current;
              return (
                <View key={blockKey(b)} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 }}
                  accessibilityLabel={t(`${b.name}: ${b.done ? `done, ${b.minutes} minutes` : `about ${b.minutes} minutes`}${isNow ? ', next' : ''}`, `${b.name}: ${b.done ? `완료, ${b.minutes}분` : `약 ${b.minutes}분`}${isNow ? ', 다음' : ''}`)}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
                    ...(b.done ? { backgroundColor: c.good } : isNow ? { borderWidth: 2, borderColor: c.good } : { borderWidth: 1.5, borderColor: c.muted }) }}>
                    {b.done
                      ? <SymbolView name="checkmark" size={11} weight="bold" tintColor={c.onGood} />
                      : <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, fontFamily: font.semibold, color: isNow ? c.good : c.muted }}>{i + 1}</Text>}
                  </View>
                  <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={{ ...textStyle.small, fontFamily: isNow ? font.semibold : font.medium, flex: 1, color: b.done ? c.textSecondary : c.ink }}>{b.name}</Text>
                  <Text maxFontSizeMultiplier={1.4} style={{ ...textStyle.small, color: b.done ? c.goodText : c.textSecondary, fontVariant: ['tabular-nums'] }}>
                    {b.done ? t(`done · ${b.minutes} min`, `완료 · ${b.minutes}분`) : t(`${b.minutes} min`, `${b.minutes}분`)}
                  </Text>
                </View>
              );
            })}
          </View>
        </Pressable>
      ) : (
        <Pressable accessible={false} onPress={onOpenTonight} style={({ pressed }) => ({ gap: 4, opacity: pressed ? 0.6 : 1 })}>
          <CardTop label={t('Up next', '다음 할 일')} onPress={onOpenTonight} />
          <Text style={{ ...textStyle.heading, color: c.ink }}>{upNextTitle(step.title)}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginBottom: 12 }} numberOfLines={2}>{step.detail}</Text>
        </Pressable>
      )}
      <GlowButton label={list ? nextLabel(step, list) : step.button}
        icon={step.kind === 'quiz' ? undefined : step.kind === 'start' ? 'plus' : 'play.fill'} onPress={onGo} />
      {/* Quiet second choices: 5 minutes of the block the button opens (study schedule Batch 5), and tonight's
          waiting wave under homework. One row (under the list, which has the minutes, the short "Or: Tricky"); the
          second wraps to its own line when both don't fit */}
      {((block && onShort && step.kind !== 'mock') || also) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 24, rowGap: 12, marginTop: 10 }}>
          {block && onShort && step.kind !== 'mock' && (
            <Pressable onPress={onShort} accessibilityRole="button" hitSlop={8}>
              <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, color: c.textSecondary }}>{t('Only 5 minutes', '5분만 하기')}</Text>
            </Pressable>
          )}
          {also && <AlsoLine label={list ? also.short : also.label} full={also.label} href={also.href} />}
        </View>
      )}
      {(step.kind === 'quiz' || step.kind === 'warmup' || step.kind === 'mock') && (
        <Pressable onPress={onSkip} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{step.skip}</Text>
        </Pressable>
      )}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {planLine && <NoteLine text={planLine} icon="chart.line.uptrend.xyaxis" />}
      {note && <NoteLine text={note} />}
      {/* Free play and Listen before tonight's plan is done: small chips, so they never stand in front of tonight's work */}
      {step.kind !== 'start' && (onFreePlay || onListen) && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {onFreePlay && <FreePlayChip onPress={onFreePlay} />}
          {onListen && <ListenChip onPress={onListen} />}
        </View>
      )}
    </Glass>
  );
}

// "Free play" as a small chip (docs/plans/free-play.md): before tonight's plan is done
function FreePlayChip({ onPress }: { onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={t('Extra study in your free time. Tonight’s plan stays as it is.', '자유 시간에 하는 추가 공부예요. 오늘 밤 계획은 그대로예요.')}
      hitSlop={6} style={({ pressed }) => ({ ...chipStyle(c, false), flexDirection: 'row', alignItems: 'center', gap: 6,
        minHeight: 32, paddingHorizontal: 14, opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name="gamecontroller" size={14} tintColor={c.textSecondary} />
      <Text maxFontSizeMultiplier={1.4} style={chipText(c, false)}>{t('Free play', '자유 연습')}</Text>
    </Pressable>
  );
}

// "Listen" (docs/plans/free-play.md Part 3): this week's homework and tricky words, like a podcast (/listen)
export function ListenChip({ onPress }: { onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={t('Plays your words like a podcast. Nothing is tested.', '단어를 팟캐스트처럼 들려줘요. 시험은 없어요.')}
      hitSlop={6} style={({ pressed }) => ({ ...chipStyle(c, false), flexDirection: 'row', alignItems: 'center', gap: 6,
        minHeight: 32, paddingHorizontal: 14, opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name="headphones" size={14} tintColor={c.textSecondary} />
      <Text maxFontSizeMultiplier={1.4} style={chipText(c, false)}>{t('Listen', '듣기')}</Text>
    </Pressable>
  );
}

// The card's small label with a chevron: opens the Tonight screen
function CardTop({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={t('Shows everything for tonight', '오늘 밤 할 일을 모두 보여 줘요')}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <Text style={{ ...typography.label, color: c.muted }}>{label}</Text>
      <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={c.muted} />
    </Pressable>
  );
}

// "Or: Tricky · 1 card · 1 min": a quiet second choice under the button
function AlsoLine({ label, full, href }: { label: string; full: string; href: Href }) {
  const c = useTheme();
  return (
    <Pressable onPress={() => nav.push(href)} accessibilityRole="button" accessibilityLabel={full} hitSlop={8}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
      <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{label}</Text>
      <SymbolView name="chevron.right" size={11} tintColor={c.muted} />
    </Pressable>
  );
}


// "Next: quick check" → "Quick check" (the card's "UP NEXT" label already says next)
export function upNextTitle(title: string): string {
  const s = title.replace(/^Next:\s*/i, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// A small line at the bottom of the card, e.g. "Quiz tomorrow · 3과–5과", or after 2+ days off
// "Welcome back · catching up over a few nights" (lib/comeback.ts)
function NoteLine({ text, icon = 'calendar' }: { text: string; icon?: 'calendar' | 'arrow.uturn.backward' | 'chart.line.uptrend.xyaxis' }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 10 }}>
      <SymbolView name={icon} size={13} tintColor={c.textSecondary} />
      <Text style={{ ...textStyle.note, color: c.textSecondary, flexShrink: 1, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

// Done for today (made calm Dec 18): tomorrow's review minutes, one optional row (`homeOptional`), and "More
// choices" = the Tonight screen, which has the other extras and Go over today's again.
// tomorrowMin: 0 = nothing waiting, null = tomorrow is an away day (no line)
export function DoneCard({ onOpenTonight, tomorrowMin, optional, onOpen, onFreePlay, onListen, note, comeback = null, shortNight = null, planLine = null, question = null }: { onOpenTonight: () => void; tomorrowMin: number | null; question?: ReactNode; optional: Optional | null; onOpen: (o: Optional) => void; onFreePlay?: () => void; onListen?: () => void; note: string | null; comeback?: string | null; shortNight?: string | null; planLine?: string | null }) {
  const c = useTheme();
  return (
    <Glass style={{ padding: 18, gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ ...textStyle.heading, color: c.ink, textAlign: 'center' }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
        {tomorrowMin !== null && (
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {tomorrowMin === 0 ? t('Tomorrow: no reviews waiting', '내일: 기다리는 복습이 없어요') : t(`Tomorrow: about ${tomorrowMin} min`, `내일: 약 ${tomorrowMin}분`)}
          </Text>
        )}
      </View>
      {/* Tonight's plan is done: Free play is the main button (docs/plans/free-play.md) */}
      {onFreePlay && <GlowButton label={t('Free play', '자유 연습')} icon="gamecontroller.fill" onPress={onFreePlay}
        accessibilityHint={t('Extra study in your free time, rounds of 10', '자유 시간에 하는 추가 공부, 10개씩')} />}
      {onListen && <View style={{ alignItems: 'center' }}><ListenChip onPress={onListen} /></View>}
      {optional && (
        <Glass radius={18} blur={false} onPress={() => onOpen(optional)} accessibilityRole="button"
          accessibilityLabel={t(`${optional.label}, optional, about ${optional.minutes} minutes`, `${optional.label}, 선택, 약 ${optional.minutes}분`) + (optional.question ? `, ${optional.question}` : '')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 }}>
          <SymbolView name={optional.icon} size={17} tintColor={c.good} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{optional.label}</Text>
            <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.note, color: c.textSecondary }}>{t(`Optional · ${optional.minutes} min`, `선택 · ${optional.minutes}분`)}{optional.question ? ` · ${optional.question}` : ''}</Text>
          </View>
          <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
        </Glass>
      )}
      <Pressable onPress={onOpenTonight} accessibilityRole="button" accessibilityHint={t('Shows everything for tonight', '오늘 밤 할 일을 모두 보여 줘요')} hitSlop={8}
        style={({ pressed }) => ({ alignSelf: 'center', paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
        <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, color: c.textSecondary }}>{t('More choices', '더 보기')}</Text>
      </Pressable>
      {shortNight && <NoteLine text={shortNight} />}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {planLine && <NoteLine text={planLine} icon="chart.line.uptrend.xyaxis" />}
      {note && <NoteLine text={note} />}
      {question}
    </Glass>
  );
}
