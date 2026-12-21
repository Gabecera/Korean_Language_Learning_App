# Mock test (Dec 21)

A short practice test about a week before a midterm or final, then a short retest 2–3 days before it.
It's real practice, not a separate score: every answer updates FSRS like a review (logged `prep` + the
exam id, like "Fix your weak words"), so the expected grade moves with it.

## Part 1: taking the test (built Dec 21)

`/mock-test?exam=<id>` (`src/app/mock-test.tsx`, full screen). One choice per screen.

1. **Start screen**: exam name, its units (`examUnits`), and a length: 5, 10 or 15 minutes (default 10),
   each with "about N questions" (minutes × 60 ÷ 20 s = 15 / 30 / 45). The button shows the time
   ("Start · 10 min"). Fewer words than questions = the test is shorter, and the screen says so.
2. **Words** (`mockWords` in `src/lib/mock-test.ts`): studied Keep words in the exam's scope
   (`examWords` + `isKept`, has a saved card), weakest first (`weakestFirst`). Never-studied words, Quiz-only
   words and "I know it" words (track `known`, plus old `prep_known` rows) are left out. The first N are
   picked, then shuffled so the hardest words don't all come first.
3. **Questions** (`buildQuestions`): about 70% listening, 30% writing, spread evenly.
   - Listening: the word plays (a recorded voice picked by `pickVariant`, so it rotates like review; the
     iPhone voice when none is on the phone); pick its meaning from 4. Wrong choices are other meanings from
     your own words, preferring similar ones: same kind of word (…다 or not), shares a syllable, same course.
     Never a choice with the same meaning.
   - Writing: the English meaning; type the Korean. Right = the word itself (spaces and punctuation
     ignored), its 해요체 form, a short form that `usesWord` (korean-match.ts) accepts, or another of your
     words with exactly the same meaning. Phrases and grammar patterns (`-는 반면에`) are always listening.
   - A whole-test timer at the top (minutes left). Time up = the test ends after the question on screen.
   - A soft 20 s per question: a thin bar fills over 20 s, then turns slate; nothing is cut off.
   - Each answer's time is saved (ms from the question appearing to the answer).
4. **Rating** (each answer, right away): right in ≤ 20 s = Okay, right but slower = Hard, wrong or
   "I don't know" = Repeat. `applyRating(…, 'prep', examId)` + `noteAnswer(…, 'prep')` (a Repeat on a
   graduated word makes it tricky, as in prep).
5. **Results**: "24 of 30" (right of answered), "Time ran out · 5 not reached" when it did, the expected
   grade before → after (`projection(e, …, true).score`, "B · 82% → B · 84%"; hidden for an undated exam),
   and the missed words (word, meaning, what you answered, 🔊).
6. Leaving early (✕): asks first; answers so far stay saved, and the results show what was answered.
7. SQLite (phone only, made in mock-test.ts): `mock_tests` (id, exam_id, kind `first`/`retest`, minutes,
   started_at, finished_at, asked, right, before, after) and `mock_answers` (test_id, word_id, kind
   `listen`/`write`, right, ms, answer, at).
8. Dev: Developer tools → **Start mock test** (pick any exam).

## Part 2: why you missed it (built Dec 21)

- Results: each missed word that's in the tricky history (`canAskWhy`: a miss on a learned word puts it there;
  a word still in its first learning steps isn't asked) has a **Why?** button, and the one main button is
  "Why did you miss them? · N words", which walks through every unanswered one (one word a screen, Skip this
  word, ✕ = back to the results). Done becomes a quiet capsule while some are left.
- The question is the third-miss one (`ThirdMissQuestion`, with `heading` "Missed in the mock test"): hear /
  meaning / mixup / slow / unsure. `saveMockReason` saves it with `saveReason` (third-miss.ts), so the activity
  comes up in the Tricky block: tonight when the block still has room after the activities already planned
  tonight, else tomorrow. It doesn't use up tonight's one third-miss question in Today's review
  (`saveReason(…, markAsked = false)`).
- A likely mix-up (`otherWordFor`): on a listening miss, the meaning you picked belongs to another of your words
  (`Question.choiceIds`); on a writing miss, you typed another of your words (or its 해요체). Then "I mix it up
  with another word" is first, its line says "With 반창? Both side by side", and picking it saves the pair
  (`setConfusedWith`), so the activity starts side by side.
- The row then shows the answer: "Mixed up with 반창 · activity tonight", "Hard to hear · activity tomorrow",
  "Not sure · normal cards".
- `mock_answers.reason` / `other_id` (added with ALTER TABLE on phones that had Part 1).

## Part 3: when it's offered + the retest (not built)

- A midterm / final 6–8 days away with studied words: one optional row on the Tonight screen and the exam
  page ("Mock test · 10 min"); never in tonight's plan, never on Home's Next card.
- Retest 2–3 days before: the missed words of the first test + a fresh sample, same length choice; results
  compare with the first test ("18 of 30 → 25 of 30").
- `mock_tests.kind = 'retest'`; at most one of each per exam (Redo stays in the ••• menu).
- Simulator: bots take both; check that the expected grade moves no more than normal prep would.
