# Plan: Units, Homework mode and Exam review (quizzes, midterm, final)

Status: approved by Gabe, ready to build in phases. Build **one phase at a time**. Show the plan and any SQL before writing code, then wait for Gabe to test on his iPhone and commit before starting the next phase.

## Why
The target user is a Korean student in a course: 30 new words most nights, sometimes up to 100 (Gabe's experience at DLI), weekly quizzes, a midterm and a final. Plain spaced repetition breaks under that load. 30 new words a day turns into 200–300 reviews a day, and the app's 15 new/day limit would block the homework anyway. Experienced SRS users and vocabulary research both say not every word needs long-term scheduling.

So the app separates three jobs:
1. **Units:** organize a course the way the textbook does (Group → Unit → words).
2. **Homework mode:** learn tonight's unit well enough for tomorrow's quiz, in one focused session.
3. **Exam review:** review chosen units before a quiz, midterm or final, weakest words first.

Every course is different (a DLI intensive course is nothing like a once-a-week class), so **all the numbers and rules below are defaults, not fixed rules.** Each group (course) has its own settings; see "Course settings" below.

Long-term spaced repetition (the existing Review) continues as before.

## Ground rules (apply to every phase)
- **Offline first.** Every feature works in Airplane mode: creating units, moving words, homework, exam review. SQLite is the main copy; Supabase sync goes through the existing outbox (`src/lib/sync.ts`). Nothing waits on the network.
- **Never lose progress.** A homework or exam review session saves its state in SQLite after every card. If the app is closed or crashes, reopening resumes where you left off.
- Product rules from CLAUDE.md still apply: audio first, 해요체, no romanization, Repeat / Hard / Okay / Easy, voice rotation, light and dark mode.
- Reuse the existing review screen (`src/app/review.tsx`) with new modes rather than building new card screens. It already has `mode=practice`.
- **No hard-coded study rules.** Every number in this plan (correct-in-a-row count, how soon Repeat comes back, time estimates, exam batch sizes, daily limits) is read from the group's course settings, with the defaults listed in "Course settings".
- Read words through `getGroups()` (or a new helper next to it). Keep word IDs stable.
- In Phase 1, also add a section to CLAUDE.md called **"Offline rules (non-negotiable)"**:
  1. Audio is downloaded and kept on the phone, never streamed at review time.
  2. Fallback chain: Google voice file → iPhone Korean voice → text. A card is never silent or stuck.
  3. Adding a word offline saves it as "waiting"; dictionary lookup and voices fill in later.
  4. Show "Ready offline ✓" per unit/group (later, once server audio exists).
  5. Run the Airplane mode test after every big change.

---

## Phase 1: Units

### Data
- New SQLite table `units`: `id` (`un` + base36 + random, same `newId` helper), `group_id`, `name`, `position` (for ordering), `quiz_date` (nullable, epoch ms), `created_at`, `updated_at`.
- Add a nullable `unit_id` column to `user_words`. A word with no unit shows under **"No unit"**.
- v1: units are for **user groups only** (groups made in the app). Built-in groups stay as they are.
- Supabase: new table `user_units` (same pattern as `user_groups`: `user_id` owner, primary key `(user_id, id)`, RLS "own rows", `updated_at` trigger), plus a `unit_id` column on `user_words`. Queue units in the outbox like groups. Changing a word's unit must **not** reset `audio_status` (the existing guard only resets it when the word or Korean sentence changes; keep it that way).
- Migrations must be safe on a phone that already has data (`ALTER TABLE ... ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`).

### Screens
- **Group page (`group/[id].tsx`):**
  - Words grouped into sections by unit, in `position` order, with "No unit" last. Each section header shows the name, word count and, if set, "Quiz Thu".
  - "+ New unit" button.
  - Unit header menu (⋯): Rename, Set quiz date, Move up/down, Delete unit. Deleting a unit moves its words to "No unit" and never deletes words; confirm with an Alert.
  - Moving words: long-press a word → "Move to unit…" → pick a unit. Also a "Select" mode for moving several words at once.
  - Each unit header has two buttons: **Homework** (Phase 2) and **Study** (normal review limited to that unit).
- **Add words (`add-words.tsx`, both One word and Paste a list):** after the group chips, a row of unit chips for the selected group plus "+ New unit". Default to the most recently created unit. Words are saved with that `unit_id`.

### Done when
- Gabe can create "Unit 1" and "Unit 2" in a group, paste a list into Unit 2, move a word from Unit 2 to Unit 1, rename and delete a unit (words survive), all in Airplane mode.
- After turning Airplane mode off and reopening the app, `user_units` and `user_words.unit_id` match in Supabase.
- `npx tsc --noEmit` shows 0 errors; `npx expo lint` passes.

---

## Phase 2: Homework mode

### What it is
A "learn tonight's unit" session. Each word goes around until you know it, like a stack of paper flashcards where the ones you miss go back in the pile.

### Rules
- Start from the unit header's **Homework** button, or from Home (see below). Opens `review` with `mode=homework&unit=<id>`.
- Includes **every word in the unit**, ignoring the daily new-word limit.
- Same audio-first card flow and buttons as Review. Within the session:
  - **Repeat:** the card comes back after 3 other cards (setting).
  - **Hard:** comes back after about 6 cards (setting).
  - **Okay / Easy:** counts as a correct answer.
  - A word is **done** after 2 correct answers in a row (setting). A word answered Easy the first time it appears is done immediately (setting, on by default).
- A progress bar shows words done out of the total, e.g. "18 / 30 done".
- Voice rotation still applies, so repeats of a word use different voices.
- Session state (queue order, streaks, done words) is saved in SQLite after every card and resumed on reopen. Starting Homework again on the same unit the same day offers "Resume" or "Start over".

### Effect on long-term scheduling
- For a word that is **new** (never reviewed), its homework answers **are** its FSRS learning steps: feed each homework answer into FSRS until the card leaves the learning state (graduates to Review, due in 1+ days). Don't record only the first rating: after one rating, FSRS keeps a new card in learning with a due time minutes away, so it would show up again in the same night's Today's review. Once graduated, the word counts as introduced. It doesn't show up again as "new" tomorrow and doesn't use up the daily new-word limit. If a new word graduates before homework's "2 correct in a row" rule is met, keep drilling it in homework without sending more ratings to FSRS.
- For a word that is **already scheduled**, homework doesn't change its schedule (like practice mode).
- Log every homework answer in `review_log` with a new `mode` column (`review` / `practice` / `homework` / `exam`; existing rows default to `review`) so stats can tell them apart.

### Screens
- **Done screen:** "Unit 5 homework done ✓", total time, and the "tricky words" list: words that got Repeat or Hard at least twice. Buttons: "Go through tricky words again" (a mini homework session with only those words) and "Close".
- **Home:** if a unit has words that haven't been through homework yet, show a **Tonight** card above Today's review, e.g. "Homework · Unit 5 · 30 words · about 15 min" with a Start/Resume button. Use about 25 seconds per word for the estimate (setting). If the unit has a quiz date, show it too ("Quiz tomorrow").

### Done when
- A 10-word unit can be finished in one session; a word only finishes after 2 correct answers in a row.
- Closing the app mid-session and reopening resumes at the same spot.
- After homework, those words don't appear as "new" or "learning" in Today's review that night, and their first FSRS review is 1+ days away.
- Works fully in Airplane mode.

---

## Phase 3: Exam review (quizzes, midterm, final)

> **Part 1 built (Dec 2026):** books on units, exams, Home countdown, exam review with weakest first and resume.
> **Part 2 built (Dec 2026):** Tricky word history (+ Tricky words screen) and Exam prep. Decisions:
> - **Tricky rules as built:** homework = Repeat/Hard twice in one session; Today's review and prep = a Repeat on a word that has graduated (a Repeat on a brand-new/learning word doesn't count); exam review = any Repeat/Hard. Improving = right on 3 different days (not the day of a miss); a Hard or new miss resets that count. Solid = improving, then right after 21+ days since last seen. Existing history was backfilled once from `review_log`. Synced to Supabase `user_tricky_words` (SQL 07).
> - Midterm/final rows now offer **Tricky n** (words in their units tricky now) instead of "all shaky"; quizzes keep **Shaky n**. Exam review sizes add "Tricky now" and "Ever tricky".
> - **Prep:** never-studied words are left out (they're homework's job; the forecast says "N not studied yet → Homework"). Quizzes get no prep by default (setting). Each at-risk word gets 2 prep reviews on different days (2+ days apart, 1 when the exam is close); a word due in Today's review that day is left to Today's review. A day's set is fixed once built (rebuilt only if the exams change). Prep answers update FSRS (`mode=prep`). During prep, Home's exam card becomes the prep card with **Start prep** (sets of several exams are merged); the day before an exam it also offers **Night before n** (tricky-now words).
> - Prep settings per course: prep days (14), target recall (85%), prep for quizzes (off), night before (on).
>
> Decisions made while building part 1:
> - Exams **replaced** the unit `quiz_date`. Existing quiz dates became quiz exams once; "Set quiz date" on a unit now edits a quiz exam for just that unit. One place for dates keeps Home, Tonight and the group page in agreement. (`user_units.quiz_date` in Supabase is left unused.)
> - An exam stores **books by name** as well as units (`books`, `unit_ids`; both empty = all units, including "No unit" words), so a "4A" midterm made early in the term includes 4A units added later.
> - Exam review sessions reuse `homework_sessions` (kind `exam` / `exam-shaky`, exam id in `unit_id`).
> - **Shaky** = Repeat or Hard at least once in an exam review (homework "tricky" is twice). Shaky words are tracked per word across every exam review in the group and stay until a later review gets the word right with no miss. Each exam row has a one-tap "Shaky n"; midterms and finals can also review **all shaky words in their units** (from quizzes and other exams). (Part 2 replaced this midterm/final option with Tricky n.)
> - Home countdown shows the nearest dated exam within **21 days**. Home now lists **My courses** (groups with units or exams, showing books and next exam) before other groups, all **most recent first**.
> - Words of exams in the next 7 days get their recordings downloaded, so exam review works offline with the real voices.

