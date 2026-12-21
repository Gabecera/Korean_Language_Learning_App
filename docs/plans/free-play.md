# Free play

Studying in your free time with one tap and no choices. Tonight's plan stays the plan: free play never adds a card
to tonight's blocks, never counts against the daily limits, and never stands in front of tonight's work on Home.

Status: **Part 1 built (Dec 21)**. Parts 2–6 are proposals. Only Part 1 was written out in the request, so
Parts 2–6 below are a draft to confirm or replace.

---

## Part 1: one tap, rounds of 10 (built)

### Where it starts
- Home, tonight's plan done (`DoneCard`): the main button is **Free play** (`GlowButton`, under "Done for today ✓").
- Home, before that (`NextCard`): a small **Free play** chip at the bottom of the card, under everything else, so
  tonight's Continue stays the main button.
- Both open `/free-play` (`src/app/free-play.tsx`, fullScreenModal).

### What it serves (`src/lib/free-play.ts`, the only place it's decided)
Rounds of 10 (`ROUND`). Each turn serves the first of these that has something (`nextItem()`):

1. **Study ahead**: unstudied words of your next homework sets, through that set's own homework session
   (`openSession` / `startSession`, the same pile loop as homework: a miss comes back a few cards later, done after
   N right in a row). So the progress belongs to the set.
   - Only active courses: not stopped or paused by hand (`isActive`, `pausedByHand`), not waiting for a textbook
     course (`isPaused`). Built-in starter words have no sets, so they never come up here.
   - A textbook course's next set doesn't exist yet (it comes one class day at a time). `addSetAhead()` in
     textbook.ts adds it early, **dated on the class day it would come anyway** (the same date `layOut` gives), so
     the sets after it and the exams don't move. Only when every set so far is finished, only while the next day of
     the plan is homework (a review or exam day stops it), and at most 3 (`AHEAD_SETS`) wait.
   - A set for a later day isn't homework yet (`src/lib/ahead-sets.ts`): `candidates()` in homework.ts skips it (it
     isn't tonight's, and it doesn't make the set before it late); `homeworkDoneToday()` and `spentTodaySec()` leave
     its session out (finishing it doesn't finish tonight's homework or use tonight's minutes).
   - On its night: finished early = done (`setFinishedOn` = `later(onDate, …)` = its own date; no homework that
     night, no extra set); half done = that night's homework, resumed where you left it.
2. **Real speech**: a studied Keep word heard inside its own example sentence (`usesWord(sentenceKo, word)`), in a
   voice picked the way review does (`pickVariant`: not one of the word's last 2, gender switches; `recordHeard`).
   Pick the meaning from 4 (wrong choices = `wrongChoices` from mock-test.ts).
3. **Mixed-up pairs**: `tricky_words.confused_with`, side by side + 5 rounds (the third-miss `MixupStep`, with the
   other word known). Skipped when tonight's side-by-side activity has the word (`activity_day` ≤ today).
   "Different word" saves the new pair (`setConfusedWith`).
4. **Easy wins**: words with recall ≥ 90% now, listen and pick the meaning. Only when 1–3 have nothing.

Words for 2–4: Keep words you've studied and finished learning, through `tonightWords` (no stopped or resting
course), **not due before the study day ends** (those are tonight's), not answered yet today, not served today
(localStorage `freePlay.served`). The one heard longest ago comes first (localStorage `freePlay.heard`), then the
shakiest.

### Answers
- Logged mode `free` (LogMode in db.ts). Like Cram: FSRS is updated, but `countToday` counts `review` only, so
  never against the daily limits. Tricky history: `noteAnswer(…, 'free')` (a lapse is filed as source `review`,
  since Supabase's source check doesn't know `free`).
- Real speech / Easy wins: right = Okay, wrong = Repeat. Mixed-up pair: every round right = Okay for both words,
  else Hard (studied words only). Study ahead: like homework (learning words feed FSRS, graduated ones only log).
- **Never into tonight**: an answer whose next due falls before the study day ends (a Repeat, a learning step) is
  moved to the start of tomorrow (`keepOutOfTonight`). Learning words of a half-done set stay out of tonight's
  reviews anyway (`wordsInOpenHomework`).
- THIS WEEK files `free` answers under Extra (daily-goal.ts `actionOf`); the streak doesn't count them.

### Leaving
✕ any time. Every answer is saved at once, and the round's count after every turn (localStorage `freePlay.round`,
for the study day). Reopening the same night goes on at "4 of 10". After 10: "Round done ✓ · 8 of 10 right",
Another round / Done. Nothing to serve: "Nothing to play right now" + why.

### Test
`node scripts/test-textbook.mjs`: study ahead adds sets 2 and 3 on their own dates and stops at the review day,
exam dates stay, tonight's homework done = set 1 only, no card due tonight, 0 reviews counted, each set is done on
its night; a half-done set is that night's homework, resumed. The pause test asks Free play too (`asked()`).

---

## Part 2 (proposal): study ahead everywhere
- Folders without a textbook plan: once tonight is done, also the "Coming up" sets of other courses
  (`upcomingHomework()`), and sets you made for later days.
- Course page: an ahead set's card says "Studied ahead ✓ · Tue". Its night on Home: "Set 13 already done ✓".
- Settings → STUDYING: how many sets ahead (0–3; 0 = off).

## Part 3 (proposal): more real speech
- Beyond the card's own sentence: the krdict dialogues the mastery test already finds (`findClipText`), using
  clips that are ready (`masteryOffer`), without using up a mastery check.
- The dictionary voice for the word, every so often, as in review.
- A slower replay (0.75×) after a wrong pick.

## Part 4 (proposal): find mix-ups from free play
- A wrong pick that is the meaning of one of your own words (as `otherWordFor` in mock-test.ts) suggests the pair:
  "Do you mix up 가리키다 and 가르치다?" Yes saves `confused_with`, and the pair comes up in free play.

## Part 5 (proposal): what free play did
- Round end: "6 words made stronger" (from the stability change, as `TonightSummary` does), the biggest jump, and
  "Set 13 is done for Tuesday".
- Progress: free-play minutes and rounds a week. Decide whether a round counts for the streak (now: no).

## Part 6 (proposal): simulator
- Bots with spare time play 1–2 rounds after their night (`--free-play`), paired runs with and without.
- Checks: tonight's plan never grows because of free play; a set studied ahead is done on its night and its exams
  don't move; exam grades with vs without.
