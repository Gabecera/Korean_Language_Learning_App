# Batch 6: progress you can see, minutes you can plan, cram

Status: built (Dec 13, 2026), not committed yet; results at the end. Decisions on Dec 13: a **solid word** =
graduated (FSRS Review) + not tricky/improving now + exam-day recall 7 days ahead ≥ the course's `prepTarget`;
**Marcus without cramming** = the same nights and minutes, Today's review instead of the Cram session.

Gabe (Dec 13, 2026): users should see what small daily differences do for their goals. Today is about
today's goal; the exam page is the big picture. **The end-of-wave screen stays exactly as it is** (plant /
warrior animation and the exam gain); nothing in this batch changes it.

## 1. Daily goal and the 7-day columns (Progress page)

- **Daily goal**: a new setting in Settings → STUDYING, "Daily goal: solid words a day". When the person
  sets it, suggest a number worked out from the next milestone (words still to make solid ÷ study days
  left), rounded. They can type their own. Default before they choose: the suggestion.
- **Solid word**: the same test the exam page's "N of M words solid" detail line uses. A word counts on the
  study day it first passes it. A word that drops back and passes again later can count again.
- **The chart**: a "THIS WEEK" card on Progress, Mon–Sun, one column per study day (4 AM day).
  - Dark green: solid words that day.
  - Today's column: dark green for what you had before your last session, light green hatched for what that
    session added, with "+N" above it.
  - Yellow dashed line: your daily goal.
  - Blue dashed line, **only when behind**: catch-up pace = goal + this week's shortfall ÷ study days left
    through Sunday. It disappears once you're back on pace.
  - A missed day: an empty column with an amber dashed outline (tap → make-up, below). Away days: a gray
    "Away" label, no outline; they don't count toward the shortfall.
  - Future days: a thin placeholder.
  - Under the chart: "22 of 30 today · 16 before, +6 from your last session". When behind: "Tuesday was
    missed: 38 a day through Sunday catches you up."
- **The flash**: the first time Progress opens after new studying, today's new part flashes white 3 times
  (about 1.4 s) and then settles. Reduce Motion: no flash, it's simply there. Remember the last value shown
  (localStorage), so it only flashes for progress you haven't seen.
- Mockup: the 7-day columns screen from the chat (Dec 13, 2026), colors as in Gabe's sketch: dark green
  learned, light green new, yellow goal, blue catch-up.

## 2. Make-up for missed days

- When Home opens and a study day **this week** was missed (not an away day, not covered by the free rest
  day), Home shows one card: "You missed Tuesday. Make it up?"
  - **Make up Tuesday · N min**: that day's due cards, shakiest first (the cards that were due that day and
    still are, plus what's due today stays in the normal waves).
  - **Spread over 3 nights · N min each**: the same cards added to Wave 3 over the next 3 nights.
  - "Was sick or traveling? **Mark as away**" → the away event (Batch 2) for that day.
- Finishing a make-up fills that day back in for the streak (streak_days gets that day). Week dots show it
  as a filled dot with a ring. Only days from the current Mon–Sun week, so it never turns into old debt.
- Progress's missed column does the same when tapped.
- If the person has a review limit, make-up cards count as a choice (like the bonus wave), so going over is fine.

## 3. Exam page: minutes slider and "+N min" tags

- Replace the fixed +5 / +10 offer (`BOOST_STEPS`, "never more than 10") with a **slider, 0–30 extra
  minutes a night**, step 1, on the exam details page under the graph.
  - While dragging: the dotted forecast line, the expected score, and the milestone and exam diamonds
    update live (green when reached, amber when short, never red).
  - The big number reads "Expected 84%", plus "(+6 from your minutes)" when minutes are added.
- **"+N min" tag** on the graph at the next unreached milestone (and the exam diamond): the smallest number of
  extra minutes a night that reaches it, e.g. "Quiz 3 Fri needs +7 min a night". If even 30 doesn't reach it:
  "Even 30 min won't quite reach 90% by Dec 18. It would get you to 86%."
- Button: "Add 7 min a night" (the slider's value). Saving keeps the current boost behavior (words per night
  = minutes × 60 ÷ 20 s, shakiest first, in Wave 3, switches itself off when back on track, Turn off, Undo).
- Home pill and Exams tab card show the chosen minutes ("+7 min a night ✓").
- **Since your last visit**: when the exam page opens and the "You" line has grown since the last time it was
  shown, that new piece flashes white 3 times. Remember the last shown value per exam (localStorage).
  Reduce Motion: no flash.

## 4. Cram

- A **Cram** button on the exam details page (any time the exam has studied words), and a small "Cram" chip on
  Home's exam pill in the last 7 days before an exam.
- Sheet: "How long?" 10 / 20 / 30 min (default 20). "N midterm words below 80% first. Missed words come back
  until you get them. Doesn't use your daily limit."
- The session: the exam's words, lowest exam-day recall first; a missed word comes back a few cards later
  until it's right; stops at the time (finishes the current card).
  - Header: time left and a live counter "Midterm 81% ↑3" that ticks up as the expected score rises.
  - Answers are real study: log them (mode `cram`) and update the cards with the scheduler like any review.
    Words crammed in a hurry fade faster, so they come back in the waves soon after; that's expected.
- End: the expected score before → after, with the gained piece flashing white once on a small copy of the
  exam line. No companion animation here.

## 5. Simulator

- Bots use the new features where their persona would: Marcus crams before every exam (20–30 min); Rosa
  makes up missed days; Tom spreads make-ups over 3 nights; Ava and Priya set extra minutes when an exam is
  short; Danny sets a daily goal above the suggestion. Each bot sets a daily goal (the suggestion unless the
  persona says otherwise).
