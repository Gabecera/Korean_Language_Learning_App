# Study schedule: one plan for every situation

Status: Batch 1 built and committed Dec 15. Batch 2 built and committed Dec 15. Batch 3 built and committed Dec 15. Batch 4 built and committed Dec 15. Batch 6 built and committed Dec 15 ( recall step-up comes from the course's real results, no stored state). Batch 5 built and committed Dec 15 (also: a spread make-up holds nothing back, the comeback limit ends after 3 study nights, Tom skips Tue + Thu). Batch 7 built Dec 16 (no fifth reason; SQL 27; the activity replaces the word's card that night, chosen after a 5-seed simulator test of replace vs added). Batch 8 built Dec 16 (a break is per course; light review = Mon, Wed, Fri; SQL 28). Plan written Dec 15, 2026.

**The goal:** the app decides what to study tonight, shows how many minutes each block takes, and changes the
schedule by itself when something happens. The student opens Home and follows it.

**The rule under everything (Gabe): time per study block is a pillar of this app.** Every block shows its minutes
before you start, every review block has a limit, and reviews never push a night over 45 minutes unless the student
says yes.

**Homework is due the next day (Gabe).** Tonight's homework is never split or cut. When it's long, the reviews get
shorter.

## The 23 situations

| # | What happens | What the schedule does | Today | Batch |
|---|---|---|---|---|
| 1 | Misses 1 day | Spreads that day over the next 3 nights | Reviews only, and only if you choose it | 5 |
| 2 | Misses 2+ days | Limits each night, exam words first | Limit yes, exam words no, and it may never end | 1, 2 |
| 3 | Trip coming up | Studies the trip's words before leaving | No | 5 |
| 4 | Only has 5 minutes | Does the top block only, moves the rest | No | 5 |
| 5 | Has extra time | Offers the next 2 days' words early | Easy words only | 5 |
| 6 | Midterm or final added | Every exam word at least once in the last 2 weeks | Skips words the app thinks are known | 3 |
| 7 | Quiz added | Every quiz word at least once in the week before | Off by default | 3 |
| 8 | Exam date moves | Re-spreads the words | Works, keep it working | 3 |
| 9 | Two exams in one week | One list, shared words once | Works, keep it working | 3 |
| 10 | Project or presentation | 20 minutes for 2 nights, exam words stay | Exam words are dropped | 2 |
| 11 | Huge word list in one night | Whole list tonight, shorter reviews to make room | Review time shrinks, Tricky doesn't | 2, 4 |
| 12 | Behind on homework | Adds a few late words a night | Only lists them as "Late" | 4 |
| 13 | Joins the class late | Next test's words first, then older ones | No | 4 |
| 14 | New words the night before a test | Short "last words" round | The setting exists but does nothing | 3 |
| 15 | School break | Light review, nothing new | No | 8 |
| 16 | Course ends | Asks once: light review, or stop? | No | 8 |
| 17 | Marks a word missed on a test | Back right away as Tricky | Works, except for "Already know" words | 6 |
| 18 | Bad grade | Words come back sooner | Only the forecast changes | 6 |
| 19 | Ahead of the goal | Shorter nights | No | 6 |
| 20 | Misses a word 3 times | Asks why, then switches the activity | No | 7 |
| 21 | Too many Tricky words | Nightly limit, most-missed first | No limit | 2 |
| 22 | Taps "I know it" | Word leaves homework and review | Only when editing a word | 1 |
| 23 | Changes the target grade | Adds or removes minutes | Goal is fixed at A | 6 |

## How to use this plan

- **Commit first.** There are uncommitted changes (the extra-minutes slider fix in `exam-projection.ts`,
  `exam-chart.tsx`, `screens.mjs`, `CLAUDE.md`). Commit them before Batch 1.
- One batch per Claude Code session, in order. Use plan mode first. Paste the block under the batch.
- After each batch: `npx tsc --noEmit`, then
  `node scripts/sim/sim.mjs --all --until-final --seed 1 --compare <baseline>`. If a Home step changed, update
  `scripts/sim/harness/` in the same batch, or the bots keep using the old flow.
