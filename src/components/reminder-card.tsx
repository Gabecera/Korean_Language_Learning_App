import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, Switch, View } from 'react-native';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import type { useTheme } from '../constants/colors';
import { capsule, glassCard, glassInput } from './glass/form';
import { changeReminder, hasPermission, turnOn } from '../lib/reminder';
import { getReminder } from '../lib/reminder-plan';
import { t } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Settings → REMINDER: on/off, the time, and the optional "After I…" habit it starts with. When iPhone
// notifications are off, one line says so with a button to iPhone Settings.
export function ReminderCard({ c }: { c: ReturnType<typeof useTheme> }) {
  const [r, setR] = useState(() => getReminder());
  const [after, setAfter] = useState(r.after);
  const [allowed, setAllowed] = useState(true);

  // Looked up again when you come back from iPhone Settings
  const check = useCallback(() => { void hasPermission().then(setAllowed, () => {}); }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, [check]);

  function toggle(on: boolean) {
    setR({ ...r, on });
    if (on) void turnOn(r.time).then(check, check);
    else changeReminder({ on: false, asked: true });
  }
  function setTime(d: Date) {
    const time = d.getHours() * 60 + d.getMinutes();
    setR((x) => ({ ...x, time }));
    changeReminder({ time });
  }
  const saveAfter = () => changeReminder({ after: after.trim() });
  const row = { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 } as const;

  return (
    <View style={{ ...glassCard(c), gap: 10 }}>
      <View style={row}>
        <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Daily reminder', '매일 알림')}</Text>
        <Switch value={r.on} accessibilityLabel={t('Daily reminder', '매일 알림')} onValueChange={toggle} />
      </View>
      {r.on && !allowed && (
        <View style={{ gap: 8 }}>
          <Text style={{ ...textStyle.note, color: c.amberText }}>{t('Notifications are off on this iPhone.', '이 iPhone에서 알림이 꺼져 있어요.')}</Text>
          <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), minHeight: 40 })}>
            <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Open iPhone Settings', 'iPhone 설정 열기')}</Text>
          </Pressable>
        </View>
      )}
      {r.on && (
        <>
          <View style={row}>
            <Text style={{ ...textStyle.small, color: c.ink, flexShrink: 1 }}>{t('Time', '시간')}</Text>
            <Host matchContents>
              <DatePicker selection={new Date(2000, 0, 1, Math.floor(r.time / 60), r.time % 60)} displayedComponents={['hourAndMinute']} onDateChange={setTime} />
            </Host>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ ...textStyle.small, color: c.ink }}>{t('After I…', '무엇을 한 후에')} <Text style={{ color: c.textSecondary }}>{t('· optional', '· 선택')}</Text></Text>
            <TextInput value={after} onChangeText={setAfter} onEndEditing={saveAfter} onSubmitEditing={saveAfter}
              placeholder={t('brush my teeth', '양치')} placeholderTextColor={c.muted} returnKeyType="done" autoCapitalize="none" maxLength={40}
              accessibilityLabel={t('After I… (optional)', '무엇을 한 후에 (선택)')}
              style={{ ...glassInput(c), ...textStyle.small, paddingVertical: 10 }} />
          </View>
        </>
      )}
      <Text style={{ ...textStyle.note, color: c.textSecondary }}>
        {t('One a day, only when words are due. None once you’ve finished for the day, or on away days.', '하루에 한 번, 복습할 단어가 있을 때만 알려 줘요. 그날 할 일을 끝냈거나 자리를 비운 날에는 오지 않아요.')}
      </Text>
    </View>
  );
}
