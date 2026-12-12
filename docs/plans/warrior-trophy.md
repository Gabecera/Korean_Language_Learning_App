# Warrior: exam trophy

✅ Built Dec 12, 2026. The trophy sits above the scene rather than in the warrior's hand.

Gabe (Dec 12, 2026): "do warrior trophy". During an exam's prep window the boss falls every night, but
nothing marks the exam itself. The trophy closes that loop. The older plans already listed "Trophy on the
Progress page after the exam" (`exam-gear-buds.md`, `warrior-companion.md`).

## Which exams
Exams that get a boss: midterm, final and other. They need a date and a projection. Quizzes don't get a trophy;
they're the milestones on the way.

## The tier = how ready you were on exam day
From `projection(e)` of the past exam: `readyShare` = ready ÷ studied words on exam day. Past projections are
already frozen at exam day. The tiers use the same checkpoints as the gear:

| Ready on exam day | Trophy | Gear it matches |
|---|---|---|
| ≥ 95% | **Gold** trophy | Sword |
| ≥ 85% | **Silver** trophy | Helmet |
| ≥ 70% | **Bronze** trophy | Shield |
| below 70% | **Finisher ribbon** | none |

There is never a red or "failed" state. The ribbon still says you finished the exam.

## The moment (once per exam)
- **When:** the first time Home opens on the day after the exam or later. It's opened once, like Choose
  companion (localStorage `trophy.seen.<examId>`), and only for exams up to 14 days back.
- **Where:** a new full-screen modal, `/trophy?exam=`.
- **What it shows:**
  - **The scene:**
    - Warrior: the warrior stands next to the fallen boss, holding the trophy up.
    - Plant: the blossom stage with the trophy beside the pot (simple; the plant doesn't fight).
  - **The trophy itself:** a drawn svg cup in gold, silver or bronze (or a ribbon). It grows in with a spring,
    a few light sparkles circle it, and you feel a success haptic. Reduce Motion = it's simply there.
  - **Title:**
    - "Midterm boss defeated!" for gold, silver and bronze
    - "Midterm done ✓" for the ribbon
  - **Line:** "143 of 150 words ready on exam day · 95%"
  - **Gear row:** the earned Shield, Helmet and Sword (the same `GearRow` as on the exam details page).
  - **Button:** one `GlowButton` "Put it on the shelf", which closes the screen.

## The trophy shelf
- **Where:** on the **Progress** page, a "TROPHIES" glass card. Only shown once at least one exam is done.
- **What:** a row of small trophies (newest first), each with the exam's name and month. Tap one = that exam's
  details.
- **Data:** worked out from past exams each time (no new table): `trophies()` in `lib/trophy.ts`.

## Dev test
Settings → Testing → "Show a trophy": opens `/trophy` with a pretend exam, with chips for gold, silver,
bronze and ribbon, and for warrior or plant. Nothing is saved.

## Files
- new: `src/lib/trophy.ts`
  - `trophyFor(exam)`: tier, ready, total, share, gear
  - `trophies()`: the shelf
  - `trophyToShow()`: Home's once-per-exam check
- new: `src/components/trophy-cup.tsx` (the svg cup and ribbon)
- new: `src/app/trophy.tsx` (the moment; registered in `_layout.tsx` as a fullScreenModal)
- `src/app/(tabs)/index.tsx`: opens `/trophy` once (after the companion chooser check)
- `src/app/progress.tsx`: the TROPHIES card
- `src/app/settings.tsx`: dev test link
- CLAUDE.md

## Check on the phone
1. Settings → Testing → Show a trophy: each tier, warrior and plant, light and dark, Reduce Motion.
2. For a real exam: give a midterm yesterday's date. Home opens the trophy once; it doesn't open again.
   Progress shows it on the shelf, and tapping it opens the exam details.
