import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The course path's pieces (docs/plans/course-path.md): a vertical line on the left with a stop for
// each unit, a flag for each exam and a divider when the book changes; the content sits to its right.

const RAIL = 30; // width of the line's column
const NODE = 26; // a stop's circle

// One row of the path: the line (from the top unless first, to the bottom unless last) and its node
export function PathRow({ node, first, last, children, dim = false, onTop }: {
  node: ReactNode; first?: boolean; last?: boolean; children: ReactNode; dim?: boolean; onTop?: (y: number) => void; // where the row starts in the path
}) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 10 }} onLayout={onTop ? (e) => onTop(e.nativeEvent.layout.y) : undefined}>
      <View style={{ width: RAIL, alignItems: 'center' }}>
        <View style={{ position: 'absolute', width: 2, left: RAIL / 2 - 1, top: first ? 14 : 0, ...(last ? { height: 14 } : { bottom: 0 }), backgroundColor: c.glassEdge }} />
        <View style={{ marginTop: 1, width: NODE, height: NODE, alignItems: 'center', justifyContent: 'center' }}>{node}</View>
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 18, opacity: dim ? 0.55 : 1 }}>{children}</View>
    </View>
  );
}

// A progress ring (0–1); full = a green ✓ circle
export function Ring({ share, size = NODE, glow = false, label }: { share: number; size?: number; glow?: boolean; label?: string }) {
  const c = useTheme();
  if (share >= 1) {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.good, boxShadow: glow ? `0 0 12px ${c.goodEdge}` : undefined }}>
        <SymbolView name="checkmark" size={size * 0.45} weight="bold" tintColor="#FFFFFF" />
      </View>
    );
  }
  const stroke = Math.max(2.5, size / 9);
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, boxShadow: glow ? `0 0 12px ${c.goodEdge}` : undefined, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.glassEdge} strokeWidth={stroke} fill={glow ? c.glassChip : 'none'} />
        {share > 0 && (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.good} strokeWidth={stroke} fill="none" strokeLinecap="round"
            strokeDasharray={`${len * share} ${len}`} />
        )}
      </Svg>
      {label ? <Text maxFontSizeMultiplier={1} style={{ fontSize: size * 0.3, fontWeight: '700', color: c.textSecondary }}>{label}</Text> : null}
    </View>
  );
}

// A book divider on the line ("4A")
export function BookNode() {
  const c = useTheme();
  return <SymbolView name="book.closed.fill" size={15} tintColor={c.textSecondary} />;
}

// A set card in the open unit: ring (homework done), name, words / Resume n of m
export function SetCard({ name, sub, share, resume, onPress, onLongPress }: {
  name: string; sub: string; share: number; resume: boolean; onPress: () => void; onLongPress?: () => void;
}) {
  const c = useTheme();
  return (
    <Glass radius={20} blur={false} onPress={onPress} onLongPress={onLongPress} accessibilityRole="button"
      accessibilityLabel={`${name}, ${sub}`} accessibilityHint={onLongPress ? t('Hold for options', '길게 누르면 옵션') : undefined}
      style={{ width: 118, padding: 12, gap: 8, ...(resume ? { borderColor: c.goodEdge } : null) }}>
      <Ring share={share} size={30} />
      <View style={{ gap: 1 }}>
        <Text numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{name}</Text>
        <Text numberOfLines={1} style={{ ...textStyle.caption, fontFamily: resume ? font.semibold : font.regular, color: resume ? c.goodText : c.textSecondary }}>{sub}</Text>
      </View>
    </Glass>
  );
}

// An exam on the path: flag (green on track or passed, amber short, gray without a date), name, line
export function ExamFlag({ title, line, tone, onPress, extra }: {
  title: string; line: string; tone: 'good' | 'amber' | 'plain'; onPress: () => void; extra?: ReactNode;
}) {
  const c = useTheme();
  const fg = tone === 'good' ? c.goodText : tone === 'amber' ? c.amberText : c.textSecondary;
  return (
    <View style={{ gap: 6 }}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}, ${line}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : 1, paddingTop: 3 })}>
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={1} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{title}</Text>
          <Text numberOfLines={2} style={{ ...textStyle.label, fontFamily: font.semibold, color: fg }}>{line}</Text>
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.muted} />
      </Pressable>
      {extra}
    </View>
  );
}

export function FlagNode({ tone }: { tone: 'good' | 'amber' | 'plain' }) {
  const c = useTheme();
  const color = tone === 'good' ? c.good : tone === 'amber' ? c.amberLine : c.textSecondary;
  return (
    <View style={{ width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassSolid, borderWidth: 1, borderColor: c.glassEdge }}>
      <SymbolView name="flag.fill" size={12} tintColor={color} />
    </View>
  );
}

// A small glass pill under a stop (Study unit, Tricky 4, Write…)
export function PathPill({ icon, label, main = false, tint, onPress, accessibilityLabel }: {
  icon: SFSymbol; label: string; main?: boolean; tint?: string; onPress: () => void; accessibilityLabel?: string;
}) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} hitSlop={4}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, minHeight: 34, borderRadius: 17,
        borderWidth: 1, borderColor: main ? c.goodEdge : c.glassEdge, backgroundColor: main ? c.goodBg : c.glassChip, opacity: pressed ? 0.6 : 1,
      })}>
      <SymbolView name={icon} size={12} tintColor={tint ?? (main ? c.goodText : c.ink)} />
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: main ? c.goodText : c.ink }}>{label}</Text>
    </Pressable>
  );
}

// A small tile at the bottom (Tricky words, Writing, All words)
export function CourseTile({ icon, tint, label, count, onPress }: { icon: SFSymbol; tint?: string; label: string; count?: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Glass radius={20} blur={false} onPress={onPress} accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label}
      style={{ flex: 1, padding: 12, gap: 6, minHeight: 80 }}>
      <SymbolView name={icon} size={18} tintColor={tint ?? c.ink} />
      <Text numberOfLines={2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{label}</Text>
      {count ? <Text numberOfLines={1} style={{ ...textStyle.caption, color: c.textSecondary }}>{count}</Text> : null}
    </Glass>
  );
}
