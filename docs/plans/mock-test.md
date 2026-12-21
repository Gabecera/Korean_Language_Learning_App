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

## Part 2: why you missed it, one fix each (rebuilt Dec 21)

Replaces the first Part 2 (the third-miss question for each word). The app sorts each missed word under one
reason and gives it one fix; you can tap a word to change the reason (you're in control, no tricks). Every fix
goes into review blocks inside the night's limits (night.ts), never into homework.

| Reason | The app's guess (`guessReason`, in this order) | Fix |
|---|---|---|
| Ran out of time or misread | the test clock ran out while it was on screen, or a wrong answer in under 2 s (`MISREAD_MS`; "I don't know" never counts) | a timed round in the retest (Part 3); nothing added before then |
| Mixed up | the meaning you picked belongs to another of your words, or you typed another of your words / its 해요체 (`otherWordFor`) | `tricky_words.confused_with` + a side-by-side activity (mixup-rounds.ts) in the Tricky block; a word not in the tricky history yet gets a row (source `prep`) |
| Forgot | 2+ good answers (Okay / Easy, not `quiz`) before the test, and its homework wasn't skipped | 2 extra reviews on different days before the exam: prep.ts `examPrep` puts it in the pool (`PrepWord.mock`, first in line), counting only reviews on days after the test |
| Never learned | everything else: 0–1 good answers, or its set's homework was due before the test and the word never went through it | a learn-again card: on its planned night it joins wave 1 (Tricky) also when not due, a normal rated card, the review line says "learn again (missed in the mock test)" (`learnAgainTonight`, waves.ts `learnAgain`); done once answered from that night on |

- Planning (`saveFixes` in mock-test.ts): mix-ups from tonight, learn-again cards from tomorrow, over the nights
  before the exam (at most 7), each night using at most half of the Tricky block's usual minutes
  (`trickyLimitSec`), tonight only what the block still has after the activities already planned; a full night
  passes them on. A card that still doesn't fit is leftover and comes the next night. Forgot words are spaced by
  prep itself (Exam words block, its own limit).
- Results screen: sections per reason (name, count, the fix in one line), rows "Learn again · Wed", "With 반찬 ·
  Tonight", "Answered in 1.2 s", "· your choice" when you changed it; tap = action sheet with the 4 reasons (the
  app's guess marked). "WHAT THE FIXES ADD": "At most 3 min a night" + a chip per night ("Tonight +1 min",
  "Wed +2 min"; forgot reviews are an estimate of prep's nights) + "Inside your 45-minute night".
- Changing a reason saves every fix of the test again from the tricky rows as they were right after the test.
- SQLite `mock_fixes` (phone only, `src/lib/mock-fixes.ts`, imports only the database so waves.ts and prep.ts
  can read it): test, word, exam, reason, guess, other word, planned day, saved at. Learn-again cards stop once
  the exam is over.

## Part 3: when it comes + the retest (built Dec 21)

Gabe's choices (they replace the first draft, which kept it out of tonight's plan): it's one of tonight's blocks.

- **When** (`src/lib/mock-plan.ts`, `mockTonight()`; one test a night, nearest exam first, paused courses none):
  - Mock test: from 7 nights before a dated midterm or final (4 before a unit quiz, when that's on) with 5+ studied
    words. That night it **replaces the Exam words block** (budget.ts passes prep no words; prep spreads them over
    the nights left). Its minutes = the course's length (5 / 10 / 15).
  - Retest: 2 nights before; 3 when the night 2 before already holds a night's worth of homework (a textbook
    course's planned set, or a set made for that day: `homeworkMinOn`). About 5 minutes, after Exam words. Never
    the same night as the mock test.
  - Normal nights only (busy, comeback and rest nights have no mock block).
- **Tonight's plan** (night.ts kind `mock`, wave null): fixed minutes, not scaled by Vocab time, never given up to
  homework (the other blocks give up theirs first). `today().finished` waits for it (the streak doesn't). Done
  tonight = a ✓ row with the minutes it took (`takenTest`).
- **Home / Tonight**: rows "Mock test · 10 min" / "Retest · 5 min", Next step kind `mock` ("Midterm mock test ·
  About 30 questions · 10 min"), Continue → `/mock-test?exam=&kind=first|retest&min=`. "Not tonight" (`skipMock`,
  localStorage `mock.<exam>`) = the next night; the mock test never later than 3 nights before, the retest never
  later than the night before; past that it's skipped. No "Only 5 minutes" on it.
- **Skipping** never marks anything: no red, no missed line. The retest then asks your weakest words.
- **The retest** (`retestPlan` / `buildRetest` in mock-test.ts), up to 15 questions: the mock test's "ran out of
  time or misread" misses as a **timed round** first (a real 20 s limit, time up = a miss with reason `time`), then
  its other misses, then late words (studied for the first time after the mock test), then weakest words. Start
  screen "WHAT'S IN IT" lists the parts; results show "Mock test: 18 of 30 right" under the score.
- **Course settings → MOCK TESTS FOR**: Midterm & final (on), Unit quizzes (off), Length 5 / 10 / 15 (10)
  (`mockBig`, `mockQuizzes`, `mockMinutes`; per course, backed up with the other course settings).
- **Simulator**: bots take tonight's mock block as often as an exam-day warm-up (`persona.optional.warmup`), else
  Not tonight (`screen.mockTest`, `batch6.mocks` in the run's JSON, diary kind `mock`). Not done yet: a check that
  the expected grade moves no more than normal prep would.
- Not built: Redo in a ••• menu, a row on the exam page.
