import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { EdgeInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { Glass } from './glass/glass';
import { PlusMenu } from './plus-menu';
import { t, t as tr } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The tab bar (glass redesign Part 2, docs/design/glass/YourHome2.dc.html): a frosted glass pill with
// Home · Review · Homework · Exams · Groups, and a separate round glass + that opens the Add menu (plus-menu.tsx).
// It sits below the screens in the normal layout, over the tabs' shared aurora ((tabs)/_layout.tsx), so it
// looks like it floats while tab screens still need no extra bottom padding.

export const TABS: { name: string; label: string; icon: SFSymbol; selected: SFSymbol }[] = [
  { name: 'index', label: t('Home', '홈'), icon: 'house', selected: 'house.fill' },
  { name: 'review-tab', label: t('Review', '복습'), icon: 'rectangle.portrait.on.rectangle.portrait.angled', selected: 'rectangle.portrait.on.rectangle.portrait.angled.fill' },
  { name: 'homework', label: t('Homework', '숙제'), icon: 'book.closed', selected: 'book.closed.fill' },
  { name: 'exams', label: t('Exams', '시험'), icon: 'graduationcap', selected: 'graduationcap.fill' },
  { name: 'groups', label: t('Library', '보관함'), icon: 'books.vertical', selected: 'books.vertical.fill' },
];

// Sizes from the design (pill and + are 64pt); plus-menu.tsx uses the same numbers to put ✕ exactly over +
export const BAR = { height: 64, plus: 64, gap: 12, side: 16, top: 8 };
export const barBottom = (insets: EdgeInsets) => Math.max(insets.bottom - 4, 12);

// The pill on its own: used by the real bar and (not tappable, solid) behind the open + menu
export function TabPill({ focused, onPress, solid = false }: { focused: string; onPress?: (name: string) => void; solid?: boolean }) {
  const c = useTheme();
  return (
    <Glass radius={BAR.height / 2} blur={!solid} style={{ flex: 1, height: BAR.height, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
      <View role="tablist" style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
        {TABS.map((t, i) => {
          const on = t.name === focused;
          return (
            <Pressable key={t.name} onPress={onPress && (() => onPress(t.name))} disabled={!onPress}
              accessibilityRole="tab" accessibilityState={{ selected: on }}
              accessibilityLabel={tr(`${t.label}, tab, ${i + 1} of ${TABS.length}`, `${t.label}, 탭, ${TABS.length}개 중 ${i + 1}번째`)}
              style={{
                flex: 1, height: BAR.height - 14, borderRadius: 22, borderCurve: 'continuous',
                alignItems: 'center', justifyContent: 'center', gap: 2,
                backgroundColor: on ? c.glassChip : 'transparent',
              }}>
              <SymbolView name={on ? t.selected : t.icon} size={22} tintColor={on ? c.ink : c.textSecondary} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, fontFamily: on ? font.semibold : font.medium, color: on ? c.ink : c.textSecondary }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Glass>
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
    }}>
      <TabPill focused={focused} onPress={press} />
      <Glass radius={BAR.plus / 2} onPress={() => setMenu(true)} accessibilityRole="button" accessibilityLabel={tr('Add', '추가')}
        accessibilityHint={tr('Add words, a set, homework, a quiz or a folder', '단어, 세트, 숙제, 퀴즈, 폴더 추가')}
        style={{ width: BAR.plus, height: BAR.plus, alignItems: 'center', justifyContent: 'center' }}>
        <SymbolView name="plus" size={26} weight="medium" tintColor={c.ink} />
      </Glass>
      <PlusMenu open={menu} onClose={() => setMenu(false)} focused={focused} insets={insets} />
    </View>
  );
}
