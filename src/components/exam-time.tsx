import { Switch, View } from 'react-native';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { useTheme } from '../constants/colors';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// An exam's optional time of day (bot findings, Batch 1): a "Has a time" switch and, when on, an
// hour-and-minute picker. value = minutes after midnight (19:00 = 1140) or null. Used by the exam
// screen and the + → Add quiz sheet. Home asks about missed words from that time (without one,
// from 4 AM the next day).
export const DEFAULT_EXAM_TIME = 10 * 60;

export function ExamTimeRow({ value, onChange }: { value: number | null; onChange: (minutes: number | null) => void }) {
  const c = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text style={{ ...textStyle.small, color: c.ink }}>{t('Has a time', '시간 지정')}</Text>
        <Switch value={value !== null} accessibilityLabel={t('Has a time', '시간 지정')}
          onValueChange={(on) => onChange(on ? DEFAULT_EXAM_TIME : null)} />
      </View>
      {value !== null && (
        <Host matchContents>
          <DatePicker selection={new Date(2000, 0, 1, Math.floor(value / 60), value % 60)} displayedComponents={['hourAndMinute']}
            onDateChange={(d) => onChange(d.getHours() * 60 + d.getMinutes())} />
        </Host>
      )}
    </View>
  );
}
