import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../constants/colors';
import { t as tr } from '../../lib/i18n';
import { nav } from '../../lib/nav';
import { pushQueue } from '../../lib/sync';
import { offerUndo } from '../../lib/undo';
import type { WritingEntry } from '../../lib/writing';
import {
  addSuggestedWord, alreadyHave, compareWithLast, markCorrections, realLevel, trickyFromCheck, type Feedback, type SuggestedWord,
} from '../../lib/writing-ai';
import { Section } from '../fold-section';
import { GlowButton } from '../glass/glow-button';
import { capsule, glassCard } from '../glass/form';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// A checked piece (/write after the AI check), top to bottom: "Fixes: 3 → 1" (after Write again) and
// "4 of 6 words" (both open on a tap), the first next step, your text with its fixes right under it,
// then two closed cards: the natural version, and level + new words. Write again and Done stay at the bottom.
// Each mistake shows once: underlined in the text, with its fix and reason in the list.

const SHOWN = 3; // fixes before "Show N more"

export function FeedbackPage({ entry, text, feedback: f, chips, used, onSpeak, onAgain, onDone }: {
  entry: WritingEntry; text: string; feedback: Feedback;
  chips: ReactNode; used: number; // the word chips (write.tsx), and how many words were used
  onSpeak: (text: string) => void; onAgain: () => void; onDone: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [tricky] = useState(() => trickyFromCheck(entry.id));
  const [compare] = useState(() => compareWithLast(entry.id));
  const [showCompare, setShowCompare] = useState(false);
  const [showWords, setShowWords] = useState(false);
  const [showNatural, setShowNatural] = useState(false);
  const [showLevel, setShowLevel] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [picked, setPicked] = useState<number | null>(null); // the fix lit up after tapping its underlined part

  // Fixes in the order they come in the text (ones that can't be found there last)
  const parts = markCorrections(text, f.corrections);
  const inText = parts.flatMap((p) => (p.fix === null ? [] : [p.fix]));
  const order = [...inText, ...f.corrections.map((_, i) => i).filter((i) => !inText.includes(i))];
  const numbered = order.length > 1;
  const shown = showAll ? order : order.slice(0, SHOWN);

  const level = realLevel(f);
  const newWords = f.new_words ?? [];
  const [firstStep, ...otherSteps] = f.next_steps;
  const label = { ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary } as const;

  function tapPart(fix: number) {
    setPicked(picked === fix ? null : fix);
    if (order.indexOf(fix) >= SHOWN) setShowAll(true);
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingTop: 6, gap: 14 }}>
        <View>
          {compare && (
            <>
              <Line open={showCompare} onPress={() => setShowCompare(!showCompare)}
                label={tr(`Fixes: ${compare.before.corrections} → ${compare.after.corrections}`, `고친 곳: ${compare.before.corrections} → ${compare.after.corrections}`)}
                spoken={tr(`Fixes: ${compare.before.corrections} last time, ${compare.after.corrections} this time`, `고친 곳: 지난번 ${compare.before.corrections}개, 이번 ${compare.after.corrections}개`)}
                good={compare.after.corrections < compare.before.corrections} />
              {showCompare && (
                <View style={[glassCard(c), { gap: 6, marginBottom: 8 }]}>
                  <Text style={label}>{tr('LAST TRY → THIS TRY', '지난번 → 이번')}</Text>
                  <Change name={tr('Words used right', '바르게 쓴 단어')} better={compare.after.right > compare.before.right}
                    change={`${compare.before.right}/${compare.before.total} → ${compare.after.right}/${compare.after.total}`} />
                  {!!compare.before.topik && !!compare.after.topik && (
                    <Change name={tr('Level', '수준')} change={`${compare.before.topik} → ${compare.after.topik}`} />
                  )}
                </View>
              )}
            </>
          )}
          {entry.words.length > 0 && (
            <Line open={showWords} onPress={() => setShowWords(!showWords)}
              label={tr(`${used} of ${entry.words.length} words`, `단어 ${entry.words.length}개 중 ${used}개`)} />
          )}
          {showWords && (
            <View style={{ gap: 12, paddingTop: 4 }}>
              {chips}
              {tricky.length > 0 && (
                <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr(`Added to tricky words: ${tricky.join(', ')}`, `어려운 단어에 추가됨: ${tricky.join(', ')}`)}</Text>
              )}
            </View>
          )}
        </View>

        {!!firstStep && (
          <View style={[glassCard(c), { gap: 6 }]}>
            <Text style={label} accessibilityRole="header">{tr('WORK ON THIS NEXT', '다음에는 이걸 연습해요')}</Text>
            <Text style={{ ...textStyle.body, color: c.ink }} selectable>{firstStep}</Text>
          </View>
        )}

        {/* Your text, then its fixes */}
        <View style={[glassCard(c), { gap: 12 }]}>
          <Text style={label} accessibilityRole="header">{tr('MY WRITING', '내 글')}</Text>
          <Text style={{ ...textStyle.body, lineHeight: 30, color: c.ink }}>
            {parts.map((p, i) => {
              const fix = p.fix;
              if (fix === null) return <Text key={i}>{p.text}</Text>;
              return (
                <Text key={i} onPress={() => tapPart(fix)} style={{ color: c.amberText, backgroundColor: picked === fix ? c.amberBg : 'transparent' }}>
                  <Text style={{ textDecorationLine: 'underline' }}>{p.text}</Text>
                  {numbered && <Text style={{ fontSize: 11 }}>{` ${order.indexOf(fix) + 1}`}</Text>}
                </Text>
              );
            })}
          </Text>
          {order.length === 0 && (
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{tr('No mistakes found ✓', '틀린 곳이 없어요 ✓')}</Text>
          )}
          {shown.map((fix, n) => {
            const x = f.corrections[fix];
            const missing = !inText.includes(fix); // not underlined above, so say what it was
            return (
              <View key={fix} accessible accessibilityLabel={`${x.original} → ${x.fixed}. ${x.reason}`}
                style={{ flexDirection: 'row', gap: 10, borderRadius: 12, borderCurve: 'continuous', padding: 8, marginHorizontal: -8, marginVertical: -4, backgroundColor: picked === fix ? c.amberBg : 'transparent' }}>
                {numbered && <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.amberText, minWidth: 14 }}>{n + 1}</Text>}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.goodText }}>{missing ? `${x.original} → ${x.fixed}` : x.fixed}</Text>
                  <Text style={{ ...textStyle.note, color: c.textSecondary }}>{x.reason}</Text>
                </View>
              </View>
            );
          })}
          {order.length > SHOWN && (
            <Pressable onPress={() => setShowAll(!showAll)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: showAll }}
              style={({ pressed }) => ({ alignSelf: 'flex-start', paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
                {showAll ? tr('Show less', '접기') : tr(`Show ${order.length - SHOWN} more`, `${order.length - SHOWN}개 더 보기`)}
              </Text>
            </Pressable>
          )}
        </View>

        {!!f.natural && (
          <Section title={tr('More natural version', '더 자연스러운 표현')} open={showNatural} onToggle={() => setShowNatural(!showNatural)}>
            <Text style={{ ...textStyle.body, lineHeight: 27, color: c.ink }} selectable>{f.natural}</Text>
            <Pressable onPress={() => onSpeak(f.natural)} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('Listen to the natural version', '자연스러운 표현 듣기')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
              <SymbolView name="play.circle.fill" size={20} tintColor={c.ink} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Listen', '듣기')}</Text>
            </Pressable>
          </Section>
        )}

        {(!!f.summary || !!level || otherSteps.length > 0 || newWords.length > 0) && (
          <Section open={showLevel} onToggle={() => setShowLevel(!showLevel)}
            title={level
              ? newWords.length ? tr('Level and new words', '수준과 새 단어') : tr('Level and summary', '수준과 총평')
              : newWords.length ? tr('Summary and new words', '총평과 새 단어') : tr('Summary', '총평')}>
            <View style={{ gap: 14 }}>
              {!!f.summary && <Text style={{ ...textStyle.small, color: c.ink }}>{f.summary}</Text>}
              {level && (
                <View style={{ gap: 2 }}>
                  <Text style={label}>{tr('LEVEL', '수준')}</Text>
                  <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{[level.topik, level.sogang].filter(Boolean).join(' · ')}</Text>
                  <Text style={{ ...textStyle.small, color: c.textSecondary }}>{level.comment}</Text>
                </View>
              )}
              {otherSteps.length > 0 && (
                <View style={{ gap: 2 }}>
                  <Text style={label}>{tr('AFTER THAT', '그다음')}</Text>
                  {otherSteps.map((s) => <Text key={s} style={{ ...textStyle.small, color: c.ink }}>{s}</Text>)}
                </View>
              )}
              {newWords.length > 0 && <WordsToAdd entry={entry} words={newWords} />}
            </View>
          </Section>
        )}
      </ScrollView>

      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16), borderTopWidth: 1, borderTopColor: c.glassEdge }}>
        <Pressable onPress={onDone} accessibilityRole="button" style={(st) => [capsule(c)(st), { minHeight: 54, borderRadius: 27, minWidth: 100 }]}>
          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Done', '완료')}</Text>
        </Pressable>
        <GlowButton label={tr('Write again', '다시 쓰기')} onPress={onAgain} style={{ flex: 1 }} accessibilityHint={tr('A new try with the same words', '같은 단어로 새로 써요')} />
      </View>
    </View>
  );
}

