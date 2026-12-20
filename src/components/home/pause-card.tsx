import { View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { Glass } from '../glass/glass';
import { PathPill } from '../course/course-path';
import { pauseTold } from '../../lib/course-pause';
import { t } from '../../lib/i18n';
import { nav } from '../../lib/nav';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Said once, when a textbook course starts to hold back the other lists' new words (lib/course-pause.ts)
export function PauseCard({ q, onChange }: { q: { groupId: string; name: string }; onChange: () => void }) {
  const c = useTheme();
  const seen = () => { pauseTold(q.groupId); onChange(); };
  return (
    <Glass radius={22} blur={false} style={{ padding: 16, gap: 10 }}>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.small, color: c.ink }}>
        {t(`New words from your other lists wait until ${q.name} ends. Their reviews go on.`, `${q.name} 과정이 끝날 때까지 다른 목록의 새 단어는 쉬어요. 복습은 계속 나와요.`)}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <PathPill icon="checkmark" label={t('OK', '확인')} onPress={seen} />
        <PathPill icon="slider.horizontal.3" label={t('Change', '바꾸기')} accessibilityLabel={t('Change this in Course settings', '과정 설정에서 바꾸기')}
          onPress={() => { seen(); nav.push({ pathname: '/course-settings', params: { group: q.groupId } }); }} />
      </View>
    </Glass>
  );
}
