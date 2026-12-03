import { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { nav } from '../../lib/nav';
import { SymbolView } from 'expo-symbols';
import { useTheme } from '../../constants/colors';
import { homeStats, newWordBacklog } from '../../lib/stats';
import { prefetchHanja } from '../../lib/hanja';
import { homeworkDoneToday, quizWhen, startSession, tonight, unitWords } from '../../lib/homework';

export default function HomeScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [s, setS] = useState(() => homeStats());
  const [backlog, setBacklog] = useState(() => newWordBacklog());
  const [hw, setHw] = useState(() => tonight());
  const [hwDone, setHwDone] = useState(() => homeworkDoneToday());
  const [scrolled, setScrolled] = useState(false); // shows a line under the pinned top bar

  // Refresh the numbers every time you come back to Home (e.g. after a review or Settings)
  useFocusEffect(useCallback(() => { setS(homeStats()); setBacklog(newWordBacklog()); setHw(tonight()); setHwDone(homeworkDoneToday()); void prefetchHanja(); }, []));

  // Tonight's homework: resume it, or start the unit
  function startHomework() {
    if (!hw) return;
    const session = hw.sessionId ?? startSession(hw.groupId, hw.unitId, unitWords(hw.groupId, hw.unitId).map((w) => w.id));
    nav.push({ pathname: '/review', params: { mode: 'homework', group: hw.groupId, unit: hw.unitId, session } });
  }

  const today = s.due + s.fresh;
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
        contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 20 + insets.bottom, gap: 16 }}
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
            {hw.quizDate !== null ? ` · ${quizWhen(hw.quizDate)}` : ''}
          </Text>
          <Pressable onPress={startHomework}
            style={({ pressed }) => ({ marginTop: 8, backgroundColor: c.ink, borderRadius: 14, paddingVertical: 13, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: c.onInk }}>{hw.sessionId ? 'Resume homework' : 'Start homework'}</Text>
          </Pressable>
        </View>
      )}

      {/* Today's review: the one main action */}
      <View style={{ backgroundColor: c.ink, borderRadius: 20, borderCurve: 'continuous', padding: 20, gap: 6 }}>
        <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1, color: c.onInkMuted }}>TODAY’S REVIEW</Text>
        <Text style={{ fontSize: 30, fontWeight: '700', color: c.onInk, fontVariant: ['tabular-nums'] }}>
          {today > 0 ? `${s.due} due · ${s.fresh} new` : 'All caught up'}
        </Text>
        <Text style={{ fontSize: 15, color: c.onInkMuted }}>
          {today > 0 ? `About ${s.minutes} min` : 'More cards come due later. You can still practice.'}
        </Text>
        <Pressable
          onPress={() =>
            nav.push({ pathname: '/review', params: today > 0 ? { group: 'all' } : { group: 'all', mode: 'practice' } })
          }
          style={({ pressed }) => ({ marginTop: 10, backgroundColor: c.onInk, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: pressed ? 0.8 : 1 })}
        >
          <Text style={{ fontSize: 17, fontWeight: '600', color: c.ink }}>{today > 0 ? 'Start review' : 'Practice anyway'}</Text>
        </Pressable>
      </View>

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

      {/* My groups */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink }}>My groups</Text>
        <Pressable onPress={() => nav.push('/add-words')} hitSlop={8} accessibilityLabel="Add words">
          <SymbolView name="plus.circle" size={22} tintColor={c.ink} />
        </Pressable>
      </View>
      <View style={{ gap: 10 }}>
        {s.perGroup.map((g) => (
          <Pressable
            key={g.id}
            onPress={() => nav.push({ pathname: '/group/[id]', params: { id: g.id } })}
            style={({ pressed }) => ({ backgroundColor: c.surface, borderRadius: 14, borderCurve: 'continuous', padding: 16, gap: 8, opacity: pressed ? 0.7 : 1 })}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: '500', color: c.ink, flexShrink: 1 }}>{g.name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {g.due > 0 && (
                  <View style={{ backgroundColor: c.ink, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: c.onInk, fontVariant: ['tabular-nums'] }}>{g.due} due</Text>
                  </View>
                )}
                <Text style={{ fontSize: 13, color: c.textSecondary, fontVariant: ['tabular-nums'] }}>
                  {g.learned} / {g.total}
                </Text>
                <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
              </View>
            </View>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: 'hidden' }}>
              <View style={{ height: 5, width: `${(g.learned / Math.max(1, g.total)) * 100}%`, backgroundColor: c.ink }} />
            </View>
          </Pressable>
        ))}
      </View>

      <Pressable onPress={() => nav.push('/add-words')}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14, borderWidth: 1.5, borderColor: c.ink, borderStyle: 'dashed' }}>
        <SymbolView name="plus" size={14} tintColor={c.ink} />
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.ink }}>Add words</Text>
      </Pressable>

      {/* Practice */}
      <Text style={{ fontSize: 20, fontWeight: '700', color: c.ink, marginTop: 4 }}>Practice</Text>
      <Pressable
        onPress={soon}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1.5, borderColor: c.border }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="pencil" size={20} tintColor={c.ink} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Writing</Text>
          <Text style={{ fontSize: 13, color: c.textSecondary }}>Coming soon</Text>
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={c.textSecondary} />
      </Pressable>

      {/* Stats */}
      <View style={{ flexDirection: 'row', paddingTop: 4 }}>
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
      </View>
      </ScrollView>
    </View>
  );
}
