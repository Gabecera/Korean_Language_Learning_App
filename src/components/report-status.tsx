import { View } from 'react-native';

import { useTheme } from '../constants/colors';
import type { ReportStatus } from '../lib/db';
import { STATUS_LABEL } from '../lib/reports';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// A problem report's status as a small pill: Waiting to send · Sent · Looking into it (amber) ·
// Fixed ✓ (green) · Won't fix (gray). No red.
export function ReportStatusPill({ status, sent = true, isNew = false }: { status: ReportStatus; sent?: boolean; isNew?: boolean }) {
  const c = useTheme();
  const look = !sent ? { bg: c.glassChip, edge: c.glassEdge, text: c.textSecondary, label: t('Waiting to send', '보내기 대기 중') }
    : status === 'fixed' ? { bg: c.goodBg, edge: c.goodEdge, text: c.goodText, label: STATUS_LABEL.fixed }
    : status === 'looking' ? { bg: c.amberBg, edge: c.amberEdge, text: c.amberText, label: STATUS_LABEL.looking }
    : { bg: c.glassChip, edge: c.glassEdge, text: c.textSecondary, label: STATUS_LABEL[status] };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ backgroundColor: look.bg, borderWidth: 1, borderColor: look.edge, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.caption, fontFamily: font.semibold, color: look.text }}>{look.label}</Text>
      </View>
      {isNew && <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.drop }}>{t('New', '새 소식')}</Text>}
    </View>
  );
}
