# Exam milestones: unit quizzes on the midterm / final chart

Status: built (chart ticks + diamonds, goal path through the milestones, MILESTONES card).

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
- Goal at a milestone = 95% (the exam's goal share) of the exam's words in all units covered by
  milestones up to and including that one.
  Example: midterm 200 words, goal 190. Quiz 1 (Unit 1, 40 words) → 38; Quiz 2 (+ Unit 2, 50) → 86;
  Quiz 3 (+ Unit 3, 60) → 143; exam day → 190.
- Words count where the exam counts them (studied Keep words in scope), the same as `projection()`.
- The **goal path** becomes a staircase-like line through the milestone goals: start → Quiz 1 goal →
  Quiz 2 goal → … → exam goal (straight segments). Today it's one straight line.

## On the chart (`components/exam-chart.tsx`)
- At each milestone date: a thin vertical tick from the bottom, a small diamond on the goal path at the
  milestone goal, and a tiny label under the axis ("Q1", "Q2"; the exam's own name if it isn't a quiz).
- The diamond is green when the line reaches it (past: You line on that day ≥ goal; future: forecast
  ≥ goal), amber when short. Never red.
- Compact chart (Exams tab card): ticks and diamonds, no labels.

## On the details page (`app/exam-details.tsx`)
A MILESTONES card under the chart, one row per milestone, nearest first:
- "Quiz 3 · Fri 12/18 · Units 1–3": "Goal 143 words · forecast 150 ✓" (green) or
  "Goal 143 · forecast 128 · 15 short" (amber, with the same "+5 min tonight" offer as the exam).
- Past milestones: "Quiz 1 · Goal 38 · you had 41 ✓" or "had 30" (amber, no "missed" wording).
- Tap a row → that quiz's own exam details.

## Data (`lib/exam-projection.ts`)
- `milestones(e)`: the smaller exams (rules above), sorted by date, each with `day`, `units`, `goal`
  (cumulative words × goal share), `value` (history for past days, forecast line for later days,
  interpolated), `ok`.
- `Projection.milestones` filled by `projection()`; `goalLine` becomes `Point[]` through them.
- `examStatus()` / Home's pill stay as they are (exam day only) for now.

## Not in this step
- Home pill wording per milestone ("Quiz 3 Fri · on track for the midterm").
- Milestones for exams in other courses.
