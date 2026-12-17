# One word in two units ("Add to Unit 5 too")

Status: plan written Dec 17, 2026. Part 1 built Dec 17 (data and reading). Part 2 built Dec 17 (the buttons). Part 3 built Dec 17 (backup + simulator; SQL 29 to run in both projects). Was "Later: words that already exist (problem 10)" in
`bot-findings-fixes.md`.

**The problem:** textbooks repeat words. 식당 is in Unit 2, then comes back in Unit 5's word list. Today the Add
screen only offers **Move it here** (Unit 2 loses it, so Unit 2's quiz and the midterm's Unit 2 part lose it) or
**Delete the original** (the progress is lost). Neither is true to the class.

**The fix:** one word, one card, one set of voices, but it can sit in more than one unit (in the same course or
another one). Each extra place is a **link**.

## Decisions (Gabe, Dec 17)

1. **Homework: done once = done everywhere.** If 식당 went through Unit 2's homework, it counts as done in Unit 5's
   set right away (✓ on its row). Unit 5's homework doesn't ask it again. (Comes for free: `homework_done` is keyed
   by word id.)
2. **One word in both places.** An edit (meaning, sentence, track) shows in both units. No second sentence or
   second set of voices.
3. **Add words box:** the main choice is **Add to Unit 5 too**. Move it here and Delete the original stay as
   smaller choices under it.

## Decided here (say if you want it different)

- **Only your own words** (added in the app) can be linked. A starter word keeps Move it here (starter words are
  off by default, and moving one already makes it your own word).
- **The original place stays the word's home.** A link is just an extra place. The word's group, unit and set in
  `user_words` don't change.
