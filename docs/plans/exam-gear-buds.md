# Plan: tonight's readiness gain, gear checkpoints, buds (Part 3c-4)

> **Changed Dec 13, 2026 (bot findings Batch 4, `docs/plans/bot-findings-fixes.md`):** the exam number is now the
> **expected score** (average predicted recall on exam day over the exam's Keep words, never studied = 0), goal 90%.
> Gear / buds checkpoints (70 / 85 / 95) and "+6% tonight" now use the expected score with only what's scheduled (`scoreNow`), not ready ÷ studied words.

From `simple-home-and-add.md` (screens 19, 23, 25) and `docs/design/glass/YourExam.dc.html`. Only during an exam's
window (the exam the Home pill shows: `windowExam()`). Nothing negative, ever: no bar or chip when there's no gain.

## 1. Once-a-night "Midterm ready" bar (screen 23)
- Where: the end-of-wave moment after the **last required wave** ("Watered today ✓"), between the drops and the
  chips. Never after Wave 1/2, the bonus or practice. At most once a day (localStorage `examReady.shown`).
- What: "Midterm ready" label, a bar = Ready now (same number as the details page: ready ÷ studied words).
  The part from the start of tonight is light green, the rest solid green; "+6% tonight" pops above the gain;
  the number counts up "78% → 84%".
- Start of tonight = the first count of the day, saved in localStorage `examReady.start` ({ exam, day, ready })
  the first time the projection is worked out that day.
- Only shown when tonight's gain is at least 1 word (and rounds to +1% or more); otherwise nothing.
- Motion: bar moves over 0.7 s with the number, the pop fades after 2 s. Reduce Motion = final state, no movement.
- The projection is worked out fresh here (not the 3-second cache), so tonight's answers count.
- (This bar moves in one sitting, so it fits the "no unfillable bars" rule.)

## 2. Gear checkpoints on the exam details page (screen 25 / YourExam)
- The "Ready now" card becomes: "Ready now 82%", the bar with small ticks at 70 / 85 / 95%, and a row of three
  circles: **Shield 70% · Helmet 85% · Sword 95%**. Earned = filled green circle with a glow; not yet = dashed
  outline. Under it: "Helmet at 85%" (the next one), or "All gear earned ✓".
- Icons: the shield / helmet / sword drawings from `YourExam.dc.html` (SF Symbols has no helmet or sword), drawn with
  react-native-svg.
- Earned = Ready now ≥ the checkpoint today (it can drop back if words slip; the circle just goes back to dashed,
  no message).
- Announced once: when tonight's gain crosses a checkpoint, the Watered-today screen also shows a chip
  "Shield earned ✓" next to the other chips (once per checkpoint per exam, localStorage `examGear.<exam>`).

## 3. Buds on Home's plant (screen 19)
- During the exam window, three small pink buds sit around the plant (placeholder art, like the plant emoji):
  one per checkpoint. A closed bud (small pink dot) until that checkpoint is earned, then an open flower 🌸.
  So the buds open as readiness rises, and all three are open at 95% (near full bloom on exam day).
- Accessibility label on the plant adds "2 of 3 buds open".
- Outside the window, no buds. The stage, name and words-remembered line never change for this.

## Not in this part
- Warrior companion's boss / health bar (the companion chooser isn't built yet; plant only for now).
- Trophy on the Progress page after the exam.
- Final art (buds and gear are placeholders).

## Files
- new: `src/components/exam-gear.tsx` (gear circles + icons), `src/components/ready-gain.tsx` (the tonight bar)
- edit: `lib/exam-projection.ts` (`readyNow`, start-of-day count, checkpoints, `tonightGain()`, fresh option),
  `components/wave-moment.tsx` (bar + "Shield earned ✓" chip on the last wave), `app/review.tsx` (pass the gain in),
  `app/exam-details.tsx` (gear card), `components/home/growth-section.tsx` (buds), CLAUDE.md
