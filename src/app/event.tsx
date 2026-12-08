import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { DatePicker, Host } from '@expo/ui/swift-ui';

import { useTheme } from '../constants/colors';
import { getCourseSettings } from '../lib/course-settings';
import { EVENT_KINDS, addEvent, deleteEvent, eventLabel, getEvent, updateEvent, type EventInput, type EventKind } from '../lib/events';
import { dayStart } from '../lib/exams';
import { nav } from '../lib/nav';

// Add or edit a project / presentation (review waves Part 5): /event?group=<id>&kind=presentation (new)
// or /event?group=<id>&id=<event id>. The nights before it are busy nights (lighter vocab).

export default function EventScreen() {
  const c = useTheme();
  const { group: groupId, id, kind: startKind } = useLocalSearchParams<{ group: string; id?: string; kind?: string }>();
  const [existing] = useState(() => (id ? getEvent(id) : null));
  const [draft, setDraft] = useState<EventInput>(() => {
    if (existing) return { kind: existing.kind, name: existing.name, date: existing.date };
    const kind: EventKind = startKind === 'project' ? 'project' : 'presentation';
    return { kind, name: eventLabel(kind), date: dayStart(Date.now() + 7 * 86_400_000) };
  });
  const [nights] = useState(() => getCourseSettings(groupId).busyNights);
  const set = (patch: Partial<EventInput>) => setDraft((d) => ({ ...d, ...patch }));

  const label = { fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary } as const;
  const card = { backgroundColor: c.surface, borderRadius: 14, padding: 14, gap: 10 } as const;
  const note = { fontSize: 13, color: c.textSecondary } as const;

  function save() {
    if (!draft.name.trim()) return;
    if (existing) updateEvent(existing.id, draft);
    else addEvent(groupId, draft);
    nav.back();
  }

  function remove() {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, 'Its busy nights go back to normal.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteEvent(existing.id); nav.back(); } },
    ]);
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.background }} contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 28, fontWeight: '700', color: c.ink }}>{existing ? 'Edit' : 'New'} {eventLabel(draft.kind).toLowerCase()}</Text>
        <Pressable onPress={() => nav.back()} hitSlop={10} accessibilityLabel="Close without saving">
          <SymbolView name="xmark.circle" size={26} tintColor={c.ink} />
        </Pressable>
      </View>

      <Text style={label}>NAME</Text>
      <TextInput value={draft.name} onChangeText={(name) => set({ name })} placeholder="For example “Group presentation”"
        placeholderTextColor={c.textSecondary} returnKeyType="done"
        style={{ borderWidth: 1.5, borderColor: c.ink, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13, fontSize: 17, color: c.ink }} />

      <Text style={label}>KIND</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {EVENT_KINDS.map((k) => {
          const on = draft.kind === k.value;
          return (
            <Pressable key={k.value} onPress={() => set({ kind: k.value })} accessibilityState={{ selected: on }}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1.5,
                borderColor: on ? c.ink : c.border, backgroundColor: on ? c.ink : 'transparent' }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: on ? c.onInk : c.ink }}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>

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

      <Pressable onPress={save} disabled={!draft.name.trim()}
        style={({ pressed }) => ({ backgroundColor: c.ink, borderRadius: 14, paddingVertical: 16, alignItems: 'center', opacity: !draft.name.trim() ? 0.4 : pressed ? 0.8 : 1 })}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: c.onInk }}>{existing ? 'Save' : `Add ${eventLabel(draft.kind).toLowerCase()}`}</Text>
      </Pressable>
      {existing && (
        <Pressable onPress={remove} style={{ alignItems: 'center', paddingVertical: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.error }}>Delete</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
