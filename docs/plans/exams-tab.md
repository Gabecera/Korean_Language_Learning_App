# Plan: Exams tab (progress projections for every exam)

> **Changed Dec 13, 2026 (bot findings Batch 4, `docs/plans/bot-findings-fixes.md`):** the exam number is now the
> **expected score** (average predicted recall on exam day over the exam's Keep words, never studied = 0), goal 90%.
> Pill, card, details page and chart show it in percent; "120 of 150 words solid" is a detail line on the details page.

Gabe: "I also want a test tab. It should show the progress projections of each exam, as in the screenshots"
(`docs/design/25-exam-details-on-track-lowres.png`, `26-exam-details-short-lowres.png`, glass version
`docs/design/glass/YourExam.dc.html`). This is screen 25/26 (3c-2 in `simple-home-and-add.md`) turned into a tab
with one card per exam, plus the details page.

## Tab bar
- Five tabs: Home · Review · Homework · **Exams** · Groups (+ stays separate). SF Symbol `graduationcap` /
  `graduationcap.fill`. Each tab gets about 54pt; "Homework" at 11pt still fits on one line (checked on the phone).
- File `src/app/(tabs)/exams.tsx`.

## The tab (list)
- Title "Exams", then one glass card per **upcoming dated exam** (midterm, final, custom and quizzes), nearest
  first, across all courses. Each card:
  - name + kind ("중간고사 · Midterm" style for midterm/final), date · days left · course · units
  - status line: green "On track for 95%" or amber "A little short: about 680 of 713" (never red, never "behind")
  - a small goal-vs-you chart (same as the details page, 90pt tall, no legend)
  - tap → details page
- Exams with no studied words yet: no chart, "Starts when you study its words" + the homework link.
- Undated exams: one line each at the bottom ("No date yet", tap → edit exam).
- Past exams: folded "Past exams (n)" row (tap → details, frozen at exam day).
- Empty state: "No exams yet" + "Add an exam" (opens the + menu's Quiz sheet / a course).

## Details page `src/app/exam-details.tsx` (`/exam-details?id=`)
Pushed from a card and from Home's exam pill (replaces the alert). Matches `YourExam.dc.html`:
- back circle; title; "Wed, Dec 30 · 18 days · Sogang 4A · 1과–5과"
- status card (green glow / amber)
- chart card: "Exam words ready · Goal 713", legend (You 600 · Forecast 735 · Goal path), the chart, x labels
  (start date · Today · Exam · date)
- "Ready now 82%" line (no gear icons yet: the shield/helmet/sword art is 3c-4)
- "Still shaky · 12 words · in tonight's Keep fresh" list (the pool's shakiest first, 5 shown, "Show all")
- "Edit exam" and "Review now" (exam review) as small glass pills. "Add 5 min tonight" is 3c-3, not here.

## The numbers (no new rules: same as the exam pill)
- Y axis = **count** of exam words ready (studied Keep words predicted ≥ the course's prep target on exam day).
- **You** (solid green + soft fill, dot on today): one point per day. Saved each day the count is worked out
  in a new SQLite table `exam_progress (exam_id, day, ready, total)` (phone only, like `exam_readiness`).
  First time: backfilled from `exam_readiness` (ready ≈ studied − at_risk); before any history the line starts today.
- **Forecast** (dotted): today → exam day. Ends at the pill's forecast (ready + pool words with prep reviews still
  planned). In between, it rises as the planned prep reviews happen (they're spread evenly over the days left in
  the prep window, so before the window starts the line stays flat, then climbs).
- **Goal path** (gray dashed): from the first recorded count (or today's) to 95% of studied words on exam day.
- Short = forecast under goal: forecast line and status turn amber.
- Chart start = the prep window's first day (`prepDays` before), or the first recorded day if earlier, or today.

## Forecast correction from real results (Dec 13, 2026)
FSRS's recall is an average over many learners, and in the simulator the expected score was ~19 points too
high on average, steadily per student (Danny 0, Tom +36). So the numbers of an upcoming exam are shifted by
`scoreBias(examDay)` in exam-projection.ts, learned from exams that are over before that day:
- midterm / final / other with a typed score: score vs `score_expected` (raw exam-day expected score)
- quiz with missed words marked (or "I didn't miss any"): 1 − missed ÷ its words vs its raw exam-day projection
- bias = Σ k·gap ÷ (Σ k + 0.5), k = 0.8 per newer result; capped at ±0.35; one correction across courses.
Applies to scoreNow, earned, score, the You line and the forecast line (so everything downstream agrees).
Saved numbers and past exams stay raw. Exam details: "Adjusted −12 points from your last 3 results".
Offline test on run 22: average miss 20.4 → 10.4 points (plain average 10.4, log-odds 13.3). Simulator check 16
(run 24: 20 → 11 on 68 exams; Ava's midterm 71% → 83% because the honest number got her extra minutes).

## Look
Built with the Part 1 glass pieces (`AuroraBackground`, `Glass`) so it already matches the redesign; the other tabs
move to glass in Part 2–4. Chart drawn with `react-native-svg` (`npx expo install react-native-svg`, in Expo Go).
Light + dark, Reduce Transparency = solid cards. Chart has an accessibility label ("600 words ready today, forecast
735 by exam day, goal 713").

## Speed
`examPrep` predicts every exam word, so the list draws its cards first and fills the charts right after
(one exam at a time, in an effect), cached for a few seconds like `examStatus`.

## Files
- new: `src/app/(tabs)/exams.tsx`, `src/app/exam-details.tsx`, `src/components/exam-chart.tsx`,
  `src/lib/exam-projection.ts` (per-exam status for any exam, history table, forecast curve)
- edit: `components/tab-bar.tsx` (5th tab), `(tabs)/_layout.tsx`, `_layout.tsx` (route),
  `components/home/header-pills.tsx` (pill → details), `lib/exam-status.ts` (share `statusOf`), CLAUDE.md
