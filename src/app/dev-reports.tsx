import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect } from 'expo-router';
import { ActionSheetIOS, ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { ReportStatusPill } from '../components/report-status';
import type { ReportStatus } from '../lib/db';
import { isDev } from '../lib/dev';
import { nav } from '../lib/nav';
import { REPORT_KIND, STATUS_LABEL, allReports, setReportStatus, type UserReport } from '../lib/reports';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Developer tools → Problem reports: every user's reports (Supabase user_reports, SQL 23). Tap one to
// set its status and an optional reply; the user sees both in their Settings.
const FILTERS: (ReportStatus | 'all')[] = ['open', 'looking', 'fixed', 'wont_fix', 'all'];
const FILTER_NAME: Record<ReportStatus | 'all', string> = { open: 'New', looking: 'Looking into it', fixed: 'Fixed', wont_fix: 'Won’t fix', all: 'All' };
const STATUSES: ReportStatus[] = ['looking', 'fixed', 'wont_fix', 'open'];

export default function DevReports() {
  const c = useTheme();
  const [filter, setFilter] = useState<ReportStatus | 'all'>('open');
  const [rows, setRows] = useState<UserReport[] | string | null>(null); // null = loading, string = problem

  const load = useCallback((f: ReportStatus | 'all') => {
    setRows(null);
    void allReports(f).then(setRows);
  }, []);
  useFocusEffect(useCallback(() => load(filter), [load, filter]));

  if (!isDev()) return <Redirect href="/settings" />;

  function change(r: UserReport) {
    const options = [...STATUSES.map((s) => (s === 'open' ? 'Back to new (Sent)' : STATUS_LABEL[s])), 'Cancel'];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: `${r.word ?? '—'} · ${REPORT_KIND[r.kind] ?? r.kind}`, message: 'The user sees the status and your reply in Settings.', options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i >= STATUSES.length) return;
        const status = STATUSES[i];
        Alert.prompt('Reply (optional)', 'A short note for the user, e.g. “New recording added.” Leave empty for none.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Save', onPress: (reply?: string) => {
              void setReportStatus(r, status, reply ?? null).then((problem) => {
                if (problem) Alert.alert('Couldn’t save', problem);
                else load(filter);
              });
            },
          },
        ], 'plain-text', r.reply ?? '');
      },
    );
  }

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 48 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Problem reports</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>
      <Text style={{ ...textStyle.note, color: c.textSecondary }}>Every user’s reports, newest first. Tap one to set its status and reply.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {FILTERS.map((f) => {
          const on = filter === f;
          return (
            <Pressable key={f} onPress={() => setFilter(f)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={[chipStyle(c, on), { paddingHorizontal: 12, paddingVertical: 6 }]}>
              <Text style={[chipText(c, on), textStyle.label, { fontFamily: font.semibold }]}>{FILTER_NAME[f]}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {rows === null && <ActivityIndicator style={{ marginTop: 20 }} />}
      {typeof rows === 'string' && <Text style={{ ...textStyle.small, color: c.amberText }}>{rows}</Text>}
      {Array.isArray(rows) && rows.length === 0 && <Text style={{ ...textStyle.small, color: c.textSecondary }}>No reports here.</Text>}
      {Array.isArray(rows) && rows.map((r) => (
        <Pressable key={`${r.user_id}${r.id}`} onPress={() => change(r)} accessibilityRole="button"
          accessibilityHint="Set the status and reply"
          style={({ pressed }) => ({ ...glassCard(c), gap: 6, opacity: pressed ? 0.7 : 1 })}>
          <ReportStatusPill status={r.status} />
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{r.word ?? '—'} · {REPORT_KIND[r.kind] ?? r.kind}</Text>
          {!!r.detail && <Text selectable style={{ ...textStyle.small, color: c.ink }}>{r.detail}</Text>}
          <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
            {new Date(r.created_at).toLocaleString()}
            {r.voice_id ? ` · voice ${r.voice_id.slice(r.voice_id.indexOf('-') + 1)}` : ''}
            {r.word_id ? ` · ${r.word_id}` : ''} · user {r.user_id.slice(0, 8)}
          </Text>
          {!!r.reply && (
            <Text style={{ ...textStyle.small, color: c.ink }}><Text style={{ fontWeight: '600' }}>Reply: </Text>{r.reply}</Text>
          )}
        </Pressable>
      ))}
    </ScrollView>
    </AuroraBackground>
  );
}
