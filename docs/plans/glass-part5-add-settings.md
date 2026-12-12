# Plan: glass Part 5 (+ menu, add sheets, Add words, Settings, Progress, the remaining screens)

The last restyle part before the light-mode and accessibility pass (Part 6). Unlike Parts 1–4 it also *builds*
something: the four Add sheets behind the + menu (Set, Homework, Quiz, Group) are still "coming soon" stubs
(`src/app/add/[kind].tsx`). Same glass system: aurora, `Glass`, `components/glass/form.tsx` helpers, one
`GlowButton`, glass pills, amber instead of red. Built and committed in four steps.

## 5a. The + menu and the four Add sheets
- **+ menu** (`components/plus-menu.tsx`): already glass (blur, round buttons, glass ✕). Small fix: the five
  round buttons become `Glass` circles (now solid) so they match the tab bar.
- **Sheet shell** (shared by all four): a form sheet over the dimmed screen with aurora inside, plus:
  - "Cancel" on the left, the title centered
  - glass fields and chips
  - a short muted note above one `GlowButton` pinned at the bottom
  - the last-used group (and set) preselected as a chip you can tap to change
- **Set** ("New set"):
  - `In` chips: group, then unit (the newest unit preselected; "+ New unit" asks for a name).
  - Name, filled in with the next "Set N" (editable).
  - Button "Create set" → `addSet(unit, name)` → opens the group page.
  - Note: "The name is filled in for you."
- **Quiz** ("Add quiz"):
  - group chip
  - Date, default next Friday (`DatePicker`)
  - Covers: unit chips, with units that have words added since the last quiz preselected; nothing picked = all units
  - Name, filled in as "Quiz N"
  - Button "Add quiz" → `addExam(group, { kind: 'quiz', … })`. Note: "After the quiz, you'll mark the words you missed."
- **Group** ("New group"):
  - Name
  - Course level chips 초급 / 중급 / 고급 (saved as the course's `courseLevel`)
  - Button "Create group" → `addUserGroup` → opens the new group page.
  - Note: "You can change course settings later." (The doc's "course type" presets aren't built; level is
    the one course setting that exists for this.)
- **Homework** ("Add homework"), for quickly adding what the teacher assigned (Gabe: that's what the + menu is
  for). Homework = a set of words, so the sheet adds the words as a homework set:
  - `For` chips: course, then unit (newest preselected; "+ New unit").
  - The set: today's set if the unit already has one ("Set 4 · today"), else a new "Set N · today" made when
    the words are added.
  - The words box from Paste a list (`components/paste-list.tsx`, embedded): one word per line with an
    optional `, hint`, dictionary lookup, per-word track, "Add N words".
  - When the words are in: "Added 24 words to Set 4 ✓" with the `GlowButton` "Start homework now" (starts that
    set's session) and a quiet "Done". The set is then tonight's homework on Home / the Homework tab, as usual.
  - Note: "Meanings, examples and voices fill in by themselves."
  - Paste a list is restyled here (glass rows and fields), so 5b only has the rest of Add words.

## 5b. Add words (`app/add-words.tsx` + `components/paste-list.tsx`)
Restyle only, keeping both modes and every behavior:
- aurora, glass ✕ / title
- the "One word / Paste a list" toggle as a glass segmented pill
- group and set chips as glass capsules
- glass text fields and dictionary result cards
- the "filled in by AI" note in an amber chip
- the track picker on glass chips
- one `GlowButton` (Add word / Add N words)
- the paste-list rows as solid glass rows

(The doc's bigger change, one box with no toggle where words appear right away and lookups fill in afterward,
is a rework of the add flow. See question 2.)

## 5c. Settings, Progress, Account card
- **Settings** (`app/settings.tsx`):
  - aurora, glass ✕ and the "Settings" title
  - every section is a glass card with an UPPERCASE label (TESTING stays at the top)
  - steppers become round glass − / + buttons; switches stay native
  - the YOUR NAME fields become glass inputs
  - WHAT GROWS shows the plant or warrior drawing small
  - problem reports are glass rows
- **Account card** (`components/account-card.tsx`):
  - glass card with glass email / code inputs and one `GlowButton` per step
  - "Backed up to … ✓" in green
  - Restore in a glass capsule
- **Progress** (`app/progress.tsx`):
  - aurora with glass cards
  - the 14-day answers bars in green, today in drop-blue
  - streak with the drawn flame
  - recall vs target as a green bar with a target mark
  - word counts as glass stat tiles
  - voices as glass rows
  - exam readiness rows reuse `ExamStatusLine`

## 5d. The remaining screens
Same treatment (aurora, glass ✕ / back, glass cards and rows, one `GlowButton`, SF Symbols, no red):
- `edit-word.tsx`: glass fields, dictionary suggestions, track picker, past mastery checks; Delete in amber
- `hints.tsx`: hanja cards as glass, character rows as solid glass
- `writing.tsx`: the list, as glass rows with ⋯
- `write.tsx`: glass word chips (green when used), glass writing box, check results
  (green / amber chips, underlined corrections)
- `writing-tips.tsx`: glass cards
- `mastery.tsx`: `Orb` for play, glass gist box, glass reveal card, Got it / Partly / Missed as glass
  capsules (like the rating buttons)
- `components/mastery-step.tsx` is already glass

## Not in Part 5
Light-mode tuning, Reduce Transparency / Reduce Motion / contrast checks on every screen (Part 6). Final PNG art.

## Decided
- Homework stays in the + menu, as "add homework": paste the assigned words into a set (above).
- Add words: restyle only; the one-box, non-blocking rework can be its own part later.
