import { useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../constants/colors';
import { getAccount } from '../lib/account';
import { nav } from '../lib/nav';
import { t } from '../lib/i18n';
import { Glass } from './glass/glass';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// The round glass avatar at the top right of Home: opens Profile (streak, Progress, Settings).
// Shows the first letter of your name (Settings), else of your backup email, else a person icon.
export function AvatarButton({ name = '' }: { name?: string }) {
  const c = useTheme();
  const [letter, setLetter] = useState('');
  useEffect(() => {
    void getAccount().then((a) => setLetter(a.kind === 'email' ? a.email.charAt(0).toUpperCase() : ''));
  }, []);

  // Profile: your streak calendar + Progress and Settings (it was a two-item menu before Dec 14)
  const open = () => nav.push('/profile');

  // your name from Settings first (Home passes it), else the backup email's letter
  const shown = name ? name.charAt(0).toUpperCase() : letter;
  return (
    <Glass radius={20} onPress={open} accessibilityRole="button" accessibilityLabel={t('Profile', '프로필')} hitSlop={6}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {shown
        ? <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{shown}</Text>
        : <SymbolView name="person.fill" size={17} tintColor={c.ink} />}
    </Glass>
  );
}