- Try it on the phone (what to tap is listed in each batch), then commit.
- **You can stop after any batch** and the app still works. Batches 1–3 matter most.

### Starting point: run `2026-12-15-seed1-16`

Average grades. "Night" = average / longest night in minutes.

| Bot | Quizzes | Midterms and final | Night |
|---|---|---|---|
| Ava | D 66% | A 94%, A 94% | 12.5 / 38 |
| Rosa | B 87% | B 88%, B 82% | 6.5 / 20 |
| Priya | B 87% | B 85%, B 81% | 15 / **57** |
| Tom | F 55% | F 10%, D 66% | 9.2 / 15 |
| Marcus | C 72% | A 90%, B 83%, F 48% | 9.6 / 46 |
| Danny | A+ 95% | A 94%, A+ 95% | 8.1 / 27 |

What this says:
- **Today's slider fix already works.** Ava's midterm went from B 82% to A 94% and Rosa's from D 65% to B 88%
  (compared with run `seed1-8`), with about the same time a night. But the student has to find the slider.
- **Quizzes are the biggest gap left** (Ava D, Tom F). Batch 3 is the main fix.
- **Priya has one 57-minute night** (Oct 30, 333 reviews, just before her final). Batch 2 should stop that. Marcus's
  46-minute night is fine: he chose a 26-minute cram.

### Every batch must pass these

1. No night over 45 minutes, unless the student asked for more (cram, extra minutes) or homework alone needs it.
2. From Batch 2 on: no review block over its limit, and tonight's homework is always offered in full.
3. No bot's average quiz or big-exam grade drops by more than 3 points.
4. Every existing check that passed still passes.

The bots' memory is made up. Use it to compare old with new, not to promise a grade to a real student.

## Decisions

**Decided by Gabe (Dec 15):**
- Starter words are off unless the student turns them on.
- After the third miss, the app asks why, suggests an activity, and adds it to tonight's or a later review.
- An "I know it" button on cards.
- Homework is usually due the next day, so it's never split over nights.
- Grades are shown as a letter first, then the percentage: **B 82%**.
- Students stay in control, no tricks. Few choices, plain words.

**Defaults I picked (change them if you disagree):**

| Block | Normal night | Limit | When there's more |
|---|---|---|---|
| Homework (due tomorrow) | 5 min | **None** | She does all of it tonight |
| Catch-up (already late) | 0 min | 5 min | A few more tomorrow |
| Exam words | 0–5 min | 10 min | Spread over the days before the test |
| Tricky | 4 min | 10 min | Most-missed first, the rest wait |
| Quick check | 1 min | 3 min | Waits until tomorrow |
| Keep fresh | 2 min | 7 min | Strongest words wait |
| **Whole night** | **about 12 min** | **45 min** | |

**When homework is long, the reviews give up their minutes**, in this order: Keep fresh, Quick check, Catch-up,
Tricky, Exam words.

| Homework tonight | Left for reviews |
|---|---|
| 5 min | up to 35 min (all the limits added up) |
| 25 min (about 60 words) | up to 20 min |
| 45 min or more | 0 min, unless there's a test tomorrow: then 5 min of Exam words |

- 60 words = 25 minutes uses the app's default of 25 seconds a word. It switches to the student's real pace.
- Unused minutes pass to the next block, except that Tricky never goes over 10.
- If the course's Vocab time isn't 45, the review limits scale with it.
- Catch-up is only for homework that's already late. It can go up to 10 minutes when a test within 3 days needs those
  words.

**The order each night:**

| Night | Order |
|---|---|
| Normal | Homework → Tricky → Quick check → Keep fresh |
| Test in the prep window | Homework → Exam words → Tricky → Quick check → Keep fresh |
| Night before a test | **Exam words** → Homework → Tricky → the rest |
| Back after 2+ days | Homework + Catch-up → Exam words → Tricky, then stop |
| Busy night (20 min) | Homework (all of it) → Exam words → Tricky, with whatever is left of the 20 |

The exam-day warm-up and "Mark the words you missed" stay first, as now.

---

## Batch 1: quick wins (22, part of 2, starter words)

