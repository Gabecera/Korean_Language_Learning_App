# Free play

Studying in your free time with one tap and no choices. Tonight's plan stays the plan: free play never adds a card
to tonight's blocks, never counts against the daily limits, and never stands in front of tonight's work on Home.

Status: **Parts 1, 2 and 3 built (Dec 21)**. Parts 4–8 are proposals, a draft to confirm or replace.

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

## Part 2: the finish moment, card types, staying around 80–85% right (built, Dec 21)

### The finish moment (`components/free-play/round-done.tsx`)
- After 10 cards: "Round 3 done · 10 words · 3 min" (`finishRound()` in free-play.ts: the round number of the study
  day, distinct words, minutes = gaps between cards, max 2 min each) and **one payoff line**, the first that fits:
  a set finished in this round ("Unit 3 · Set 2 done early ✓", green) → a set's pile went down ("Tomorrow's
  homework: 30 → 18 words", or the weekday: "Tuesday's homework") → "7 words made stronger" (stability up, as
  tonight-summary.ts counts it) → "10 words practised".
- The companion gets the round: plant = `PlantWatering` with one soil band per round today (last 8; localStorage
  `freePlay.rounds`), the can pours this round's drop and its band turns wet (close-up splash); warrior =
  `Training`, one hit. Both with `test`, so Home's pours and hits aren't marked. No growth moment here (that stays
  on Home and the night's last screen).
- **Another round sits where the last answer was tapped** (the screen notes the last touch's `pageY`; the button is
  centered on it, kept on screen), so you can keep tapping. **Done** is a small text button under it. The scene
  shrinks to fit the room above.

### Card types turn every 3–4 cards
- Blocks of 3 or 4: **listen** (Study ahead, else Real speech, else Easy wins) → **type** (hear a word, write it:
  `TypeCard`, `typedRight` = the word or its 해요체, spaces and punctuation aside; right = Okay, wrong = Repeat) →
  **pair** (Mixed-up pairs) → listen … A type with nothing to serve is skipped. The block is saved in the round, and
  goes on into the next round.

### About 80–85% right
- After the 2nd miss in the last 5 cards (the newest card a miss), the next card is an **easy win** (recall ≥ 90%,
  else the surest word there is). It doesn't use up the block's cards. A Hard or Repeat on Study ahead is a miss.

### Nothing that pushes
- No streak, no notification, no "N left" anywhere in Free play (the header says "4 of 10"; the payoff line's
  "30 → 18 words" is the set's own homework).

### Simulator
- `--free-play [bots]` (default ava,tom): 20 min of Free play on Saturday and Sunday afternoons (15:00), and the next
  classes' lists early (up to 3 sets for later days, each dated on its own class day, as the app does for a textbook
  course; their words are met first in Free play, and the class still introduces any word not met yet).
  `screens.mjs freePlay()` answers from the bot's memory; Type cards use Danny's spelling. days.csv's nights don't
  include Free play; reports carry `freePlay` and each night's `hwMin`.
- `node scripts/sim/harness/free-play-table.mjs <run> <same seed without>`: longest night, nights over 45 min, and
  minutes per homework night, from the first Free play day on.

## Part 3: Listen (built, Dec 21)

A podcast of your words: `/listen` (`src/app/listen.tsx`, fullScreenModal). Nothing is tested.

### What plays (`listenWords()` in `src/lib/listen.ts`, the only place it's decided)
1. **This week's homework words**: words in homework sets dated Monday through today (newest set first; a set for
   a later day isn't homework yet, so it waits), then words that finished homework this week from older sets
   (catch-up).
2. **Tricky words**: status tricky before improving, most misses first.
- Through `tonightWords` (no stopped or paused course, nothing from lists waiting for a textbook course; the pause
  test's `asked()` checks it). "I know it" words are left out.

### Each word (`components/listen/use-listen-player.ts`)
Korean word in a recorded voice (`pickVariant`: not one of the word's last 2, gender switches; `recordHeard`) →
2 s pause → English meaning (iPhone voice, `en-US`) → the 해요체 sentence in the same voice → a short gap → next.
No recording on the phone (or not loaded in 2.5 s) = the iPhone's Korean voice, so it never goes silent or stuck.
Listening first: the word is written only after it's been heard, the meaning as it's said, the sentence as it's
played.

### Controls
- Big play / pause (pause stops at once; play starts the current word again from its top), skip (next word,
  plays at once if it was playing), **Slower** (Korean 0.75×, slower English, 3 s pause instead of 2).
- It starts by itself once the list is ready. The app going to the background pauses it.
- The screen stays awake while it plays (`expo-keep-awake`, tag `listen`).
- End: "That's all 24 words ✓ · 9 min of listening" + Play again / Done.

### What it saves
- **Never an answer**: no review_log row, FSRS untouched, no tricky history, no streak.
- `recordHeard` only (so review's voice rotation counts what you heard).
- Minutes in SQLite `listen_log` (id, study day, started_at, seconds really playing, words heard to the end;
  phone only, not backed up or restored). Progress's LAST 14 DAYS card: "Listening: 12 min" (`listeningMinutes`).

### Where it starts
- Home: a **Listen** chip next to the Free play chip on the Next card, and under the Free play button on the Done
  card.
- Free play's finish moment: **Listen** next to Done, under Another round (replaces Free play with Listen).

## Part 4 (proposal): more real speech
- Beyond the card's own sentence: the krdict dialogues the mastery test already finds (`findClipText`), using
  clips that are ready (`masteryOffer`), without using up a mastery check.
- The dictionary voice for the word, every so often, as in review.
- A slower replay (0.75×) after a wrong pick.

## Part 5 (proposal): find mix-ups from free play
- A wrong pick that is the meaning of one of your own words (as `otherWordFor` in mock-test.ts) suggests the pair:
  "Do you mix up 가리키다 and 가르치다?" Yes saves `confused_with`, and the pair comes up in free play.

## Part 6 (proposal): what free play did
- Round end: "6 words made stronger" (from the stability change, as `TonightSummary` does), the biggest jump, and
  "Set 13 is done for Tuesday".
- Progress: free-play minutes and rounds a week. Decide whether a round counts for the streak (now: no).

## Part 7 (proposal): simulator
- Bots with spare time play 1–2 rounds after their night (`--free-play`), paired runs with and without.
- Checks: tonight's plan never grows because of free play; a set studied ahead is done on its night and its exams
  don't move; exam grades with vs without.

## Part 8 (proposal): study ahead everywhere
- Folders without a textbook plan: once tonight is done, also the "Coming up" sets of other courses
  (`upcomingHomework()`), and sets you made for later days.
- Course page: an ahead set's card says "Studied ahead ✓ · Tue". Its night on Home: "Set 13 already done ✓".
- Settings → STUDYING: how many sets ahead (0–3; 0 = off).