// One quiet line that opens what's under it
function Line({ label, spoken, open, onPress, good = false }: { label: string; spoken?: string; open: boolean; onPress: () => void; good?: boolean }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityState={{ expanded: open }}
      accessibilityHint={open ? tr('Open. Tap to close', '열림. 눌러서 닫기') : tr('Closed. Tap to open', '닫힘. 눌러서 열기')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: good ? c.goodText : c.ink, fontVariant: ['tabular-nums'] }}>{label}</Text>
      <SymbolView name={open ? 'chevron.up' : 'chevron.down'} size={11} tintColor={c.muted} />
    </Pressable>
  );
}

function Change({ name, change, better = false }: { name: string; change: string; better?: boolean }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <Text style={{ ...textStyle.small, color: c.textSecondary }}>{name}</Text>
      <Text style={{ ...textStyle.small, flexShrink: 1, fontFamily: font.semibold, color: better ? c.goodText : c.ink, fontVariant: ['tabular-nums'] }}>{change}</Text>
    </View>
  );
}

// WORDS TO ADD: one tap adds a suggestion to the piece's course and unit (with Undo)
function WordsToAdd({ entry, words }: { entry: WritingEntry; words: SuggestedWord[] }) {
  const c = useTheme();
  // Where each suggestion already is (group name), refreshed after Add / Undo
  const haveNow = () => new Map(words.map((w) => [w.word, alreadyHave(w.word)] as const));
  const [have, setHave] = useState(haveNow);

  function addWord(w: SuggestedWord) {
    const undo = addSuggestedWord(entry.groupId, entry.unitId, w);
    if (!undo) {
      // An older check without an example sentence: finish it on Add words
      nav.push({ pathname: '/add-words', params: { group: entry.groupId, word: w.word, meaning: w.meaning, ...(entry.unitId ? { unit: entry.unitId } : {}) } });
      return;
    }
    void pushQueue();
    setHave(haveNow());
    offerUndo(tr(`Added ${w.word}`, `${w.word} 추가됨`), () => { undo(); void pushQueue(); setHave(haveNow()); });
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={{ ...textStyle.caption, fontFamily: font.semibold, letterSpacing: 0.5, color: c.textSecondary }}>{tr('WORDS TO ADD', '추가할 단어')}</Text>
      {words.map((w) => {
        const where = have.get(w.word);
        return (
          <View key={w.word} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ ...textStyle.small, color: c.ink }}><Text style={{ fontWeight: '600' }}>{w.word}</Text> · {w.meaning}</Text>
              {!!w.example && <Text style={{ ...textStyle.small, color: c.ink }}>{w.example}</Text>}
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{w.why}</Text>
            </View>
            {where ? (
              <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText, maxWidth: 110 }} numberOfLines={2}>{tr(`In ${where} ✓`, `${where}에 있음 ✓`)}</Text>
            ) : (
              <Pressable onPress={() => addWord(w)} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr(`Add ${w.word} to my words`, `내 단어에 ${w.word} 추가`)}
                style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1.5, borderColor: c.ink }}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Add', '추가')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr(`Add puts the word in this course${entry.unitId ? ' and unit (today’s set)' : ''}, with this example. Voices and the English come a few minutes later.`, `추가하면 이 예문과 함께 이 과정${entry.unitId ? '과 단원 (오늘 세트)' : ''}에 들어가요. 목소리와 영어는 몇 분 뒤에 와요.`)}</Text>
    </View>
  );
}
