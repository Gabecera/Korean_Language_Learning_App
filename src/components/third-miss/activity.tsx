import { useRef, useState } from 'react';

import type { Word } from '../../data/words';
import { confusedWith, finishActivity, setConfusedWith } from '../../lib/third-miss';
import type { Reason } from '../../lib/tricky';
import { HearRounds } from './hear-rounds';
import { MeaningStep } from './meaning-step';
import { MixupStep } from './mixup-step';
import { QuickRounds } from './quick-rounds';

// Time in a browser (See photos, Hear real people say it) counts for at most this long, so a forgotten page can't close the Tricky block
const BROWSER_MAX_MS = 60_000;

// The third-miss activity for a word (study schedule Batch 7), in place of its card in the Tricky block.
// Saves the activity and its time when it ends (Skip included), unless `test` (Developer tools).
export function TrickyActivity({ word, reason, onDone, test = false, testOther, onTestOther }: {
  word: Word; reason: Reason; onDone: () => void; test?: boolean;
  testOther?: string; onTestOther?: (id: string) => void; // Developer tools: the mix-up word, remembered by the test screen only
}) {
  const [startedAt] = useState(() => Date.now());
  const browserMs = useRef(0);
  function done(result: unknown, otherId?: string) {
    if (!test) {
      if (otherId) setConfusedWith(word.id, otherId);
      const start = startedAt + Math.max(0, browserMs.current - BROWSER_MAX_MS);
      finishActivity(word.id, reason, start, result ?? { skipped: true });
    } else if (otherId) onTestOther?.(otherId);
    onDone();
  }
  const onBrowserTime = (ms: number) => { browserMs.current += ms; };
  if (reason === 'hear') return <HearRounds word={word} onDone={done} onBrowserTime={onBrowserTime} />;
  if (reason === 'meaning') return <MeaningStep word={word} onDone={done} onBrowserTime={onBrowserTime} />;
  if (reason === 'mixup') return <MixupStep word={word} known={testOther ?? confusedWith(word.id)} onDone={done} />;
  if (reason === 'slow') return <QuickRounds word={word} onDone={done} />;
  return null;
}
