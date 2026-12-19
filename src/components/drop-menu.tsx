import { Fragment } from 'react';
import { Button as UIButton, Divider, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel as uiLabel, contentShape, frame, menuOrder, shapes } from '@expo/ui/swift-ui/modifiers';

import { useTheme } from '../constants/colors';
import type { MenuItem, MenuSections } from '../lib/menu-items';

// The native drop-down behind a ••• button (40 pt; the round glass around it is drawn by the screen).
// menuOrder fixed: near the bottom of the screen iOS opens a menu upward and would turn its order around.
export function DropMenu({ sections, accessibilityLabel }: { sections: MenuSections; accessibilityLabel: string }) {
  const c = useTheme();
  return (
    <Host matchContents>
      <Menu modifiers={[uiLabel(accessibilityLabel), menuOrder('fixed')]}
        label={<UIImage systemName="ellipsis" size={17} color={c.ink} modifiers={[frame({ width: 40, height: 40 }), contentShape(shapes.circle())]} />}>
        {sections.filter((s) => s.length > 0).map((s, i) => (
          <Fragment key={i}>
            {i > 0 && <Divider />}
            {s.map((x) => <Item key={x.label} x={x} />)}
          </Fragment>
        ))}
      </Menu>
    </Host>
  );
}

function Item({ x }: { x: MenuItem }) {
  if ('items' in x) {
    return (
      <Menu label={x.label} systemImage={x.icon} modifiers={[menuOrder('fixed')]}>
        {x.items.map((y) => <Item key={y.label} x={y} />)}
      </Menu>
    );
  }
  return <UIButton label={x.label} systemImage={x.checked ? 'checkmark' : x.icon} role={x.destructive ? 'destructive' : undefined} onPress={x.run} />;
}
