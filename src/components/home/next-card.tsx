import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Href } from 'expo-router';

import { typography, useTheme } from '../../constants/colors';
import { nextBlock, nextLabel, type Optional, type NextStep } from '../../lib/today';
import type { NightPlan } from '../../lib/night';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Home's Next card (screen 14; glass look from YourHome2.dc.html): "UP NEXT", the single next thing
// and one glowing Continue button. Done state (screen 2): "Great work! Done for today ✓", optional
// small glass pills, a quiet link.
// Study schedule Batch 2: when the next thing is tonight's homework or a review block, the card lists
// tonight's blocks with their minutes ("TONIGHT · 14 min"; done = ✓ + the real minutes) above the button.
// The top of both cards opens the Tonight screen (app/tonight.tsx); a small chevron says so.
export function NextCard({ step, onOpenTonight, onGo, onSkip, onShort, note, comeback = null, night = null, planLine = null }: { step: Exclude<NextStep, { kind: 'done' }>; onOpenTonight: () => void; onGo: () => void; onSkip: () => void; onShort?: () => void; note: string | null; comeback?: string | null; night?: NightPlan | null; planLine?: string | null }) {
  const c = useTheme();
  const block = step.kind === 'homework' || step.kind === 'wave' || step.kind === 'catchup' || step.kind === 'early';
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
                <View key={b.kind} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 }}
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
      {((block && onShort) || also) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 24, rowGap: 12, marginTop: 10 }}>
          {block && onShort && (
            <Pressable onPress={onShort} accessibilityRole="button" hitSlop={8}>
              <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, color: c.textSecondary }}>{t('Only 5 minutes', '5분만 하기')}</Text>
            </Pressable>
          )}
          {also && <AlsoLine label={list ? also.short : also.label} full={also.label} href={also.href} />}
        </View>
      )}
      {(step.kind === 'quiz' || step.kind === 'warmup') && (
        <Pressable onPress={onSkip} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{step.skip}</Text>
        </Pressable>
      )}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {planLine && <NoteLine text={planLine} icon="chart.line.uptrend.xyaxis" />}
      {note && <NoteLine text={note} />}
    </Glass>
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

export function DoneCard({ onOpenTonight, optional, onOpen, goOverAgain, note, backlog, comeback = null, shortNight = null, planLine = null, question = null }: { onOpenTonight: () => void; question?: ReactNode; optional: Optional[]; onOpen: (o: Optional) => void; goOverAgain: (() => void) | null; note: string | null; backlog?: string | null; comeback?: string | null; shortNight?: string | null; planLine?: string | null }) {
  const c = useTheme();
  return (
    <Glass style={{ padding: 18, gap: 12 }}>
      <Pressable onPress={onOpenTonight} accessibilityRole="button" accessibilityLabel={t('Done for today', '오늘 할 일 끝')}
        accessibilityHint={t('Shows everything for tonight', '오늘 밤 할 일을 모두 보여 줘요')}
        style={({ pressed }) => ({ alignItems: 'center', gap: 2, opacity: pressed ? 0.6 : 1 })}>
        <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.title, color: c.ink }}>{t('Great work!', '수고했어요!')}</Text>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
        <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={c.muted} style={{ position: 'absolute', right: 0, top: 4 }} />
      </Pressable>
      {optional.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={{ ...textStyle.note, color: c.muted }}>{t('Optional, if you have time', '시간이 있으면 해 보세요 (선택)')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {optional.map((o) => (
              <Glass key={o.label} radius={18} blur={false} onPress={() => onOpen(o)} accessibilityRole="button" accessibilityLabel={t(`${o.label}, about ${o.minutes} minutes`, `${o.label}, 약 ${o.minutes}분`) + (o.question ? `, ${o.question}` : '')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, maxWidth: '100%', paddingHorizontal: 13, paddingVertical: 6 }}>
                <SymbolView name={o.icon} size={13} tintColor={c.good} />
                <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.label, fontFamily: font.semibold, flexShrink: 1, color: c.ink }}>{o.label}</Text>
                <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.note, color: c.muted }}>{t(`${o.minutes} min`, `${o.minutes}분`)}{o.question ? ` · ${o.question}` : ''}</Text>
              </Glass>
            ))}
          </View>
        </View>
      )}
      {goOverAgain && (
        <Pressable onPress={goOverAgain} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Go over today’s again', '오늘 단어 다시 보기')}</Text>
        </Pressable>
      )}
      {shortNight && <NoteLine text={shortNight} />}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {planLine && <NoteLine text={planLine} icon="chart.line.uptrend.xyaxis" />}
      {note && <NoteLine text={note} />}
      {question}
      {/* New words piling up faster than you learn them: a quiet line, tap = Settings (New words a day) */}
      {backlog && (
        <Pressable onPress={() => nav.push('/settings')} accessibilityRole="button" accessibilityHint={t('Opens Settings, where you can change new words a day', '설정에서 하루 새 단어 수를 바꿀 수 있어요')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.glassEdge, opacity: pressed ? 0.6 : 1 })}>
          <SymbolView name="tray.full" size={14} tintColor={c.amberText} style={{ marginTop: 2 }} />
          <Text style={{ ...textStyle.note, flex: 1, color: c.textSecondary }}>{backlog}</Text>
          <SymbolView name="chevron.right" size={11} tintColor={c.muted} style={{ marginTop: 4 }} />
        </Pressable>
      )}
    </Glass>
  );
}
