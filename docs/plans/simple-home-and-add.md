# Plan: simpler app (Candid-style), growth home, 3 tabs + one Add button

Design (source of truth): https://www.figma.com/design/kXBO6jLdbNjESgUUZcFi5v
Screens are numbered in the file; this plan refers to them by number.
**Screenshots of the screens are in `docs/design/` (read `docs/design/README.md`). Look at the matching picture
before building each screen. If a picture and this plan disagree, this plan wins.**

## Why
The app shows too many choices at once (the old "Done for today" screen had 7 buttons).
Too many choices make people freeze. Every screen answers one question, "what do I do next?",
with **one** big button. Everything else is one tap away, not on screen.

## Design rules (apply to every screen)
1. **One filled (primary) button per screen.** Other actions are quiet text links or live elsewhere.
2. **Home shows only progress and what to do.** Nothing else.
3. **Smart defaults over questions.** Preselect the last-used group/set, the next class day, 30 words a night.
4. **Every Add flow is one sheet, one screen, one button.** No multi-step wizards.
5. **Optional actions are small pills** ("Optional, if you have time"): about 32pt tall, 13pt text, small green
   icon + label + muted time ("Easy words · 1 min"), wrapping in a row. Never the size of a real button or row.
6. **Nothing destructive on main screens.** Reset/delete lives in a group's "…" settings, behind a confirm alert.
6. Whole screen scrolls when needed; respect top and bottom safe areas; nothing absolutely positioned over content.

## Look
- Dark background `#121316`, cards `#1D1E22`, raised `#26272C`, borders `#34353A`.
- Text `#F4F4F5`, secondary `#A1A1AA`, muted `#6B6B73`. Accent green `#7CE3A6`.
- **Primary button: deep winter blue `#2C6497` with white text** (Gabe, Dec 12; was peach `#E8C2AC`), 56pt tall, radius 18.
- Cards radius 24–30. System font (SF Pro); Korean renders in the system Korean font.
- Put these in the existing theme (`constants/colors`) rather than hardcoding per screen.

### Light mode ("warm paper", not gray)
Light mode must not be dark mode with the colors flipped. Depth comes from warmth, soft shadows and one tinted
stage, not from borders on gray.

| Role | Light value | Notes |
|---|---|---|
| Page background | `#C9DECD` | sage (Gabe, Dec 12; was latte `#F2E8DC`, cream `#FBF7F2` before that) |
| Cards | `#DEEDE0` (Gabe, Dec 12; was `#FFFFFF`) + shadow `0 1px 2px rgba(60,40,20,0.06), 0 6px 16px rgba(60,40,20,0.07)` | no visible border (hairline `#EFE6DC` only between rows inside a card) |
| Raised / chips / selected tab | `#F3ECE4` | |
| Text / secondary / muted | `#1F1B16` / `#6E655C` / `#A39A90` | warm, not blue-gray |
| Accent green (labels, ✓, bars) | `#1E9E62` | darker than dark mode's `#7CE3A6` so it reads on white |
| Green chip bg / text | `#E3F5EA` / `#14794A` | "6 words rescued", badges |
| **Primary button** | **`#1F4E79` with white text** | deep winter blue (Gabe, Dec 12; was coral-peach `#F2A27E`). Dark mode `#2C6497` |
| **Companion stage** | Plant `#E4F4EA` (mint) · Warrior `#F6EBDD` (sand) | rounded 22–24 panel behind the art + stage name + words remembered (no growth bar) |
| Water drops | `#4AA8F0` filled, `#C9BFB3` empty outline | |
| Foe / boss health | `#EF5B5B` | |
| Amber (exam "+5 min") | bg `#FFF1D6`, text `#9A5B00` | |
| Tab bar | white pill with shadow `0 2px 10px rgba(60,40,20,0.10)`; selected item `#F3ECE4` | |
| **+ button** | **`#1F1B16` circle with white +** | the one dark anchor on the light screen |

Also on home in both modes: the companion section should hug its content (no large empty gap between the growth
bar and the daily meter). Mockups of light Home, Review and end-of-wave are described above; dark screenshots in
`docs/design/` show the layout.

