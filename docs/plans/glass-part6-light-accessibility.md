# Glass redesign Part 6: light mode + accessibility pass

Every screen is glass now (Parts 1–5). Part 6 makes sure it holds up in light mode and with the iPhone's
accessibility settings. Mostly fixes in shared places, then a screen-by-screen check on the phone.

## What I found (code survey, Dec 12)
- **Light-mode text contrast is too low** (WCAG wants 4.5:1 for small text, 3:1 for big text and icons):
  | Token (light) | on sage | on a glass card |
  |---|---|---|
  | `muted` #A39A90 (small notes, labels, tab labels) | 2.0 | 2.3 |
  | `accent` #1E9E62 ("Foe defeated ✓", + menu "Words") | 2.4 | 2.8 |
  | `good` #1E8A52 (icons, chart lines) | 3.1 | 3.6 |
  | `amberText` #9A5B00 | 3.8 | 4.5 |
  | `textSecondary` #6E655C | 4.0 | 4.7 |
  Dark mode is fine everywhere (lowest: `muted` on the blue aurora blob, 4.1; small labels only).
- **Reduce Transparency only reaches `Glass`**: 24 files draw glass with `c.glassFill` / `c.glassChip`
  directly (form helpers, rows, chips), so with the setting on they stay see-through over the aurora.
- **Reduce Motion**: every file that animates checks it. To verify on the phone, not to rewrite.
- **Leftovers from the old look**: the Undo toast (dark `ink` pill), + menu labels (`accent`, a hard-coded
  #F4F4F5), "Foe defeated ✓" / "Watered today ✓" in `accent`, the dev-only YouGlish test.
- **Dynamic Type**: nothing caps text size, so at the biggest sizes fixed layouts (tab bar, chips, the
  scene labels, chart labels) will overflow.

## 6a. Shared fixes (code only) ✅ built
1. **Light-mode colors**: new values so every text pair is ≥ 4.5 (small) / ≥ 3 (icons, big text) on sage
   and on glass, checked with a small script (`scripts/contrast.mjs`, prints the table). Same look,
   darker greys / greens / amber. Dark mode unchanged.
2. **Reduce Transparency everywhere**: `useTheme()` returns solid glass when the setting is on
   (`glassFill` → `glassSolid`, `glassChip` → a solid one step lighter, aurora blobs off). One change
   covers all 24 files; `Glass` keeps its own handling. The test switch on the Glass test screen
   (`ForceSolidGlass`) flips it too.
3. **Leftovers**: Undo toast as a glass pill (blurred, with a green Undo), + menu labels in `ink` / `good`,
   `accent` → `goodText` for the ✓ lines. YouGlish test stays (dev only, on hold).

## 6b. Light mode on the phone ✅ done (Dec 12, 2026: soft sun light, tab labels fit)
iPhone Settings → Display & Brightness → Light. Go through this list and send a screenshot of anything
that looks off (washed out, invisible, too dark a glow); I fix each.
- Tabs: Home (plant and warrior, Next card, Done card, exam pill, streak pill), Review, Homework, Exams,
  Groups, the + menu.
- Review: audio side, written side, rating buttons, end-of-wave moment, homework moment, done screens.
- Group page, Add sheets, Add words, Settings, Progress, Exam details (chart + milestones),
  Course settings, Edit word, Hints, Writing, Write, Mastery, Choose what grows.

## 6c. Accessibility settings on the phone ✅ done (Dec 12, 2026: titles capped at 1.3× and wrap by Korean word; pills, tab bar, chart labels, rating buttons, review header capped; Done card pills wrap)
1. **Reduce Transparency** (Accessibility → Display & Text Size): every card and chip solid, text readable,
   no aurora.
2. **Reduce Motion** (Accessibility → Motion): no falling drop, no lunge, no dummy fall (it just lies
   down), no ripples or petals, + menu fades; nothing stuck halfway.
3. **Larger Text** (biggest size): body text grows; fixed pieces get a cap (`maxFontSizeMultiplier`
   about 1.3) only where the layout breaks: tab bar, chips inside the scene, chart labels, health-bar
   lines, the rating buttons.
4. **VoiceOver**: a pass over icon-only buttons (✕, back, ⋯, ✎, 💡, 🎧, + menu circles, play button)
   so each says what it does; the chart and the scene already read as one sentence.

## 6d. Airplane-mode test ✅ (Gabe, Dec 14)
The offline rules' check after a big change: review with audio, add a word offline, homework, Home.

## Order
6a first (one build, you test both modes), then 6b and 6c together on the phone (screenshots → fixes),
then 6d.
