import type { Gender } from './voice-picker';

// Gabe's 6 Google Chirp 3 HD voices. The same list is in scripts/generate-audio.mjs
// (built-in words), supabase/functions/make-audio (words added in the app) and
// supabase/functions/make-clip (mastery test clips): keep all four in sync.
export const VOICES: { name: string; gender: Gender; label: string }[] = [
  { name: 'Achernar', gender: 'F', label: 'Female 1' },
  { name: 'Zephyr', gender: 'F', label: 'Female 2' },
  { name: 'Pulcherrima', gender: 'F', label: 'Female 3' },
  { name: 'Charon', gender: 'M', label: 'Male 1' },
  { name: 'Orus', gender: 'M', label: 'Male 2' },
  { name: 'Puck', gender: 'M', label: 'Male 3' },
];
