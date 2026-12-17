import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { typography, useTheme, type Theme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, glassCard } from '../components/glass/form';
import { Flame } from '../components/home/header-pills';
import { getAccount } from '../lib/account';
import { isKo, locale, t } from '../lib/i18n';
import { nav } from '../lib/nav';
import { getUserName, getUserNameKo } from '../lib/settings';
import { firstStreakKey, recentWeeks, streak, type DayKind, type WeekDay } from '../lib/streak';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Profile (Dec 14; a modal from the avatar on Home, which used to open a Progress / Settings menu):
// your letter and name, the streak with a calendar of the last 8 weeks, and buttons to Progress and
// Settings. The calendar is the streak's own rule (lib/streak.ts): studied, made up later, the week's
// free rest day, away, not studied. Nothing is drawn as a failure: a day you didn't study is just an
// empty circle, like the streak pill never shows anything negative.

const WEEKS = 8;

function load() {
  return { streak: streak(), weeks: recentWeeks(WEEKS), first: firstStreakKey() };
}

export default function ProfileScreen() {
  const c = useTheme();
  const [data, setData] = useState(load);
  const [email, setEmail] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    setData(load());
    void getAccount().then((a) => setEmail(a.kind === 'email' ? a.email : null));
  }, []));

  const name = (isKo() && getUserNameKo()) || getUserName();
  const letter = (name || email || '').charAt(0).toUpperCase();
  const s = data.streak;
  const studiedIn = data.weeks.flat().filter((d) => d.kind === 'done' || d.kind === 'madeUp').length;

  return (
    <AuroraBackground variant="session">
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>

        {/* You */}
        <View style={{ alignItems: 'center', gap: 8, marginTop: -8 }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge, boxShadow: c.glassShadow }}>
            {letter
              ? <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.word, color: c.ink }}>{letter}</Text>
              : <SymbolView name="person.fill" size={36} tintColor={c.ink} />}
          </View>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>
            {name || t('Your profile', '내 프로필')}
          </Text>
          {email && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`Backed up to ${email}`, `${email}에 백업됨`)}</Text>}
        </View>

        {/* Streak */}
        <View style={[glassCard(c), { gap: 14 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Flame size={30} />
              <View>
                <Text style={{ ...textStyle.title, color: c.ink, fontVariant: ['tabular-nums'] }}>{s.days}</Text>
                <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('day streak', '일 연속')}</Text>
              </View>
            </View>
            <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.glassEdge }} />
            <View>
              <Text style={{ ...textStyle.heading, color: c.ink, fontVariant: ['tabular-nums'] }}>{s.longest}</Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('longest', '최장 기록')}</Text>
            </View>
            <View>
              <Text style={{ ...textStyle.heading, color: c.ink, fontVariant: ['tabular-nums'] }}>{studiedIn}</Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`days in ${WEEKS} weeks`, `${WEEKS}주 중 공부한 날`)}</Text>
            </View>
          </View>

          <StreakCalendar weeks={data.weeks} first={data.first} c={c} />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Key c={c} kind="done" text={t('Studied', '공부함')} />
            <Key c={c} kind="madeUp" text={t('Made up', '보충함')} />
            <Key c={c} kind="rest" text={t('Rest day', '쉬는 날')} />
            <Key c={c} kind="away" text={t('Away', '자리 비움')} />
          </View>
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>
            {t('A day counts when your waves or homework are done. One rest day a week never breaks the streak, and away days are skipped.',
              '복습 웨이브나 숙제를 끝내면 하루로 세요. 일주일에 하루는 쉬어도 끊기지 않고, 자리 비움인 날은 건너뛰어요.')}
            {s.restUsed ? t(' This week’s rest day is used.', ' 이번 주 쉬는 날은 이미 썼어요.') : ''}
          </Text>
        </View>

        {/* Where to go */}
        <View style={{ gap: 10 }}>
          <Row c={c} icon="chart.bar.fill" title={t('Progress', '진도')} sub={t('This week, your words, voices, exams', '이번 주, 내 단어, 목소리, 시험')} onPress={() => nav.push('/progress')} />
          <Row c={c} icon="gearshape.fill" title={t('Settings', '설정')} sub={t('Backup, language, daily limits', '백업, 언어, 하루 한도')} onPress={() => nav.push('/settings')} />
        </View>
      </ScrollView>
    </AuroraBackground>
  );
}

