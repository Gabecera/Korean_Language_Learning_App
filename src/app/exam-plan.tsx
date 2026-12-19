import { useMemo, useRef, useState } from 'react';
import { Host, Slider } from '@expo/ui/swift-ui';
import { accessibilityLabel, accessibilityValue } from '@expo/ui/swift-ui/modifiers';
import { Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { Section } from '../components/fold-section';
import { AuroraBackground } from '../components/glass/aurora-background';
import { capsule, CloseButton, glassCard } from '../components/glass/form';
import { GlowButton } from '../components/glass/glow-button';
import { MAX_BOOST_MIN, getBoost, type PlanChoice } from '../lib/exam-boost';
import { pct, projection, restoreBoost, scoreGuess, startBoost, stopBoost } from '../lib/exam-projection';
import { examTitle, forgetExamStatus } from '../lib/exam-status';
import { getExam, relativeDay } from '../lib/exams';
import { allDone, choiceOf, fewestMinutes, planKit, planWith, weakDone, type PlanKit, type PlanResult } from '../lib/extra-plan';
import { josa, t } from '../lib/i18n';
import { nav } from '../lib/nav';
import { today } from '../lib/today';
import { offerUndo } from '../lib/undo';
import { listUnits } from '../lib/user-words';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// Plan extra study (Dec 18), full screen: opened from the exam page's row and Home's "Add 5 minutes a night?"
// (&min= that many already set). What to study, how many minutes, and what that covers before the exam. Everything
// shown comes from lib/extra-plan.ts, the same code that picks each night's words.

// Everything the screen needs, worked out once as it opens
function load(id: string) {
  const exam = getExam(id);
  if (!exam) return null;
  const { night, reviewIds } = today();
  const kit = planKit(exam, new Set(reviewIds));
  if (!kit) return null;
  const mine = night.blocks.find((b) => b.kind === 'extra' && b.exam === exam.id);
  const names = new Map(listUnits(exam.groupId).map((u) => [u.id, u.name] as const));
  const count = new Map<string, number>();
  for (const w of [...kit.weak, ...kit.past]) count.set(w.unit, (count.get(w.unit) ?? 0) + 1);
  const units = [...names.keys(), ''].filter((u) => count.has(u)).map((u) => ({ id: u, name: names.get(u) ?? t('Not in a unit', '단원 없음'), words: count.get(u)! }));
  return { exam, kit, units, p: projection(exam), on: getBoost(exam.id), nightMin: night.totalMin - (mine?.minutes ?? 0), limitMin: night.baseMin };
}

export default function ExamPlan() {
  const { exam: id, min } = useLocalSearchParams<{ exam: string; min?: string }>();
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [data] = useState(() => load(id));
  return (
    <AuroraBackground variant="session">
      {data ? <Planner data={data} min={Number(min) || null} /> : (
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 16 }}>
          <CloseButton c={c} onPress={() => nav.back()} />
          <Text style={{ ...textStyle.body, color: c.textSecondary }}>{t('There are no nights left to plan for this exam.', '이 시험 전에 계획할 밤이 남아 있지 않아요.')}</Text>
        </View>
      )}
    </AuroraBackground>
  );
}

// The slider starts at the fewest minutes that cover the weak words, or everything picked if there are none
function startMinutes(kit: PlanKit, choice: PlanChoice): number {
  const weakest = planWith(kit, choice, 0).weakTotal > 0;
  return Math.min(MAX_BOOST_MIN, fewestMinutes(kit, choice, weakest ? weakDone : allDone) ?? MAX_BOOST_MIN);
}

