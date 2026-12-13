# Exam milestones: unit quizzes on the midterm / final chart

Status: built (chart ticks + diamonds, goal path through the milestones, MILESTONES card). Changed to the
expected score in bot findings Batch 4 (Dec 13, 2026; `docs/plans/bot-findings-fixes.md`): see "The milestone goal".

## Idea
A midterm or final covers units that each get their own quiz first. Those quizzes are milestones
on the way: by Quiz 3, the words of units 1–3 should already be ready. The chart shows them as tick
marks with the goal for each one, so "on track" means something in the weeks before the exam, not only
on exam day.

## What counts as a milestone
- Any dated exam of the same course that is **before** this exam, whose units are all inside this
  exam's scope (in practice: the unit quizzes; also an "other" test on a few units).
- Only for midterms, finals and "other" exams that have such smaller exams. Quizzes themselves get no
  milestones.
- Inside the chart's range (the chart shows at most 30 days before the exam; earlier milestones are
  listed but not drawn).

## The milestone goal
- Since Batch 4 the measure is the **expected score**: the average predicted recall on the big exam's day
  over its Keep words (never studied = 0). A milestone's goal = **90% expected score over all units covered by
  milestones up to and including that one** (cumulative). Example: by Quiz 3, units 1–3 together should be
  on track for 90% on the midterm.
- Its value: past milestones = the expected score of those units saved that day (`exam_progress.units`, a
  JSON of recall sums per unit, one row a day); later ones = those units' score now → forecast, ramped over
  the prep days like the forecast line.
- Because every goal is 90%, the **goal path** rises from the first "You" point to 90% at the first milestone
  and stays flat (no staircase any more). Before Batch 4 it stepped up through word counts (95% of each
  milestone's words).

## On the chart (`components/exam-chart.tsx`)
- At each milestone date: a thin vertical tick from the bottom, a small diamond on the goal path at the
  milestone goal, and a tiny label under the axis ("Q1", "Q2"; the exam's own name if it isn't a quiz).
- The diamond is green when the line reaches it (past: You line on that day ≥ goal; future: forecast
  ≥ goal), amber when short. Never red.
- Compact chart (Exams tab card): ticks and diamonds, no labels.

## On the details page (`app/exam-details.tsx`)
A MILESTONES card under the chart, one row per milestone, nearest first:
- "Quiz 3 · Fri 12/18 · Units 1–3": "Goal 90% · forecast 93% ✓" (green) or
  "Goal 90% · forecast 84% · 6 points short" (amber, with the same "+5 min tonight" offer as the exam).
- Past milestones: "Quiz 1 · Goal 90% · you had 91% ✓" or "had 82%" (amber, no "missed" wording).
- Tap a row → that quiz's own exam details.

## Data (`lib/exam-projection.ts`)
- `milestonesFor(e, …)`: the smaller exams (rules above), sorted by date, each with `day`, `scope`, `goal`
  (0.9), `value` (0–1, see above), `ok`.
- `Projection.milestones` filled by `projection()`; `goalLine` = start → 90% at the first milestone → 90%.
- `examStatus()` / Home's pill stay as they are (exam day only) for now.

## Not in this step
- Home pill wording per milestone ("Quiz 3 Fri · on track for the midterm").
- Milestones for exams in other courses.

## Dec 13: goals in the big exam's terms
Gabe: each milestone should sit at the midterm/final average needed by that quiz's date, so the diamonds climb
steadily. Now goal = 90% × (the big exam's Keep words in the units covered so far ÷ all its Keep words), value =
the big exam's own line that day (saved history for past quizzes, the forecast for later ones), and the goal path
runs start → each diamond → 90% on exam day. Extra minutes add their gain over the whole exam (÷ all its words).