**What you'll see:** an "I know it ✓" button on cards, no starter words, and a catch-up that ends.

**Why the catch-up fix:** the catch-up limit stays on until *all* due reviews fit under it, and that count includes
optional Easy words. If the student skips those, it never ends. In my copy of Ava with no optional study, it ran for
28–30 study nights, to the end of the term.

```
Read docs/plans/study-schedule.md (Batch 1). Use plan mode first.

1. "I know it ✓" on every card's written side, in Today's review and
   homework (review.tsx). It replaces the prep-only "I know this ✓"
   (markKnownForPrep); keep old prep_known rows working.
   - It sets the word's track to 'known' (setTrack), takes the card out
     of this session, and counts it as done. It is not an FSRS rating.
   - Show an Undo toast (undo.ts) that restores the track and the card.
   - Only for words added in the app. Built-in words: no button.
   - It must never lower an exam's grade: 'known' words in an exam's
     scope count as 95% in the projection instead of being left out.
     Check every place that filters with isKept for exam math.
2. Starter words off by default. Add Settings > STUDYING > "Starter
   words" (app_settings, off). When off, getGroups() leaves out the
   built-in groups. Progress on them is kept and comes back when it's
   turned on. "Already in another group" must ignore hidden starter
   words (this also fixes problem 10 in bot-findings-fixes.md).
   With no words at all, Home shows one step: "Add your first words".
3. comeback.ts: end the catch-up when the required reviews (waves 1-3)
   fit under the cap. Don't count Easy words. Check that a bot that
   never does Easy words leaves catch-up mode.
4. Simulator: update the screens, run all bots, compare with
   2026-12-15-seed1-16. Show me the comparison.
```

**Check on the phone:** tap I know it on a word, see it leave, tap Undo. Turn Starter words on and off.

## Batch 2: time per block (21, 10, rest of 2, part of 11)

**What you'll see:** Home lists tonight's blocks in order, each with its minutes, and the total on top:

```
Tonight · 14 min
1  Homework       5 min
2  Exam words     4 min
3  Tricky         4 min
4  Keep fresh     1 min
```

```
Read docs/plans/study-schedule.md (Batch 2 and "Decisions"). Use plan
mode first. This is the base for Batches 3-8, so keep it in one place.

1. New src/lib/night.ts: nightPlan() returns tonight's blocks in order:
   { kind, words, minutes, limit, done } plus the total. Kinds:
   homework, catchup, exam, tricky, check, fresh. Home, the Review tab
   and review.tsx all read from it. No screen works out its own minutes.
   - Minutes use the student's real pace (reviewSecondsPerCard,
     homeworkSecondsPerWord).
   - Limits and order come from the tables in "Decisions".
   - Homework has no limit. Work out its minutes first, then fit the
     review blocks into what's left of 45.
2. Exam words become their own block. Today they're mixed into wave 3
   and don't count toward the 45 minutes: now they count. Look at every
   query that assumes waves 1-3 (answeredByWave in today.ts,
   requiredReviewedToday, wavesToday, the streak rule, the growth
   scene) and at old review_log rows.
3. Tricky: 10 minutes at most. Order: words that have waited 3+ nights,
   then highest miss_count, then lowest recall. Words that don't fit
   wait quietly: no "unfinished" look, and the night still counts as
   done.
4. A review block's limit is real, not just an estimate (homework is
   never stopped). If a block runs past its
   limit (slow night, many repeats), it ends after the current card and
   the rest waits.
5. Busy nights (events.ts) and catch-up nights keep exam words, as in
   the order table.
6. "+N min a night" (exam-boost.ts) raises the Exam words limit by N.
   If the night would pass 45, ask once before adding it.
7. Home: the block list with minutes above. When a block ends, show the
   real time: "Tricky done · 4 min". Plant and warrior: one drop or
   segment per block, and the original concept must stay visible
   (soil color, drops).
8. Simulator: log minutes per block per night. Add a check: no review
   block over its limit, no night over 45 unless asked or homework
   alone needs it. Report the longest
   any Tricky word waited. Compare with the last run.
```