// 8 rows (weeks, oldest at the top) × Mon..Sun. Today has a ring.
function StreakCalendar({ weeks, first, c }: { weeks: WeekDay[][]; first: number | null; c: Theme }) {
  const heads = (weeks[weeks.length - 1] ?? []).map((d) => new Date(d.day).toLocaleDateString(locale(), { weekday: 'narrow' }));
  const shown = (d: WeekDay): DayKind | 'blank' => (first === null || d.key < first) && d.kind !== 'away' && d.kind !== 'today' ? 'blank' : d.kind;
  const describe = (k: DayKind | 'blank') =>
    k === 'done' ? t('studied', '공부함') : k === 'madeUp' ? t('made up', '보충함') : k === 'rest' ? t('rest day', '쉬는 날')
      : k === 'away' ? t('away', '자리 비움') : k === 'today' ? t('today', '오늘') : k === 'future' || k === 'blank' ? '' : t('not studied', '공부 안 함');
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row' }}>
        {heads.map((h, i) => (
          <Text key={i} maxFontSizeMultiplier={1.2} style={{ ...textStyle.caption, flex: 1, textAlign: 'center', color: c.muted }}>{h}</Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0].key} style={{ flexDirection: 'row' }}
          accessible accessibilityLabel={t(`Week of ${new Date(week[0].day).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}: `, `${new Date(week[0].day).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })} 주: `)
            + week.filter((d) => describe(shown(d))).map((d) => `${new Date(d.day).toLocaleDateString(locale(), { weekday: 'short' })} ${describe(shown(d))}`).join(', ')}>
          {week.map((d) => (
            <View key={d.key} style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }}>
              <Dot c={c} kind={shown(d)} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const SIZE = 22;

function Dot({ c, kind }: { c: Theme; kind: DayKind | 'blank' }) {
  const base = { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center' as const, justifyContent: 'center' as const };
  switch (kind) {
    case 'done':
      return <View style={[base, { backgroundColor: c.good }]}><SymbolView name="checkmark" size={11} weight="bold" tintColor={c.onGood} /></View>;
    case 'madeUp':
      return <View style={[base, { borderWidth: 2.5, borderColor: c.good }]}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.good }} /></View>;
    case 'rest':
      return <View style={[base, { borderWidth: 2, borderColor: c.drop }]}><SymbolView name="moon.fill" size={10} tintColor={c.drop} /></View>;
    case 'away':
      return <View style={[base, { backgroundColor: c.glassChip }]}><SymbolView name="airplane" size={10} tintColor={c.muted} /></View>;
    case 'today':
      return <View style={[base, { borderWidth: 2, borderColor: c.ink }]} />;
    case 'missed':
      return <View style={[base, { borderWidth: 1.5, borderColor: c.glassEdge }]} />;
    default: // future, or before you started
      return <View style={[base, { width: 6, height: 6, backgroundColor: c.glassEdge }]} />;
  }
}

function Key({ c, kind, text }: { c: Theme; kind: DayKind; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ transform: [{ scale: 0.75 }] }}><Dot c={c} kind={kind} /></View>
      <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{text}</Text>
    </View>
  );
}

function Row({ c, icon, title, sub, onPress }: { c: Theme; icon: SFSymbol; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [glassCard(c), { flexDirection: 'row', alignItems: 'center', gap: 14, opacity: pressed ? 0.7 : 1 }]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassChip, borderWidth: 1, borderColor: c.glassEdge }}>
        <SymbolView name={icon} size={18} tintColor={c.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{title}</Text>
        <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{sub}</Text>
      </View>
      <SymbolView name="chevron.right" size={13} tintColor={c.muted} />
    </Pressable>
  );
}