- **An exam that covers both units counts the word once**, under the earlier of the two units (so the
  milestone for Unit 2's quiz gets it, the Unit 5 quiz too, the midterm only once).
- **A quiz counts a linked word from the day it was linked** (like a word added that day), for "Mark missed
  words" and the real quiz score.
- **Already in this exact unit:** the box just says "식당 is already in this unit." with no buttons.

## How it works

### Data
- SQLite `word_links (id, word_id, group_id, unit_id, set_id, created_at)`, made in user-words.ts. `id` =
  `newId('wl')`. `unit_id` null = the course's "No unit". One link per word per unit.
- Supabase `user_word_links` (SQL 29, owner-only RLS like the others), outbox kind `link`, restored by restore.ts.
  Append SQL 29 to `_test-project-all.sql`.

### Reading words
- `Word` gets `places: { unitId, setId, linkId? }[]`: every place of the word **inside this group**, the home first.
  `unitId` / `setId` stay = the first place in this group, so display code keeps working.
- `getGroups()` adds each word to every group it has a place in, once per group (ids stay unique inside a
  group). A word linked into another course shows up in that course's `words` with its places there.
- New helpers in groups.ts: `inUnit(w, unitId)`, `inSet(w, setId)`, `noUnit(w, unitIds)`, and `allWords()` = every
  word once (deduped by id), for code that flattens all groups.
- Every filter that asks "is this word in unit/set X" uses the helpers (about 20 places: homework.ts
  `unitWords` / candidates, exams.ts `examWords`, group page, words-screen, review.tsx unit sessions, tricky.tsx,
  exam-start.tsx, quiz-misses.tsx, goal-review.ts, writing.ts, daily-goal.ts, course-menus.ts).
- Every `getGroups().flatMap((g) => g.words)` becomes `allWords()` (about 25 places), so a linked word is never
  two cards in tonight's waves, counts, mastery, hanja, etc.
- SQL that reads `user_words.unit_id` / `set_id` also reads `word_links` (server-audio.ts `homeworkWordsSoon` and
  `examWordsSoon`, exams.ts `suggestQuiz` "units with words added since the last quiz", catch-up, stats).
- exam-projection.ts: the per-unit sums (milestones) use the place the exam picked (earliest unit in scope), and
  `quizWordsAt` uses the link's `created_at`.

### Changing things
- **Add to Unit 5 too** = `linkWordHere(word, group, unit, set?)` (set defaults to `todaysSet`, like a new word),
  with Undo.
- **Remove from Unit 5** (a linked row's menu, and Edit word opened from that row) deletes the link only, with
  Undo. **Delete word** deletes it everywhere; when it has links, the confirm says "It's also in Unit 2."
- **Move** on a linked row moves the link. Moving it onto another place of the same word just drops the link.
- Delete a **set**: its links move to the previous set, like its words. Delete a **unit**: its links are removed
  (the word stays at home). Delete the word's **home unit**: the home moves to No unit as today; links stay.
- Delete a **course**: links into it go. A word whose home course is deleted but which is linked elsewhere moves
  its home to its first link (the link becomes the home), so its progress isn't lost.

### On screen
- `components/already-in.tsx`: the main capsule "Add to Unit 5 too / 5과에도 추가" (Keeps one card; its
  progress counts in both), then Move it here · Delete the original, smaller.
- Paste a list (Add words and + → Add homework): each "already in" row gets the same; plus "Add all here too"
  when there are several.
- Word rows (words-screen.tsx): a small "Also in Unit 2" tag on a word with another place; a homework ✓ that came
  from the other unit says so when you tap the row ("Done in Unit 2's homework").
- Edit word: "In: Unit 2 · Set 1, Unit 5 · Set 3" line.

## Parts

### Part 1: data and reading (no new buttons)
`word_links` table, `places`, `getGroups()`, the helpers, `allWords()`, every filter and flatten switched,
`examWords` once per word, the SQL readers. Dev tool: Developer tools → "Link a word into another unit" (pick a
word and a unit) to test. Check: a linked word shows in both units' sets, a midterm covering both counts it once,
tonight's waves show it once, homework done in one = ✓ in the other.

Built as planned, plus: `inPile(w, key)` (set or old whole-unit key), the course-state / course-plan /
mastery / edit-word / existingWord loops use the home entry (`!w.homeGroupId`), a word linked into a course that's
still active keeps coming when its home course rests, library cards count a linked word in each of its units.
`linkWord` / `unlinkWord` / `listWordLinks` in user-words.ts; `deleteWord`, `deleteUnit`, `deleteSet`,
`moveWordsToUnit` and `deleteUserGroup` keep links tidy. Not backed up yet (Part 3).

### Part 2: the buttons
Careful (found in Part 1): course-menus.ts `move` and the select bar's Move change the word's **home**, also when
the row is a linked place in another course. Part 2 must move the link instead (`places` with a `linkId`).
Add words box, Paste a list, Remove from here, Move, Delete word, delete set / unit / course rules, Edit word
line, row tags. Korean for every string (`t()`).

Built: `components/already-in.tsx` (`linkTo` + `onLink` = the filled "Add to Unit 5 too" capsule, Move / Delete as
small text buttons; `here` = "식당 is already in this unit." only); `linkCheck(word, target)` and `wordPlaces(word)` in
user-words.ts; `existingWord().where` = "발음 연습 · Unit 2" (`placeName` in groups.ts). Paste a list takes `target`
(where words go now, null = folder not made yet) and has "Add all N here too". Rows: "Also in Unit 2" (`otherPlaces`
in course-menus.ts), hold = `wordMenu` (Move to… / Remove from Unit 5 = `removePlace`: a link goes, a home is
replaced by its oldest link). `CourseCtx.here` = the list's set / 'none'; `move` moves a linked place with
`moveLink` and `keepLinks` restores a link the home landed on, on Undo. Edit word: "In …, …" and the delete
confirm lists every place. Deleting a course moves a linked word's home to its oldest link in another course.
The homework ✓ needed no change (done is per word). Not done: the "Done in Unit 2's homework" note on tap.

### Part 3: backup and simulator
SQL 29 + sync + restore. Simulator: a scenario where a course repeats words (e.g. `--ava-repeats`: 10 Unit 1
words come back in later units; the bot taps Add to … too), a "linked" column in compare.md's words table, and
check 24: a linked word is one card (one FSRS history), counted once in each exam, and never shown twice a night.

Built: `supabase/sql/29-word-links.sql` (+ appended to `_test-project-all.sql`); sync.ts outbox kind `link`
(table `user_word_links`, after words, deleted before them; queued once for older accounts via localStorage
`sync.linksFor`); every write in user-words.ts queues it (`dropLinks` for bulk deletes); restore.ts downloads and
restores it (`word_links` in LOCAL_TABLES). Simulator: bots tap "Add to … too" on an existing word (Move it here
only when it can't be linked), `--ava-repeats` (first set of the 3rd, 5th and 7th units lists 4 words of the unit
two before), daily `links` stats, check 24, a "linked" column in compare.md, `user_word_links` in checks 2 and 3.

## Not in this plan
- Linking starter words.
- A different example sentence per unit.