**Check on the phone:** the minutes on Home should add up to the total. Make a pile of Tricky words with Developer
tools and check that the block stops at 10 minutes.

## Batch 3: exam words (6, 7, 8, 9, 14)

**What you'll see:** a few exam words each night before a test, and a "last words" round the night before.

**Why:** today, prep only picks words the app doubts, but the app is too sure of itself. In my test of Ava, 166 of her
194 missed answers were words not due until *after* the test.

```
Read docs/plans/study-schedule.md (Batch 3). Use plan mode first.

1. prep.ts: change who gets picked. In the window before an exam, every
   studied Keep word in its scope is shown at least once, not only words
   under prepTarget. A word answered in any block that window counts as
   shown. Window: 14 days for a midterm or final, 7 for a quiz (new
   course setting quizPrepDays; prepQuizzes on by default).
2. Spread them: words not shown yet / nights left before the last 3
   nights, longest-unseen first, inside the Exam words limit.
   Nights 3 and 2 before: the ones she missed in this window.
   Night before: "Last words" = words learned in the last 4 days, then
   the longest unseen, up to the limit. It comes first that night.
   Quiz with fewer than 4 nights left: skip straight to the last steps.
3. The setting "Night before: tricky words" (prepNightBefore) is
   shown but nothing uses it. Make it turn Last words on and off, and
   rename it "Last words the night before".
4. If not every word fits, show it plainly on the exam page: "380 of 600
   words fit before the exam", with the extra-minutes slider under it.
5. Date moved or a second exam added: rebuild the same day (todaysPrep
   already does this by its key). Shared words are asked once.
6. New course: ask once, "When's your next test?" with Skip. Without a
   date there's no exam prep.
7. Simulator: --all, then Ava and Rosa with seeds 2 and 3. Target: Ava's
   quiz average from D to at least C, no bot worse. Also add a case
   where an exam moves 2 days earlier mid-window.
8. Extra minutes switch themselves off too soon (found in Batch 2): the
   moment the forecast reaches 90% (`offDay` in exam-projection.ts),
   even the same evening they were turned on. Rosa turned on +30 min
   for her final, that night's homework lifted the forecast to 92%, it
   switched off, and she scored 75% (Batch 1: it stayed on, 95%).
   Keep them on for at least a few nights once turned on.
```

My test used 5-minute checks over 14 days for big exams but only the last 3 nights for quizzes, so the 7-day quiz
window is new. If it costs time without helping, go back to 3 nights.

**Check on the phone:** add a quiz 5 days away and look at Home. Move it to tomorrow: Last words should come first.

## Batch 4: homework (11, 12, 13)

**What you'll see:** tonight's homework always comes whole, with its minutes. Late homework comes back a few words at a
time, next to it.

```
Read docs/plans/study-schedule.md (Batch 4 and "Decisions"). Use plan
mode first.

1. Tonight's homework is never split, cut or stopped: it's due tomorrow.
   A long list keeps all its words, and nightPlan() shrinks the reviews
   (the order is in "Decisions"). Home shows it before she starts:
   "Homework · 25 min", with shorter reviews under it.
2. Which set is tonight's homework: the newest unfinished set in the
   course. Now candidates() puts the soonest exam first, so an older set
   can win. An older unfinished set is late as soon as a newer one
   exists, or its quiz has passed. A set with nothing newer isn't late
   (a Friday list is still fine on Sunday).
3. Catch-up = words from late sets nobody has studied yet, 5 minutes a
   night (up to 10 if a test within 3 days needs them). Words on the
   next test first, then the newest late set. It replaces Home's "1 late
   set" line. The Late list in the Homework tab stays, and opening a set
   there does the whole set.
4. Joining late needs no new screen: the newest set is tonight's
   homework and the older ones are Catch-up. Check it.
5. Simulator: Tom (3 weeks away) and a new case that joins in week 4.
   Report how many late words are still unstudied on each test day.
   Check that tonight's homework was offered in full every night.
```

**Check on the phone:** add 60 words today. Home should show all 60 with the minutes, and shorter reviews. Leave it
unfinished, add a new set tomorrow: the new set is the homework and the old one is Catch-up.

