import { useEffect, useState } from 'react';
import { ActionSheetIOS, Pressable, Text } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { getAccount } from '../lib/account';
import { nav } from '../lib/nav';

// The round avatar at the top right of Home: opens Progress or Settings.
// Shows the first letter of your backup email, or a person icon before you've added one.
export function AvatarButton() {
  const c = useTheme();
  const [letter, setLetter] = useState('');
  useEffect(() => {
    void getAccount().then((a) => setLetter(a.kind === 'email' ? a.email.charAt(0).toUpperCase() : ''));
  }, []);

  function open() {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Progress', 'Settings', 'Cancel'], cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) nav.push('/progress');
        if (i === 1) nav.push('/settings');
      },
    );
  }

  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel="Progress and settings" hitSlop={6}
      style={({ pressed }) => ({
        width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border,
        alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1,
      })}>
      {letter
        ? <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{letter}</Text>
        : <SymbolView name="person.fill" size={17} tintColor={c.ink} />}
    </Pressable>
  );
}