function Planner({ data, min }: { data: NonNullable<ReturnType<typeof load>>; min: number | null }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { exam, kit, units, p, on, nightMin, limitMin } = data;
  const [choice, setChoice] = useState<PlanChoice>(() => choiceOf(on));
  const [moved, setMoved] = useState<number | null>(min ?? on?.minutes ?? null); // null = the slider wasn't touched
  const [unitsOpen, setUnitsOpen] = useState(false);

  // Everything for these choices, once; sliding only reads it
  const { start, plans, weakMin, allMin } = useMemo(() => ({
    start: startMinutes(kit, choice),
    plans: Array.from({ length: MAX_BOOST_MIN + 1 }, (_, m) => planWith(kit, choice, m)),
    weakMin: fewestMinutes(kit, choice, weakDone),
    allMin: fewestMinutes(kit, choice, allDone),
  }), [kit, choice]);
  const m = moved ?? start;
  const r = plans[m];
  const words = r.weakTotal + r.pastTotal;
  const enough = allMin !== null && m > allMin; // past what everything needs

  // One light buzz when a slide passes "weak words covered", one for "everything"; the sentence says it too
  const lastM = useRef(m);
  function slide(x: number) {
    const next = Math.max(0, Math.min(MAX_BOOST_MIN, Math.round(x)));
    if (next === lastM.current) return;
    const passes = (at: number | null, n: number) => at !== null && at > 0 && n > 0 && lastM.current < at && next >= at;
    if (passes(weakMin, r.weakTotal) || passes(allMin, words)) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    lastM.current = next;
    setMoved(next);
  }
  function choose(next: PlanChoice) {
    setChoice(next);
    if (moved === null) lastM.current = startMinutes(kit, next);
  }

  // Weak and past words in the chosen units; a kind with none at all isn't offered
  const inUnits = (list: { unit: string }[]) => list.filter((w) => !choice.units || choice.units.includes(w.unit)).length;
  const chosen = choice.units ? units.filter((u) => choice.units!.includes(u.id)).length : units.length;
  function toggleUnit(u: string) {
    const now = choice.units ?? units.map((x) => x.id);
    const next = now.includes(u) ? now.filter((x) => x !== u) : [...now, u];
    choose({ ...choice, units: units.every((x) => next.includes(x.id)) ? null : next });
  }

  const tonightMin = Math.round((((r.picks[0]?.length ?? 0) + kit.doneTonight) * kit.sec) / 60);
  const whole = nightMin + tonightMin;
  const guess = p && m > 0 && words > 0 ? scoreGuess(p, choice, m) : null;
  const same = !!on && m === on.minutes && JSON.stringify(choice) === JSON.stringify(choiceOf(on));
  const sentence = covered(r, m, kit.times, weakMin, allMin);
  const value = m === 0 ? t('None', '없음') : t(`+${m} min`, `+${m}분`);

  function save() {
    const before = startBoost(exam, m, choice);
    forgetExamStatus();
    offerUndo(before ? t(`Changed to ${m} min a night`, `매일 밤 ${m}분으로 바꿈`) : t(`Added ${m} min a night`, `매일 밤 ${m}분 추가됨`), () => { restoreBoost(exam, before); forgetExamStatus(); });
    nav.back();
  }
  function turnOff() {
    const before = stopBoost(exam);
    forgetExamStatus();
    offerUndo(t('Extra minutes off', '추가 시간 꺼짐'), () => { restoreBoost(exam, before); forgetExamStatus(); });
    nav.back();
  }

  return (
    <>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
        <CloseButton c={c} onPress={() => nav.back()} />
        <View>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{t('Plan extra study', '추가 공부 계획')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 2 }}>
            {examTitle(exam)} {relativeDay(exam.date!)} · {t(`${kit.nights.length} ${kit.nights.length === 1 ? 'night' : 'nights'} left`, `${kit.nights.length}일 밤 남음`)}
          </Text>
        </View>

        <View style={[glassCard(c), { paddingHorizontal: 14, paddingVertical: 4 }]}>
          <Text style={{ ...textStyle.label, color: c.textSecondary, paddingTop: 8 }}>{t('What do you want to study?', '무엇을 공부할까요?')}</Text>
          {kit.weak.length > 0 && <Check on={choice.weak} label={t(`Weak words (${inUnits(kit.weak)})`, `약한 단어 (${inUnits(kit.weak)})`)} onPress={() => choose({ ...choice, weak: !choice.weak })} />}
          {kit.past.length > 0 && <Check on={choice.past} label={t(`Other words from past units (${inUnits(kit.past)})`, `지난 단원의 다른 단어 (${inUnits(kit.past)})`)} onPress={() => choose({ ...choice, past: !choice.past })} />}
        </View>

        {units.length > 1 && (
          <Section title={t('Choose units', '단원 고르기')} open={unitsOpen} onToggle={() => setUnitsOpen((v) => !v)}
            tag={chosen < units.length ? t(`${chosen} of ${units.length}`, `${units.length}개 중 ${chosen}개`) : undefined}>
            <View>
              {units.map((u) => (
                <Check key={u.id || 'none'} on={!choice.units || choice.units.includes(u.id)} label={`${u.name} (${u.words})`} onPress={() => toggleUnit(u.id)} />
              ))}
            </View>
          </Section>
        )}

        <View style={[glassCard(c), { padding: 14, gap: 12 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 12 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Extra time a night', '매일 밤 추가 시간')}</Text>
            <Text style={{ ...textStyle.heading, color: c.ink, fontVariant: ['tabular-nums'] }}>{value}</Text>
          </View>
          <Host matchContents={{ vertical: true }} style={{ alignSelf: 'stretch' }}>
            <Slider value={m} min={0} max={MAX_BOOST_MIN} step={1} onValueChange={slide}
              modifiers={[accessibilityLabel(t('Extra time a night', '매일 밤 추가 시간')), accessibilityValue(`${value}. ${sentence}`)]} />
          </Host>
          {r.weakTotal > 0 && <Bar label={t(`Weak words, ${kit.times} ${kit.times === 1 ? 'time' : 'times'} each`, `약한 단어, ${kit.times}번씩`)} n={r.weakCovered} of={r.weakTotal} />}
          {r.pastTotal > 0 && <Bar label={t('Past units, 1 time each', '지난 단원, 1번씩')} n={r.pastCovered} of={r.pastTotal} />}
          <Text style={{ ...textStyle.small, color: c.ink }}>
            {sentence}
            {enough && <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{' '}{t(`${allMin} min is enough.`, `${allMin}분이면 충분해요.`)}</Text>}
          </Text>
          <View style={{ gap: 2 }}>
            <Text style={{ ...textStyle.small, color: c.ink }}>{t(`Your whole night: about ${whole} min`, `오늘 밤 전체: 약 ${whole}분`)}</Text>
            {whole > limitMin && m > 0 && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`That’s more than your usual ${limitMin} min.`, `평소 ${limitMin}분보다 길어요.`)}</Text>}
            {guess !== null && <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{t(`Score guess: about ${pct(guess)}`, `예상 점수: 약 ${pct(guess)}`)}</Text>}
          </View>
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: insets.bottom + 12, gap: 10, flexDirection: 'row', flexWrap: 'wrap' }}>
        {on && (
          <Pressable onPress={turnOff} accessibilityRole="button" style={(s) => ({ ...capsule(c)(s), minHeight: 52, flexGrow: 1 })}>
            <Text maxFontSizeMultiplier={1.5} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Turn off', '끄기')}</Text>
          </Pressable>
        )}
        <GlowButton disabled={m === 0 || words === 0 || same} onPress={save} icon={on ? undefined : 'plus'} style={{ flexGrow: 3, flexShrink: 1, maxWidth: '100%' }}
          label={!on ? t(`Add ${m} min a night`, `매일 밤 ${m}분 추가`) : same ? t('Change', '변경') : t(`Change to ${m} min`, `${m}분으로 변경`)} />
      </View>
    </>
  );
}

