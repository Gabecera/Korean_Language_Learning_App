import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { useTheme } from '../../constants/colors';
import { t } from '../../lib/i18n';
import { wordSpans } from '../../lib/korean-match';
import { ACTIVITY_SEC, type Reason } from '../../lib/tricky';
import { capsule } from '../glass/form';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Small shared pieces of the third-miss activities (study schedule Batch 7)

// "Hear it · 1 of 3" above an activity, with a quiet Skip
export function ActivityHeader({ title, step, onSkip }: { title: string; step?: string; onSkip?: () => void }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.textSecondary, letterSpacing: 0.6 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}>
        {title.toUpperCase()}{step ? ` · ${step}` : ''}
      </Text>
      {onSkip && (
        <Pressable onPress={onSkip} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('Skip this activity', '이 활동 건너뛰기')}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }} maxFontSizeMultiplier={1.3}>{t('Skip', '건너뛰기')}</Text>
        </Pressable>
      )}
    </View>
  );
}

// A quiet glass capsule button
export function Capsule({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} style={capsule(c)} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }} maxFontSizeMultiplier={1.3}>{label}</Text>
    </Pressable>
  );
}

// Where the word sits in a sentence, for highlighting; null = not found. Its spaced word first (any verb form:
// 가리키다 → 가리켜요), narrowed to the word or its stem when that's written as it is (회의가 → 회의).
export function findWord(sentence: string, word: string): [number, number] | null {
  const w = word.replace(/\s/g, '');
  const tries = [w];
  if (w.endsWith('다') && w.length >= 2) tries.push(w.slice(0, -1));
  if (w.endsWith('하다') && w.length >= 3) tries.push(w.slice(0, -2));
  const spans = wordSpans(sentence, word);
  const span = w.endsWith('다') ? spans[spans.length - 1] : spans[0]; // 그림을 그려요: the verb is the later one
  const [from, to] = span ?? [0, sentence.length];
  const part = sentence.slice(from, to);
  for (const s of tries) {
    const i = part.indexOf(s);
    if (s && i >= 0) return [from + i, from + i + s.length];
  }
  return span ?? null;
}

// Opens a web page over the app and tells the activity how long it was open (activity.tsx counts 60 s at most)
export async function openPage(url: string, onBrowserTime: (ms: number) => void) {
  const opened = Date.now();
  try {
    await WebBrowser.openBrowserAsync(url); // on iOS it comes back when the page is closed
  } catch {} // already open (a double tap)
  onBrowserTime(Date.now() - opened);
}

// "about 2 min", for an activity's header
export function activityTime(reason: Reason): string {
  const min = Math.round(ACTIVITY_SEC[reason] / 60);
  return t(`about ${min} min`, `약 ${min}분`);
}

// The sentence with the word in green
export function Highlighted({ sentence, word, size = 20, center = false }: { sentence: string; word: string; size?: number; center?: boolean }) {
  const c = useTheme();
  const at = findWord(sentence, word);
  const style = { color: c.ink, fontFamily: font.regular, fontSize: size, lineHeight: size * 1.5, textAlign: center ? 'center' as const : undefined }; // a Korean sentence: 1.5 × line height
  if (!at) return <Text style={style} lineBreakStrategyIOS="hangul-word">{sentence}</Text>;
  return (
    <Text style={style} lineBreakStrategyIOS="hangul-word">
      {sentence.slice(0, at[0])}
      <Text style={{ color: c.accent, fontWeight: '700' }}>{sentence.slice(at[0], at[1])}</Text>
      {sentence.slice(at[1])}
    </Text>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge, borderRadius: 22, borderCurve: 'continuous', padding: 18, gap: 12 }}>
      {children}
    </View>
  );
}
