import { Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { Href } from 'expo-router';

import { typography, useTheme } from '../../constants/colors';
import type { Optional, NextStep } from '../../lib/today';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';

// Home's Next card (screen 14; glass look from YourHome2.dc.html): "UP NEXT", the single next thing
// and one glowing Continue button. Done state (screen 2): "수고했어요! Done for today ✓", optional
// small glass pills, a quiet link.
export function NextCard({ step, onGo, onSkip, note, late = 0, comeback = null }: { step: Exclude<NextStep, { kind: 'done' }>; onGo: () => void; onSkip: () => void; note: string | null; late?: number; comeback?: string | null }) {
  const c = useTheme();
  return (
    <Glass style={{ padding: 18, gap: 4 }}>
      <Text style={{ ...typography.label, color: c.muted }}>{t('Up next', '다음 할 일')}</Text>
      <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>{upNextTitle(step.title)}</Text>
      <Text style={{ fontSize: 15, color: c.textSecondary, marginBottom: 12 }} numberOfLines={2}>{step.detail}</Text>
      <GlowButton label={step.button} icon={step.kind === 'quiz' ? undefined : step.kind === 'start' ? 'plus' : 'play.fill'} onPress={onGo} />
      {/* Homework first, with tonight's waiting wave as a quiet second choice */}
      {'also' in step && step.also && <AlsoLine {...step.also} />}
      {(step.kind === 'quiz' || step.kind === 'warmup') && (
        <Pressable onPress={onSkip} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Text style={{ fontSize: 14, color: c.textSecondary }}>{step.skip}</Text>
        </Pressable>
      )}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {note && <NoteLine text={note} />}
      <LateLine count={late} />
    </Glass>
  );
}

// "Or: Tricky · 1 card · 1 min": a quiet second choice under the button
function AlsoLine({ label, href }: { label: string; href: Href }) {
  const c = useTheme();
  return (
    <Pressable onPress={() => nav.push(href)} accessibilityRole="button" hitSlop={8}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 12, opacity: pressed ? 0.6 : 1 })}>
      <Text maxFontSizeMultiplier={1.5} style={{ fontSize: 15, fontWeight: '600', color: c.textSecondary }}>{label}</Text>
      <SymbolView name="chevron.right" size={11} tintColor={c.muted} />
    </Pressable>
  );
}

// Late homework sets (their quiz passed, not finished) that aren't on the card: one quiet line,
// tap = the Homework tab, where they're listed under "Late". No red, no "missed".
function LateLine({ count }: { count: number }) {
  const c = useTheme();
  if (count <= 0) return null;
  const text = t(`${count} late ${count === 1 ? 'set' : 'sets'}`, `늦은 세트 ${count}개`);
  return (
    <Pressable onPress={() => nav.push('/homework')} accessibilityRole="button" accessibilityLabel={text}
      accessibilityHint={t('Opens the Homework tab', '숙제 탭 열기')} hitSlop={8}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 10, opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name="clock" size={13} tintColor={c.textSecondary} />
      <Text style={{ fontSize: 13, color: c.textSecondary }}>{text}</Text>
      <SymbolView name="chevron.right" size={10} tintColor={c.muted} />
    </Pressable>
  );
}

// "Next: quick check" → "Quick check" (the card's "UP NEXT" label already says next)
function upNextTitle(title: string): string {
  const s = title.replace(/^Next:\s*/i, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// A small line at the bottom of the card, e.g. "Quiz tomorrow · 3과–5과", or after 2+ days off
// "Welcome back · catching up over a few nights" (lib/comeback.ts)
function NoteLine({ text, icon = 'calendar' }: { text: string; icon?: 'calendar' | 'arrow.uturn.backward' }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 10 }}>
      <SymbolView name={icon} size={13} tintColor={c.textSecondary} />
      <Text style={{ fontSize: 13, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}

export function DoneCard({ optional, onOpen, goOverAgain, note, backlog, late = 0, comeback = null }: { optional: Optional[]; onOpen: (o: Optional) => void; goOverAgain: (() => void) | null; note: string | null; backlog?: string | null; late?: number; comeback?: string | null }) {
  const c = useTheme();
  return (
    <Glass style={{ padding: 18, gap: 12 }}>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontSize: 26, fontWeight: '800', color: c.ink }}>수고했어요!</Text>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{t('Done for today ✓', '오늘 할 일 끝 ✓')}</Text>
      </View>
      {optional.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 13, color: c.muted }}>{t('Optional, if you have time', '시간이 있으면 해 보세요 (선택)')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {optional.map((o) => (
              <Glass key={o.label} radius={18} blur={false} onPress={() => onOpen(o)} accessibilityRole="button" accessibilityLabel={t(`${o.label}, about ${o.minutes} minutes`, `${o.label}, 약 ${o.minutes}분`) + (o.question ? `, ${o.question}` : '')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, maxWidth: '100%', paddingHorizontal: 13, paddingVertical: 6 }}>
                <SymbolView name={o.icon} size={13} tintColor={c.good} />
                <Text maxFontSizeMultiplier={1.5} style={{ flexShrink: 1, fontSize: 13, fontWeight: '600', color: c.ink }}>{o.label}</Text>
                <Text maxFontSizeMultiplier={1.5} style={{ fontSize: 13, color: c.muted }}>{t(`${o.minutes} min`, `${o.minutes}분`)}{o.question ? ` · ${o.question}` : ''}</Text>
              </Glass>
            ))}
          </View>
        </View>
      )}
      {goOverAgain && (
        <Pressable onPress={goOverAgain} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>{t('Go over today’s again', '오늘 단어 다시 보기')}</Text>
        </Pressable>
      )}
      {comeback && <NoteLine text={comeback} icon="arrow.uturn.backward" />}
      {note && <NoteLine text={note} />}
      <LateLine count={late} />
      {/* New words piling up faster than you learn them: a quiet line, tap = Settings (New words a day) */}
      {backlog && (
        <Pressable onPress={() => nav.push('/settings')} accessibilityRole="button" accessibilityHint={t('Opens Settings, where you can change new words a day', '설정에서 하루 새 단어 수를 바꿀 수 있어요')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.glassEdge, opacity: pressed ? 0.6 : 1 })}>
          <SymbolView name="tray.full" size={14} tintColor={c.amberText} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: c.textSecondary }}>{backlog}</Text>
          <SymbolView name="chevron.right" size={11} tintColor={c.muted} style={{ marginTop: 4 }} />
        </Pressable>
      )}
    </Glass>
  );
}
