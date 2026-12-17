import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { getGroups } from '../../lib/groups';
import { josa, t } from '../../lib/i18n';
import { allTricky } from '../../lib/tricky';
import { chipStyle } from '../glass/form';
import { GlowButton } from '../glass/glow-button';
import { PlayButton } from '../glass/play-button';
import { ActivityHeader, Capsule } from './parts';
import { useWordAudio, voicesFor } from './use-word-audio';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// "I know it, I'm just slow" (study schedule Batch 7): 5 quick rounds. A word plays (this word in 3 of them, other
// words of yours in 2), tap its meaning out of 4 as fast as you can. Shows the seconds each time and the average.
const ROUNDS = 5;
const TARGET_ROUNDS = 3;

const now = () => Date.now(); // (read in tap handlers only)
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

type Result = { right: number; rounds: number; avgSec: number };

export function QuickRounds({ word, onDone }: { word: Word; onDone: (result: Result | null) => void }) {
  const c = useTheme();
  const audio = useWordAudio();
  // Other words: your tricky ones first (the ones worth telling apart), then any with a different meaning
  const [plan] = useState(() => {
    const seen = new Set<string>([word.id]);
    const all = getGroups().flatMap((g) => g.words).filter((w) => w.meaning && w.meaning !== word.meaning && !seen.has(w.id) && !!seen.add(w.id));
    const tricky = allTricky();
    const others = [...shuffle(all.filter((w) => tricky.has(w.id))), ...shuffle(all.filter((w) => !tricky.has(w.id)))];
    const played = shuffle([...Array(TARGET_ROUNDS).fill(word), ...others.slice(0, ROUNDS - TARGET_ROUNDS)]) as Word[];
    while (played.length < ROUNDS) played.push(word);
    return played.map((w) => {
      const wrong = shuffle([...others.filter((o) => o.id !== w.id), ...(w.id === word.id ? [] : [word])]).slice(0, 3);
      return { word: w, options: shuffle([w, ...wrong]) };
    });
  });
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<string | null>(null);
  const [times, setTimes] = useState<number[]>([]);
  const [right, setRight] = useState(0);
  const startedAt = useRef(0); // set when each round starts playing
  const r = plan[round];

  useEffect(() => {
    const vs = voicesFor(r.word);
    audio.play(r.word, 'word', vs[round % Math.max(1, vs.length)] ?? null);
    startedAt.current = now();
    // a new round plays by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  function tap(id: string) {
    if (answer) return;
    const sec = (now() - startedAt.current) / 1000;
    setAnswer(id);
    setTimes((ts) => [...ts, sec]);
    if (id === r.word.id) setRight((n) => n + 1);
  }
  function next() {
    if (round + 1 >= ROUNDS) {
      audio.stop();
      const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
      onDone({ right, rounds: ROUNDS, avgSec: Math.round(avg * 10) / 10 });
      return;
    }
    setAnswer(null);
    setRound(round + 1);
  }
  const lastSec = times[times.length - 1];
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;

  return (
    <View style={{ gap: 16 }}>
      <ActivityHeader title={t('Quick rounds', '빠르게')} step={t(`${round + 1} of ${ROUNDS}`, `${round + 1}/${ROUNDS}`)} onSkip={() => { audio.stop(); onDone(null); }} />
      <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }} lineBreakStrategyIOS="hangul-word">
        {t('Tap the meaning as fast as you can.', '최대한 빨리 뜻을 고르세요.')}
      </Text>
      <View style={{ alignItems: 'center' }}>
        <PlayButton size={84} playing={audio.playing} onPress={() => { const vs = voicesFor(r.word); audio.play(r.word, 'word', vs[round % Math.max(1, vs.length)] ?? null); }}
          accessibilityLabel={t('Play again', '다시 듣기')} />
      </View>
      <View style={{ gap: 10 }}>
        {r.options.map((o) => {
          const isRight = !!answer && o.id === r.word.id;
          const isWrong = answer === o.id && o.id !== r.word.id;
          return (
            <Pressable key={o.id} onPress={() => tap(o.id)}
              style={[chipStyle(c, isRight), { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 14, minHeight: 54, justifyContent: 'center' }, isWrong && { borderColor: c.amberEdge, backgroundColor: c.amberBg }]}
              accessibilityRole="button" accessibilityLabel={o.meaning}>
              <Text style={{ ...textStyle.small, fontFamily: isRight ? font.semibold : font.medium, color: c.ink }}>
                {o.meaning}{answer && (isRight || isWrong) ? `  ·  ${o.word}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {answer && (
        <>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: answer === r.word.id ? c.accent : c.amberText, textAlign: 'center' }}>
            {answer === r.word.id ? t(`${lastSec.toFixed(1)} s ✓`, `${lastSec.toFixed(1)}초 ✓`) : t(`It was ${r.word.word}`, josa(r.word.word, '이에요', '예요'))}
            {times.length > 1 ? t(` · average ${avg.toFixed(1)} s`, ` · 평균 ${avg.toFixed(1)}초`) : ''}
          </Text>
          {round + 1 >= ROUNDS ? <GlowButton label={t('Done', '완료')} onPress={next} /> : <Capsule label={t('Next', '다음')} onPress={next} />}
        </>
      )}
    </View>
  );
}
