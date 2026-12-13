import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { chipStyle, chipText, CloseButton, glassCard, glassInput } from '../components/glass/form';
import { getCourseSettings } from '../lib/course-settings';
import { AWAY_NAMES, EVENT_KINDS, addEvent, deleteEvent, eventLabel, getEvent, updateEvent, type EventInput, type EventKind } from '../lib/events';
import { dayStart } from '../lib/exams';
import { nav } from '../lib/nav';

// Add or edit a project / presentation (review waves Part 5): /event?group=<id>&kind=presentation (new)
// or /event?group=<id>&id=<event id>. The nights before it are busy nights (lighter vocab).
// kind=away (bot findings Batch 2): Sick / Trip, From and Until; those days don't break the streak.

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
    const kind: EventKind = startKind === 'project' ? 'project' : 'presentation';
    return { kind, name: eventLabel(kind), date: dayStart(Date.now() + 7 * 86_400_000) };
  });
  const away = draft.kind === 'away';
  const [nights] = useState(() => getCourseSettings(groupId).busyNights);
  const set = (patch: Partial<EventInput>) => setDraft((d) => ({ ...d, ...patch }));

  const label = { ...typography.label, color: c.muted } as const;
  const card = glassCard(c);
  const note = { fontSize: 13, color: c.textSecondary } as const;

  function save() {
    if (!draft.name.trim()) return;
    if (existing) updateEvent(existing.id, draft);
    else addEvent(groupId, draft);
    nav.back();
  }

  function remove() {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, away ? 'These days count as normal days again.' : 'Its busy nights go back to normal.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteEvent(existing.id); nav.back(); } },
    ]);
  }

  return (
    <AuroraBackground>
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, fontSize: 28, color: c.ink }}>{away ? (existing ? 'Edit away days' : 'New away days') : `${existing ? 'Edit' : 'New'} ${eventLabel(draft.kind).toLowerCase()}`}</Text>
        <CloseButton c={c} onPress={() => nav.back()} label="Close without saving" />
      </View>

      <Text style={label}>NAME</Text>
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
      <TextInput value={draft.name} onChangeText={(name) => set({ name })} placeholder={away ? 'For example “Sick”' : 'For example “Group presentation”'}
        placeholderTextColor={c.muted} returnKeyType="done" style={glassInput(c)} />

      {!away && <Text style={label}>KIND</Text>}
      {!away && <View style={{ flexDirection: 'row', gap: 8 }}>
        {EVENT_KINDS.filter((k) => k.value !== 'away').map((k) => {
          const on = draft.kind === k.value;
          return (
            <Pressable key={k.value} onPress={() => set({ kind: k.value })} accessibilityState={{ selected: on }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, ...chipStyle(c, on) }}>
              <Text style={chipText(c, on)}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>}

      {away ? (
        <>
          <Text style={label}>FROM</Text>
          <View style={card}>
            <Host matchContents>
              <DatePicker selection={new Date(draft.date)} displayedComponents={['date']}
                onDateChange={(d) => {
                  const date = dayStart(d.getTime());
                  set({ date, endDate: Math.max(date, draft.endDate ?? date) });
                }} />
            </Host>
          </View>
          <Text style={label}>UNTIL</Text>
          <View style={card}>
            <Host matchContents>
              <DatePicker selection={new Date(draft.endDate ?? draft.date)} displayedComponents={['date']}
                range={{ start: new Date(draft.date) }}
                onDateChange={(d) => set({ endDate: Math.max(draft.date, dayStart(d.getTime())) })} />
            </Host>
            <Text style={note}>These days don’t break your streak. Nothing else changes.</Text>
          </View>
        </>
      ) : (<>
      <Text style={label}>DATE</Text>
      <View style={card}>
        <Host matchContents>
          <DatePicker selection={new Date(draft.date)} displayedComponents={['date']}
            onDateChange={(d) => set({ date: dayStart(d.getTime()) })} />
        </Host>
        <Text style={note}>
          {nights === 0
            ? 'Busy nights are off for this course (Course settings).'
            : `The ${nights === 1 ? 'night' : `${nights} nights`} before it ${nights === 1 ? 'is a busy night' : 'are busy nights'}: lighter vocab (tricky-now words only) and no writing. The weekend after, a Catch-up is offered.`}
        </Text>
      </View>
      </>)}

      <GlowButton label={existing ? 'Save' : away ? 'Add away days' : `Add ${eventLabel(draft.kind).toLowerCase()}`} onPress={save} disabled={!draft.name.trim()} />
      {existing && (
        <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.amberText }}>Delete</Text>
        </Pressable>
      )}
    </ScrollView>
    </AuroraBackground>
  );
}
