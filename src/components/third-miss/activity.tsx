import { useState } from 'react';

import type { Word } from '../../data/words';
import { finishActivity, setConfusedWith } from '../../lib/third-miss';
import type { Reason } from '../../lib/tricky';
import { HearRounds } from './hear-rounds';
import { MeaningStep } from './meaning-step';
import { MixupStep } from './mixup-step';
import { QuickRounds } from './quick-rounds';

// The third-miss activity for a word (study schedule Batch 7), in place of its card in the Tricky block.
// Saves the activity and its time when it ends (Skip included), unless `test` (Developer tools).
export function TrickyActivity({ word, reason, onDone, test = false }: { word: Word; reason: Reason; onDone: () => void; test?: boolean }) {
  const [startedAt] = useState(() => Date.now());
  function done(result: unknown, otherId?: string) {
    if (!test) {
      if (otherId) setConfusedWith(word.id, otherId);
      finishActivity(word.id, reason, startedAt, result ?? { skipped: true });
    }
    onDone();
  }
  if (reason === 'hear') return <HearRounds word={word} onDone={done} />;
  if (reason === 'meaning') return <MeaningStep word={word} onDone={done} />;
  if (reason === 'mixup') return <MixupStep word={word} onDone={done} />;
  if (reason === 'slow') return <QuickRounds word={word} onDone={done} />;
  return null;
}
