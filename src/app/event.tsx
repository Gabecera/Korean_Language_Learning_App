import { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { chipStyle, chipText, CloseButton, glassCard, glassInput } from '../components/glass/form';
import { getCourseSettings } from '../lib/course-settings';
import { AWAY_NAMES, EVENT_KINDS, addEvent, hasEndDate, deleteEvent, eventLabel, getEvent, updateEvent, type EventInput, type EventKind } from '../lib/events';
import { dayStart } from '../lib/exams';
import { nav } from '../lib/nav';
import { isKo, t } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Add or edit a project / presentation (review waves Part 5): /event?group=<id>&kind=presentation (new)
// or /event?group=<id>&id=<event id>. The nights before it are busy nights (lighter vocab).
// kind=away (bot findings Batch 2): Sick / Trip, From and Until; those days don't break the streak.
// kind=break (study schedule Batch 8): School break, From and Until; no new words or homework in this course.

export default function EventScreen() {
  const c = useTheme();
  const { group: groupId, id, kind: startKind } = useLocalSearchParams<{ group: string; id?: string; kind?: string }>();
  const [existing] = useState(() => (id ? getEvent(id) : null));
  const [draft, setDraft] = useState<EventInput>(() => {
    if (existing) return { kind: existing.kind, name: existing.name, date: existing.date, endDate: existing.endDate };
    if (startKind === 'away') {
      const today = dayStart(Date.now());
      return { kind: 'away', name: AWAY_NAMES[0], date: today, endDate: today };
    }
    if (startKind === 'break') {
      const today = dayStart(Date.now());
      return { kind: 'break', name: t('School break', '방학'), date: today, endDate: dayStart(today + 14.5 * 86_400_000) };
    }
    const kind: EventKind = startKind === 'project' ? 'project' : 'presentation';
    return { kind, name: eventLabel(kind), date: dayStart(Date.now() + 7 * 86_400_000) };
  });
  const away = draft.kind === 'away';
  const isBreak = draft.kind === 'break';
  const ranged = hasEndDate(draft.kind);
  const [nights] = useState(() => getCourseSettings(groupId).busyNights);
  const set = (patch: Partial<EventInput>) => setDraft((d) => ({ ...d, ...patch }));

  const label = { ...typography.label, color: c.muted } as const;
  const card = glassCard(c);
  const note = { ...textStyle.note, color: c.textSecondary } as const;

  function save() {
    if (!draft.name.trim()) return;
    if (existing) updateEvent(existing.id, draft);
    else addEvent(groupId, draft);
    nav.back();
  }

  function remove() {
    if (!existing) return;
    Alert.alert(t(`Delete ${existing.name}?`, `${existing.name}을(를) 삭제할까요?`),
      away ? t('These days count as normal days again.', '이 날들은 다시 평소처럼 계산돼요.')
        : isBreak ? t('New words and homework come back for this course.', '이 과정의 새 단어와 숙제가 다시 나와요.') : t('Its busy nights go back to normal.', '바쁜 밤이 다시 평소대로 돌아가요.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Delete', '삭제'), style: 'destructive', onPress: () => { deleteEvent(existing.id); nav.back(); } },
    ]);
  }

  return (
    <AuroraBackground>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, color: c.ink }}>{away ? (existing ? t('Edit away days', '자리 비움 수정') : t('New away days', '새 자리 비움'))
          : isBreak ? (existing ? t('Edit school break', '방학 수정') : t('New school break', '새 방학'))
          : isKo() ? `${existing ? '' : '새 '}${eventLabel(draft.kind)}${existing ? ' 수정' : ''}` : `${existing ? 'Edit' : 'New'} ${eventLabel(draft.kind).toLowerCase()}`}</Text>
        <CloseButton c={c} onPress={() => nav.back()} label={t('Close without saving', '저장하지 않고 닫기')} />
      </View>

      <Text style={label}>{t('NAME', '이름')}</Text>
      {away && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {AWAY_NAMES.map((n) => {
            const on = draft.name === n;
            return (
              <Pressable key={n} onPress={() => set({ name: n })} accessibilityState={{ selected: on }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, ...chipStyle(c, on) }}>
                <Text style={chipText(c, on)}>{n}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <TextInput value={draft.name} onChangeText={(name) => set({ name })} placeholder={away ? t('For example “Sick”', '예: “병가”') : isBreak ? t('For example “Winter break”', '예: “겨울방학”') : t('For example “Group presentation”', '예: “조별 발표”')}
        placeholderTextColor={c.muted} returnKeyType="done" style={glassInput(c)} />

      {!ranged && <Text style={label}>{t('KIND', '종류')}</Text>}
      {!ranged && <View style={{ flexDirection: 'row', gap: 8 }}>
        {EVENT_KINDS.filter((k) => !hasEndDate(k.value)).map((k) => {
          const on = draft.kind === k.value;
          return (
            <Pressable key={k.value} onPress={() => set({ kind: k.value })} accessibilityState={{ selected: on }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, ...chipStyle(c, on) }}>
              <Text style={chipText(c, on)}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>}

      {ranged ? (
        <>
          <Text style={label}>{t('FROM', '시작')}</Text>
          <View style={card}>
            <Host matchContents>
              <DatePicker selection={new Date(draft.date)} displayedComponents={['date']}
                onDateChange={(d) => {
                  const date = dayStart(d.getTime());
                  set({ date, endDate: Math.max(date, draft.endDate ?? date) });
                }} />
            </Host>
          </View>
          <Text style={label}>{t('UNTIL', '끝')}</Text>
          <View style={card}>
            <Host matchContents>
              <DatePicker selection={new Date(draft.endDate ?? draft.date)} displayedComponents={['date']}
                range={{ start: new Date(draft.date) }}
                onDateChange={(d) => set({ endDate: Math.max(draft.date, dayStart(d.getTime())) })} />
            </Host>
            <Text style={note}>{isBreak
              ? t('No new words and no homework from this course. Reviews keep going; if every course is on a break, about 6 minutes a night.', '이 과정은 새 단어와 숙제가 없어요. 복습은 계속돼요. 모든 과정이 방학이면 하룻밤에 6분 정도예요.')
              : t('These days don’t break your streak. Nothing else changes.', '이 날들은 연속 기록을 끊지 않아요. 다른 건 바뀌지 않아요.')}</Text>
          </View>
        </>
      ) : (<>
      <Text style={label}>{t('DATE', '날짜')}</Text>
      <View style={card}>
        <Host matchContents>
          <DatePicker selection={new Date(draft.date)} displayedComponents={['date']}
            onDateChange={(d) => set({ date: dayStart(d.getTime()) })} />
        </Host>
        <Text style={note}>
          {nights === 0
            ? t('Busy nights are off for this course (Course settings).', '이 과정은 바쁜 밤이 꺼져 있어요 (과정 설정).')
            : t(`The ${nights === 1 ? 'night' : `${nights} nights`} before it ${nights === 1 ? 'is a busy night' : 'are busy nights'}: lighter vocab (tricky-now words only) and no writing. The weekend after, a Catch-up is offered.`,
              `이 일정 전 ${nights}일 밤은 바쁜 밤이에요: 단어는 가볍게(지금 어려운 단어만), 글쓰기는 없어요. 그다음 주말에 따라잡기를 제안해요.`)}
        </Text>
      </View>
      </>)}

      <GlowButton label={existing ? t('Save', '저장') : away ? t('Add away days', '자리 비움 추가') : isBreak ? t('Add school break', '방학 추가') : t(`Add ${eventLabel(draft.kind).toLowerCase()}`, `${eventLabel(draft.kind)} 추가`)} onPress={save} disabled={!draft.name.trim()} />
      {existing && (
        <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.amberText }}>{t('Delete', '삭제')}</Text>
        </Pressable>
      )}
    </ScrollView>
    </AuroraBackground>
  );
}
