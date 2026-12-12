# Plan: the warrior companion (chooser, training dummy, Midterm boss)

From `simple-home-and-add.md` (Growth system; screens 13, 15, 17, 20, 24). Same rules as the plant: grows with words
remembered, never shrinks, nothing negative. Glass look (like Home take 2). Art is placeholder until the Figma PNGs.

## 1. Chooser: "Choose what grows" (screen 13)
- New screen `/choose-companion` (full-screen, glass): title, "It grows as words stick in your memory. It never
  shrinks if you miss a day. You can change it any time in Settings.", two glass option cards side by side:
  **Plant** (Seed → blossom tree) and **Warrior** (Trainee → general), each with its stage-3 placeholder art and a
  round check (selected = green edge + filled check), a dashed "More to choose from later" row, and the
  `GlowButton` Continue.
- Shown once: the next time Home appears and no choice was saved yet (app_settings `companionChosen`; so you'll see
  it once too). Also from Settings → **WHAT GROWS** ("Plant · change").
- Switching keeps your stage and words remembered (the stage is about words, not the companion).

## 2. Home with the warrior (screen 15, glass layout)
- The plant scene is replaced by a **training scene**: the warrior (stage placeholder art) on the left, a drawn
  training dummy (post, crossbar, round head) on the right, on the same glass platform and glow.
- The day's waves are the dummy's **health**: a red bar in segments under it, one per required wave, sized by
  minutes (like the drops). A finished wave's segment is empty. Line under the stats: "2 hits left" →
  "Foe defeated ✓" (instead of "1 of 3 waves watered").
- First look after a finished wave: one short hit plays once (warrior lunges, spark, segment drains; seen-state in
  localStorage `home.hitSeen`, like the plant's pour). Reduce Motion = no lunge.
- Greeting already says "Your training is waiting." / "Training done for today."

## 3. End-of-wave moment (screen 17)
- Same screen, warrior version: warrior lunges → spark + "-1" pops on the dummy → that wave's segment drains.
  Medium haptic (plant: light). Tap to skip; Reduce Motion = no movement.
- Copy: Wave 1 "Hardest part done ✓ · Wave 1 · Tricky. The biggest hit landed." / Wave 2 "Quick check done ✓ ·
  Another hit." / last "Foe defeated ✓ · All 3 waves. Today's foe is down." (the dummy tips over) / bonus
  "Bonus done ✓ · Bonus loot." (sparkle only).

## 4. Exam window: the Midterm boss (screens 20, 24)
- During the window the **boss replaces the dummy** (placeholder: the dummy in red with horns). No boss health on
  Home (as the doc says): Home shows only the boss.
- **Gear on the warrior** instead of buds: the earned pieces (shield / helmet / sword icons from 3c-4) shown small
  next to the warrior; not-yet pieces aren't shown.
- Last wave of the night (once a night, same rules as the "Midterm ready" bar): **"Midterm boss" health bar**:
  health = 100% − Ready now. Red drops right away, a white damage trail drains after it, "-6% tonight" pops,
  "24% → 18%". "Shield earned ✓" chip the same as now. The Final uses "Final boss".

## 5. Settings
- New **WHAT GROWS** row: "Plant" / "Warrior" → opens the chooser.

## Not in this part
Final art (PNG stages, dummy, boss), "More to choose from" companions, trophy on Progress.

## Files
- new: `src/app/choose-companion.tsx`, `src/components/home/training.tsx` (warrior + dummy/boss scene, hit animation)
- edit: `lib/settings.ts` (`companionChosen`), `_layout.tsx` (route), `components/home/growth-section.tsx` (scene by
  companion, "2 hits left"), `components/wave-moment.tsx` (warrior copy + scene), `components/ready-gain.tsx` (boss
  variant), `(tabs)/index.tsx` (show the chooser once), `app/settings.tsx` (WHAT GROWS), CLAUDE.md
