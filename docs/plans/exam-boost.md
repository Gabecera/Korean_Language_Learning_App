# Plan: "Add 5 min tonight" (Part 3c-3)

> **Replaced Dec 18, 2026:** "Plan extra study" (`src/lib/extra-plan.ts`, `src/app/exam-plan.tsx`; see CLAUDE.md).

> **Changed Dec 13, 2026 (bot findings Batch 4, `docs/plans/bot-findings-fixes.md`):** the exam number is now the
> **expected score** (average predicted recall on exam day over the exam's Keep words, never studied = 0), goal 90%.
> The +5 / +10 offer is worked out in expected-score points (two more reviews for each stuck word, shakiest first).

From `simple-home-and-add.md` (screens 26, 27): when an exam's forecast is a little short, one button adds a
short round of the shakiest exam words to tonight's Keep fresh wave. It stays on each night and switches itself
off once the forecast is back on track. Amber, never red; lead with the fix.

## When it's offered
- Only for exams with prep (the same exams as the Home pill: course prep on, inside the prep window, 1+ days left).
- Only when short (`forecast < goal`, the same numbers as the pill and the Exams tab).
- Before the prep window starts: no button; the card says when prep starts.

> Batch 6 (Dec 2026): the 5 / 10 steps became a 0–30 min slider on the exam details page (`MAX_BOOST_MIN`);
> the offer = the fewest minutes that reach the goal (`minutesNeeded`), else 30. See `progress-minutes-cram.md` §3.

## How much: 5 or 10 minutes (never more)
- Words per night = minutes × 60 ÷ 20 s (`PREP.secondsPerWord`): 5 min = 15 words, 10 min = 30.
- What it can fix: the shaky words that already had their 2 prep reviews and still aren't ready (the forecast
  doesn't count them). Like prep, each needs 2 more reviews on different days, so
  `withBoost(m) = forecast + min(stuck words, words per night × nights left ÷ 2)`.
- Offer +5 if that reaches the goal, else +10. If even +10 doesn't, the card says so honestly:
  "Even 10 extra minutes won't quite reach 95% by Dec 30. They'll go to your shakiest words: about 690 ready."
  The button is still "Add 10 min tonight".

## What the button does
- Saves `examBoost.<examId>` (phone only, localStorage) = { minutes, since }.
- Each day (first time Wave 3 is built that day), picks that night's words, fixed for the day:
  shakiest stuck words first (tricky now, then lowest exam-day recall), then other pool words; never words
  already in tonight's waves or today's prep set.
- They join Wave 3 in `todaysWaves` exactly like prep words (same place, same logging, so they count as prep
  reviews). The Next card's "· 12 are midterm words" and the watering can's minutes grow with them on their own.
- Switches off by itself: when a new day's projection isn't short any more, on exam day, or when the exam is
  deleted/moved out of the window. That day the card says "Back on track, so the extra minutes are off ✓".
- "Turn off" pill on the details page; also Undo (8 s) right after tapping the button.

## What changes on screen
- **Exam details page** (short): amber card "A little short: about 680 of 713 words" + "5 extra minutes a night on
  your shakiest midterm words gets you there." + GlowButton **"Add 5 min tonight"** (screen 26).
  Chart: forecast becomes amber dotted "Current pace 680", plus a green long-dash line **"With +5 min 720"**.
- **Boost on**: card turns green "On track with +5 min a night" + "Tonight: 15 shaky midterm words in Keep fresh."
  + small "Turn off" pill; chart keeps both lines.
- **Home pill**: short and off → "Midterm in 9 days · +5 min tonight" (amber, as now; "+10" when that's the offer).
  On → "Midterm in 9 days · +5 min a night ✓" (gray).
- **Exams tab card**: same status line wording.

## Files
- new: `src/lib/exam-boost.ts` (offer, on/off, today's words, auto-off)
- edit: `exam-projection.ts` (`withBoost`, boost state in `Projection`, status text), `budget.ts` (add the
  night's boost words to Wave 3), `exam-status.ts` (pill text), `exam-chart.tsx` (second forecast line, legend),
  `exam-details.tsx` (button, Turn off, Undo), CLAUDE.md
