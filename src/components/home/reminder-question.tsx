import { useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { capsule } from '../glass/form';
import { changeReminder, turnOn } from '../../lib/reminder';
import { timeLabel } from '../../lib/reminder-plan';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// On Home's Done card, once ever, the first night that's finished: "Remind you every day at 7:30 PM?" (the time
// you started tonight). The iPhone's own permission prompt comes only after Yes. Either answer = never asked again.
export function ReminderQuestion({ time }: { time: number }) {
  const c = useTheme();
  const [answer, setAnswer] = useState<'yes' | 'no' | null>(null);
  const at = timeLabel(time);

  function yes() {
    setAnswer('yes');
    void turnOn(time).then((ok) => {
      if (ok) return;
      Alert.alert(t('Notifications are off', '알림이 꺼져 있어요'), t('Turn them on in iPhone Settings and your reminder will start.', 'iPhone 설정에서 알림을 켜면 시작돼요.'), [
        { text: t('Not now', '나중에'), style: 'cancel' },
        { text: t('iPhone Settings', 'iPhone 설정'), onPress: () => void Linking.openSettings() },
      ]);
    }, () => {});
  }
  function no() {
    changeReminder({ asked: true });
    setAnswer('no');
  }

  if (answer === 'no') return null;
  return (
    <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.glassEdge }}>
      <Text maxFontSizeMultiplier={1.5} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, color: c.ink, textAlign: 'center' }}>
        {answer === 'yes' ? t(`Every day at ${at}. You can change it in Settings.`, `매일 ${at}에 알려 드릴게요. 설정에서 바꿀 수 있어요.`) : t(`Remind you every day at ${at}?`, `매일 ${at}에 알려 드릴까요?`)}
      </Text>
      {answer === null && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable onPress={yes} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), flex: 1, borderColor: c.goodEdge, minHeight: 44 })}>
            <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Yes', '네')}</Text>
          </Pressable>
          <Pressable onPress={no} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), flex: 1, minHeight: 44 })}>
            <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('No thanks', '괜찮아요')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
