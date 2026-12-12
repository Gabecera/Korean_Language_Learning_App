# Glass redesign Part 3: the review session (listening card) + end-of-wave moment

Designs: `docs/design/glass/YourListening.dc.html` (audio side), `YourWaveDone.dc.html` (end-of-wave), the redesign
doc's notes for the written side. Visual only: every mode (Today's waves, new words, practice, test waves,
homework, exam, prep, tricky, bonus/catch-up), every button and the audio rules stay exactly as they are.

## Whole session screen (`app/review.tsx`)
- `AuroraBackground` (session variant) behind everything.
- **Top row:** glass round ✕ (Close) on the left, the group name in a glass pill in the middle; on the written side a
  glass round ✎ (Edit) on the right (still never on the audio side, so it can't give the word away).
- **Progress:** one bar part per wave, sized by count: done waves green with a soft glow, the current wave fills in
  drop-blue, later waves are a faint glass track. **No red** (was red / amber / ink). "7 / 21" on the right.
  Other modes: one bar (drop-blue fill).
- **Wave line** in drop-blue: "Wave 2 · Quick check · one answer each · 7 left" (bonus / catch-up / homework /
  practice / prep lines keep their text, in `textSecondary`). The small exam readiness bar stays, restyled.

## Audio side
- One big glass card (radius 34): a **sound wave** (about 28 bars), the **Orb** play button (112pt, speaker
  symbol, replaces 🔊), "Tap to play again", glass **1× / 0.75×** chips (selected = brighter glass).
- The sound wave lights up green left to right while the audio plays, following the player's real position
  (expo-audio gives the current time and length); bars are a fixed shape per word. The Orb breathes while
  playing. Reduce Motion: no breathing, the bars just turn green when it finishes.
- Keyboard up: the Orb shrinks to 64pt and the wave hides (like the 🔊 does now).
- "Guess the written form", a glass text field (54pt, radius 18, "들은 단어를 써 보세요"), `GlowButton` **Flip** (56pt).

## Written side
- The word big (52/700), a glass **Replay** chip (SF speaker symbol), the voice line.
- Hint / Real speech / Report as small glass pills with SF Symbols (`lightbulb`, `headphones`, `flag`) instead of
  💡 🎧 ⚑.
- Meaning; "Your answer" row as a glass row: **Correct = green edge + glow, otherwise amber edge** (no red).
- Example as a glass card: EXAMPLE label, glass "Play sentence" chip, the sentence, Show / Hide translation.
- "I know this ✓" (prep) as a glass pill. **Rating buttons** Repeat / Hard / Okay / Easy as glass capsules with the
  interval under the name (no filled colors; Repeat/Hard text amber-ish, Okay/Easy ink).

## Other states of the screen
- **Practice "Wave n done ✓" pause:** glass card in the middle, `GlowButton` Keep going, "Stop for now" link.
- **Done for today / Bonus done / practice done / new words done / prep done:** 수고했어요! + title on the aurora;
  "Go over today's N again", "Learn N new words", "Practice all N anyway" as glass capsules; the bonus offer
  ("Got time?") as a glass card with Keep going / Not tonight; `GlowButton` "Back to home" (one filled button);
  "Reset this group's progress" stays a quiet text link (amber, not red). The real-speech step
  (`components/mastery-step.tsx`, also on Home's done card) becomes a glass card.

## End-of-wave moment (`components/wave-moment.tsx`, YourWaveDone)
- Aurora background; title 32/700 + subtitle; the watering scene inside a **glass panel** (330 × 300, radius 40,
  scene 1.25×, soft green glow); the drops row; the chips ("6 words rescued" green tint + green edge, "+3
  remembered" glass); `GlowButton` "Next: Quick check" / "Done", and the quiet "Done for now" / "Optional: easy words"
  link. The once-a-night "Midterm ready" bar and "Shield earned ✓" chip keep working, restyled to match.

## Not in this part
Mastery check screen, hints, edit word, report sheet (Part 4/5), the warrior (next part, built into this new moment).

## Files
edit: `app/review.tsx` (layout + styles; logic untouched), `components/wave-moment.tsx`, `components/mastery-step.tsx`,
`components/ready-gain.tsx` (small style match), the readiness bar component (compact style), maybe a new
`components/sound-wave.tsx`; CLAUDE.md