### What it is
Review across several units before a test, weakest words first. Like pulling out the hardest cards from the whole box before an exam. It works the same for a weekly quiz, a midterm and a final; only the units and dates differ.

### Data
- New SQLite table `exams`: `id`, `group_id`, `name` (e.g. "Quiz 3", "Midterm", "Final"), `kind` (`quiz` / `midterm` / `final` / `other`), `date` (nullable), `unit_ids` (JSON list; empty = all units), `created_at`, `updated_at`. Sync to a Supabase `user_exams` table (same owner + RLS pattern as `user_units`).
- **Books.** Add an optional `book` label to units (e.g. "4A", "4B"), editable from the unit menu. Courses are Group → Book → Unit → words, where a unit is one textbook lesson (과), not a whole book: a book is too big for homework and tricky-word lists (about 750 words). Exams can pick units by book ("All of 4A" = one tap). Default suggestion when adding exams to a course with books: **Midterm = first book, Final = all books**; course setting "Final covers: all books / last book only".
- The Phase 1 unit `quiz_date` can stay as a shortcut ("Set quiz date" on a unit creates or updates a quiz exam for that one unit) or be replaced by `exams`. Pick whichever keeps the code simpler, and explain the choice in the plan.

### Rules
- On the group page: an **Exams** section listing upcoming exams, "+ Add exam" (name, kind, date, which units), and a **Review** button on each exam.
- Starting a review opens a sheet with the exam's units (editable for this session) and size: "All words", "Weakest 50" or "Weakest 100" (sizes are settings).
- **Countdown:** the nearest upcoming exam with a date shows on Home ("Midterm in 6 days · 420 words · about 70 a day") and Review suggests that day's batch. Words per day = words not yet reviewed for this exam ÷ days left.
- **Weakest first.** Score each word from data already on the phone:
  - low FSRS retrievability (ts-fsrs) or overdue
  - many lapses (Repeat answers) in `review_log`
  - recent Repeat/Hard answers, including homework tricky words
  - Words never studied go after the weak ones.
  The weights are constants in one place so they're easy to tune; "Weakest first" itself can be turned off per course (then units in order).
