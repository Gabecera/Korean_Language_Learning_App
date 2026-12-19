import { ActionSheetIOS } from 'react-native';
import type { SFSymbol } from 'expo-symbols';

import { t } from './i18n';

// One description of a menu, shown two ways: the native drop-down (components/drop-menu.tsx, from a •••
// button) and an action sheet (menuSheet, from holding a card). Each choice carries its own action, so the
// order can change without a choice ever running the wrong one. Leave out choices that can't be used.
export type MenuItem = {
  label: string;
  icon?: SFSymbol;
  checked?: boolean;       // ✓ instead of the icon
  destructive?: boolean;   // red; keep it last
} & (
  | { run: () => void }
  // A submenu. An action sheet can't hold one, so there it opens a second sheet (openSheet = its own, if it has one)
  | { items: MenuItem[]; openSheet?: () => void }
);
export type MenuSections = MenuItem[][]; // a divider between sections; empty sections are skipped

export function menuSheet(title: string, sections: MenuSections, message?: string) {
  const items = sections.flat();
  const red = items.flatMap((x, i) => (x.destructive ? [i] : []));
  ActionSheetIOS.showActionSheetWithOptions({
    title, message, cancelButtonIndex: items.length, destructiveButtonIndex: red,
    options: [...items.map((x) => ('items' in x ? `${x.label}…` : x.label)), t('Cancel', '취소')],
  }, (i) => {
    const x = items[i];
    if (!x) return; // Cancel
    if ('run' in x) x.run();
    else if (x.openSheet) x.openSheet();
    else menuSheet(x.label, [x.items]);
  });
}
