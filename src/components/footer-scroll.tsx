import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
// eslint-disable-next-line no-restricted-imports -- only asks which field has the keyboard, draws nothing
import { Dimensions, Keyboard, ScrollView, TextInput as RNTextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { UndoToast } from './undo-toast';

// A screen that scrolls, with a button that stays at the bottom and moves up with the keyboard.
// The scrolling part ends above the button, so a field you tap is scrolled clear of both.
// Made for modals and sheets, whose bottom edge is the bottom of the phone.
export function FooterScroll({ children, footer, contentContainerStyle, onUndo }: {
  children: ReactNode; footer: ReactNode; contentContainerStyle?: StyleProp<ViewStyle>; onUndo?: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(0);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const area = useRef<ComponentRef<typeof View>>(null);
  const y = useRef(0);

  // Scrolls the field you're typing in into view (after the keyboard and the button have moved)
  const showField = () => {
    setTimeout(() => {
      const field = RNTextInput.State.currentlyFocusedInput();
      if (!field || !area.current) return;
      area.current.measureInWindow((_x, top, _w, height) => {
        field.measureInWindow((_fx, fieldTop, _fw, fieldHeight) => {
          const below = fieldTop + Math.min(fieldHeight, height - 24) - (top + height - 12);
          const above = top + 12 - fieldTop;
          const by = below > 0 ? below : above > 0 && fieldHeight < height - 24 ? -above : 0;
          if (by) scroller.current?.scrollTo({ y: Math.max(0, y.current + by), animated: true });
        });
      });
    }, 60);
  };

  useEffect(() => {
    const move = Keyboard.addListener('keyboardWillChangeFrame', (e) => {
      Keyboard.scheduleLayoutAnimation(e);
      setKeyboard(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY));
    });
    const shown = Keyboard.addListener('keyboardDidShow', showField);
    return () => { move.remove(); shown.remove(); };
  }, []);

  return (
    <View style={{ flex: 1, paddingBottom: keyboard }}>
      <View ref={area} collapsable={false} style={{ flex: 1 }} onFocus={showField}>
        <ScrollView ref={scroller} style={{ flex: 1 }} contentInsetAdjustmentBehavior="never" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          scrollEventThrottle={16} onScroll={(e) => { y.current = e.nativeEvent.contentOffset.y; }} contentContainerStyle={contentContainerStyle}>
          {children}
        </ScrollView>
        {/* Just above the button */}
        <UndoToast aboveTabBar onUndo={onUndo} />
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: keyboard ? 10 : Math.max(insets.bottom, 16), borderTopWidth: 1, borderTopColor: c.glassEdge }}>
        {footer}
      </View>
    </View>
  );
}
