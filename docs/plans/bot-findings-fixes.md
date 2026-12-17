# Bot findings: fixes

Status: Batches 1–5 built (Dec 13, 2026).

Source: the bot simulator (`scripts/sim/`), run `scripts/sim/runs/2026-12-13-seed1/` and the variant
`2026-12-13-seed1-rosa-skips-hospital-homework/`. Six bots (Ava, Marcus, Priya, Tom, Rosa, Danny) went
through a whole real course each, from day 1 to the day after the final. The baseline run is
`scripts/sim/runs/2026-12-13-seed1/` (summary hash `4f4027a447f2`).

## How to use this plan

- One batch per Claude Code session. Use plan mode first.
- After each batch: `node scripts/sim/sim.mjs --all --until-final --seed 1 --compare 2026-12-13-seed1`. It
  prints each check's PASS/FAIL and the key numbers of both runs side by side, marks what got better or worse,
  and saves that as compare.md in the new run. The batch's target check should go from FAIL to PASS, and no
  other check or number should get worse. (`node scripts/sim/sim.mjs --compare 2026-12-13-seed1` on its own
  compares the newest run.)
- The summary hash (check 9) only proves that two runs are identical. Any fix changes the bots' days, so the
  hash will change after every batch: that's expected. Compare runs with `--compare`, not by hash.
- If a batch changes the order of calls on a screen, update the simulator's screen steps
  (`scripts/sim/harness/`) in the same batch, or the bots will keep using the old flow.
- Commit after each batch passes.

## What the bots found

| # | Problem | Evidence | Batch |
|---|---|---|---|
| 1 | The exam forecast counts only rock-solid words, and only studied ones. It's far too low on big exams and too high on quizzes. Trophies and gear use the same measure. | 51 of 81 exams more than 15 points off. Rosa: midterm forecast 31%, app's own FSRS recall 96%, scored 80%; ribbon trophy. Tom Module 3 Quiz 1: forecast 100%, score 0%. | 4 |
| 2 | One unfinished homework set blocks newer homework on Home. | Rosa skips her hospital-week set: the Nov 24 set reached Home on Dec 2, the day after her final. | 1 |
| 3 | "Mark the words you missed" appears before the quiz has happened, and "I didn't miss any" closes it for good. | Rosa (8 AM study, 7 PM quiz) and Danny. | 1 |
| 4 | A session that crosses midnight counts by clock date: one night can count as two days, or the credit goes to the next day. | Danny differs from the rule on 71 days, Marcus on 3. Marcus Dec 7 counted twice. | 2 |
| 5 | A 5-day hospital stay ends a long streak (one free rest day a week). | Rosa lost a 37-day streak; Ava 33. | 2 |
| 6 | A day with nothing due doesn't count unless you study something. | Rosa opened the app daily but used rest days in weeks 1, 2 and 5. | 2 |
| 7 | Exam-prep words skip the daily review limit. | Tom (limit 40) went over on 6 days, Nov 3–12: `todaysWaves` (`budget.ts`) adds prep to wave 3 after the limit. | 3 |
| 8 | Big piles after a break when there's no review limit (the default). | Marcus 190 waiting, Ava 75, Danny 74. "Too many cards waiting at once": 4 of 6 bots. | 3 |
| 9 | Pasting a list can give two words the same id (millisecond + 4 random letters). | Danny's 1,800-word paste crashed with a frozen clock. About 0.5% per big paste on a phone. | 5 |
| 10 | The Add screen refuses a course word that's already in a starter group, so it's missing from the unit's homework and exams. | 17 refusals: Marcus 4, Priya 4, Rosa 3, Danny 6. | later |

What passed: no crashes; sync (33,835 rows in 12 tables match); restore (all 2,735 cards identical); new-word
limit; Danny's speed (today() 12 ms median with 2,284 words, in Node on the Mac); same seed gives the same run.

## Decisions (Gabe, Dec 13, 2026)

- Exam number: **expected score** is the main number on the pill, card and chart.
- Trophies: **your real score** if you enter it after the exam, otherwise the expected score.
- Review limit full before an exam: **offer prep as a bonus wave**, your choice each night.
- A study day starts at **4 AM**.

