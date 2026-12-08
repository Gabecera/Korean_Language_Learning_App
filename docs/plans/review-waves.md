# Plan: Review in waves (required vs bonus), progress bars, smarter exam prep

Status: **Parts 1–5 built** (prep fixes; waves in Today's review; vocab time budget + readiness bar; quiz misses; busy nights; Dec 2026). Build **one part at a time**. Show the plan first, then wait for Gabe to test on his iPhone and commit before the next part.

This plan **replaces Phase 5 (Essentials)** in `docs/plans/units-homework-finals.md`: instead of choosing between "Essentials" and "Full review", every session is split into required waves and an optional bonus wave.

## Why
- Vocab is only one part of a Sogang evening. Grammar workbook, speaking, writing assignments, projects and presentations need their own time, so vocab needs a fixed budget (default 45 minutes for cards).
- Gabe doesn't want to finish the important work and still feel behind. The required part must be clearly "done", and anything extra must be clearly extra.
- The current exam prep pulls in words he already knows (see "Prep fixes").

## The waves
Tonight's homework (new words) stays separate and comes first, as now. Then Today's review runs in this order:

| Wave | Which words | Reviews | Required? |
|---|---|---|---|
| **1 · Tricky now** | Due words whose tricky status is `tricky` or `improving`, plus quiz misses from the last few days | Normal (until right) | Required |
| **2 · Once tricky** | Due words that were tricky once and are `solid` now. In an exam prep window, also once-tricky words in the exam's units that haven't been seen in 7+ days | **Quick check:** 1 answer each; a miss moves the word to wave 1 tomorrow | Required |
| **3 · At risk** | Due words whose recall right now is under 85% (they slipped), and in a prep window, words that will be under the prep target on exam day **even after their normal reviews** (see Prep fixes) | Normal | Required |
| **4 · Bonus** | Everything else that's due (easy words, recall 85%+) | Normal | **Optional** |

- Within each wave: lowest recall first.
- A word appears in only one wave per day (the highest one it qualifies for).
- Wave 3 is the safety net that makes wave 4 safe to skip: when easy words are skipped and drift below 85%, they move into wave 3 by themselves.
- Simulation (4A, 30 new words a day): in week 5 a class night is about wave 1: 38, wave 2: 18, wave 3: 0–21, wave 4: 0–33 words. Skipping wave 4 every night saves only 2–4 minutes and gives 91.5% recall at the midterm (94% when wave 4 is done), so it's a fair optional extra.

## "Done for today" and the bonus wave
- The **session bar** covers waves 1–3 only and is colored by wave, so the hard part visibly finishes first. When wave 3 ends: **"Done for today ✓"**, streak counted, the same done screen as now.
- Then, if there are wave 4 words: **"Got time? 33 easy words · about 8 min"** with **Do bonus** and **Not tonight** buttons. The bonus has its own small bar. Skipping it never shows as missed work, never breaks a streak, and never shows a count of skipped words anywhere.
- Home's Today's review card shows "Required: about 25 min" (waves 1–3) and, once those are done, "Bonus available: about 8 min".

## Vocab time budget
- New course setting **Vocab time budget**, default **45 minutes**, covering homework plus waves 1–3 (writing practice has its own setting in `docs/plans/writing-practice.md`).
- Use the learner's real seconds per card from `review_log` (fall back to 15 seconds per card, 25 seconds per homework word) to estimate times.
- If waves 1–3 would go over the budget, take them in order until the budget is used. Whatever doesn't fit moves to tomorrow (still in its wave), and Done for today still appears when the budgeted part is finished, with a short note: "Some at-risk words moved to tomorrow." Wave 1 is never cut below its due words unless the night is marked busy (Part 5).

## Prep fixes (exam prep in `src/lib/prep.ts`)
1. **Count the normal reviews first.** Before predicting a word's recall on exam day, simulate its scheduled reviews between today and the exam as "Okay" answers with ts-fsrs, then predict recall on exam day. Only words still below the prep target go into prep. (Simulation at 14 days out with 480 words: 220 words flagged today, 214 of them already get a normal review before the exam and are about 96% remembered today; after counting those reviews, about 68 are truly at risk.)
2. **Tricky means now.** Prep's "always include" list becomes words that are `tricky` or `improving` now. Once-tricky `solid` words get the 1-answer quick check in wave 2 (if not seen in 7+ days), not 2 full prep reviews.
3. **"I know this" button** on prep cards: rates the word Easy and removes it from this exam's prep.
4. Prep words are placed in the waves above (tricky now → 1, once tricky → 2, at risk → 3); there's no separate prep list on the review screen, only the readiness bar.
5. Expected result: about 74 words in prep for a midterm (instead of about 300), about 5–6 minutes a night instead of about 14.

### Part 1 as built
- `examDayRecall(fsrsJson, examDay)` in `src/lib/scheduler.ts`: a second FSRS instance with fuzz off; each review the word has scheduled before exam day is simulated as Okay (an overdue one at "now"), at most 30 steps, then recall on exam day. Used for both the pool and the forecast (so the forecast means "if you keep doing Today's review").
- "Always include" = `activeTricky()` (tricky or improving) in `src/lib/tricky.ts`. Solid once-tricky words only join if at risk; their quick check waits for Part 2.
- "I know this ✓" under the rating buttons in prep mode: rates Easy and saves SQLite `prep_known (exam_id, word_id)` (phone only); `examPrep` leaves those words out for that exam.
- Unchanged: the daily set (`todaysPrep`), 2 prep reviews per still-at-risk word, Night before pass, Home's prep card.

### Part 2 as built
- `src/lib/waves.ts` (`buildWaves`, `newWordsSession`, `requiredReviewedToday`, `wavesToday`); `review_log.wave` (phone only, no Supabase change).
- Gabe's choices: **new words are a separate session** (`/review?mode=new`, own Home button), not part of the waves; **Start prep stays separate** until a later part.
- Between waves: a "Wave n done ✓ · Next: …" pause with **Keep going** (Gabe's request). The bonus button says Keep going too.
- **Go over today's N again** (done screen and Home once done): practice mode, nothing saved, today's wave 1–3 words in today's waves, then the bonus is offered again.
- At-risk line: 85%, or Target recall − 5 if Target recall is set below 90%.
- Time estimates still use the old fixed numbers (15 s a showing); real per-card time and the vocab budget are Part 3.

### Part 3 as built
- Gabe's choices: the vocab budget is **per course** (course setting `vocabBudget`, default 45 min, 10–120); required words that don't fit are **offered first in the bonus** ("Bonus · at risk, didn't fit tonight"), or come back tomorrow.
- Real times (`src/lib/timing.ts`): seconds per review card = median gap between review answers (gaps of 2 min or less) × 1.2, else 15 s × 1.2; seconds per homework word = active time ÷ words done, else the course's `secondsPerWord` until 20 words; `spentTodaySec()` = today's homework + review time.
- `src/lib/budget.ts`: `tonightBudget()` uses the course of today's homework done, else Tonight's homework, else the last homework session's course (built-in groups = default 45). Review time left = budget − spent today − Tonight's homework still to do. `todaysWaves()` = `buildWaves(words, leftSec, secPerCard)`: wave 1 always fits, waves 2–3 while they fit, the rest = `leftover`. Only Home's review (group `all`, no unit) has a budget.
- Home's Today's review card: minutes from your own times, a "Tonight: homework X + review Y of Z min · N min done" line, Bonus "6 at-risk + 33 easy words".
- Readiness bar (`readiness()` in `src/lib/prep.ts`, `components/readiness-bar.tsx`): the nearest dated exam within its prep window or 21 days. Bar = words predicted at or above the prep target on exam day ÷ the exam's Keep words (never studied = not ready). At-risk words = the prep pool (`examPrep`). Each day's count is saved in SQLite `exam_readiness` (phone only); the label compares with the first day shown ("68 → 31"). If the count went up since the best day: "Back on track in N days at this pace" (pace = words cleared a day so far, else what's needed a day). Shown on Home (above Today's review), at the top of Today's review and prep cards, and on their done screens (updated after the session).
- Also in this part (Gabe's requests): Course settings has Save settings / Discard changes (unsaved changes prompt when leaving, Undo after saving, Reset to defaults only changes the draft); the group page ⋯ is a small pull-down menu; Delete group has Undo (`deleteGroupSoon`, SQLite `pending_group_deletes`, deleted after 10 s or at next launch).

## Quiz misses
- **Mark the words I missed** on a quiz's exam page (the app can't know what was wrong on a paper quiz): tap the missed words; they become `tricky` (source `quiz`) and go into tomorrow's wave 1.
- No separate 13-minute "quiz misses" session and no separate quiz-eve pass: wave 1 handles misses, and the existing Night before option covers the night before an exam. Keep a "Practice these now" button on the quiz page for anyone who wants to drill them right away.

### Part 4 as built
- There was no separate quiz-miss session or quiz-eve pass in the code, so nothing was removed.
- `src/lib/quiz-misses.ts` + `src/app/quiz-misses.tsx` (`/quiz-misses?exam=`): words of the exam by unit, tap the missed ones, Save (N missed). Buttons: group page exam row ("Mark missed" / "Missed n") and the exam edit screen, from the exam's day on (or always without a date). Any exam kind.
- Gabe's choice: a marked word **counts as a Repeat** in FSRS (studied Keep words; review_log mode `quiz`), so it's due right away and lands in wave 1 tonight or tomorrow; it also becomes tricky (source `quiz`, "Missed in a quiz"). Supabase needed `supabase/sql/15-tricky-quiz-source.sql` (the source check on `user_tricky_words`). Never-studied words only become tricky; Quiz-only / Already-know words keep their schedule paused.
- SQLite `quiz_misses (exam_id, word_id, at)` (phone only) remembers the marks; opening again shows them ticked. Saving again only acts on newly ticked words; unticking only removes the mark. Undo after saving restores the schedule, the review log and the tricky row.
- After saving: Practice these now (practice mode with `ids`, nothing saved) or Done.

## Readiness bar
- Shown on Home and at the top of the review screen while an exam is within its prep window (or within 21 days).
- Bar = share of the exam's words that are predicted at or above the prep target on exam day. Label: "Midterm readiness · 9 days · at-risk words 68 → 31". It updates after every session.
- The forecast line ("Exam day: about 91% of 750 words") stays as it is.
- Never show a negative message; if at-risk words go up (skipped days), show "Back on track in N days at this pace."

## Busy nights (Part 5)
- Course calendar items for **projects and presentations** (name, date), next to exams.
- The 2 nights before one are **busy nights**: the vocab budget drops to 20 minutes (homework + wave 1 only; waves 2–3 move to the next day), no vocab writing. Home: "Presentation Thursday · vocab light tonight (20 min)".
- The next Saturday or Sunday offers an optional **Catch-up** (waves 2–4 that waited, about 30–60 min).
- Simulation: two busy nights a week through 4A gives 88% recall at the midterm; with a 60-minute Saturday catch-up, 90% (91% with no busy nights).

### Part 5 as built
- `src/lib/events.ts` + `src/app/event.tsx` (`/event?group=&kind=` or `&id=`): projects and presentations (name, kind, day). SQLite `course_events` (made in db.ts), outbox kind `event` → Supabase `user_course_events` (`supabase/sql/13-course-events.sql`, key fixed by `14-course-events-key.sql`). Group page: "+ Add exam or event" (the kind sheet lists Project and Presentation too), event rows in the Exams section (past ones under Past exams).
- Busy night = an event in **any** course 1..`busyNights` days ahead (that course's setting; `busyTonight()`). `tonightBudget()` then uses that course's `busyBudget` and `todaysWaves` builds wave 1 only (`buildWaves(..., wave1Only)`): waves 2–3 go to leftover (first in the bonus). Home's line: "Presentation Thu · vocab light tonight (20 min)"; the Homework done card hides Write with tonight's words.
- Weekend Catch-up (`catchUpDay`): Saturday/Sunday, an event in any course in the last 7 days (its course has busy nights + catch-up on), not a busy night itself. Home shows a WEEKEND CATCH-UP card once the required waves are done: leftover + easy words up to `catchUpMin` (60) → `/review?group=all&start=bonus&catchup=1` ("Catch-up · n left"); Not today hides it for the day (localStorage).
- Course settings BUSY NIGHTS: nights before (2, 0–3, 0 = off), vocab time on a busy night (20 min, 10–45), weekend catch-up (on) and its length (60 min, 15–120). Quick check and Show bonus wave settings from the table below weren't added (the quick check and bonus already work as described).

## Course settings added
| Setting | Default |
|---|---|
| Vocab time budget (homework + waves 1–3) | 45 min |
| Quick check for once-tricky words (wave 2) | On, 1 answer, 7-day gap |
| Show bonus wave | On |
| Busy-night vocab budget | 20 min |
| Busy nights before a project / presentation | 2 |

## Parts
1. **Prep fixes** (1–3 above, plus placing prep words in waves later). Forecast and docs updated.
2. **Waves in Today's review:** wave building, order, wave 2 quick check, session bar colored by wave, Done for today after wave 3, bonus wave screen. Log the wave in `review_log` (new nullable `wave` column) for stats.
3. **Vocab time budget + readiness bar + Home card** ("Required: about N min", bonus line, readiness bar).
4. **Quiz misses:** "Mark the words I missed", routing to wave 1, remove the separate quiz-miss session and quiz-eve pass.
5. **Busy nights:** calendar items, lighter budget on the 2 nights before, weekend Catch-up.

## Done when
- At 14 days before an exam, prep includes only words that are tricky/improving now or still under the target after their normal reviews; words due for a normal review before the exam aren't pulled in early.
- A session always runs wave 1 → 2 → 3, shows "Done for today ✓" after wave 3, and offers wave 4 as a bonus that can be skipped with no trace.
- Skipping wave 4 for a week makes slipped easy words appear in wave 3, not disappear.
- The vocab budget is never exceeded by waves 1–3 (leftovers move to tomorrow), and the estimate matches real time within a few minutes.
- The readiness bar counts at-risk words down as prep is done.
- Marking quiz misses puts those words in the next day's wave 1.
- Everything works in Airplane mode.

## Decisions already made (don't re-ask)
- Wave order: tricky now → once tricky (quick check) → at risk → bonus.
- Waves 1–3 are required and define "done"; wave 4 is optional and never shown as missed.
- Default vocab budget 45 minutes; busy nights 20.
- No separate quiz-miss loop or quiz-eve pass; misses go to wave 1.
- This replaces Phase 5 (Essentials).
