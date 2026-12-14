import { ActionSheetIOS, Pressable, Text, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import { chooseMakeup, markDayAway, notNowMakeup, SPREAD_NIGHTS, type Makeup } from '../../lib/makeup';
import { nav } from '../../lib/nav';
import { t } from '../../lib/i18n';
import { capsule } from '../glass/form';
import { Glass } from '../glass/glass';

// "You missed Tuesday. Make it up?" (Batch 6, lib/makeup.ts): a quiet card under Home's Next card.
// Make up now · Spread over 3 nights · Mark as away · Not now. Progress's missed column opens the same
// choices as an action sheet (makeupSheet).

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

export function MakeupCard({ m, onChange }: { m: Makeup; onChange: () => void }) {
  const c = useTheme();
  const cap = capsule(c);
  return (
    <Glass style={{ padding: 16, gap: 10 }}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: c.ink }}>
        {m.plan === 'now' ? t(`Finish making up ${m.name}?`, `${m.name} 보충을 마칠까요?`) : t(`You missed ${m.name}. Make it up?`, `${m.name}을 빠졌어요. 보충할까요?`)}
      </Text>
      <Text style={{ fontSize: 13, color: c.textSecondary }}>
        {t(`${m.left.length} ${m.left.length === 1 ? 'card' : 'cards'} that were due that day, shakiest first. It counts for your streak this week.`,
          `그날 복습할 카드 ${m.left.length}장, 불안한 단어부터. 이번 주 연속 기록에 포함돼요.`)}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pressable onPress={() => startMakeup(m)} accessibilityRole="button" style={(s) => ({ ...cap(s), minHeight: 44, flexGrow: 1 })}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{t(`Make up ${m.name} · ${m.minutes} min`, `${m.name} 보충 · ${m.minutes}분`)}</Text>
        </Pressable>
        {m.plan === null && (
          <Pressable onPress={() => { spreadMakeup(m); onChange(); }} accessibilityRole="button" style={(s) => ({ ...cap(s), minHeight: 44, flexGrow: 1 })}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>{t(`Spread over ${SPREAD_NIGHTS} nights · ${m.perNight} min each`, `${SPREAD_NIGHTS}일에 나눠서 · 하루 ${m.perNight}분`)}</Text>
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Pressable onPress={() => { markDayAway(m.day); onChange(); }} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>{t('Was sick or traveling? ', '아팠거나 여행 중이었나요? ')}<Text style={{ fontWeight: '700', color: c.ink }}>{t('Mark as away', '자리 비움 표시')}</Text></Text>
        </Pressable>
        <Pressable onPress={() => { notNowMakeup(); onChange(); }} accessibilityRole="button" hitSlop={8}>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>{t('Not now', '나중에')}</Text>
        </Pressable>
      </View>
    </Glass>
  );
}