## Navigation (screens 3–5, 14, 15, 18)
Tabs: **Home · Review · Homework · Groups**, plus a separate round **+** button to the right of the tab pill.
(Screen 1 is an old first idea; ignore it.)
- `src/app/(tabs)/index.tsx` = **Home** tab (screens 14/15): progress and what to do only.
- New `src/app/(tabs)/review-tab.tsx` (or similar) = **Review** tab (screen 18). The existing `src/app/review.tsx`
  stays as the review session screen it opens.
- New `src/app/(tabs)/homework.tsx` = **Homework** tab (screen 3).
- `src/app/(tabs)/groups.tsx` = **Groups** tab (screen 4).
- `src/app/(tabs)/progress.tsx` leaves the tab bar. Reach Progress and Settings from the round avatar
  (initials) at the top right of home.

**+ button (screen 5):** blurs/dims the screen and fans out five labeled round buttons, top to bottom:
**Group · Quiz · Homework · Set · Words** (Words nearest the thumb, label in green, icon "가").
The + turns into ✕. Tapping outside closes it.

Implementation choice for Claude Code to check in plan mode:
- (A) Keep `NativeTabs` and add the + as a floating button beside the bar, or
- (B) Custom tab bar (Expo Router `Tabs` with `tabBar`) drawing the pill + round button.
Pick whichever matches the design without the + overlapping the bar or content on iPhone 15 Pro.
Say which and why before building.

## Home tab (screens 14 and 15; 11/12 show the same layout before the meter)
Top to bottom, nothing else:
1. **Header:** date (secondary text) on the left; on the right a **day streak** pill (🔥 flame + number of days)
   and the avatar. Streak rules, so it never brings back the "behind" feeling:
   - A day counts when the required waves (or homework) are done.
   - **One free rest day per week**: missing a single day doesn't reset it (the pill shows "rest day used").
   - If it does reset, show nothing negative: the pill just starts again at 1. No "you lost your streak" message.
   - Tapping it shows the longest streak and this week's days (●●●●○○○).
