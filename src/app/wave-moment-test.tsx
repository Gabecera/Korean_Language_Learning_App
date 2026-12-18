import { useLocalSearchParams } from 'expo-router';

import { WaveMoment, type WaveMomentInfo } from '../components/wave-moment';
import { getPreviewStage, growthLook, PLACEHOLDER, STAGES } from '../lib/growth';
import { nav } from '../lib/nav';
import type { MeterPart } from '../lib/today';

// Dev only (Settings → Developer tools → End-of-wave close-up): the end-of-wave moment with pretend waves,
// `/wave-moment-test?companion=plant|warrior&wave=1|2|3`. Uses the `test` prop, so Home's pours and hits
// are never marked as seen. Nothing is saved. Shows the stage picked in Preview growth stage, else stage 3.
export default function WaveMomentTest() {
  const q = useLocalSearchParams<{ companion?: string; wave?: string }>();
  const companion = q.companion === 'warrior' ? 'warrior' : 'plant';
  const wave = (Math.min(3, Math.max(1, Number(q.wave) || 1))) as 1 | 2 | 3;
  const preview = getPreviewStage() ? growthLook() : { stage: 3, step: null };
  const { stage, step } = preview;
  const minutes = [6, 3, 5];
  const parts: MeterPart[] = minutes.map((m, i) => ({
    wave: (i + 1) as 1 | 2 | 3, cards: 8, left: i < wave ? 0 : 8, minutes: m, done: i < wave,
  }));
  const info: WaveMomentInfo = {
    wave, last: wave === 3, parts,
    growth: { companion, stage, step, name: STAGES[stage - 1][companion], art: PLACEHOLDER[companion][stage - 1], remembered: 180, today: 2, stageUp: false },
    rescued: 4, gained: 1, minutesLeft: minutes.slice(wave).reduce((a, b) => a + b, 0),
    next: wave === 1 ? 'Quick check' : wave === 2 ? 'Words to keep fresh' : null,
    exam: null, boss: null, test: true, finished: wave === 3,
  };
  return <WaveMoment key={`${companion}${wave}`} info={info} onNext={() => nav.back()} onDone={() => nav.back()} bonus={null} />;
}