## Batch 5: life gets in the way (1, 3, 4, 5)

```
Read docs/plans/study-schedule.md (Batch 5). Use plan mode first.

1. Missed 1 day: spread it over the next 3 nights automatically
   (chooseMakeup 'spread'), with one line on Home: "Tuesday is spread
   over 3 nights · +4 min". Tapping it offers: do it now, or mark the
   day as away. No card to decide. Missed homework goes through
   Batch 4's Catch-up. The nightly limits still hold.
2. Trip: when an away event is 1-3 nights off, add up to 5 minutes a
   night of "Early words": words due during the trip, weakest first.
   Nothing for a trip added on the day she leaves. What's left when she
   returns goes through the catch-up limit.
3. "Only 5 minutes" link under Home's main button: 5 minutes of the top
   block. The day counts for the streak. If that's homework and some is
   left, say it plainly ("7 min of homework left, due tomorrow") and
   keep it open. Only the reviews move, over the next 2 nights.
4. Done card: one pill, "Get ahead · 5 min" = Easy words, then words due
   in the next 2 days. It replaces the Easy words pill.
5. Simulator: one bot uses Only 5 minutes once a week, and Rosa adds a
   planned trip in advance. Compare nights and grades.
```

**Check on the phone:** add a trip that starts in 2 days. Tap Only 5 minutes.

## Batch 6: how she's doing (17, 18, 19, 23)

**Important:** the app's own guess is too high (Ava's raw guess for her final was 99%). "Ahead" must use **real test
grades only**, never the app's guess.

```
Read docs/plans/study-schedule.md (Batch 6). Use plan mode first.

1. Target grade per course: C, B, A or A+ (course setting goalGrade,
   default A). Replace GOAL_SHARE with goalShare(exam) everywhere
   (exam-projection.ts, daily-goal.ts, grades.ts, group/[id].tsx).
   When it's set higher and the forecast is short, show one question
   with letters: "You're on track for a B. Add 5 minutes a night to
   reach an A?" Yes / No. Yes = the existing extra minutes. If it can't
   be reached inside 45 minutes, say so.
2. Bad grade (a real grade under the target): words in that course come
   back sooner. Raise Target recall for that course one step, 90 -> 93
   -> 95, never above 95. Back one step after a real grade at or above
   the target. scheduler.ts has one global FSRS now, so this needs one
   per target value.
3. Ahead: the last 2 real grades at or above the target = shorter
   nights: Keep fresh limit 4, Tricky limit 7. Back to normal after one
   grade under the target. Exam words are never reduced.
4. A missed test word whose track is 'known' goes back to 'keep', then
   becomes Tricky like the others.
5. One quiet line on Home when the plan changes: "Words come back a
   little sooner until your next test."
6. Simulator: run 1-4 separately so we can see what each does. Marcus is
   the risk: my first try at tuning made his forecast worse (13 -> 33
   points off). If any bot's time goes up more than 20% without a better
   grade, leave that part out.
```

**Check on the phone:** set a course's target to A+. Enter a real score under your target and read the line on Home.

## Batch 7: the third miss (20)

**What you'll see:** right after the third miss, one question with big buttons.

| She taps | Activity | Time | Built already? |
|---|---|---|---|
| I can't catch it when I hear it | 3 short clips with the word | about 1 min | Mostly (real-speech check) |
| The meaning won't stick | Hint, then write one sentence | about 2 min | Mostly (hanja hint + writing) |
| I mix it up with another word | Both words side by side, then pick by ear | about 1 min | New |
| I know it, I'm just slow | 5 quick rounds | about 1 min | New |
| Not sure | Back to normal cards | 0 min | |

