import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { allWords } from '../../lib/groups';
import { josa, t } from '../../lib/i18n';
import { BLANK } from '../../lib/korean-match';
import { mixupRounds, type Round } from '../../lib/mixup-rounds';
import { mixupSuggestions } from '../../lib/third-miss';
import { chipStyle, chipText, glassInput } from '../glass/form';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, activityTime, Capsule, Card, Highlighted } from './parts';
import { useWordAudio, voicesFor } from './use-word-audio';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "I mix it up with another word" (study schedule Batch 7; docs/plans/tricky-word-hooks.md Part 2): pick (or type)
// the other word (skipped when the app already knows it: `known`), see both side by side with their voices and
// example sentences, then 5 short rounds: 2 by ear, 3 by meaning (lib/mixup-rounds.ts).
const NEXT_MS = 1000; // a right answer moves on by itself after this

type Result = { other: string; right: number; rounds: number; ear: number; meaning: number }; // right answers by ear / by meaning

export function MixupStep({ word, known, onDone }: { word: Word; known: string | null; onDone: (result: Result | null, otherId?: string) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  const all = useMemo(() => {
    const seen = new Set<string>();
    // (not a word spelled the same: 배 and 배 can't be told apart by ear)
    return allWords().filter((w) => w.word !== word.word && !seen.has(w.id) && !!seen.add(w.id));
  }, [word.word]);
  const [query, setQuery] = useState('');
  const [other, setOther] = useState<Word | null>(() => all.find((w) => w.id === known) ?? null);
  const [phase, setPhase] = useState<'pick' | 'compare' | 'rounds'>(other ? 'compare' : 'pick');
  const [round, setRound] = useState(0);
  const [right, setRight] = useState({ ear: 0, meaning: 0 });
  const [answer, setAnswer] = useState<string | null>(null); // the id tapped this round
  const [rounds, setRounds] = useState<Round[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const q = query.trim();
  const choices = q
    ? all.filter((w) => w.id !== word.id && (w.word.includes(q) || w.meaning.toLowerCase().includes(q.toLowerCase()))).slice(0, 6)
    : mixupSuggestions(word, all);

  const pair = other ? [word, other] : [word];
  const now = rounds[round];
  const target = now ? pair[now.answer] : word;
  const last = round + 1 >= rounds.length;
  // An ear round plays its word; a meaning round is quiet
  function playRound(i = round, list = rounds) {
    if (list[i]?.kind !== 'ear') { audio.stop(); return; }
    const w = pair[list[i].answer];
    const vs = voicesFor(w);
    audio.play(w, 'word', vs[i % Math.max(1, vs.length)] ?? null);
  }
  function start() {
    if (!other) return;
    const list = mixupRounds([word, other]);
    setRounds(list);
    setPhase('rounds');
    playRound(0, list);
  }
  function pick(w: Word) {
    setOther(w);
    setPhase('compare');
  }
  function tap(id: string) {
    if (answer) return;
    setAnswer(id);
    if (id !== target.id) return;
    const by = now.kind === 'ear' ? 'ear' : 'meaning';
    setRight((r) => ({ ...r, [by]: r[by] + 1 }));
    if (!last) timer.current = setTimeout(nextRound, NEXT_MS);
  }
  function nextRound() {
    const n = round + 1;
    if (last) {
      audio.stop();
      onDone({ other: other!.id, right: right.ear + right.meaning, rounds: rounds.length, ...right }, other!.id);
      return;
    }
    setAnswer(null);
    setRound(n);
    playRound(n);
  }

  return (
    <View style={{ gap: 16 }}>
      <ActivityHeader
        title={t('Side by side', '나란히 보기')}
        step={`${phase === 'rounds' ? `${t(`${round + 1} of ${rounds.length}`, `${round + 1}/${rounds.length}`)} · ` : ''}${activityTime('mixup')}`}
        onSkip={() => { if (timer.current) clearTimeout(timer.current); audio.stop(); onDone(null); }}
      />
      {phase === 'pick' && (
        <>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }} lineBreakStrategyIOS="hangul-word">
            {t(`Which word do you mix ${word.word} up with?`, `${word.word}, 어떤 단어랑 헷갈려요?`)}
          </Text>
          <TextInput
            value={query} onChangeText={setQuery} placeholder={t('Type the word or its meaning', '단어나 뜻을 입력하세요')}
            placeholderTextColor={c.muted} style={glassInput(c)} autoCorrect={false} accessibilityLabel={t('Search your words', '내 단어 검색')}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {choices.map((w) => (
              <Pressable key={w.id} onPress={() => pick(w)} style={[chipStyle(c, false), { paddingHorizontal: 14, paddingVertical: 10 }]}
                accessibilityRole="button" accessibilityLabel={`${w.word}, ${w.meaning}`}>
                <Text style={chipText(c, false)}>{w.word} <Text style={{ fontWeight: '400' }}>· {w.meaning}</Text></Text>
              </Pressable>
            ))}
          </View>
          {!choices.length && (
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {q ? t("It's not in your words. Try another spelling.", '내 단어에 없어요. 다르게 입력해 보세요.') : t('Type the other word above.', '위에 다른 단어를 입력하세요.')}
            </Text>
          )}
        </>
      )}
      {phase !== 'pick' && other && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {pair.map((w) => {
            const isAnswer = phase === 'rounds' && answer !== null && w.id === target.id;
            const isWrong = phase === 'rounds' && answer === w.id && w.id !== target.id;
            return (
              <Glass key={w.id} radius={22} blur={false} selected={isAnswer} style={{ flex: 1, borderColor: isAnswer ? c.goodEdge : isWrong ? c.amberEdge : undefined }}
                onPress={phase === 'rounds' ? () => tap(w.id) : undefined}
                accessibilityRole={phase === 'rounds' ? 'button' : undefined} accessibilityLabel={w.word}>
                <View style={{ padding: 16, alignItems: 'center', gap: 8, minHeight: phase === 'compare' ? 140 : 110, justifyContent: phase === 'compare' ? 'flex-start' : 'center' }}>
                  <Text style={[typography.title, { color: c.ink }]} maxFontSizeMultiplier={1.3} adjustsFontSizeToFit numberOfLines={1}>{w.word}</Text>
                  {phase === 'compare' && (
                    <PlayButton size={48} onPress={() => audio.play(w, 'word')} accessibilityLabel={t(`Play ${w.word}`, `${w.word} 듣기`)} />
                  )}
                  {(phase === 'compare' || answer) && <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{w.meaning}</Text>}
                  {phase === 'compare' && !!w.sentenceKo && <Highlighted sentence={w.sentenceKo} word={w.word} size={15} center />}
                </View>
              </Glass>
            );
          })}
        </View>
      )}
      {phase === 'compare' && (
        <>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {t('Listen to both and read the sentences. Then 5 quick rounds.', '둘 다 듣고 예문을 읽어 보세요. 그다음 짧게 5번 골라요.')}
          </Text>
          <GlowButton label={t('Start', '시작')} onPress={start} />
          <Pressable onPress={() => { audio.stop(); setOther(null); setPhase('pick'); }} hitSlop={10} style={{ alignSelf: 'center' }} accessibilityRole="button">
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('Different word', '다른 단어')}</Text>
          </Pressable>
        </>
      )}
      {phase === 'rounds' && now && (
        <>
          {now.kind === 'ear' ? (
            <View style={{ alignItems: 'center' }}>
              <PlayButton size={84} playing={audio.playing} onPress={() => playRound()} accessibilityLabel={t('Play again', '다시 듣기')} />
            </View>
          ) : (
            <Card>
              {now.kind === 'meaning' ? <Text style={{ ...textStyle.sentence, color: c.ink, textAlign: 'center' }}>{now.text}</Text>
                : answer ? <Highlighted sentence={target.sentenceKo} word={target.word} center />
                : <Text style={{ ...textStyle.sentence, color: c.ink, textAlign: 'center' }} lineBreakStrategyIOS="hangul-word" accessibilityLabel={now.text.replaceAll(BLANK, t('blank', '빈칸'))}>{now.text}</Text>}
            </Card>
          )}
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: answer ? (answer === target.id ? c.accent : c.amberText) : c.textSecondary, textAlign: 'center' }}>
            {!answer ? (now.kind === 'ear' ? t('Which one was it?', '어느 단어였어요?') : now.kind === 'sentence' ? t('Which word goes in the blank?', '빈칸에 어떤 단어가 들어가요?') : t('Which word means this?', '이 뜻의 단어는 뭐예요?')) : answer === target.id ? t(`Right: ${target.word} ✓`, `맞아요: ${target.word} ✓`) : t(`It was ${target.word} · ${target.meaning}`, `${josa(target.word, '이었어요', '였어요')} · ${target.meaning}`)}
          </Text>
          {answer && (last
            ? <GlowButton label={t('Done', '완료')} onPress={nextRound} />
            : answer !== target.id && <Capsule label={t('Next', '다음')} onPress={nextRound} />)}
        </>
      )}
    </View>
  );
}