- Same within-session loop as homework (Repeat comes back, done after N correct in a row; these use the exam settings, which default to the homework values), with resume after closing.
- **Doesn't change the long-term schedule** by default (setting). Answers are logged with `mode=exam` and the exam's id.
- Done screen: words done, words still shaky, "Review shaky words again".

### Tricky word history (never forgotten)
Today, homework's tricky list is rebuilt from the day's sessions, so a tricky word disappears once a "tricky words" session goes smoothly. Keep a permanent history instead:
- SQLite `tricky_words`: `word_id`, `first_marked_at`, `last_missed_at`, `miss_count`, `status` (`tricky` / `improving` / `solid`), `source` of the last miss (`homework` / `review` / `exam`). Never deleted, only updated. Sync it through the outbox like the other user tables.
- **Becomes tricky:** Repeat or Hard twice in one homework session, any lapse (Repeat) in Today's review, or a miss in exam review.
- **Improving:** 3 correct reviews in a row, on different days. **Solid:** correct after a gap of 21+ days. A new miss sends it back to `tricky`.
- **Buttons:** a "Tricky words (N)" button on each unit header, each book and the whole course, with a filter: **Now tricky** / **Was ever tricky**. Studying them uses the homework loop (tricky-words session).
- Exam review and exam prep always include words that were ever tricky in the exam's units, even if they're `solid` now.