2. **Growth:** the user's chosen companion (Plant or Warrior) at its current stage, about 240pt, on a soft
   green glow. Under it: stage name in Korean + English (no "3 of 5" pill: users don't need to know the number of stages, Gabe Dec 12), then "312 words remembered" and,
   only on days it grew, a green "+3 today" chip. **No bar toward the next stage and no "138 to Tree"**
   (Gabe, Dec 12): a bar you can't fill in one night feels unfulfilling every day.
3. **Daily meter (screens 14/15)** in the companion's theme, replacing step pills:
   - Plant (Gabe, Dec 12): drawn **inside the plant panel**, not a separate card, so the waves visibly water the plant.
     A watering can above the plant holds tonight's drops (one per wave); a finished wave pours its drop into the pot
     and that wave's band of soil turns dark and wet (the drop falls once when Home appears after the wave). Under
     the stage line: "1 of 3 waves watered" → "Watered today ✓". Can and pot are placeholders until final art.
   - Warrior: small foe icon + "Today's foe" + a red health bar in 3 segments + "2 hits left".
   Only required waves 1–3 count. Fewer segments if a wave has no cards today.
   **Hardest first:** each drop / health part is sized by that wave's estimated minutes, so Wave 1 (Tricky)
   is usually the biggest and the meter visibly gets easier. Use real estimates, not fixed sizes, so it
   stays honest on unusual nights.
   Wave names everywhere: **Wave 1 · Tricky**, **Wave 2 · Quick check**, **Wave 3 · Keep fresh**.
   Homework isn't in the meter; it shows up in the Next card when it's not done.
4. **Next card:** "Next: tricky words" + "14 cards · about 4 min" + one **Continue** button.
   It always shows the single next thing, in this order:
   after a quiz day "Mark the words you missed" (`quiz-misses.tsx`) → tonight's homework → Wave 1 → 2 → 3 → done.

**Done state (screen 2, adapt to the growth layout):** keep the growth section on top. Replace the Next card with
"수고했어요! Done for today ✓", then an "Optional, if you have time" label and at most two small pills
(Easy words · 1 min; Real-speech check · 12 min), then one quiet link "Go over today's again".
No "Next review is ready now", no reset button, no floating gear. The tab bar replaces "Back to home".

Exam readiness: show only in the 14-day prep window, as a thin bar inside the Next card.

## Growth system
- **Chooser (screen 13):** "Choose what grows". Two option cards: **Plant** (Seed → blossom tree) and
  **Warrior** (Trainee → general), plus a dashed "More to choose from later" row. Shown once at first launch,
  and from Settings → "What grows". Save the choice in settings (SQLite), default Plant.
- **What makes it grow:** the number of **words remembered** = words that have graduated in FSRS
  (state Review and stability ≥ 21 days). Not minutes, not streaks, not taps.
- **It never shrinks.** Missing days pauses growth; nothing wilts or is taken away.
  (If a remembered word later lapses, the count can dip, but the **stage never goes down**: store the
  highest stage reached.)
- **Stages** (thresholds are a starting point; keep them in one constant so they're easy to tune):

| Stage | Plant | Warrior | Words remembered |
|---|---|---|---|
| 1 | 씨앗 Seed | 수련생 Trainee | 0 |
| 2 | 새싹 Sprout | 검객 Swordsman | 10 (was 50) |
| 3 | 묘목 Sapling | 무사 Warrior | 30 (was 150) |
| 4 | 나무 Tree | 장수 Commander | 100 (was 450) |
| 5 | 꽃나무 Blossom tree | 장군 General | 400 (was 900; lowered Dec 13 so a one-term class gets past Seed) |

- When a stage goes up: a short celebration on home (scale-up spring + success haptic), once.
- **Art:** in the Figma file ("Plant stages", "Warrior stages"). Export each stage as PNG @3x to
  `assets/growth/plant-1.png … plant-5.png` and `assets/growth/warrior-1.png … warrior-5.png`.
  Until the files exist, use a placeholder (emoji or SF Symbol) so the logic can be built first.

## End-of-wave moment (screens 16 and 17)
Two timescales, both positive: the **daily meter** resets each day (new water, new foe, never shown as
"behind"); **growth** is long-term and never goes down.

After each required wave, a full screen (no tab bar):
- Title: after Wave 1, **"Hardest part done ✓"** with "Wave 1 · Tricky…" underneath and
  "The rest gets easier · about N min left" under the meter. After Waves 2 and 3, "Quick check done ✓" /
  "Keep fresh done ✓".
- Animation stage with the companion:
  - Plant: watering can tilts in → drops fall → leaves bounce (spring) and the next drop fills. Light haptic.
  - Warrior: warrior lunges → spark + "-1" on the foe → one health segment drains. Medium haptic.
- Big meter (3 drops / 3 health segments, sized by effort).
- **Progress chips** under the meter (screens 16/17): "6 words rescued" (green; words that were slipping and are
  strong again) and "+3 remembered" (gray; newly graduated words). Hide a chip when its number is 0.
- **During exam prep only, and only ONCE a night (screens 23/24):** the readiness / boss bar appears on the
  **"Done for today ✓" screen after the last required wave**, showing the whole night's total ("+6% tonight").
  The Wave 1 and Wave 2 end screens never show it. It also appears once when a gear checkpoint is earned.
  - Plant: "Midterm ready" bar: the earlier part solid green, tonight's gain in light green, "+6% tonight" pops
    above the gain, number counts up "78% → 84%".
  - Warrior: "Midterm boss" health bar: red drops right away, a white damage trail drains after it,
    "-6% tonight" pops, "24% → 18%". The boss replaces the training dummy in the art.
  - Done screen buttons: primary "Done", quiet "Optional: easy words · 1 min".
  - Timing: bar moves over 0.7 s, number counts up with it, the pop fades after 2 s. Home shows only the new value,
    no animation.
- One primary button "Next: Quick check" (the next wave's name) and a quiet "Done for now".
- After Wave 3: "Watered today ✓" sparkle / foe falls over "Foe defeated ✓", then the Done state.
- Optional Wave 4: sunshine shimmer / bonus-loot sparkle only. No meter, nothing to fail.
- **About 1.2 s total. Tap anywhere skips to the end state. With Reduce Motion on, just fade to the end state.**
- Build with Reanimated springs + expo-haptics (no video files). Watering can and foe are placeholders until final art.

## Exam countdown on home (screens 19–22)
**Applies to every exam in course settings: midterm, final, and any custom exam.** Screens show the midterm as the
example; for the final, the pill reads "Final in 9 days", the boss is the "Final boss", and the chart/readiness use
the final's word pool (e.g. 4A + 4B). Because earlier words are usually already strong, the final's goal path
starts higher, so the chart stays encouraging even with a bigger pool. If a midterm and final windows ever overlap,
show only the nearer exam.
Nothing new gets its own card. Only inside the 14 days before a midterm/final:
- **No readiness bar on home.** A bar that fills slowly over days feels discouraging, so home shows a
  **status**, and the bar only appears where it moves (end of a wave) or when the user asks for it (details sheet).
- **Header:** the date is replaced by an exam pill "🎓 Midterm in 9 days · on track ✓" (gray). 3 days out it turns
  amber; exam day it's green "Midterm today · 화이팅!". If the forecast falls short, the pill turns amber and says
  "Midterm in 9 days · +5 min tonight" (screen 27). Never "behind". The plant/warrior never change for this.
- **Tap the pill → exam details sheet (screen 25):** title + date + which sets it covers; a green status card
  "On track for 95% by Dec 30 · Keep doing your nightly waves. No cramming needed."; "Ready now 82%" track with the
  3 gear checkpoints (Shield 70% · Helmet 85% · Sword 95%; earned = filled, next = dashed); "Still shaky · 12 words"
  list (first 3 shown) with "They're already in your Keep fresh wave."
- **Goal vs you chart (on screens 25/26, between the status card and the checkpoints):**
  - Y = **exam words ready (a count, not %)**, so adding new homework words never makes the line drop.
  - Lines: **You** (solid green, up to today, dot on today) · **Forecast** (dotted, today → exam day, from
    reviews already scheduled) · **Goal path** (gray dashed, from the starting count on day 14 to 95% of exam words
    on exam day). Header "Goal 713 by Dec 30"; x labels "Dec 16 · Today · Dec 21 · Exam · Dec 30".
  - On track = forecast reaches the goal by exam day.
- **A little short (screen 26):** status card turns amber: "A little short: about 680 of 713 words" +
  "5 extra minutes a night on your shakiest midterm words gets you there." + one primary button
  **"Add 5 min tonight"**. The chart's forecast becomes amber dotted "Current pace 680", plus a green long-dash
  line **"With +5 min 720"** showing what the fix does.
  - "Add 5 min tonight" adds a short round of the shakiest midterm words to tonight's Keep fresh wave.
    It switches off automatically once back on track.
  - Extra time is capped at 10 min/night. If even that can't reach 95%, say so honestly and switch to
    "Focus on these 40 words most likely to be on the test."
  - Amber, never red. Lead with the fix, never "You're behind".
- Ready = share of exam words predicted ≥ 85% recall **on exam day**, counting reviews already scheduled.
- **Companion art:** Plant grows pink buds (more open as readiness rises; near full bloom on exam day).
  Warrior faces a **Midterm boss** (no health bar on home; its health shows only on the end-of-wave screen).
- **Gear:** each checkpoint reached gives the warrior one piece for the boss fight (plant: a bud opens).
  Announced once on the end-of-wave screen when earned. After the exam it becomes a trophy on the Progress page.
- **Next card:** names the exam words ("4 are midterm words" / "12 shaky midterm words are in Wave 3").
  Exam day: "Warm-up before the midterm · optional · your 10 shakiest words · 5 min" + "Start warm-up".
- After the exam: Next card asks "How did it go? Mark the words you missed" (same flow as quiz misses).
- Quizzes don't get a pill: just a Next-card line the day before ("Quiz tomorrow · 3과–5과").
- Boss and buds art are placeholders until final art is made.

## Review tab (screen 18)
- Header "Review", then "Tonight · hardest first".
- One bordered list of the required waves in order: **Wave 1 · Tricky**, **Wave 2 · Quick check**,
  **Wave 3 · Keep fresh**. Each row: status circle (✓ done / green outline = now / number = later), name,
  a thin effort bar sized by estimated minutes, and "9 cards · 3 min" (or "Done ✓"). Current row is highlighted.
- One primary button: "Continue: <next wave name>". After all 3: "Done for today ✓" (no button).
- "Optional, if you have time": small pills (rule 5): Easy words · 1 min, Real-speech check · 12 min,
  Practice a set (doesn't change your schedule). Same pills on the Done-for-today state (screen 2).

## Homework tab (screen 3)
- Tonight card: green "Due Monday · next class" badge, set name (e.g. "Sogang 4A · 4과"),
  "30 new words · about 15 min", progress bar + "6 of 30 learned", one **Continue homework** button.
- "Coming up": one bordered list (not separate cards), max 5 rows: day · name · detail · chevron.

## Groups tab (screen 4)
- One card per group: name, "450 words · 6 sets · midterm Dec 30", thin progress bar, chevron.
- Group page keeps sets, quizzes, exams. Rename, course settings, **reset progress** and delete move behind a "…" button.

## Add sheets (screens 6–10)
iOS form sheets: grabber, "Cancel" top left, title centered, one primary button pinned at the bottom with a short
muted note above it. The last-used group/set is preselected as a chip you can tap to change.

| Add | Fields (defaults) | Button | Note above button |
|---|---|---|---|
| **Words** (6) | "Adding to" chip [last set] · big text box, one word per line, optional `, hint` | Add N words | Meanings, examples and audio fill in by themselves. You can fix any word later. |
| **Set** (7) | "In group" chip [last group] · Name [next number, e.g. "4A · 8과"] · Words (optional) box | Create set | The name is filled in for you. |
| **Homework** (8) | "From set" chip [newest set] · New words per night stepper [30] · Due [next class day] | Add homework | You can start it right away from the Homework tab. |
| **Quiz** (9) | Date [next Friday] · Covers chips [sets since the last quiz pre-selected] | Add quiz | After the quiz, you'll mark the words you missed. |
| **Group** (10) | Name · Course type: Language school term / University class / Self-study · TOPIK | Create group | You can change course settings later. |

"Next class day" = the next weekday on the group's class schedule (Mon–Fri for Sogang); fall back to tomorrow.

Words sheet details:
- Reuse `src/components/paste-list.tsx` logic (parse, krdict lookup, hint wins as the meaning).
- **Don't block on lookups.** Tap "Add N words" → sheet closes → words appear right away with a small
  "Looking up 4 words…" status; meanings, examples and audio fill in afterward. Failed lookups get a
  "Check" badge the user fixes in Edit word.
- Remove the "One word / Paste a list" toggle. The box works for one word or fifty.

**Set = a unit inside a group** (e.g. "4A · 3과"). Homework is assigned from a set.

## Build order (one part at a time, plan mode, show me before each)
1. **Shell:** theme colors, tab bar (Home · Review · Homework · Groups) + the + menu (sheets can be stubs).
   Move Progress/Settings behind the avatar.
2. **Growth system:** words-remembered count, stages constant, highest-stage storage, chooser screen,
   placeholder art.
3. **Home:** growth section, daily meter, Next card, done state.
3b. **End-of-wave moment:** screens 16/17 with the short animation, skip, haptics, Reduce Motion, progress chips.
3c. **Exam window:** exam pill, buds/boss, exam-day warm-up (19–22), once-a-night bar (23/24),
    exam details sheet with goal-vs-you chart (25), the "a little short" state (26, 27).
4. **Review tab** (screen 18), then **Homework tab** and **Groups tab** restyle.
5. **Add sheets:** Words first (non-blocking lookups), then Set, Homework, Quiz, Group.
6. **Art + polish:** drop in the exported PNGs, stage-up celebration, cleanup of old buttons and duplicate
   entry points (old add-words toggle, reset on review screen, floating gear).

## Done when
- No screen has more than one filled button.
- Home fits on one iPhone 15 Pro screen without scrolling.
- Adding 10 pasted words takes: + → Words → paste → Add 10 words (no waiting).
- The growth stage never goes down, and missing a day changes nothing visible except a paused bar.
- `npx tsc --noEmit` is clean; lint count doesn't go up.
