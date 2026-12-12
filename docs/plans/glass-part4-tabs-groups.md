# Plan: glass Part 4 (Review, Homework and Groups tabs, group page, course screens)

Visual redesign plus the two tab screens that are still stubs (Review and Homework, screens 18 and 3 of
`simple-home-and-add.md`). Same system as Parts 1–3: aurora behind (the tabs layout already draws it), `Glass`
cards, `blur={false}` for list rows and anything inside another Glass, one `GlowButton` per screen, glass pills
for optional actions, SF Symbols (no emoji icons), green/amber (no red except the warrior's foe). No data or
behavior changes except the new tab content noted below.

It's big (the group page alone is ~870 lines), so it's built and tested in three steps, each its own commit.

## 4a. The three tabs

### Review tab (screen 18), `src/app/(tabs)/review-tab.tsx`
- Title "Review" (typography.title) + muted "Tonight · hardest first".
- One glass card holding the required waves in order (`today().meter`): **Wave 1 · Tricky**, **Wave 2 · Quick
  check**, **Wave 3 · Keep fresh**. Each row:
  - a status circle: ✓ on green with a glow when done, green outline when it's the current one, the number when later
  - the name, plus a thin effort bar sized by minutes (like the drops)
  - "9 cards · 3 min", or "Done ✓"
  - the current row on a brighter glass chip
- `GlowButton` "Continue: Quick check" → `/review?group=all`. After all waves: "Done for today ✓" (green), no button.
- No waves tonight: "Nothing due tonight ✓".
- "Optional, if you have time": small glass pills from today's optional list (Easy words · 1 min,
  Real-speech check · n min). Small change in `lib/today.ts`: the optional list is worked out even before the
  waves are done (Home still shows it only on the Done card).
- Busy night: the "vocab light tonight" note from `busyTonight()` under the subtitle.

### Homework tab (screen 3), `src/app/(tabs)/homework.tsx`
- Title "Homework".
- **Tonight** glass card:
  - green badge with the exam label when there is one ("Quiz tomorrow")
  - set name "Set 3 · 4과 · Sogang 4A"
  - "30 new words · about 15 min"
  - when resuming: a progress bar + "6 of 30 done"
  - `GlowButton` Start homework / Continue homework
  - With nothing tonight: "No homework tonight ✓" and a small pill "+ Add words".
- **Coming up**: one glass card, up to 5 rows: sets with words that haven't been through homework, nearest exam
  first, then newest (new `upcomingHomework(limit)` in `lib/homework.ts`, same rules as `tonight()` without the
  one picked tonight). Row: set name, course, "24 words", exam label if any, chevron → the group page.

### Groups tab, `src/app/(tabs)/groups.tsx` + `components/group-card.tsx`
- Title "Groups" + count, glass search field.
- Group card = `Glass blur={false}` (it's in a list):
  - name, "450 words · 6 sets · midterm Dec 30"
  - book chips (small glass capsules with the book symbol)
  - the due badge (drop-blue capsule)
  - a thin green progress bar (learned ÷ total)
  - the Ready offline line
  - a chevron

## 4b. The group page, `src/app/group/[id].tsx`
Same layout and every feature, restyled:
- **Header:** glass back circle, the group name (title size) and a glass ⋯ circle (its menu stays as it is),
  then a stats line and the offline line.
- **Exams section:** one glass card. Rows show the name, date and scope, the forecast line, and small pills
  (Review / Resume n/m, Tricky n / Shaky n, Mark missed). "Past exams (n)" folds as now.
- **Tricky words row:** a glass row with the sparkle symbol.
- **Unit headers:** glass cards with the book chip, name, word count and nearest exam, plus a ⋯ glass circle.
  The Study and Tricky pills sit underneath.
- **Homework set rows:** solid glass rows with name, day, words, and a Homework / Resume n/m pill (✓ in green
  when finished).
- **Word rows:** solid glass, with the word, meaning, QUIZ ONLY / KNOW tags as glass chips and MASTERED ✓ in green.
- **Select mode bar:** a glass bar at the bottom.
- **Buttons:** "+ New unit" and "+ Add exam or event" become glass pills. Study (the one main action) becomes
  the `GlowButton`.
- **Aurora:** the page is pushed outside the tabs, so it gets its own `AuroraBackground`.

## 4c. Course screens
`course-settings.tsx`, `exam.tsx`, `exam-start.tsx`, `tricky.tsx`, `quiz-misses.tsx`, `event.tsx`:
- **Background and navigation:** aurora, glass back/close circle, title.
- **Settings sections:** glass cards with UPPERCASE labels (`typography.label`). Steppers and switches stay
  native. Chips become glass capsules, with the selected one on the brighter chip.
- **Course settings save bar:** a glass bar, with "Save settings" as the `GlowButton`.
- **exam-start:** the size choices become glass rows, and Start becomes the `GlowButton`.
- **tricky:** the scope chips become glass, and rows are solid glass. Study becomes the `GlowButton`.

## Not in Part 4
The + menu and add sheets, Settings and Progress (Part 5). Light-mode tuning and the accessibility pass (Part 6),
though each screen gets a quick look in light mode as it's built.

## Files
- 4a: `(tabs)/review-tab.tsx`, `(tabs)/homework.tsx`, `(tabs)/groups.tsx`, `components/group-card.tsx`,
  `components/offline-status.tsx` (colors), `lib/today.ts` (optional list), `lib/homework.ts` (`upcomingHomework`)
- 4b: `app/group/[id].tsx`
- 4c: `course-settings.tsx`, `exam.tsx`, `exam-start.tsx`, `tricky.tsx`, `quiz-misses.tsx`, `event.tsx`
- CLAUDE.md after each step.

## Check on the phone (each step)
`npx tsc --noEmit` = 0 errors, lint stays at 14. Dark and light mode, Reduce Transparency on, a long group (the
stress-test groups in Settings → Testing) for scrolling speed.