### Exam prep: a little every day instead of a cram
Gabe's rule: a little studying every day beats a long session at once, and a big test must never mean "study hundreds of words again." So each exam with a date gets a daily prep plan:
- **Starts** N days before the exam (course setting, default 14; shorter if the exam is closer).
- **Picks only the words at risk on exam day.** For each word in the exam's units, predict its recall *on the exam date* with FSRS retrievability. Words predicted below the target (setting, default 85%) plus every was-ever-tricky word go into the prep pool. Kept words that are already safe aren't touched: regular spaced repetition is doing its job.
- **Spreads the pool evenly** over the remaining days (each word about twice, days apart), so it's a few minutes a day. Home shows "Midterm prep · 12 words · about 4 min" next to Today's review and Essentials.
- **Exam-day forecast** on the exam card, e.g. "Feb 22: about 88% of 1,500 words remembered · 140 at risk · 9 days of prep left." It updates as prep is done.
- **Prep counts as real review** (it's spaced over days, which is what spaced repetition wants), so it does update FSRS. That's different from a one-off exam review session, which still doesn't move due dates.
- **Night before (optional):** a short pass over the exam's tricky words only.
- If the prep is skipped for a few days, re-spread the rest over the days left. Never show a scary total.

### Done when
- Gabe can add "Quiz 1" (Unit 1), "Midterm" (Units 1–4) and "Final" (all units), each with a date; with books set, "Midterm = 4A, Final = 4A + 4B" takes one tap each.
- A word that was tricky in homework still shows under "Was ever tricky" weeks later, after it becomes solid.
- 14 days before an exam, Home shows a small daily prep set made only of at-risk and once-tricky words, and the exam card shows the exam-day forecast.
- An exam review with 3 units starts with the words he has missed most.
- The nearest dated exam shows the countdown on Home.
- Exam answers don't move any word's due date (with the default setting).
- Works fully in Airplane mode.

---

## Course settings (customizable per group)
A **Course settings** screen for each user group (⋯ on the group page → Course settings). Every value has a default; "Reset to defaults" restores them. Store them in a SQLite `course_settings` table (`group_id`, JSON `settings`, `updated_at`) and sync to Supabase like the other tables. Build each setting in the phase that introduces it (homework ones in Phase 2, exam ones in Phase 3, limits in Phase 4). Built-in groups use the defaults.

| Setting | Default | Notes |
|---|---|---|
| **Homework** | | |
| Correct answers in a row to finish a word | 2 | 1–5 |
| Easy on first sight finishes the word | On | |
| Repeat comes back after | 3 cards | |
| Hard comes back after | 6 cards | |
| Minutes estimate per homework word | 25 sec | for Home's time estimate; later learn it from real sessions |
| Show Tonight card on Home | Any unit with unfinished homework | or "only when a quiz date is set", or "off" |
| **Exam review** | | |
| Correct answers in a row to finish a word | same as homework | |
| Batch sizes offered | 50 / 100 / All | |
| Weakest first | On | off = units in order |
| Exam review changes long-term schedule | Off | |
| **Daily review (Phase 4)** | | |
| New words per day | 15 | |
| Reviews per day | 40 | must rise for heavy courses; show a warning when the backlog grows |
| Target recall | 90% | FSRS desired retention; lower = fewer reviews, more forgetting |
| Default track for new words | Keep | Keep / Quiz only |

Optional, if simple: **presets** that fill the table in one tap, e.g. "Weekly class" (defaults) and "Intensive course" (higher daily limits, 1 correct in a row, smaller exam batches). Gabe can edit any value after picking a preset.

---

## Phase 4a: Homework sets (built Dec 2026)
Gabe's request: homework sits below quizzes. A unit (one textbook lesson) is split into the daily vocab sets assigned as homework: **Group → Book → Unit → Set → words**.
- Homework runs on a set; Study, Tricky words, quizzes, midterms, finals and exam prep stay at unit/book level.
- Existing unit words were sorted into sets once by the day they were added. New words go into **today's set** of the chosen unit (made with the first word), or a set picked in Add words (+ New set).
- Every word in a unit is in a set; deleting a set moves its words into the set before it; a unit's only set can't be deleted.
- Tonight suggests the newest set with homework left; the group page shows each set with Homework/Resume and a ✓ once all its words finished homework.
- Supabase: `user_homework_sets` + `user_words.set_id` (SQL 08).

---

## Phase 4: Keep, Quiz only, Already know + workload preview

> **Built (Dec 2026).** Decisions:
> - Tracks only for words added in the app; built-in words are Keep. Switching away from Keep pauses FSRS progress (kept, resumes on Keep). Quiz-only words still do homework (answers only logged); Already-know words are left out of homework; both are in exam review but not in prep (the forecast says how many).
> - Set tracks in Add words (per word + Mark all as), Edit word, Multi-select Track…, set ⋯ Mark all as…. Course settings: default track and course level; the dictionary level gives "Already know?" / "Quiz only?" hints, never automatic.
> - Cost preview from your own first-30-day history (6 showings a word until there's enough), in Paste a list and Track….
> - Daily limits and **Target recall** stay **global** in Settings (Today's review mixes every course); the "40 reviews a day" default was replaced earlier by no review limit. Per-course daily limits and presets were not built.
- Each word gets a `track`: **Keep** (long-term spaced repetition, the default), **Quiz only** (homework and exam review, never scheduled long-term) or **Already know** (hidden from homework, kept for exam review).
- Paste a list gets "Mark all as: Keep / Quiz only" plus a per-word toggle. The unit page can change it later.
- Suggest a track from the dictionary level the app already saves (`level`: 초급/중급/고급) compared with the course level.
- **Cost preview** before adding or finishing homework: "Keeping these 30 words adds about N reviews a day next month (about M minutes)." Rule of thumb: daily reviews end up around 7–10× the daily new words; better, estimate from the user's own `review_log`.
- Revisit the daily limits (15 new / 40 reviews) together with this phase so homework users don't build a backlog. These become the per-course "Daily review" settings above. A 13-week simulation with these defaults: 30 new words a night with all kept reaches about 137 reviews a day by week 13, and keeping 15 of the 30 about 72 a day, so 40 reviews a day is passed by about week 2.

---

## Decisions already made (don't re-ask)
- Units, exams and course settings only in user-made groups for now.
- For new words, homework answers go into FSRS until the card graduates from learning; a one-off exam review session never changes the schedule by default, but daily exam prep does (it's spaced review).
- Units are textbook lessons; books (4A, 4B) are a label on units. Default exams: midterm = first book, final = all books, editable.
- Tricky-word history is permanent; big exams are prepared with a small daily set, never a cram.
- Defaults: "done" = 2 correct answers in a row (Easy on first sight also counts), changeable per course.
- Quizzes, midterm and final are all the same feature ("exams") with different units and dates.
- Reuse the review screen with new modes.

## Open questions (ask Gabe if they come up)
- Should "Study" on a unit include new words beyond the daily limit, or respect it?
- Should presets ship in Phase 2 or wait until all settings exist?