- New checks:
  10. Make-up: a made-up day counts for the streak only if it's in the same week; away days never need one.
  11. Minutes: when a bot picks N minutes, Wave 3 gets N × 60 ÷ 20 boost words each night until back on track.
  12. Cram: for each exam a bot crammed for, expected score after the cram ≥ before, and cram answers never
      count against the review limit.
  13. Catch-up line: shown only on days the week is behind.
- Run `--all --until-final --seed 1 --compare <latest committed run>` and show compare.md, with a table of
  exam scores for Marcus with and without cramming.

## Files (expected)

- `src/lib/settings.ts` (daily goal), new `src/lib/daily-goal.ts` (solid words per day, suggestion, catch-up
  pace, missed days), `src/lib/streak.ts` (make-up days), `src/lib/exam-boost.ts` (0–30), 
  `src/lib/exam-projection.ts` (minutes needed per milestone), new `src/lib/cram.ts`
- `src/app/progress.tsx` (THIS WEEK card), `src/app/(tabs)/index.tsx` (make-up card, cram chip),
  `src/app/exam-details.tsx` and `src/components/exam-chart.tsx` (slider, tags, flash, cram button),
  new `src/app/cram.tsx`, `src/app/settings.tsx`
- `scripts/sim/` (bot behavior and checks 10–13), CLAUDE.md, and the older plans this changes
  (`exam-boost.md`: steps now 0–30)


## Batch 6b (Dec 13, 2026): exam points instead of solid words

Gabe asked what moves the exam bar. The old "Expected now" bar assumed every scheduled review would be
done and answered Okay, so reviews, crams and extra minutes earned almost nothing (measured: 1 new word ≈ +0.96
words' worth, 1 review ≈ +0.007; a ~25 min cram +0.6 points while the bot's real score rose +15). Decided:
- **Earned so far** (`projection().earned`) = recall at exam time with no more reviews. Every answer raises
  it, skipped days let it slip; on exam day it equals the expected score. It drives the details page bar, the You
  line, gear/buds and the cram screen. The forecast (Home pill, status, boost offer) is unchanged.
- **THIS WEEK** = points of the nearest exam's Earned so far gained each day, learned (new words) + kept
  (reviews). The goal is in points a day: suggested = (90 − the day's starting value) ÷ study days left.
  The solid-word goal is gone (it was never committed).
- Watering can: it now fades whenever every wave is watered, even without a pour on that Home (homework
  still waiting, Home open since yesterday).

## Batch 6c (Dec 13, 2026): THIS WEEK by action

Gabe didn't like 6b's learned / kept columns ("kept" meant nothing, daily points looked too small, the bright
green drowned the rest). Decided and built: points of the next exam (switchable when several are coming),
each day split by action (Homework, Reviews, Cram, Extra) in muted colors, the day's goal = the average still
needed to reach 90% (it rises after a missed day), the goal chain from the final (or the course's last exam).
Every answer's points are recorded as it happens (scheduler.ts `onAnswer`), so the split is exact: in the run
below, the actions add up to the change in Earned so far on all 195 days that could be checked (check 13).
Average points a study day: homework 8–34, reviews 0.1–1.6, cram 3.9 (Marcus), extra 0–0.9.

Also in this round: the watering can (no can on a night with no waves; waves no longer refill during the
evening: a review due before 4 AM counts from the start of the evening, wave 3 judged by recall at 4 AM).

## Results (Dec 13, 2026)

Run `2026-12-13-seed1-12` (with 6b) vs `2026-12-13-seed1-11`: every check passes (6b and 11 are INFO). Key numbers:
6b exams more than 15 points off 62 → 58, average gap 36 → 32; Tom's backlog takes 3 → 5 days, Rosa's 4 → 6
(worse; possibly a held make-up keeping cards out of the waves, not looked into yet).

- **Check 11 is INFO**: nobody kept extra minutes on. When a bot turns the slider on, the boost switches
  itself off the same night because the forecast is back on track (the existing `offDay` rule). So the
  "words a night = minutes × 3" rule still hasn't been tested over several nights.
- **The cram's expected score barely moved** (e.g. 26% → 26%) because it counted every scheduled review as
  done. Fixed in 6b: crams now show on Earned so far (11 crams, average +12 points, every one up; the forecast
  still moves about +1).
- **Harness fix**: night-level habits (study tonight, minutes, homework, optional pills, card speed, cram
  length) now draw from a per-day, per-purpose random stream (`habit()` in bot.mjs). Before, a cram used
  random numbers from the one shared stream, which changed every later night's choices, so the with/without
  runs weren't the same Marcus (the first try showed +34 points, mostly from different habits).

Marcus with vs without cramming (`2026-12-13-seed1-marcus-no-cram`, paired: same 118 study/rest days, same
308 new words; cram nights ran 53 min longer in total because without the cram he reached Done sooner):
average bot score **75% with cramming, 60% without (+15 points)** over 11 exams; cramming won on 10 of 11
(the first quiz, before he'd studied much, was −4). Full table in `scripts/sim/runs/2026-12-13-seed1-12/compare.md`.

Points a day (6b run): 10–33 a study day (mostly learned: a new word on a 40-word quiz is worth ~2.4 points),
kept alone 0.9–4.1 on review-only nights. Points depend on the exam's size, so a typed goal (Danny's 1.5) means
different things for a quiz and a final; the suggestion follows the exam each day.
