import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { SymbolView } from 'expo-symbols';

import { typography, useTheme } from '../constants/colors';
import { Glass } from './glass/glass';
import { masteryOffer, skipMasteryToday } from '../lib/mastery';
import { nav } from '../lib/nav';
import { t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "Real-speech check · 3 ready": the optional step after Today's review (done screen) and on Home.
// Glass card (Part 3). Only shows when today's checks have their clips on the phone. Never blocks anything.
// replace: open the checks in place of this screen (the review done screen) instead of on top.
export function MasteryStep({ replace = false }: { replace?: boolean }) {
  const c = useTheme();
  const [hidden, setHidden] = useState(false);
  const offer = hidden ? null : masteryOffer();
  if (!offer) return null;
  const n = offer.ids.length;
  const go = () => (replace ? nav.replace : nav.push)({ pathname: '/mastery', params: { ids: offer.ids.join(','), from: 'queue' } });
  return (
    <Glass blur={false} radius={26} style={{ padding: 16, gap: 8, alignSelf: 'stretch' }}>
      <Text style={{ ...typography.label, color: c.muted }}>{t('Optional', '선택')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <SymbolView name="headphones" size={18} tintColor={c.good} />
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, color: c.ink }}>{t(`Real-speech check · ${n} ready`, `실제 말하기 듣기 · ${n}개 준비됨`)}</Text>
      </View>
      <Text style={{ ...textStyle.small, color: c.textSecondary }}>
        {t(`Hear ${n === 1 ? 'a word' : `${n} words`} in a new dialogue and write the gist. About ${offer.minutes} min.`,
          `새 대화에서 단어 ${n}개를 듣고 요지를 써 보세요. 약 ${offer.minutes}분.`)}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <Pressable onPress={go} accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge, opacity: pressed ? 0.75 : 1 })}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Start', '시작')}</Text>
        </Pressable>
        <Pressable onPress={() => { skipMasteryToday(); setHidden(true); }} accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Not today', '오늘은 안 할게요')}</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
