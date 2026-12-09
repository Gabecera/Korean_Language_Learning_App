import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, type Href } from 'expo-router';
import { nav } from '../../lib/nav';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../../constants/colors';
import { homeStats, newWordBacklog } from '../../lib/stats';
import { GroupCard } from '../../components/group-card';
import { groupOffline, useOfflineSnapshot } from '../../components/offline-status';
import { MasteryStep } from '../../components/mastery-step';
import { TAB_BAR_SPACE, UndoToast } from '../../components/undo-toast';
import { prefetchHanja } from '../../lib/hanja';
import { prepareMasteryClips } from '../../lib/mastery';
import { latestWritingGroup, writeHref } from '../../lib/writing';
import { homeworkDoneToday, startSession, tonight, unitWords } from '../../lib/homework';
import { EXAM_KINDS, daysUntil, examCountdown, examExtra, relativeDay, type Exam } from '../../lib/exams';
import { forecastLine, prepCard, readiness } from '../../lib/prep';
import { ReadinessBar } from '../../components/readiness-bar';
import { eventLabel, eventWhen, skipCatchUpToday } from '../../lib/events';

// Home lists this many groups (the busiest first); the rest are on the All groups screen.
// With one or two more than this, they're all shown.
const HOME_GROUPS = 5;

export default function HomeScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [s, setS] = useState(() => homeStats());
  const [backlog, setBacklog] = useState(() => newWordBacklog());
  const [hw, setHw] = useState(() => tonight());
  const [hwDone, setHwDone] = useState(() => homeworkDoneToday());
  const [exam, setExam] = useState(() => examCountdown());
  const [prep, setPrep] = useState(() => prepCard());
  const [ready, setReady] = useState(() => readiness());
  const [scrolled, setScrolled] = useState(false); // shows a line under the pinned top bar
  const offline = useOfflineSnapshot(); // Ready offline lines on the group cards

  // Refresh the numbers every time you come back to Home (e.g. after a review or Settings)
  const refresh = useCallback(() => { setS(homeStats()); setBacklog(newWordBacklog()); setHw(tonight()); setHwDone(homeworkDoneToday()); setExam(examCountdown()); setPrep(prepCard()); setReady(readiness()); }, []);
  useFocusEffect(useCallback(() => { refresh(); void prefetchHanja(); void prepareMasteryClips(); }, [refresh]));

  // Tonight's homework: resume it, or start the unit
  function startHomework() {
    if (!hw) return;
    const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
    nav.push({ pathname: '/review', params: { mode: 'homework', group: hw.groupId, unit: hw.unitId, session } });
  }

  // Exam countdown: resume, or open the start sheet on today's batch; shaky words start right away
  function reviewExam() {
    if (!exam) return;
    const { exam: e, sessionId } = exam;
    if (sessionId) nav.push({ pathname: '/review', params: { mode: 'exam', group: e.groupId, exam: e.id, session: sessionId } });
    else nav.push({ pathname: '/exam-start', params: { exam: e.id, size: 'today' } });
  }
  // Shaky / tricky words of an exam, straight into an exam review of just those
  function reviewWords(e: Exam, ids: string[]) {
    const session = startSession(e.groupId, e.id, ids, 'exam-shaky');
    nav.push({ pathname: '/review', params: { mode: 'exam', group: e.groupId, exam: e.id, session } });
  }
  function reviewShaky() {
    if (exam) reviewWords(exam.exam, exam.extra.ids);
  }

  // Courses (groups with units or exams) come first, in their own section; then the other groups.
  // Both lists are most recent first. Each shows up to HOME_GROUPS (all of them if only 1–2 more).
  const courses = s.perGroup.filter((g) => g.course);
  const others = s.perGroup.filter((g) => !g.course);
  const fit = (n: number) => (n <= HOME_GROUPS + 2 ? n : HOME_GROUPS);
  const shown = fit(courses.length) + fit(others.length);
  const soon = () => Alert.alert('Coming soon', 'This part of the app isn’t built yet.');

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {/* Top bar: greeting, streak, settings, profile. Stays at the top while you scroll;
          a line appears under it once the page has moved. */}
      <View style={{
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start',
        paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 12, backgroundColor: c.background,
        borderBottomWidth: 1, borderBottomColor: scrolled ? c.border : 'transparent',
      }}>
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 24, fontWeight: '700', color: c.ink }}>안녕하세요, 게이브</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <SymbolView name="flame" size={14} tintColor={c.textSecondary} />
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.textSecondary }}>
              {s.streak > 0 ? `${s.streak}-day streak` : 'Start your streak today'}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <Pressable onPress={() => nav.push('/settings')} hitSlop={8} accessibilityLabel="Settings">
            <SymbolView name="gearshape" size={22} tintColor={c.ink} />
          </Pressable>
          <Pressable
            onPress={soon}
            accessibilityLabel="Profile"
            style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}
          >
            <SymbolView name="person" size={18} tintColor={c.ink} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: TAB_BAR_SPACE + insets.bottom, gap: 16 }}
        scrollEventThrottle={16}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 2)}
      >

      {/* Homework finished today: a moment of "you did it" (until midnight), with the tricky words to learn */}
      {hwDone && (
        <View style={{ borderRadius: 20, borderCurve: 'continuous', backgroundColor: c.surface, padding: 18, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <SymbolView name="checkmark.seal.fill" size={44} tintColor={c.success} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>Homework done! 잘했어요</Text>
              <Text style={{ fontSize: 14, color: c.textSecondary }} numberOfLines={2}>
                {hwDone.units > 1 ? `${hwDone.units} units today` : hwDone.title}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {([
              [hwDone.words, hwDone.words === 1 ? 'Word' : 'Words'],
              [hwDone.minutes, 'Min'],
              [hwDone.tricky.length, 'Tricky'],
            ] as const).map(([n, label]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={{ fontSize: 22, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{n}</Text>
                <Text style={{ fontSize: 12, color: c.textSecondary }}>{label}</Text>
              </View>
            ))}
          </View>
          {(() => {
            const href = writeHref(hwDone.groupId, hwDone.pileKey);
            if (!href || s.budget.busy) return null; // busy night: no vocab writing
            return (
              <Pressable onPress={() => nav.push(href as Href)}
                style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, borderRadius: 14, backgroundColor: c.ink, paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}>
                <SymbolView name="pencil" size={14} tintColor={c.onInk} />
                <Text style={{ fontSize: 15, fontWeight: '600', color: c.onInk }}>Write with tonight’s words</Text>
              </Pressable>
            );
          })()}
          {hwDone.tricky.length > 0 && (
            <Pressable onPress={() => nav.push({ pathname: '/hints', params: { ids: hwDone.tricky.join(',') } })}
              style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name="lightbulb" size={14} tintColor={c.ink} />
              <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Learn tricky words: hanja hints</Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Tonight: homework for a unit (shown above Today's review when there is some) */}
      {hw && (
        <View style={{ borderRadius: 20, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.ink, padding: 18, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SymbolView name="moon.stars" size={13} tintColor={c.textSecondary} />
            <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>TONIGHT · HOMEWORK</Text>
          </View>
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }} numberOfLines={2}>{hw.title}</Text>
          <Text style={{ fontSize: 15, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>
            {hw.sessionId ? `${hw.doneCount} done · ${hw.words} to go` : `${hw.words} words`} · about {hw.minutes} min
            {hw.examLabel ? ` · ${hw.examLabel}` : ''}
          </Text>
          <Pressable onPress={startHomework}
            style={({ pressed }) => ({ marginTop: 8, backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>{hw.sessionId ? 'Resume homework' : 'Start homework'}</Text>
          </Pressable>
        </View>
      )}

      {/* Exam prep: while an exam is in its prep window, a few at-risk words a day (lib/prep.ts) */}
      {prep && (() => {
        const e = prep.nearest.exam;
        const kind = EXAM_KINDS.find((k) => k.value === e.kind)?.label ?? 'Exam';
        const names = prep.exams.map((x) => x.name).join(' + ');
        const group = s.perGroup.find((g) => g.id === e.groupId)?.name;
        const extra = examExtra(e);
        const line = prep.left > 0
          ? `Today: ${prep.left} word${prep.left === 1 ? '' : 's'} · about ${prep.minutes} min`
          : prep.total > 0 ? 'Today’s prep done ✓' : 'Nothing at risk today ✓';
        return (
          <View style={{ borderRadius: 20, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.ink, padding: 18, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolView name="calendar.badge.clock" size={13} tintColor={c.textSecondary} />
              <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>
                {kind.toUpperCase()} PREP · {e.date !== null ? relativeDay(e.date).toUpperCase() : ''}
              </Text>
            </View>
            <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }} numberOfLines={2}>{names}{group ? ` · ${group}` : ''}</Text>
            <Text style={{ fontSize: 15, color: c.ink, fontVariant: ['tabular-nums'] }}>{line}</Text>
            <Text style={{ fontSize: 13, color: c.textSecondary }}>{forecastLine(prep.nearest)}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <Pressable
                onPress={() => (prep.left > 0
                  ? nav.push({ pathname: '/review', params: { mode: 'prep', group: 'all' } })
                  : nav.push({ pathname: '/exam-start', params: { exam: e.id } }))}
                style={({ pressed }) => ({ flex: 1, backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>{prep.left > 0 ? 'Start prep' : 'Review anyway'}</Text>
              </Pressable>
              {(prep.nightBefore.length > 0 || extra.ids.length > 0) && (
                <Pressable onPress={() => reviewWords(e, prep.nightBefore.length > 0 ? prep.nightBefore : extra.ids)}
                  accessibilityLabel={prep.nightBefore.length > 0 ? `Night before: ${prep.nightBefore.length} tricky words` : `Review ${extra.ids.length} ${extra.label.toLowerCase()} words`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name={prep.nightBefore.length > 0 ? 'moon.stars' : 'exclamationmark.triangle'} size={13} tintColor={c.ink} />
                  <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>
                    {prep.nightBefore.length > 0 ? `Night before ${prep.nightBefore.length}` : `${extra.label} ${extra.ids.length}`}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        );
      })()}

      {/* Exam countdown: the nearest exam in the next 3 weeks, with today's share of its words
          (replaced by the prep card above while an exam is in its prep window) */}
      {exam && !prep && (() => {
        const { exam: e, progress: p } = exam;
        const examDay = e.date !== null && daysUntil(e.date) === 0;
        const kind = EXAM_KINDS.find((k) => k.value === e.kind)?.label ?? 'Exam';
        const line = examDay
          ? `Today! 화이팅 · ${p.total} words${p.left > 0 ? ` · ${p.left} not reviewed yet` : ''}`
          : p.left === 0
            ? `All ${p.total} words reviewed ✓`
            : `${p.total} words · ${p.left} left · about ${p.perDay} a day`;
        const main = exam.sessionId
          ? `Resume review ${exam.doneCount}/${exam.sessionWords}`
          : p.left === 0 ? 'Review again'
          : p.perDay !== null && p.perDay < p.total ? `Review today’s ${p.perDay}`
          : 'Start review';
        return (
          <View style={{ borderRadius: 20, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.ink, padding: 18, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolView name="calendar" size={13} tintColor={c.textSecondary} />
              <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>
                {kind.toUpperCase()} · {e.date !== null ? relativeDay(e.date).toUpperCase() : ''}
              </Text>
            </View>
            <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }} numberOfLines={2}>{e.name} · {exam.groupName}</Text>
            <Text style={{ fontSize: 15, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>{line}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <Pressable onPress={reviewExam}
                style={({ pressed }) => ({ flex: 1, backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>{main}</Text>
              </Pressable>
              {exam.extra.ids.length > 0 && !exam.sessionId && (
                <Pressable onPress={reviewShaky} accessibilityLabel={`Review ${exam.extra.ids.length} ${exam.extra.label.toLowerCase()} words`}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, opacity: pressed ? 0.6 : 1 })}>
                  <SymbolView name="exclamationmark.triangle" size={13} tintColor={c.ink} />
                  <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>{exam.extra.label} {exam.extra.ids.length}</Text>
                </Pressable>
              )}
            </View>
          </View>
        );
      })()}

      {/* Readiness for the nearest exam (prep window or 3 weeks): words ready on exam day, at-risk count going down */}
      {ready && (
        <View style={{ borderRadius: 16, borderCurve: 'continuous', backgroundColor: c.surface, paddingHorizontal: 16, paddingVertical: 12 }}>
          <ReadinessBar r={ready} />
        </View>
      )}

      {/* Today's review: the required waves 1–3 (lib/waves.ts); then the optional bonus. New words are their own session. */}
      <View style={{ backgroundColor: c.ink, borderRadius: 20, borderCurve: 'continuous', padding: 20, gap: 6 }}>
        <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.onInkMuted }}>TODAY’S REVIEW</Text>
        <Text style={{ fontSize: 30, fontWeight: '700', color: c.onInk, fontVariant: ['tabular-nums'] }}>
          {s.due > 0 ? `${s.due} to review` : s.reviewedToday.length > 0 ? 'Done for today ✓' : 'All caught up'}
        </Text>
        <Text style={{ fontSize: 15, color: c.onInkMuted }}>
          {s.due > 0 ? `About ${s.minutes} min` : s.leftover > 0 ? 'Bonus: at-risk words that didn’t fit tonight come first.' : s.bonus > 0 ? 'Bonus available: easy words, only if you have time.' : 'More cards come due later.'}
        </Text>
        <Text style={{ fontSize: 13, color: c.onInkMuted }}>
          {s.budget.busy ? `${eventLabel(s.budget.busy.kind)} ${eventWhen(s.budget.busy)} · vocab light tonight (${s.budget.budgetMin} min)` : 'Tonight: '}
          {s.budget.busy ? '' : `${s.budget.homeworkLeftMin > 0 ? `homework ${s.budget.homeworkLeftMin} + ` : ''}review ${s.due > 0 ? s.minutes : 0} of ${s.budget.budgetMin} min`}
          {s.budget.spentMin > 0 ? ` · ${s.budget.spentMin} min done` : ''}
        </Text>
        {s.due > 0 ? (
          <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: 'all' } })}
            style={({ pressed }) => ({ marginTop: 10, backgroundColor: c.onInk, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>Start review</Text>
          </Pressable>
        ) : s.bonus > 0 ? (
          <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: 'all', start: 'bonus' } })}
            style={({ pressed }) => ({ marginTop: 10, borderWidth: 1.5, borderColor: c.onInkMuted, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>Bonus: {s.leftover > 0 ? `${s.leftover} at-risk + ${s.bonus - s.leftover} easy` : `${s.bonus} easy`} word{s.bonus === 1 ? '' : 's'} · about {s.bonusMinutes} min</Text>
          </Pressable>
        ) : null}
        {s.due === 0 && s.reviewedToday.length > 0 && (
          <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: 'all', mode: 'practice', ids: s.reviewedToday.join(',') } })} hitSlop={6}
            style={({ pressed }) => ({ alignItems: 'center', paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: c.onInkMuted }}>Go over today’s {s.reviewedToday.length} again</Text>
          </Pressable>
        )}
        {s.fresh > 0 && (
          <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: 'all', mode: 'new' } })}
            style={({ pressed }) => ({ marginTop: 4, borderWidth: 1.5, borderColor: c.onInkMuted, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>Learn {s.fresh} new word{s.fresh === 1 ? '' : 's'} · about {s.newMinutes} min</Text>
          </Pressable>
        )}
      </View>

      {/* Weekend Catch-up (review waves Part 5): after a week with busy nights, once today's required review is done; optional */}
      {s.catchUp && s.due === 0 && (
        <View style={{ borderRadius: 20, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.ink, padding: 18, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <SymbolView name="arrow.triangle.2.circlepath" size={13} tintColor={c.textSecondary} />
            <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.textSecondary }}>WEEKEND CATCH-UP</Text>
          </View>
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>Catch-up: {s.catchUp.cards} word{s.catchUp.cards === 1 ? '' : 's'} · about {s.catchUp.minutes} min</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Words that waited during busy nights come first, then easy ones. Optional.</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <Pressable onPress={() => nav.push({ pathname: '/review', params: { group: 'all', start: 'bonus', catchup: '1' } })}
              style={({ pressed }) => ({ flex: 1, backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>Start catch-up</Text>
            </Pressable>
            <Pressable onPress={() => { skipCatchUpToday(); refresh(); }}
              style={({ pressed }) => ({ paddingHorizontal: 16, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Not today</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Once today's review is done: the optional real-speech checks */}
      {s.due === 0 && <MasteryStep />}

      {/* Adding words faster than learning them? Say so, with a way to change it */}
      {backlog.message && (
        <Pressable onPress={() => nav.push('/settings')} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
          <SymbolView name="tray.full" size={18} tintColor={c.ink} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 14, color: c.ink }}>{backlog.message}</Text>
            <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Change new words a day</Text>
          </View>
          <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
        </Pressable>
      )}

      {/* My courses: groups with units (books) or exams */}
      {courses.length > 0 && (
        <>
          <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink, marginTop: 4 }}>My courses</Text>
          <View style={{ gap: 12 }}>
            {courses.slice(0, fit(courses.length)).map((g) => <GroupCard key={g.id} g={g} c={c} offline={groupOffline(g.id, offline)} />)}
          </View>
        </>
      )}

      {/* My groups: everything else (hidden when every group is a course) */}
      {(others.length > 0 || courses.length === 0) && (
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>{courses.length > 0 ? 'Other groups' : 'My groups'}</Text>
        <Pressable onPress={() => nav.push('/add-words')} hitSlop={8} accessibilityLabel="Add words">
          <SymbolView name="plus.circle" size={22} tintColor={c.ink} />
        </Pressable>
      </View>
      )}
      <View style={{ gap: 10 }}>
        {others.slice(0, fit(others.length)).map((g) => <GroupCard key={g.id} g={g} c={c} offline={groupOffline(g.id, offline)} />)}
        {s.perGroup.length > shown && (
          <Pressable onPress={() => nav.push('/groups')} accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>See all {s.perGroup.length} groups</Text>
            <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
          </Pressable>
        )}
      </View>

      <Pressable onPress={() => nav.push('/add-words')}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, borderStyle: 'dashed' }}>
        <SymbolView name="plus" size={14} tintColor={c.ink} />
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Add words</Text>
      </Pressable>

      {/* Practice */}
      <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink, marginTop: 4 }}>Practice</Text>
      <Pressable
        onPress={() => {
          const g = latestWritingGroup();
          if (g) nav.push({ pathname: '/writing', params: { group: g } });
          else Alert.alert('Nothing to write with yet', 'Make a course and add some words first.');
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="pencil" size={20} tintColor={c.ink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Writing</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Your pieces, and write with your latest words</Text>
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
      </Pressable>

      {/* Stats (tap = the Progress tab) */}
      <Pressable onPress={() => nav.push('/progress')} accessibilityRole="button" accessibilityLabel="Open Progress"
        style={({ pressed }) => ({ flexDirection: 'row', paddingTop: 4, opacity: pressed ? 0.6 : 1 })}>
        {[
          [s.learning, 'Learning'],
          [s.mastered, 'Mastered'],
          [s.speakers, 'Voices heard'],
        ].map(([n, label]) => (
          <View key={label} style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink, fontVariant: ['tabular-nums'] }}>{n}</Text>
            <Text style={{ fontSize: 12, color: c.textSecondary }}>{label}</Text>
          </View>
        ))}
      </Pressable>
      </ScrollView>
      {/* e.g. "Deleted Korean 201 · Undo" after deleting a group */}
      <UndoToast onUndo={refresh} aboveTabBar />
    </View>
  );
}
