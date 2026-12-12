import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { EdgeInsets } from 'react-native-safe-area-context';

import { BAR_SHADOW_LIGHT, palette, radius, useTheme } from '../constants/colors';
import { PlusMenu } from './plus-menu';

// The tab bar (screens 03/04/14): a rounded pill with Home · Review · Homework · Groups,
// and a separate round + that opens the Add menu (plus-menu.tsx).
// It sits below the screens in the normal layout (not floating), so tab screens don't need
// extra bottom padding and nothing scrolls behind it.

export const TABS: { name: string; label: string; icon: SFSymbol; selected: SFSymbol }[] = [
  { name: 'index', label: 'Home', icon: 'house', selected: 'house.fill' },
  { name: 'review-tab', label: 'Review', icon: 'rectangle.portrait.on.rectangle.portrait.angled', selected: 'rectangle.portrait.on.rectangle.portrait.angled.fill' },
  { name: 'homework', label: 'Homework', icon: 'book.closed', selected: 'book.closed.fill' },
  { name: 'exams', label: 'Exams', icon: 'graduationcap', selected: 'graduationcap.fill' },
  { name: 'groups', label: 'Groups', icon: 'square.on.square', selected: 'square.fill.on.square.fill' },
];

// Sizes from the 393pt-wide design; plus-menu.tsx uses the same numbers to put ✕ exactly over +
export const BAR = { height: 68, plus: 66, gap: 12, side: 16, top: 8 };
export const barBottom = (insets: EdgeInsets) => Math.max(insets.bottom - 4, 12);

// The pill on its own: used by the real bar and (not tappable) behind the open + menu
export function TabPill({ focused, onPress }: { focused: string; onPress?: (name: string) => void }) {
  const c = useTheme();
  const light = c === palette.light;
  return (
    <View role="tablist" style={{
      flex: 1, height: BAR.height, borderRadius: radius.pill, borderCurve: 'continuous',
      backgroundColor: c.surface, borderWidth: light ? 0 : 1, borderColor: c.border,
      boxShadow: light ? BAR_SHADOW_LIGHT : undefined,
      flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5,
    }}>
      {TABS.map((t, i) => {
        const on = t.name === focused;
        return (
          <Pressable key={t.name} onPress={onPress && (() => onPress(t.name))} disabled={!onPress}
            accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={`${t.label}, tab, ${i + 1} of ${TABS.length}`}
            style={{
              flex: 1, height: BAR.height - 12, borderRadius: (BAR.height - 12) / 2, borderCurve: 'continuous',
              alignItems: 'center', justifyContent: 'center', gap: 3,
              backgroundColor: on ? c.raised : 'transparent',
            }}>
            <SymbolView name={on ? t.selected : t.icon} size={21} tintColor={on ? c.ink : c.muted} />
            <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: on ? '600' : '500', color: on ? c.ink : c.muted }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PillTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const c = useTheme();
  const [menu, setMenu] = useState(false);
  const focused = state.routes[state.index]?.name ?? 'index';

  function press(name: string) {
    const route = state.routes.find((r: { name: string }) => r.name === name);
    if (!route) return;
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (name !== focused && !event.defaultPrevented) navigateToTab(route.key);
  }

  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: BAR.gap,
      paddingHorizontal: BAR.side, paddingTop: BAR.top, paddingBottom: barBottom(insets),
      backgroundColor: c.background,
    }}>
      <TabPill focused={focused} onPress={press} />
      <Pressable onPress={() => setMenu(true)} accessibilityRole="button" accessibilityLabel="Add"
        accessibilityHint="Add words, a set, homework, a quiz or a group"
        style={({ pressed }) => ({
          width: BAR.plus, height: BAR.plus, borderRadius: BAR.plus / 2,
          backgroundColor: c.plus, borderWidth: c === palette.light ? 0 : 1, borderColor: c.border,
          boxShadow: c === palette.light ? BAR_SHADOW_LIGHT : undefined,
          alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1,
        })}>
        <SymbolView name="plus" size={24} weight="medium" tintColor={c.onPlus} />
      </Pressable>
      <PlusMenu open={menu} onClose={() => setMenu(false)} focused={focused} insets={insets} />
    </View>
  );
}