```
Read docs/plans/study-schedule.md (Batch 7). Use plan mode first.

1. tricky.ts: count misses since the last question, one per study day at
   most. miss_count stays as it is. New columns on tricky_words
   (misses_since_ask, reason, asked_at) and on Supabase
   user_tricky_words (next free SQL file), with backup and restore.
2. At 3: after the card, ask "What's going on with this word?". One word
   a night at most, the most-missed first. The others wait.
3. The activity joins tonight's Tricky block if there are minutes left,
   otherwise it's first in tomorrow's. It replaces that word's card and
   counts inside the Tricky limit. The app decides which night.
4. Then the count starts again and the word comes back as a normal card.
   If it's missed 3 more times, ask again and put a different activity
   first.
5. Build order: the question + the two mostly built activities, then
   side by side (the student types or picks the other word), then quick
   rounds. Everything must work offline: no clip on the phone = use the
   card's recorded voices.
6. The bots can't have a real reason, so the simulator only checks the
   rules: one a night, inside the limit, nothing breaks.
```

**Check on the phone:** press Repeat on the same word on 3 different days (Developer tools can set the count to 2).

## Batch 8: breaks and the end of a course (15, 16)

```
Read docs/plans/study-schedule.md (Batch 8). Use plan mode first.

1. New event kind 'break' ("School break", From / Until) next to Away.
   During it: no new words and no homework, up to 6 minutes of review a
   night. The streak works as normal. user_course_events has a check on
   kind, so this needs a SQL file like 25-away-events.sql.
2. Course ends: the day after the course's last final, with no later
   exam and no unfinished homework, show one card: "Keep a light review
   · 5 min, 3 days a week" or "Stop for now". Save it in course settings
   (afterEnd). Stop pauses the course's words and deletes nothing. The
   course page gets "Start again". Adding a new exam or set also starts
   it again.
3. Two courses: each follows its own state, and the night still has one
   45-minute limit.
4. Simulator: run 14 days past the final for one bot with each answer.
```

**Check on the phone:** add a break that starts today. Home should show review only.

---

## Words on screen

Check the Korean before it ships.

| English | Korean |
|---|---|
| Tonight · 14 min | 오늘 밤 · 14분 |
| I know it ✓ | 알아요 ✓ |
| This word won't come up anymore. | 이 단어는 이제 안 나와요. |
| Exam words / Last words | 시험 단어 / 마지막 단어 |
| Catch-up | 밀린 단어 |
| Only 5 minutes | 5분만 하기 |
| Get ahead | 미리 하기 |
| 7 min of homework left, due tomorrow | 숙제 7분 남았어요. 내일까지예요. |
| What's going on with this word? | 이 단어, 뭐가 어려워요? |
| I can't catch it when I hear it | 들을 때 잘 안 들려요 |
| The meaning won't stick | 뜻이 잘 안 외워져요 |
| I mix it up with another word | 다른 단어랑 헷갈려요 |
| I know it, I'm just slow | 아는데 바로 안 떠올라요 |
| Not sure | 잘 모르겠어요 |
| You're on track for a B. Add 5 minutes a night to reach an A? | 지금은 B를 받을 것 같아요. 매일 밤 5분 더 해서 A를 목표로 할까요? |
| Keep a light review / Stop for now | 가볍게 복습하기 / 지금은 그만하기 |
| School break | 방학 |

## Later

Found while testing Batch 7 (Dec 16). Not fixed yet, on purpose.

- **Tom goes over his 40-review limit (simulator check 4).** On seeds 2, 3 and 5 Tom has a day with 51–65 reviews
  against his limit of 40, also without Batch 7 (seed 1 never showed it). Find which reviews get past the limit.
- **"Today" starts at midnight, not 4 AM.** `startOfToday()` (scheduler.ts) is `studyDay()`, the study day's
  midnight. Code that asks for "answers since startOfToday()" also counts the hours from midnight to 4 AM, which
  belong to the night before. Example: Tricky time spent tonight (`blockSpentSec`) includes last night's answers
  after midnight. Fix: start at 4 AM (`studyDayEnd() - 1 day`), then rerun the simulator.

## Not in this plan

- Making the app's guess itself more accurate for each student. It's still too high. Letters and Exam words help, but
  the guess needs its own plan.
- YouGlish video (on hold) and more credit for real listening.
- A separate mock exam. Batch 3's nightly exam words do that job in short pieces.

## Answered

Add a fifth reason to the third-miss question, "I can't use it in a sentence"? **No (Gabe, Dec 16):** "The meaning
won't stick" already ends with writing one sentence.
