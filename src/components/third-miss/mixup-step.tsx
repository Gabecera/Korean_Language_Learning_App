import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { getGroups } from '../../lib/groups';
import { josa, t } from '../../lib/i18n';
import { mixupSuggestions } from '../../lib/third-miss';
import { chipStyle, chipText, glassInput } from '../glass/form';
import { Glass } from '../glass/glass';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, Capsule } from './parts';
import { useWordAudio, voicesFor } from './use-word-audio';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "I mix it up with another word" (study schedule Batch 7): pick (or type) the other word, see both side by side
// with their voices, then 4 rounds by ear: one of the two plays, tap which it was.
const ROUNDS = 4;

type Result = { other: string; right: number; rounds: number };

export function MixupStep({ word, onDone }: { word: Word; onDone: (result: Result | null, otherId?: string) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  const all = useMemo(() => {
    const seen = new Set<string>();
    return getGroups().flatMap((g) => g.words).filter((w) => !seen.has(w.id) && !!seen.add(w.id));
  }, []);
  const [query, setQuery] = useState('');
  const [other, setOther] = useState<Word | null>(null);
  const [phase, setPhase] = useState<'pick' | 'compare' | 'rounds'>('pick');
  const [round, setRound] = useState(0);
  const [right, setRight] = useState(0);
  const [answer, setAnswer] = useState<string | null>(null); // the id tapped this round
  // Which word plays each round: both come up at least once
  const [plays] = useState(() => {
    const p = [0, 1, ...Array.from({ length: ROUNDS - 2 }, () => (Math.random() < 0.5 ? 0 : 1))];
    return p.sort(() => Math.random() - 0.5);
  });

  const q = query.trim();
  const choices = q
    ? all.filter((w) => w.id !== word.id && (w.word.includes(q) || w.meaning.toLowerCase().includes(q.toLowerCase()))).slice(0, 6)
    : mixupSuggestions(word, all);

  const pair = other ? [word, other] : [word];
  const target = other ? pair[plays[round]] : word;
  function playRound(i = round) {
    if (!other) return;
    const w = pair[plays[i]];
    const vs = voicesFor(w);
    audio.play(w, 'word', vs[i % Math.max(1, vs.length)] ?? null);
  }
  function pick(w: Word) {
    setOther(w);
    setPhase('compare');
  }
  function tap(id: string) {
    if (answer) return;
    setAnswer(id);
    if (id === target.id) setRight((n) => n + 1);
  }
  function nextRound() {
    const n = round + 1;
    if (n >= ROUNDS) {
      audio.stop();
      onDone({ other: other!.id, right, rounds: ROUNDS }, other!.id);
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
        step={phase === 'rounds' ? t(`${round + 1} of ${ROUNDS}`, `${round + 1}/${ROUNDS}`) : undefined}
        onSkip={() => { audio.stop(); onDone(null); }}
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
                <View style={{ padding: 16, alignItems: 'center', gap: 8, minHeight: 140, justifyContent: 'center' }}>
                  <Text style={[typography.title, { color: c.ink }]} maxFontSizeMultiplier={1.3} adjustsFontSizeToFit numberOfLines={1}>{w.word}</Text>
                  {(phase === 'compare' || answer) && <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{w.meaning}</Text>}
                  {phase === 'compare' && (
                    <PlayButton size={48} onPress={() => audio.play(w, 'word')} accessibilityLabel={t(`Play ${w.word}`, `${w.word} 듣기`)} />
                  )}
                </View>
              </Glass>
            );
          })}
        </View>
      )}
      {phase === 'compare' && (
        <>
          <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>
            {t('Listen to both. Then pick which one you hear.', '둘 다 들어 보세요. 그다음 들리는 단어를 골라요.')}
          </Text>
          <GlowButton label={t('Start: pick by ear', '시작: 듣고 고르기')} onPress={() => { setPhase('rounds'); playRound(0); }} />
        </>
      )}
      {phase === 'rounds' && (
        <>
          <View style={{ alignItems: 'center' }}>
            <PlayButton size={84} playing={audio.playing} onPress={() => playRound()} accessibilityLabel={t('Play again', '다시 듣기')} />
          </View>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: answer ? (answer === target.id ? c.accent : c.amberText) : c.textSecondary, textAlign: 'center' }}>
            {!answer ? t('Which one was it?', '어느 단어였어요?') : answer === target.id ? t(`Right: ${target.word} ✓`, `맞아요: ${target.word} ✓`) : t(`It was ${target.word}`, josa(target.word, '이었어요', '였어요'))}
          </Text>
          {answer && (round + 1 >= ROUNDS
            ? <GlowButton label={t('Done', '완료')} onPress={nextRound} />
            : <Capsule label={t('Next', '다음')} onPress={nextRound} />)}
        </>
      )}
    </View>
  );
}
