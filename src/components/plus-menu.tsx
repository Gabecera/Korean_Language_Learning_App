import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, View, useColorScheme } from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { EdgeInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { nav } from '../lib/nav';
import { t } from '../lib/i18n';
import { Glass } from './glass/glass';
import { BAR, TabPill, barBottom } from './tab-bar';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The + menu (screen 05): the screen blurs and dims, five labeled round buttons fan out above
// the + (Group · Quiz · Homework · Set · Words, Words nearest the thumb), and + turns into ✕.
// Tapping outside or ✕ closes it. With Reduce Motion on, the buttons just fade in.
// The Modal does the fade itself (animationType="fade"); the buttons use React Native's own
// Animated with the native driver. Not Reanimated: its animated styles can fail to start inside
// a Modal, which left an invisible menu covering the screen (looked like a freeze).

export type AddKind = 'group' | 'quiz' | 'homework' | 'set' | 'words';

// Top to bottom on screen
const ITEMS: { kind: AddKind; label: string; icon: SFSymbol | null }[] = [
  { kind: 'group', label: t('Folder', '폴더'), icon: 'folder.badge.plus' },
  { kind: 'quiz', label: t('Quiz', '퀴즈'), icon: 'list.bullet.clipboard' },
  { kind: 'homework', label: t('Homework', '숙제'), icon: 'book.closed' },
  { kind: 'set', label: t('Set', '세트'), icon: 'square.3.layers.3d' },
  { kind: 'words', label: t('Words', '단어'), icon: null }, // shows "가"
];

const CIRCLE = 60;
const STAGGER_MS = 30;

// Where each choice goes. Words = the existing Add words screen until the new sheet (Part 5).
function go(kind: AddKind) {
  if (kind === 'words') nav.push('/add-words');
  else nav.push({ pathname: '/add/[kind]', params: { kind } });
}

export function PlusMenu({ open, onClose, focused, insets }: {
  open: boolean; onClose: () => void; focused: string; insets: EdgeInsets;
}) {
  const pending = useRef<AddKind | null>(null);

  function choose(kind: AddKind) {
    pending.current = kind;
    onClose();
  }

  // Navigate only after the Modal is gone: iOS can't present a new screen over a showing Modal
  function dismissed() {
    const kind = pending.current;
    pending.current = null;
    if (kind) go(kind);
  }

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} onDismiss={dismissed}>
      {open && <MenuContent onClose={onClose} onChoose={choose} focused={focused} insets={insets} />}
    </Modal>
  );
}

// Mounted each time the menu opens, so the buttons animate in from the start every time
function MenuContent({ onClose, onChoose, focused, insets }: {
  onClose: () => void; onChoose: (kind: AddKind) => void; focused: string; insets: EdgeInsets;
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const [reduce, setReduce] = useState(false);
  const [turn] = useState(() => new Animated.Value(0));

  useEffect(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    Animated.spring(turn, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 220 }).start();
  }, [turn]);

  const bottom = barBottom(insets);
  const right = BAR.side + (BAR.plus - CIRCLE) / 2;
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] });

  return (
    <View style={{ flex: 1 }}>
      <BlurView intensity={dark ? 40 : 30} tint={dark ? 'dark' : 'light'} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: dark ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.25)' }} />
      {/* Tap outside = close */}
      <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onClose}
        accessibilityRole="button" accessibilityLabel={t('Close menu', '메뉴 닫기')} />

      <View style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
        {/* The five choices, right-aligned over the + */}
        <View style={{ alignItems: 'flex-end', gap: 20, paddingRight: right, paddingBottom: 20 }} pointerEvents="box-none">
          {ITEMS.map((item, i) => (
            <Item key={item.kind} item={item} reduce={reduce}
              delay={(ITEMS.length - 1 - i) * STAGGER_MS} onPress={() => onChoose(item.kind)} />
          ))}
        </View>

        {/* The bar again, in the same place: pill (not tappable) + ✕ */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: BAR.gap, paddingHorizontal: BAR.side, paddingTop: BAR.top, paddingBottom: bottom }}
          pointerEvents="box-none">
          <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none"><TabPill focused={focused} solid /></View>
          {/* The glass + again (solid: the screen behind is already blurred), rotated 45° = ✕ */}
          <Glass radius={BAR.plus / 2} blur={false} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close', '닫기')}
            style={{ width: BAR.plus, height: BAR.plus, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View style={{ transform: [{ rotate }] }}>
              <SymbolView name="plus" size={26} weight="medium" tintColor={c.ink} />
            </Animated.View>
          </Glass>
        </View>
      </View>
    </View>
  );
}

function Item({ item, reduce, delay, onPress }: {
  item: (typeof ITEMS)[number]; reduce: boolean; delay: number; onPress: () => void;
}) {
  const c = useTheme();
  const [p] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([
      Animated.delay(delay),
      Animated.spring(p, { toValue: 1, useNativeDriver: true, damping: 15, stiffness: 240 }),
    ]).start();
  }, [p, delay]);

  const opacity = p.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  const translateY = p.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : 40, 0] });
  const scale = p.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 1 : 0.7, 1] });
  const words = item.kind === 'words';
  return (
    <Animated.View style={{ opacity, transform: [{ translateY }, { scale }] }}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(`Add ${item.label.toLowerCase()}`, `${item.label} 추가`)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 16, opacity: pressed ? 0.7 : 1 })}>
        <Text style={{ ...textStyle.body, fontFamily: font.medium, color: words ? c.goodText : c.ink }}>{item.label}</Text>
        <Glass radius={CIRCLE / 2} blur={false} style={{ width: CIRCLE, height: CIRCLE, alignItems: 'center', justifyContent: 'center' }}>
          {item.icon
            ? <SymbolView name={item.icon} size={22} tintColor={c.ink} />
            : <Text style={{ ...textStyle.heading, color: c.good }}>가</Text>}
        </Glass>
      </Pressable>
    </Animated.View>
  );
}