// One sentence: what gets covered before the exam, or the minutes it would take
function covered(r: PlanResult, m: number, times: number, weakMin: number | null, allMin: number | null): string {
  if (r.weakTotal + r.pastTotal === 0) return t('Choose something to study.', '공부할 것을 골라 주세요.');
  const needs = (min: number | null, en: string, ko: string) => (min === null
    ? t(`There isn’t time for ${en} before the exam.`, `시험 전에 ${josa(ko, '을', '를')} 다 보기에는 시간이 부족해요.`)
    : t(`${en.charAt(0).toUpperCase() + en.slice(1)} ${en === 'everything' ? 'needs' : 'need'} ${min} min a night.`, `${josa(ko, '을', '를')} 다 보려면 매일 밤 ${min}분이 필요해요.`));
  if (allDone(r)) return t('Everything you picked comes up before the exam.', '고른 단어가 시험 전에 모두 나와요.');
  if (!weakDone(r)) return needs(weakMin, 'all your weak words', '약한 단어');
  if (r.weakTotal === 0 || m === 0) return needs(allMin, 'everything', '고른 단어');
  return t(`All your weak words come up ${times === 1 ? 'once' : 'twice'} before the exam. `, `약한 단어가 시험 전에 모두 ${times}번씩 나와요. `) + needs(allMin, 'everything', '고른 단어');
}

function Check({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name={on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={on ? c.good : c.muted} />
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, flex: 1, color: on ? c.ink : c.textSecondary }}>{label}</Text>
    </Pressable>
  );
}

function Bar({ label, n, of }: { label: string; n: number; of: number }) {
  const c = useTheme();
  const full = n >= of;
  return (
    <View accessible accessibilityLabel={t(`${label}: ${n} of ${of}`, `${label}: ${of}개 중 ${n}개`)} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}>
        <Text style={{ ...textStyle.note, color: c.ink }}>{label}</Text>
        <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: full ? c.goodText : c.ink, fontVariant: ['tabular-nums'] }}>{t(`${n} of ${of}`, `${of}개 중 ${n}개`)}{full ? ' ✓' : ''}</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.chartGrid, overflow: 'hidden' }}>
        <View style={{ width: `${of ? (n / of) * 100 : 0}%`, height: 8, borderRadius: 4, backgroundColor: full ? c.good : c.drop }} />
      </View>
    </View>
  );
}
