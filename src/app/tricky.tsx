import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { nav } from '../lib/nav';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { chipStyle, chipText as glassChipText, CloseButton, glassCard } from '../components/glass/form';
import type { Word } from '../data/words';
import { getGroups, inNoUnit, inUnit, placesOf } from '../lib/groups';
import { listUnits } from '../lib/user-words';
import { startSession } from '../lib/homework';
import { relativeDay } from '../lib/exams';
import { allTricky, type TrickyStatus } from '../lib/tricky';
import { masteredWords } from '../lib/mastery';
import { isKo, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Tricky words of a course: /tricky?group=<id> (whole course) or &unit=<id|none> (one unit).
// Scope chips switch between the whole course, each book and that unit; the filter shows words
// tricky now or ever tricky. Study = the homework pile loop (a 'tricky' session).

type Scope = string; // 'course' | 'book:<name>' | 'unit:<id>'

const STATUS: Record<TrickyStatus, string> = { tricky: t('Tricky', '어려움'), improving: t('Improving', '나아지는 중'), solid: t('Solid', '확실') };
const SOURCE: Record<string, string> = {
  homework: t('homework', '숙제'), review: t('Today’s review', '오늘의 복습'), exam: t('an exam review', '시험 복습'), prep: t('exam prep', '시험 대비'),
  mastery: t('a real-speech check', '실제 말하기 듣기'), quiz: t('a quiz', '퀴즈'), writing: t('writing', '글쓰기'),
};

export default function TrickyScreen() {
  const c = useTheme();
  const { group: groupId, unit: unitParam } = useLocalSearchParams<{ group: string; unit?: string }>();
  const [group] = useState(() => getGroups().find((g) => g.id === groupId) ?? null);
  const [units] = useState(() => listUnits(groupId));
  const [rows, setRows] = useState(() => allTricky());
  const [mastered, setMastered] = useState(() => masteredWords());
  // Back from a real-speech check: show its effect
  useFocusEffect(useCallback(() => { setRows(allTricky()); setMastered(masteredWords()); }, []));
  const books = [...new Set(units.map((u) => u.book).filter((b): b is string => !!b))];
  const unit = unitParam ? (units.find((u) => u.id === unitParam) ?? null) : null;
  const unitLabel = unitParam === 'none' ? t('No unit', '단원 없음') : unit?.name;
  const [scope, setScope] = useState<Scope>(unitParam ? `unit:${unitParam}` : 'course');
  const [filter, setFilter] = useState<'now' | 'ever'>('now');

  // The words in the chosen scope that are in the tricky history
  const inScope = useMemo(() => {
    if (!group) return [];
    const known = new Set(units.map((u) => u.id));
    const bookUnits = scope.startsWith('book:') ? new Set(units.filter((u) => u.book === scope.slice(5)).map((u) => u.id)) : null;
    const take = (w: Word) =>
      scope === 'course' ? true
      : bookUnits ? placesOf(w).some((p) => !!p.unitId && bookUnits.has(p.unitId))
      : scope === 'unit:none' ? inNoUnit(w, known)
      : inUnit(w, scope.slice(5));
    return group.words.filter((w) => rows.has(w.id) && take(w));
  }, [group, units, rows, scope]);

  const nowCount = inScope.filter((w) => rows.get(w.id)!.status === 'tricky').length;
  const shown = inScope
    .filter((w) => filter === 'ever' || rows.get(w.id)!.status === 'tricky')
    .sort((a, b) => {
      const ra = rows.get(a.id)!, rb = rows.get(b.id)!;
      const order = { tricky: 0, improving: 1, solid: 2 };
      return order[ra.status] - order[rb.status] || rb.last_missed_at - ra.last_missed_at;
    });

  if (!group) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This folder no longer exists.', '이 폴더는 더 이상 없어요.')}</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>{t('Back', '뒤로')}</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }

  function study() {
    const ids = shown.map((w) => w.id);
    if (!ids.length) return;
    const key = `tricky:${scope}`; // its own pile, so it never replaces a unit's unfinished homework
    const session = startSession(group!.id, key, ids, 'tricky');
    nav.replace({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session } });
  }

  const chip = (on: boolean) => ({ paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' as const, ...chipStyle(c, on) });
  const chipText = (on: boolean) => glassChipText(c, on);
  const scopes: { value: Scope; label: string }[] = [
    { value: 'course', label: t('Whole course', '과정 전체') },
    ...books.map((b) => ({ value: `book:${b}`, label: b })),
    ...(unitParam && unitLabel ? [{ value: `unit:${unitParam}`, label: unitLabel }] : []),
  ];
  const badge = (st: TrickyStatus) => ({
    color: st === 'tricky' ? c.amberText : st === 'solid' ? c.goodText : c.textSecondary,
  });

  return (
    <AuroraBackground>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Tricky words', '어려운 단어')}</Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }} numberOfLines={1}>{group.name}</Text>
          </View>
          <CloseButton c={c} onPress={() => nav.back()} />
        </View>

        {scopes.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {scopes.map((s) => (
              <Pressable key={s.value} onPress={() => setScope(s.value)} accessibilityState={{ selected: scope === s.value }} style={chip(scope === s.value)}>
                <Text style={chipText(scope === s.value)}>{s.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['now', t(`Now tricky (${nowCount})`, `지금 어려움 (${nowCount})`)], ['ever', t(`Was ever tricky (${inScope.length})`, `어려웠던 단어 (${inScope.length})`)]] as const).map(([value, label]) => (
            <Pressable key={value} onPress={() => setFilter(value)} accessibilityState={{ selected: filter === value }}
              style={[chip(filter === value), { flex: 1, alignItems: 'center', paddingHorizontal: 0 }]}>
              <Text style={chipText(filter === value)}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {shown.length === 0 ? (
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {filter === 'now'
              ? inScope.length > 0 ? t('Nothing tricky right now. Well done! See “Was ever tricky” for the full history.', '지금은 어려운 단어가 없어요. 잘했어요! 전체 기록은 “어려웠던 단어”에서 보세요.') : t('No tricky words here yet.', '아직 어려운 단어가 없어요.')
              : t('No tricky words here yet. Words you miss in homework, Today’s review or an exam review show up here.', '아직 어려운 단어가 없어요. 숙제, 오늘의 복습, 시험 복습에서 틀린 단어가 여기에 나와요.')}
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {shown.map((w) => {
              const r = rows.get(w.id)!;
              return (
                <Pressable key={w.id} onPress={() => nav.push({ pathname: '/hints', params: { ids: w.id } })}
                  accessibilityLabel={t(`${w.word}, ${STATUS[r.status]}. Tap for hanja hints.`, `${w.word}, ${STATUS[r.status]}. 누르면 한자 힌트.`)}
                  style={({ pressed }) => ({ ...glassCard(c), padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{w.word}</Text>
                      <Text style={{ ...textStyle.caption, fontFamily: font.semibold, ...badge(r.status) }}>{isKo() ? STATUS[r.status] : STATUS[r.status].toUpperCase()}</Text>
                      {mastered.has(w.id) && <Text style={{ ...textStyle.caption, fontFamily: font.semibold, color: c.goodText }}>{t('MASTERED ✓', '마스터 ✓')}</Text>}
                    </View>
                    <Text style={{ ...textStyle.note, color: c.textSecondary }} numberOfLines={1}>{w.meaning}</Text>
                    <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
                      {t(`Missed ${r.miss_count}× · last ${relativeDay(r.last_missed_at)} in ${SOURCE[r.source] ?? r.source}`,
                        `${r.miss_count}번 틀림 · 마지막: ${relativeDay(r.last_missed_at)}, ${SOURCE[r.source] ?? r.source}`)}
                      {r.status === 'tricky' && r.correct_days > 0 ? t(` · right ${r.correct_days} day${r.correct_days === 1 ? '' : 's'} since`, ` · 그 뒤 ${r.correct_days}일 맞힘`) : ''}
                    </Text>
                  </View>
                  <Pressable onPress={() => nav.push({ pathname: '/mastery', params: { id: w.id } })} hitSlop={10}
                    accessibilityLabel={t(`Test ${w.word} in real speech`, `실제 말하기에서 ${w.word} 듣기`)}
                    style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
                    <SymbolView name="headphones" size={18} tintColor={c.ink} />
                  </Pressable>
                  <SymbolView name="lightbulb" size={15} tintColor={c.textSecondary} />
                </Pressable>
              );
            })}
          </View>
        )}
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
          {t('Tricky: missed twice in one homework, a Repeat in Today’s review, or a miss in an exam review. Improving: right on 3 different days in a row. Solid: right again after 3+ weeks.',
            '어려움: 숙제 한 번에 두 번 틀림, 오늘의 복습에서 ‘다시’, 또는 시험 복습에서 틀림. 나아지는 중: 서로 다른 3일 연속 맞힘. 확실: 3주 넘게 지나서 다시 맞힘.')}
        </Text>
      </ScrollView>

      {shown.length > 0 && (
        <Glass radius={30} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 24, padding: 10 }}>
          <Pressable onPress={() => nav.push({ pathname: '/hints', params: { ids: shown.map((w) => w.id).join(',') } })} accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <SymbolView name="lightbulb" size={14} tintColor={c.ink} />
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Hints', '힌트')}</Text>
          </Pressable>
          <Pressable onPress={() => nav.push({ pathname: '/write', params: { group: group.id, scope: `tricky:${scope}`, ids: shown.map((w) => w.id).join(',') } })}
            accessibilityLabel={t('Write with these words', '이 단어로 글쓰기')}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 48, borderRadius: 24, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1 })}>
            <SymbolView name="pencil" size={14} tintColor={c.ink} />
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Write', '글쓰기')}</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <GlowButton label={t(`Study ${shown.length}`, `${shown.length}개 공부`)} onPress={study} />
          </View>
        </Glass>
      )}
    </AuroraBackground>
  );
}
