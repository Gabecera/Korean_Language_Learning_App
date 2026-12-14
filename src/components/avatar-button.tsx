import { useEffect, useState } from 'react';
import { ActionSheetIOS, Text } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { getAccount } from '../lib/account';
import { nav } from '../lib/nav';
import { t } from '../lib/i18n';
import { Glass } from './glass/glass';

// The round glass avatar at the top right of Home: opens Progress or Settings.
// Shows the first letter of your name (Settings), else of your backup email, else a person icon.
export function AvatarButton({ name = '' }: { name?: string }) {
  const c = useTheme();
  const [letter, setLetter] = useState('');
  useEffect(() => {
    void getAccount().then((a) => setLetter(a.kind === 'email' ? a.email.charAt(0).toUpperCase() : ''));
  }, []);

  function open() {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: [t('Progress', '진도'), t('Settings', '설정'), t('Cancel', '취소')], cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) nav.push('/progress');
        if (i === 1) nav.push('/settings');
      },
    );
  }

  // your name from Settings first (Home passes it), else the backup email's letter
  const shown = name ? name.charAt(0).toUpperCase() : letter;
  return (
    <Glass radius={20} onPress={open} accessibilityRole="button" accessibilityLabel={t('Progress and settings', '진도와 설정')} hitSlop={6}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {shown
        ? <Text maxFontSizeMultiplier={1.2} style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{shown}</Text>
        : <SymbolView name="person.fill" size={17} tintColor={c.ink} />}
    </Glass>
  );
}
