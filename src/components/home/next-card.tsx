import { Pressable, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { cardStyle, primaryButton, primaryText, useTheme } from '../../constants/colors';
import type { Optional, NextStep } from '../../lib/today';

// Home's Next card (screen 14): the single next thing + one Continue button.
// Done state (screen 2): "수고했어요! Done for today ✓", optional small pills, a quiet link.
export function NextCard({ step, onGo, onSkip, note }: { step: Exclude<NextStep, { kind: 'done' }>; onGo: () => void; onSkip: () => void; note: string | null }) {
  const c = useTheme();
  return (
    <View style={{ ...cardStyle(c), padding: 20, gap: 4 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink }}>{step.title}</Text>
      <Text style={{ fontSize: 15, color: c.textSecondary, marginBottom: 14 }} numberOfLines={2}>{step.detail}</Text>
      <Pressable onPress={onGo} accessibilityRole="button" style={({ pressed }) => [primaryButton(c), { opacity: pressed ? 0.85 : 1 }]}>
        <Text style={primaryText(c)}>{step.button}</Text>
      </Pressable>
      {(step.kind === 'quiz' || step.kind === 'warmup') && (
        <Pressable onPress={onSkip} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', marginTop: 10 }}>
          <Text style={{ fontSize: 14, color: c.textSecondary }}>{step.skip}</Text>
        </Pressable>
      )}
      {note && <NoteLine text={note} />}
    </View>
  );
}

// A small line at the bottom of the card, e.g. "Quiz tomorrow · 3과–5과"
function NoteLine({ text }: { text: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 10 }}>
      <SymbolView name="calendar" size={13} tintColor={c.textSecondary} />
      <Text style={{ fontSize: 13, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}

export function DoneCard({ optional, onOpen, goOverAgain, note }: { optional: Optional[]; onOpen: (o: Optional) => void; goOverAgain: (() => void) | null; note: string | null }) {
  const c = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text style={{ fontSize: 26, fontWeight: '800', color: c.ink }}>수고했어요!</Text>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>Done for today ✓</Text>
      </View>
      {optional.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 13, color: c.muted }}>Optional, if you have time</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {optional.map((o) => (
              <Pressable key={o.label} onPress={() => onOpen(o)} accessibilityRole="button" accessibilityLabel={`${o.label}, about ${o.minutes} minutes`}
                style={({ pressed }) => ({
                  flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16,
                  backgroundColor: c.surface, borderWidth: 1, borderColor: c.hairline, opacity: pressed ? 0.7 : 1,
                })}>
                <SymbolView name={o.icon} size={13} tintColor={c.accent} />
                <Text style={{ fontSize: 13, fontWeight: '500', color: c.ink }}>{o.label}</Text>
                <Text style={{ fontSize: 13, color: c.muted }}>{o.minutes} min</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {goOverAgain && (
        <Pressable onPress={goOverAgain} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
          <Text style={{ fontSize: 15, color: c.textSecondary }}>Go over today’s again</Text>
        </Pressable>
      )}
      {note && <NoteLine text={note} />}
    </View>
  );
}
