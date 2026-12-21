import { Pressable, ScrollView, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../../constants/colors';
import { glassCard } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { pct } from '../../lib/exam-projection';
import { letterOf } from '../../lib/grades';
import { josa, t, weekday } from '../../lib/i18n';
import { studyDay } from '../../lib/day';
import { nextDay } from '../../lib/mock-fixes';
import { MISREAD_MS, type FixEntry, type FixPlan, type FixReason, type MissedAnswer } from '../../lib/mock-test';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The mock test's results: "24 of 30", the expected grade before → after, then the missed words sorted under one
// reason each (Part 2), with the fix each reason gets and what the fixes add a night. Tap a word to change why.

export type Answered = MissedAnswer & { right: boolean };

export const REASON_ORDER: FixReason[] = ['learn', 'forgot', 'mixup', 'time'];
export const reasonName = (r: FixReason): string => ({
  learn: t('Never learned', '제대로 안 배웠어요'),
  forgot: t('Forgot', '잊어버렸어요'),
  mixup: t('Mixed up', '헷갈렸어요'),
  time: t('Ran out of time or misread', '시간 부족 또는 잘못 읽음'),
})[r];

// "Tonight", "Tomorrow", "Tue"
export function nightName(day: number): string {
  const today = studyDay();
  if (day <= today) return t('Tonight', '오늘 밤');
  if (day === nextDay(today)) return t('Tomorrow', '내일');
  return weekday(day);
}

const minutes = (sec: number) => Math.max(1, Math.round(sec / 60));
const grade = (x: number) => `${letterOf(x)} · ${pct(x)}`;

export function MockResults({ examName, answered, notReached, timeUp, before, after, fixes, plan, onChange, onPlay, onDone, retest = null }: {
  examName: string;          // "Midterm"
  answered: Answered[];
  notReached: number;        // questions not asked (time ran out, or you ended it)
  timeUp: boolean;
  before: number | null;     // expected score (0–1) when it started; null = no date
  after: number | null;
  fixes: Map<string, FixEntry>;   // word id → its reason now
  plan: FixPlan | null;
  onChange: (a: Answered) => void; // tap a missed word = change its reason
  onPlay: (a: Answered) => void;
  onDone: () => void;
  retest?: { first: { asked: number; correct: number } | null } | null; // Part 3: the retest, with the mock test's score
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const right = answered.filter((a) => a.right).length;
  const missed = answered.filter((a) => !a.right);
  const label = { ...typography.label, color: c.muted } as const;
  const note = { ...textStyle.note, color: c.textSecondary } as const;

  // One fix per reason, said once above its words
  const fixLine = (r: FixReason): string => ({
    learn: t('Comes back as a learn-again card in review this week.', '이번 주 복습에서 다시 익히기 카드로 나와요.'),
    forgot: t(`2 extra reviews on different days before the ${examName}.`, `${examName} 전에 다른 날 두 번 더 복습해요.`),
    mixup: t('Saved as a pair, then a side-by-side round in your Tricky words.', '두 단어를 짝으로 저장하고, 어려운 단어 시간에 나란히 비교해요.'),
    time: retest ? t('Nothing added: on the exam, read each question to the end.', '더해지는 건 없어요. 시험에서는 문제를 끝까지 읽어요.')
      : t('Goes into a timed round in the retest.', '재시험에서 시간 제한 문제로 나와요.'),
  })[r];

  // What this word's fix looks like: "With 반찬 · Tonight", "Learn again · Wed", "Answered in 1.2 s"
  const rowLine = (a: Answered, f: FixEntry): string => {
    const day = plan?.days.get(a.q.word.id);
    const when = day !== undefined ? nightName(day) : '';
    if (f.reason === 'mixup') return f.other
      ? t(`With ${f.other.word} · ${when}`, `${josa(f.other.word, '과', '와')} 비교 · ${when}`)
      : t(`Pick the other word in the round · ${when}`, `비교할 단어는 그때 골라요 · ${when}`);
    if (f.reason === 'learn') return t(`Learn again · ${when}`, `다시 익히기 · ${when}`);
    if (f.reason === 'time') return a.timeUp ? t('Time ran out on it', '이 문제에서 시간이 끝났어요')
      : a.ms < MISREAD_MS ? t(`Answered in ${(a.ms / 1000).toFixed(1)} s`, `${(a.ms / 1000).toFixed(1)}초 만에 답했어요`)
      : retest ? t('Answered wrong', '틀렸어요') : t('In the retest', '재시험에서');
    return t('2 reviews before the exam', '시험 전 복습 2번');
  };

  const nightly = plan?.nightly ?? [];
  const most = nightly.reduce((m, n) => Math.max(m, n.sec), 0);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 32, gap: 14 }}>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ ...typography.title, color: c.ink }}>{retest ? t('Retest done', '재시험 끝') : t('Mock test done', '모의시험 끝')}</Text>

      <View style={{ ...glassCard(c), alignItems: 'center', gap: 2 }}>
        <Text style={{ ...textStyle.number, color: c.ink }} maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit>
          {t(`${right} of ${answered.length}`, `${answered.length}개 중 ${right}개`)}
        </Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('right', '정답')}</Text>
        {retest?.first && (
          <Text style={[note, { textAlign: 'center', marginTop: 6 }]}>
            {t(`Mock test: ${retest.first.correct} of ${retest.first.asked} right`, `모의시험: ${retest.first.asked}개 중 ${retest.first.correct}개 정답`)}
          </Text>
        )}
        {notReached > 0 && (
          <Text style={[note, { textAlign: 'center', marginTop: 6 }]}>
            {timeUp
              ? t(`Time ran out · ${notReached} question${notReached === 1 ? '' : 's'} not reached`, `시간 종료 · ${notReached}문제는 못 풀었어요`)
              : t(`Ended early · ${notReached} question${notReached === 1 ? '' : 's'} not asked`, `일찍 끝냄 · ${notReached}문제는 안 풀었어요`)}
          </Text>
        )}
      </View>

      {before !== null && after !== null && (
        <View style={{ ...glassCard(c), gap: 4 }}>
          <Text style={label}>{t(`EXPECTED ${examName.toUpperCase()} GRADE`, `${examName} 예상 성적`)}</Text>
          <Text style={{ ...textStyle.heading, color: c.ink }} maxFontSizeMultiplier={1.3}>
            {grade(before)}  →  {grade(after)}
          </Text>
          <Text style={note}>{t('Your answers counted as reviews, so the forecast moved with them.', '답이 복습으로 기록돼서 예상 성적도 함께 바뀌었어요.')}</Text>
        </View>
      )}

      {missed.length > 0 && (
        <>
          <Text style={note}>{t('The app sorted each missed word by why it was probably missed. Tap a word to change it.', '틀린 단어를 이유별로 나눠 봤어요. 단어를 누르면 이유를 바꿀 수 있어요.')}</Text>
          {REASON_ORDER.map((r) => {
            const list = missed.filter((a) => fixes.get(a.q.word.id)?.reason === r);
            if (!list.length) return null;
            return (
              <View key={r} style={{ gap: 6 }}>
                <Text style={label}>{`${reasonName(r).toUpperCase()} · ${list.length}`}</Text>
                <View style={{ ...glassCard(c), gap: 0, paddingVertical: 6 }}>
                  <Text style={[note, { paddingTop: 6, paddingBottom: 4 }]}>{fixLine(r)}</Text>
                  {list.map((a) => {
                    const f = fixes.get(a.q.word.id)!;
                    return (
                      <View key={a.q.word.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: c.hairline }}>
                        <Pressable onPress={() => onChange(a)} accessibilityRole="button"
                          accessibilityLabel={t(`${a.q.word.word}: ${reasonName(r)}. Change why`, `${a.q.word.word}: ${reasonName(r)}. 이유 바꾸기`)}
                          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{a.q.word.word}</Text>
                            <Text style={{ ...textStyle.small, color: c.ink }} numberOfLines={2}>{a.q.word.meaning}</Text>
                            <Text style={note} numberOfLines={2}>
                              {!a.answer
                                ? t('You didn’t know it', '몰랐어요')
                                : a.q.kind === 'write'
                                  ? t(`You wrote: ${a.answer}`, `쓴 답: ${a.answer}`)
                                  : t(`You picked: ${a.answer}`, `고른 답: ${a.answer}`)}
                            </Text>
                            <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.goodText }} numberOfLines={2}>
                              {rowLine(a, f)}{f.reason !== f.guess ? t(' · your choice', ' · 직접 고름') : ''}
                            </Text>
                          </View>
                          <SymbolView name="chevron.up.chevron.down" size={14} tintColor={c.muted} />
                        </Pressable>
                        <Pressable onPress={() => onPlay(a)} accessibilityRole="button" accessibilityLabel={t(`Play ${a.q.word.word}`, `${a.q.word.word} 듣기`)} hitSlop={10}>
                          <SymbolView name="speaker.wave.2.fill" size={20} tintColor={c.ink} />
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}

          <Text style={label}>{t('WHAT THE FIXES ADD', '보충 시간')}</Text>
          <View style={{ ...glassCard(c), gap: 6 }}>
            {nightly.length ? (
              <>
                <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>
                  {t(`At most ${minutes(most)} min a night`, `하룻밤 최대 ${minutes(most)}분`)}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {nightly.map((n) => (
                    <View key={n.day} style={{ minHeight: 30, paddingHorizontal: 10, borderRadius: 15, justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
                      <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.ink }} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                        {`${nightName(n.day)} +${minutes(n.sec)} ${t('min', '분')}`}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={note}>
                  {t(`Inside your ${plan!.nightMin}-minute night: they take room in Tricky and Exam words, never homework. A night that's full passes them to the next one.`,
                    `${plan!.nightMin}분 안에서 해요: 어려운 단어와 시험 단어 시간에 들어가고, 숙제에는 안 들어가요. 그날 시간이 다 차면 다음 날로 넘어가요.`)}
                </Text>
              </>
            ) : (
              <Text style={note}>{retest ? t('Nothing added to your nights.', '밤 공부에 더해지는 건 없어요.') : t('Nothing added to your nights: these wait for the retest.', '밤 공부에 더해지는 건 없어요: 재시험에서 다시 나와요.')}</Text>
            )}
          </View>
        </>
      )}
      {answered.length > 0 && missed.length === 0 && (
        <Text style={[note, { textAlign: 'center' }]}>{t('No misses. Nice work!', '하나도 안 틀렸어요. 잘했어요!')}</Text>
      )}

      <GlowButton label={t('Done', '완료')} onPress={onDone} />
    </ScrollView>
  );
}
