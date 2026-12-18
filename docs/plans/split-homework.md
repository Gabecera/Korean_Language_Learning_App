# Spread homework when the pile is big

Status: **tested, not building** (Dec 18, 2026). The only app change is the Settings line at the end.

**The problem:** "New words a day" doesn't limit homework, so a student who falls behind (bot Tom, back after 3 weeks
away) keeps getting whole new sets on top of a big pile of reviews.

**The idea:** on those nights the app offers part of the set ("Do 4 of 7 words tonight"). The student can still choose
the whole set. The rest comes back over the next nights.

## The rule tested

- **Big pile** = the reviews waiting now take longer than a usual night (the middle one of the last 14 nights studied).
- **Part** = half of the set, at least 4 words. A set that's smaller than that is done whole.
- **Never with a test in the next 2 days** that covers the set.
- After the part, homework is over for that night and only reviews are left.
- The rest stays in the saved homework, so the next night picks it up. Once a newer set arrives, the leftover words come
  back as Catch-up, as late homework already does.

## How it was tested

`node scripts/sim/sim.mjs --all --until-final --split-homework` (simulator only: the bots always take the part).
`--split-homework always` splits every set, whatever the pile: the most this idea could ever do.
With and without, same seeds: Tom and Marcus 10 seeds, the other bots 5.

## Results

Average scores, without → planned rule → always split (10 seeds):

| | Without | Planned rule | Always split |
|---|---|---|---|
| Tom, midterm and final | 45% | 45% | 45% |
| Tom, quizzes | 65% | 62% | 57% |
| Marcus, midterm and final | 83% | 82% | 71% |
| Marcus, quizzes | 71% | 63% | 55% |

- Marcus's quizzes got worse in all 10 seeds: he skips so many days that the half he leaves often isn't done in time.
- Tom gained nothing on big exams. His sets are 7 words, about 2 minutes, so splitting them frees almost no time.
- Ava, Priya, Rosa (5 seeds): the rule rarely fired and exam scores barely moved.
- Danny (5 seeds) remembered fewer words, but that's partly the test: after the half set the bot ended his night without
  the new words from his imported list.

**Why not:** homework is the small part of the night; reviews are the big one. Leaving class words for later costs quiz
points and doesn't shrink the pile much.

## Settings text (separate, small)

Added Dec 18. Settings → Daily limits → the note under New words a day now ends with:
"Homework words aren't included." / "숙제 단어는 포함되지 않아요."
