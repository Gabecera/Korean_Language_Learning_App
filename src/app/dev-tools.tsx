import { useCallback, useState } from 'react';
import { Redirect, router, useFocusEffect, type Href } from 'expo-router';
import { ActionSheetIOS, Alert, Pressable, ScrollView, Switch, View } from 'react-native';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { BotPhoneCard } from '../components/bot-phone-card';
import { TextbookCard } from '../components/textbook-card';
import { UndoToast } from '../components/undo-toast';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { tonightBudget } from '../lib/budget';
import { testCaptcha } from '../lib/captcha';
import { isDev } from '../lib/dev';
import { allExams, getPretendShort, getPreviewGain, setPretendShort, setPreviewGain } from '../lib/exam-projection';
import { mockWords } from '../lib/mock-test';
import { allWords } from '../lib/groups';
import { setMissCountForTest } from '../lib/third-miss';
import { forgetTrickyPick, trickyToUseForTest, trickyButtonWhy } from '../lib/use-tricky';
import { lookKey, type GrowthLook, getPreviewStage, getPreviewStep, setPreviewMoment, setPreviewStage, STAGES, STEPS, type GrowthStep } from '../lib/growth';
import { clearTestWords, clipState, masteryDue, masteryReady, masteryToday, prepareMasteryClips, queueTestWords } from '../lib/mastery';
import { nav } from '../lib/nav';
import { sendTestReminder } from '../lib/reminder';
import { getCompanion } from '../lib/settings';
import { addTestGroups, removeTestGroups, testGroupCount } from '../lib/test-data';
import { isUserWord, linkWord, listUnits, listUserGroups, listWordLinks, unlinkWord } from '../lib/user-words';
import { getPreviewAlso, getPreviewDone, getPreviewWarmup, setPreviewAlso, setPreviewDone, setPreviewWarmup } from '../lib/today';
import { atRiskLine, waveSummary } from '../lib/waves';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Developer tools (from Settings, only for the developer's account: lib/dev.ts). Test switches and
// screens; most save nothing.
export default function DevTools() {
  const c = useTheme();
  const [previewDone, setPreviewDoneState] = useState(() => getPreviewDone());
  const [pretendShort, setPretendShortState] = useState(() => getPretendShort());
  const [previewGain, setPreviewGainState] = useState(() => getPreviewGain());
  const [previewStage, setPreviewStageState] = useState(() => getPreviewStage());
  const [previewStep, setPreviewStepState] = useState(() => getPreviewStep());
  const [previewWarmup, setPreviewWarmupState] = useState(() => getPreviewWarmup());
  const [previewAlso, setPreviewAlsoState] = useState(() => getPreviewAlso());
  const [testGroups, setTestGroups] = useState(() => testGroupCount());
  const [captchaResult, setCaptchaResult] = useState<string | null>(null);
  const [companion, setCompanionState] = useState(() => getCompanion());
  useFocusEffect(useCallback(() => setCompanionState(getCompanion()), []));
  const [reminderLine, setReminderLine] = useState<string | null>(null);
  const [, redrawQueue] = useState(0); // the queue line is read on every draw
  const card = { ...glassCard(c), gap: 6 };

  if (!isDev()) return <Redirect href="/settings" />;

  return (
    <AuroraBackground variant="session">
    {/* The title and ✕ stay put above the list: a tap on ✕ while the list is still gliding would
        only stop the scroll */}
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 6 }}>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>Developer tools</Text>
      <CloseButton c={c} onPress={() => nav.back()} />
    </View>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 14, paddingBottom: 48 }}>
      <Text style={{ ...textStyle.note, color: c.textSecondary }}>Only on the developer’s account. Most of these save nothing.</Text>
      <Pressable style={card} onPress={() => nav.push('/dev-reports' as Href)} accessibilityRole="button">
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Problem reports from users</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>Set a status (Looking into it, Fixed, Won’t fix) and a reply. Users see it in their Settings.</Text>
      </Pressable>
      <Pressable style={card} accessibilityRole="button" onPress={() => {
        // Any exam with studied words: upcoming first, then undated, then past
        const { upcoming, undated, past, groupNames } = allExams();
        const exams = [...upcoming, ...undated, ...past].filter((e) => mockWords(e).length > 0);
        if (!exams.length) {
          Alert.alert('No exam to test', 'None of your exams has studied words yet.');
          return;
        }
        const names = exams.map((e) => `${e.name} · ${groupNames.get(e.groupId) ?? ''}${e.date === null ? ' · no date' : ''}`);
        ActionSheetIOS.showActionSheetWithOptions(
          { title: 'Mock test for which exam?', options: [...names, 'Cancel'], cancelButtonIndex: names.length },
          (i) => { if (i < exams.length) nav.push({ pathname: '/mock-test' as never, params: { exam: exams[i].id } }); },
        );
      }}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Start mock test</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>Pick any exam. Real practice: answers update the schedule (logged as prep for that exam).</Text>
      </Pressable>
      <TextbookCard />
      <BotPhoneCard />
      <Pressable style={card} accessibilityRole="button" onPress={() => {
        setReminderLine('Asking…');
        void sendTestReminder().then(
          (ok) => setReminderLine(ok ? 'Coming in 10 seconds. Lock the phone or leave the app.' : 'Not sent: notifications are off (iPhone Settings → Expo Go → Notifications), or a bot’s phone is open.'),
          (e) => setReminderLine(`Didn’t work: ${String(e)}`),
        );
      }}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Send a test reminder in 10 seconds</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{reminderLine ?? 'Tapping it does the same as Continue on Home.'}</Text>
      </Pressable>
      <View style={card}>
        <Pressable onPress={() => nav.push({ pathname: '/review', params: { mode: 'test-waves', group: 'all' } })} accessibilityRole="button"
          accessibilityHint="Today's waves again, up to 3 words each, with the end-of-wave screens. Nothing is saved.">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Test today’s waves again</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>Up to 3 words a wave, with the end-of-wave screens. Nothing is saved.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>Preview Home: done for today</Text>
          <Switch value={previewDone} accessibilityLabel="Preview Home done state"
            onValueChange={(on) => { setPreviewDone(on); setPreviewDoneState(on); }} />
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Preview Home: exam-day warm-up</Text>
            <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>For your next exam, as if it were today. Turns off when you start or skip it.</Text>
          </View>
          <Switch value={previewWarmup} accessibilityLabel="Preview the exam-day warm-up on Home"
            onValueChange={(on) => { setPreviewWarmup(on); setPreviewWarmupState(on); }} />
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Preview Home: wave under homework</Text>
            <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>“Or: Tricky · 1 card” under the homework button, even with no wave left. Opens Test today’s waves (nothing saved). Needs homework waiting.</Text>
          </View>
          <Switch value={previewAlso} accessibilityLabel="Preview the wave line under homework on Home"
            onValueChange={(on) => { setPreviewAlso(on); setPreviewAlsoState(on); }} />
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>Pretend exams are a little short</Text>
          <Switch value={pretendShort} accessibilityLabel="Pretend exams are a little short"
            onValueChange={(on) => { setPretendShort(on); setPretendShortState(on); }} />
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: c.ink }}>Show exam “+6% tonight” after the last wave</Text>
          <Switch value={previewGain} accessibilityLabel="Always show the exam readiness gain after the last wave"
            onValueChange={(on) => { setPreviewGain(on); setPreviewGainState(on); }} />
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Preview growth stage</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>Shows that stage on Home, after each wave and in Choose what grows. The first stage has 4 steps: 0, 1, 5 and 10 words safe for a week. Nothing is saved.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {[{ n: null, step: 0 as GrowthStep }, ...STEPS.map((_, i) => ({ n: 1, step: i as GrowthStep })), ...STAGES.slice(1).map((_, i) => ({ n: i + 2, step: 0 as GrowthStep }))].map(({ n, step }) => {
            const on = previewStage === n && (n !== 1 || previewStep === step);
            return (
              <Pressable key={`${n}.${step}`} onPress={() => { setPreviewStage(n, step); setPreviewStageState(n); setPreviewStepState(step); }}
                accessibilityRole="button" accessibilityState={{ selected: on }}
                style={[chipStyle(c, on), { paddingHorizontal: 12, paddingVertical: 6 }]}>
                <Text style={[chipText(c, on), textStyle.label, { fontFamily: font.semibold }]}>
                  {n === 1 ? `${STAGES[0][companion][0]} ${STEPS[step].min}` : n ? STAGES[n - 1][companion][0] : 'Real'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Growth moment</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>A small step (1, 5, 10 words safe for a week) or a new stage was just reached: on the night&apos;s last screen, or on Home. Nothing is saved.</Text>
        {(['plant', 'warrior', 'home'] as const).map((where) => (
          <View key={where} style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            {[...([1, 2, 3] as GrowthStep[]).map((step): GrowthLook => ({ stage: 1, step })), ...STAGES.slice(1).map((_, i): GrowthLook => ({ stage: i + 2, step: null }))].map((look) => (
              <Pressable key={lookKey(look)} accessibilityRole="button" style={{ ...chipStyle(c, false), paddingHorizontal: 12, paddingVertical: 6 }}
                onPress={() => {
                  if (where !== 'home') { nav.push({ pathname: '/wave-moment-test' as never, params: { companion: where, wave: '3', to: lookKey(look) } }); return; }
                  setPreviewMoment(look);
                  if (router.canDismiss()) router.dismissAll(); // Settings is opened from Home, so this lands there
                }}>
                <Text style={chipText(c, false)}>{where === 'plant' ? 'Plant' : where === 'warrior' ? 'Warrior' : 'Home'} · {look.step ? STEPS[look.step].min : STAGES[look.stage - 1][where === 'home' ? companion : where][0]}</Text>
              </Pressable>
            ))}
          </View>
        ))}
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable onPress={() => nav.push('/training-test' as Href)} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Test the warrior and plant animations</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>Finish waves and homework: the dummy falls, the plant gets watered and the sun comes out. Nothing is saved.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>End-of-wave close-up</Text>
        <Text style={{ ...textStyle.caption, color: c.textSecondary }}>The end-of-wave moment with pretend waves. Nothing is marked on Home.</Text>
        {(['plant', 'warrior'] as const).map((who) => (
          <View key={who} style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            {[1, 2, 3].map((w) => (
              <Pressable key={w} accessibilityRole="button" style={{ ...chipStyle(c, false), paddingHorizontal: 12, paddingVertical: 6 }}
                onPress={() => nav.push({ pathname: '/wave-moment-test' as never, params: { companion: who, wave: String(w) } })}>
                <Text style={chipText(c, false)}>{who === 'plant' ? 'Plant' : 'Warrior'} · Wave {w}</Text>
              </Pressable>
            ))}
          </View>
        ))}
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable accessibilityRole="button" onPress={() => {
          const tiers = ['gold', 'silver', 'bronze', 'ribbon'] as const;
          const options = [...tiers.map((t) => `Warrior · ${t}`), ...tiers.map((t) => `Plant · ${t}`), 'Cancel'];
          ActionSheetIOS.showActionSheetWithOptions({ title: 'Show a trophy', options, cancelButtonIndex: options.length - 1 }, (i) => {
            if (i >= 8) return;
            nav.push({ pathname: '/trophy', params: { test: '1', tier: tiers[i % 4], companion: i < 4 ? 'warrior' : 'plant', ask: '1' } });
          });
        }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Show a trophy</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>The after-exam score question, then the trophy moment: pick a tier and warrior or plant. Nothing is saved.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable accessibilityRole="button" onPress={() => {
          const id = setMissCountForTest();
          const w = id ? allWords().find((x) => x.id === id) : null;
          Alert.alert(
            id ? `Third miss: ${w?.word ?? id} is at 2` : 'No tricky words yet',
            id ? 'Open Today’s review and press Repeat on it: the question comes after the card. (It has to be due tonight to show up.)' : 'Miss a word first (Repeat on a learned word).',
          );
        }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Third miss: set a word’s count to 2</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>Your most-missed tricky word that’s due tonight. One more miss asks “What’s going on with this word?”. Also clears tonight’s question.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable accessibilityRole="button" onPress={() => {
          const picks = trickyToUseForTest();
          Alert.alert(
            picks.length ? 'Tonight’s tricky words to use' : 'No words to use tonight',
            `${picks.length ? picks.map((p, i) => `${i + 1}. ${p.word.word} · ${p.misses} misses · stability ${p.stability.toFixed(1)}`).join('\n') : 'No word is tricky now with 3 or more misses.'}\n\n${trickyButtonWhy()}`,
            [{ text: 'Pick again', onPress: forgetTrickyPick }, { text: 'OK', style: 'cancel' }],
          );
        }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Use your tricky words: tonight’s pick</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>The words and the numbers they’re ranked by. Pick again forgets tonight’s pick, Done and its 5 minutes, so the next look starts over.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable accessibilityRole="button" onPress={() => {
          // One word in two units, Part 1 (docs/plans/word-in-two-units.md): until Add words has the button
          Alert.prompt('Link a word', 'Type a word you added (e.g. 식당). Then pick the unit it should also be in.', (typed?: string) => {
            const w = allWords().find((x) => x.word === (typed ?? '').trim() && isUserWord(x.id));
            if (!w) { Alert.alert('Not found', 'Only words you added in the app can be linked.'); return; }
            const places = listUserGroups().flatMap((g) => [
              ...listUnits(g.id).map((u) => ({ groupId: g.id, unitId: u.id as string | null, label: `${g.name} · ${u.name}` })),
              { groupId: g.id, unitId: null as string | null, label: `${g.name} · No unit` },
            ]);
            const options = [...places.map((x) => x.label), 'Cancel'];
            ActionSheetIOS.showActionSheetWithOptions({ title: `Also put ${w.word} in…`, options, cancelButtonIndex: places.length }, (i) => {
              const to = places[i];
              if (!to) return;
              const r = linkWord(w.id, to.groupId, to.unitId);
              Alert.alert(r ? `${w.word} is now also in ${to.label}` : 'Not linked', r ? 'Open that course: the word is in today’s set there, with the same card and progress.' : 'It’s already there (its home or a link).');
            });
          }, 'plain-text');
        }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Link a word into another unit</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>One word in two units, Part 1: puts a word you added in one more unit, same card. {listWordLinks().length} link{listWordLinks().length === 1 ? '' : 's'} now.</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => {
          const links = listWordLinks();
          Alert.alert(`Remove all ${links.length} links?`, 'The words stay in their home units.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Remove', style: 'destructive', onPress: () => { for (const l of links) unlinkWord(l.id); redrawQueue((n) => n + 1); } },
          ]);
        }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.danger }}>Remove all word links</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable onPress={() => nav.push('/third-miss-test' as Href)} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Third miss: try the activities</Text>
          <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 2 }}>The question and the 4 activities on one of your words. Nothing is saved.</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable onPress={() => nav.push('/glass-test')} accessibilityRole="button">
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Glass components (redesign test)</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Pressable onPress={() => { setCaptchaResult('Testing…'); void testCaptcha().then(setCaptchaResult); }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Test CAPTCHA</Text>
        </Pressable>
        {captchaResult && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{captchaResult}</Text>}
        <View style={{ height: 1, backgroundColor: c.glassEdge, marginVertical: 4 }} />
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>
          50 folders × 40 words, on this phone only (not uploaded). {testGroups > 0 ? `${testGroups} test folders now.` : ''}
        </Text>
        <Pressable onPress={() => { addTestGroups(); setTestGroups(testGroupCount()); }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Add 50 test folders</Text>
        </Pressable>
        {testGroups > 0 && (
          <Pressable onPress={() => { removeTestGroups(); setTestGroups(testGroupCount()); }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.danger }}>Remove test folders</Text>
          </Pressable>
        )}
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>
          {(() => {
            const due = masteryDue();
            const today = masteryToday();
            const ready = new Set(masteryReady().map((d) => d.word.id));
            return `Real-speech queue: ${due.length} due, ${today.length} today, ${ready.size} ready.` +
              today.map((d) => `\n• ${d.word.word} (${d.reason}): ${({ none: 'no clip yet', making: 'clip being made', downloading: 'made, not downloaded yet', ready: '✓ clip ready' })[clipState(d.word.id)]}`).join('');
          })()}
        </Text>
        <View style={{ flexDirection: 'row', gap: 20 }}>
          <Pressable onPress={() => {
            const n = queueTestWords(3);
            void prepareMasteryClips();
            redrawQueue((n) => n + 1);
            Alert.alert(n ? `Queued ${n} words` : 'No studied words to queue', n ? 'Their clips are being made now. Come back in 1–2 minutes.' : undefined);
          }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Queue 3 words for testing</Text>
          </Pressable>
          <Pressable onPress={() => { clearTestWords(); redrawQueue((n) => n + 1); Alert.alert('Test words cleared'); }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.danger }}>Clear</Text>
          </Pressable>
        </View>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>
          {(() => {
            const b = tonightBudget();
            return `Vocab budget: ${b.budgetMin} min (${b.courseName ?? 'default'}) · spent today ${b.spentMin} min · homework left ${b.homeworkLeftMin} min · left for review ${Math.round(b.leftSec / 60)} min · ${Math.round(b.secPerCard)} s a card\n`
              + `Today’s review waves (at risk under ${Math.round(atRiskLine() * 100)}%): ${waveSummary(allWords(), b.leftSec, b.secPerCard, !!b.busy)}${b.busy ? ` · busy night (${b.busy.name})` : ''}${b.catchUp ? ' · catch-up day' : ''}`;
          })()}
        </Text>
        <Pressable onPress={() => nav.push('/youglish-test')}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>YouGlish test (video clips)</Text>
        </Pressable>
      </View>
    
    </ScrollView>
    <UndoToast />
    </AuroraBackground>
  );
}
