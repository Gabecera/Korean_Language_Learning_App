import { SymbolView } from 'expo-symbols';
import { ActionSheetIOS, Pressable } from 'react-native';

import { useTheme } from '../../constants/colors';
import { chooseMakeup, markDayAway, SPREAD_NIGHTS, type Makeup } from '../../lib/makeup';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// Make-ups (Batch 6, lib/makeup.ts). Home / Tonight: one line for a missed day spread over 3 nights (study schedule
// Batch 5; the old "Make it up?" card is gone). Progress's missed column opens the choices as an action sheet
// (makeupSheet).

export function startMakeup(m: Makeup) {
  chooseMakeup(m.day, 'now');
  nav.push({ pathname: '/review', params: { group: 'all', mode: 'makeup', day: String(m.day) } });
}

export function spreadMakeup(m: Makeup) {
  chooseMakeup(m.day, 'spread');
}

export function makeupSheet(m: Makeup, after: () => void) {
  ActionSheetIOS.showActionSheetWithOptions({
    title: t(`You missed ${m.name}. Make it up?`, `${m.name}을 빠졌어요. 보충할까요?`),
    message: t(`${m.left.length} ${m.left.length === 1 ? 'card' : 'cards'} that were due that day.`, `그날 복습할 카드 ${m.left.length}장`),
    options: [t(`Make up ${m.name} · ${m.minutes} min`, `${m.name} 보충 · ${m.minutes}분`), t(`Spread over ${SPREAD_NIGHTS} nights · ${m.perNight} min each`, `${SPREAD_NIGHTS}일에 나눠서 · 하루 ${m.perNight}분`), t('Mark as away (sick or traveling)', '자리 비움으로 표시 (아프거나 여행)'), t('Cancel', '취소')],
    cancelButtonIndex: 3,
  }, (i) => {
    if (i === 0) startMakeup(m);
    else if (i === 1) spreadMakeup(m);
    else if (i === 2) markDayAway(m.day);
    after();
  });
}

// One line (study schedule Batch 5): a lone missed day is spread over 3 nights by itself. On Home while tonight
// isn't done, then on the Tonight screen.
// Tap = make it up now, or mark the day as away.
export function MakeupLine({ m, onChange }: { m: Makeup; onChange: () => void }) {
  const c = useTheme();
  const open = () => ActionSheetIOS.showActionSheetWithOptions({
    title: t(`${m.name} is spread over ${SPREAD_NIGHTS} nights`, `${m.name}을 ${SPREAD_NIGHTS}일에 나눠서 해요`),
    message: t(`${m.left.length} ${m.left.length === 1 ? 'card' : 'cards'} left from that day, inside tonight's review time.`, `그날 카드 ${m.left.length}장 남았어요. 오늘 복습 시간 안에서 해요.`),
    options: [t(`Make it up now · ${m.minutes} min`, `지금 보충 · ${m.minutes}분`), t('Mark as away (sick or traveling)', '자리 비움으로 표시 (아프거나 여행)'), t('Cancel', '취소')],
    cancelButtonIndex: 2,
  }, (i) => {
    if (i === 0) startMakeup(m);
    else if (i === 1) markDayAway(m.day);
    onChange();
  });
  return (
    <Pressable onPress={open} accessibilityRole="button" hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 }}>
      <SymbolView name="calendar" size={14} tintColor={c.textSecondary} />
      <Text maxFontSizeMultiplier={1.3} style={{ ...textStyle.note, color: c.textSecondary, flexShrink: 1, textAlign: 'center' }}>
        {t(`${m.name}’s missed cards: a few each night · +${m.perNight} min`, `${m.name}에 못 한 카드: 매일 밤 조금씩 · +${m.perNight}분`)}
      </Text>
    </Pressable>
  );
}