Defaults I picked (change them if you disagree):
- Exam goal = expected score of **90%**. Gear and trophy tiers keep 70 / 85 / 95 but now mean expected
  (or real) score.
- Comeback after 2+ days away with no review limit: today's reviews are capped at about 1.5× your usual day.

---

## Batch 1: Home and homework (problems 2 and 3)

Built: homework ranking with late sets (`candidates()` / `lateHomework()` in homework.ts, Homework tab "Late",
Home's "1 late set" line), optional exam time (`exams.exam_time`, SQL 24, `components/exam-time.tsx`),
missed-words card from `examHappenedAt` (time, else 4 AM next day), exam details pill for 7 days. Gabe's calls:
exams get an optional time; a late set may take Home's card when nothing newer waits. Simulator: Rosa, Danny,
Ava and Priya enter their class time, Marcus and Tom don't.

```
Read docs/plans/bot-findings-fixes.md (Batch 1). Use plan mode first.

1. Homework on Home: Home's homework card must offer the most urgent
   set, not the oldest unfinished one. Most urgent = the set whose quiz
   or exam comes soonest; if none has a date, the newest set. A set
   whose quiz date has passed and isn't finished is "late": it stays in
   the Homework tab under a "Late" heading, and Home shows one small
   line ("1 late set") under the main card. It never takes the main
   card while a newer set is waiting. No red, no "missed" wording.
2. "Mark the words you missed": show that card only after the quiz
   has happened. If the exam has a time, from that time; if not, from
   4 AM the next day. Before that, it doesn't appear. "I didn't miss
   any" still closes it, but the exam's page keeps a "Mark missed
   words" link for 7 days after the quiz.
3. Update the simulator's screen steps if the Home flow changed.
4. Run: node scripts/sim/sim.mjs --bot rosa --until-final --seed 1
   --rosa-skips-hospital-homework, then --all --until-final --seed 1
   --compare 2026-12-13-seed1. Check 8 must pass in both. Show me both
   summaries and the comparison.
```

## Batch 2: study day and streak (problems 4, 5 and 6)

Built: `src/lib/day.ts` `studyDay()` (4 AM), `startOfToday()` = study day; away events (kind `away`, `end_date`,
SQL 25, event screen Sick / Trip + From / Until, Home "Welcome back"), streak skips unstudied away days; Home opening
with nothing required marks the day; Progress uses the same streak. Simulator: Rosa adds her hospital stay as Sick
(`screen.addAwayEvent`), Tom doesn't; check 5 uses away days; compare.md has a streak table.
Found on the way: streak days were local midnights, so Danny's streak dropped to 0 after flying to Busan; they're
date keys now (`dateKey()` in streak.ts). Result (run `2026-12-13-seed1-7`): check 5 PASS (74 → 0 days off); Rosa
42 through the hospital stay (was 0), Danny longest 11 → 57, Marcus 5 → 6. Rosa's days to clear the backlog 1 → 2 is
the bot's dice shifting (the away event uses random numbers; she answered 66 reviews in her 20 min instead of 78).

```
Read docs/plans/bot-findings-fixes.md (Batch 2). Use plan mode first.

Order: the app changes first (steps 1–3), then the simulator (step 4), which uses the new away event through
the app's own functions, the way the event screen does.

1. Study day starts at 4 AM. Add one helper, studyDay(t) =
   dayStart(t − 4 hours), and use it everywhere the app means "today's
   studying": streak days, new words today, waves and homework done
   today, review counts per day, and timing stats. Keep dayStart for
   calendar things (exam dates, homework set dates, events). A session
   from 11:58 PM to 12:25 AM counts for the night it started.
2. Away days: add an "away" kind to the events feature ("Sick",
   "Trip"; date range). Away days don't break the streak and don't
   use the free rest day; they just don't add to it. Home on the day
   you come back: "Welcome back", no streak warning.
3. Nothing required = the day counts: if Home opens on a study day
   when nothing is required (no due waves, no homework), mark the
   streak day.
4. Only after 1–3 work: the simulator. Rosa adds her hospital stay as
   an away event in the app (the same functions the event screen
   calls); Tom doesn't (he just disappears). Update check 5 to the new
   rules (4 AM study day, away days).
5. Run --all --until-final --seed 1 --compare 2026-12-13-seed1.
   Check 5 must pass. Show me Rosa's, Danny's and Marcus's streaks
   next to the old run.
```

## Batch 3: review limit and comebacks (problems 7 and 8)

Built: `buildWaves` takes tonight's exam words (`opts.exam`, from `todaysWaves`) and merges them into wave 3 before
the review limit; the ones past it are `examExtra`, the first cards of the bonus, offered on Home's Done card and the
Review tab as "12 exam words left · 3 min · do them tonight?" (`Optional.question`); a "+5 min a night" that's on
keeps them required (`examOverLimit`). Comeback spreading in `src/lib/comeback.ts` (`comebackCap`, used by
`reviewRoom` from Today's review only): max(30, 1.5 × usual day over the 14 study days before), decided once a study
day, ends the first day the due reviews fit; Home line "Welcome back · catching up over a few nights". Simulator:
`examYes` per day (took the exam bonus, or a boost was on), check 4 excuses only those days; bots tap the exam pill;
compare.md has a "Biggest day after a break" table (`afterBreaks`: 2+ days off, the 7 days after coming back).
Result (run `2026-12-13-seed1-8`): check 4 PASS (6 → 0 days over the limit; Tom Nov 4: 43, by choice). Biggest day
after a break: Marcus 215 → 46, Danny 194 → 49, Rosa 55 → 39, Tom 52 → 43. Ava 102 → 128 is Nov 1, a normal day after
skipping only Oct 31 (inside the table's 7-day window); her real comeback day (Oct 26) didn't need a cap (86 due).
Trade-off: Rosa needs 5 days instead of 1 to get back to her pre-break pile (most due at a day's end 26 → 38).

```
Read docs/plans/bot-findings-fixes.md (Batch 3). Use plan mode first.

1. The daily review limit includes exam-prep words. In todaysWaves
   (budget.ts), apply the limit after prep words are added. If prep
   words don't fit, Home offers them as the optional bonus wave:
   "12 exam words left · do them tonight?" Taking it is the person's
   choice, so going over the limit then is fine. Turning on
   "+5 min a night" counts as yes.
2. Comeback spreading, only when no review limit is set: after 2 or
   more study days with no studying (away days included), cap today's
   reviews at about 1.5× the person's usual day (from the last 14
   days; at least 30). Most at-risk cards first. Home says "Welcome
   back · catching up over a few nights". It ends when the pile is
   back to normal. A person's own limit always wins.
3. Simulator: check 4 passes only if no day goes over the limit
   without the bot taking the bonus wave. Also print each bot's
   biggest day after a break, old run vs new.
4. Run --all --until-final --seed 1 --compare 2026-12-13-seed1.
   Show me check 4 and the
   biggest-day table.
```

## Batch 4: exam score (problem 1)

Built: the exam number is the **expected score** (`projection()` in exam-projection.ts): average predicted recall
over all the exam's Keep words in scope, never studied = 0, at `examMoment(e)` (exam time, else noon). `scoreNow` =
only what's scheduled (`examDayRecall` with each review as Okay); `score` = + the prep reviews still planned for
pool words, spread over the prep days left. On exam day no more reviews are assumed (plain FSRS recall at exam
time). Goal 90%; milestones = 90% over the units covered so far (per-unit sums saved daily in
`exam_progress.units`); gear 70/85/95 of `scoreNow`; boost in score points (2 more reviews per stuck word).
Pill "Midterm in 9 days · 92% ✓", chart in percent, "120 of 150 words solid" detail line. Real scores:
`exams.score` / `score_expected` / `score_at` (SQL 26), asked once on the trophy screen ("How did it go?",
Skip) and in Edit exam; the trophy tier uses the score, else the expected score on exam day. With an exam
time, exam day's saved count stops at the exam; without one the day's last count stands (Tom's midterm: 56% at
the exam, 92% after studying that evening → silver).
Simulator: Rosa, Ava, Priya, Danny type their score; Marcus, Tom skip. Check 6 split: 6a (forecast within 3
points of the app's own FSRS recall over the same words) must pass; 6b (vs bot score) is reported only.
compare.md has an "Exams (old → new)" table.
Result (run `2026-12-13-seed1-9`): 6a PASS (78 exams, largest gap 2 points; 0 before: the old measure had no
such check). Big exams: Rosa's midterm 41% → 96% forecast (FSRS 96%, score 77% → bronze by her score; was a
ribbon). 6b average gap 33 → 36 points: the bots' made-up memory forgets far more than FSRS predicts, and quiz
scores count class words that never reached the app (Priya's quizzes: 100% forecast, 16–19% score). Nothing
tuned yet: entered scores sit next to `score_expected` for that.

```
Read docs/plans/bot-findings-fixes.md (Batch 4), plus
docs/plans/exam-milestones.md and docs/plans/warrior-trophy.md.
Use plan mode first.

1. Expected score: for an exam, the average predicted recall on exam
   day over ALL its in-scope Keep words. Words not studied yet count
   0. Use what's scheduled plus prep that's planned, the same way the
   forecast does now.
2. Make it the main number everywhere the exam forecast shows: Home's
   pill, the Exams tab card, the details page and the chart ("You"
   line, forecast line, goal line are all in percent). Keep "120 of
   150 words solid" as a smaller detail line on the details page.
3. Goal = 90% expected score. Milestones (exam-milestones.md): a
   milestone's goal is 90% expected score over the units it covers.
   Gear (shield, helmet, sword) at 70 / 85 / 95 expected score.
   Update the status texts and "+N min" offers to match.
4. Trophies: after a midterm, final or other exam, before the trophy
   shows, ask once: "How did it go? Enter your score (optional)",
   with a number field and "Skip". Save it on the exam. The tier uses
   the real score if entered, otherwise the expected score on exam
   day. Same 70 / 85 / 95 tiers. Show which one it used ("Your score
   82%" or "Expected 88%").
5. Save every entered score next to the exam-day expected score, so
   we can tune the forecast later with real results. Don't tune yet.
6. Update exam-milestones.md and warrior-trophy.md to the new
   measure, and CLAUDE.md if it describes the forecast.
7. Simulator: bots enter their real score after big exams (Rosa,
   Ava, Priya and Danny do; Marcus and Tom skip). Split check 6:
   6a: forecast within 3 points of the app's own average FSRS recall
   (must PASS); 6b: forecast vs bot score, reported only (the bots'
   memory model is made up, so it can't prove the right number).
8. Run --all --until-final --seed 1 --compare 2026-12-13-seed1.
   Show me the exams table
   (forecast, FSRS recall, bot score, trophy) next to the old run.
```

## Batch 5: word ids (problem 9)

Built: `newId(prefix)` in `src/lib/new-id.ts` = time in base36 + a counter that only goes up while the app
runs + 4 random letters, used by user-words (groups, words, units, sets, exams made there), exams, events,
homework sessions, mastery clips/checks, writing, problem reports and sync's device id. Old ids keep their
shape. Simulator: no clock step per pasted word any more; Danny's 1,800-word paste runs with the clock frozen.

```
Read docs/plans/bot-findings-fixes.md (Batch 5).
One helper newId(prefix) that can never repeat on this phone:
time in base36 + a counter that always goes up + 4 random letters.
Use it everywhere ids are made that way now (user-words, homework,
exams, events, mastery, sync). Old ids stay as they are.
Simulator: remove the 2 ms clock step per pasted word, and run
Danny's 1,800-word paste with a frozen clock. It must not crash.
Then --all --until-final --seed 1 --compare 2026-12-13-seed1.
```

## Later: words that already exist (problem 10)

Dec 17: planned in `docs/plans/word-in-two-units.md` (one word, several units, "Add to Unit 5 too").

Needs its own plan. Idea: when a word you add is already in another group, offer "Add to this unit too", so it
joins the unit's homework and exams without a second card. Words can belong to one unit now, so this needs a
link table. Wait for real use to show how often it happens.

Dec 15: starter words are now off by default (study schedule Batch 1), which removes the most common case
(the bots kept hitting starter words), but a word already in another of your own groups still needs this.
