# Plan: better fixes for tricky words

Status: **All 3 parts built Dec 18.** Planned with Gabe, Dec 18, 2026. Build **one part at a time**: show a short plan, wait for
Gabe's OK, build it, tell him what to tap on his iPhone, commit only after he says it works.

## The goal
When Gabe taps a reason in "What's going on with this word?", the activity should give him the right kind of help
for that word. The app does the choosing. He never picks from a menu of tricks.

## Already built: don't build it again
- The question after the third miss, one a night, and the five reasons (`src/lib/third-miss.ts`, `question.tsx`)
- Hear it, Make it stick, Side by side, Quick rounds (`src/components/third-miss/`)
- Hanja hints that work offline (`src/lib/hanja.ts`)
- Use your tricky words: the copy button for 5 words on the Tonight screen (`src/lib/use-tricky.ts`)

This plan only improves three of the activities.

## Rules for every part
- **Time is a pillar.** Meaning stays about 2 min, mix-up and hear about 1 min (`ACTIVITY_SEC`). Don't raise them.
  If a part makes an activity longer, cut something inside it.
- Show the time in the activity header: "Make it stick · 1 of 2 · about 2 min".
- Everything works offline. Nothing found = the activity looks exactly as it does today.
- An activity never rates a card and never changes the FSRS schedule.
- The question stays one a night. No new reasons, no new settings.
- Korean in 해요체, no romanization. Every label in English and Korean with `t()`. Light and dark mode.
- No paid calls in the simulator.
- Time in a browser counts for at most 60 s: move the activity's `startedAt` forward by anything over that, so a
  forgotten browser tab can't close the Tricky block.

---

## Part 1: "The meaning won't stick" picks the right hint

**What you'll see:** one hint that fits the word, then write one sentence as now.

The app checks in this order. The first yes wins:

| The app checks | Example | Hint shown |
|---|---|---|
| 1. Is it a feeling? | 쑥스럽다 | A short everyday scene to imagine |
| 2. Can a photo show it? | 무궁화 | One line on what to picture + a "See photos" button |
| 3. Does it share a hanja with another word of yours? | 협력 and 능력 (力) | The word parts, as today |
| All no, or not known | | Today's screen, unchanged |

```
Read docs/plans/tricky-word-hooks.md (the rules and Part 1), then
src/components/third-miss/meaning-step.tsx, src/lib/hanja.ts,
src/lib/explain-word.ts and supabase/functions/explain-word/index.ts.
Show me a short plan first and wait for my OK.

1. New Edge Function word-hook, made like explain-word (same model, sign-in
   check and limits, logged in user_word_lookups, so no new SQL).
   In: word, meaning, example sentence.
   Out: kind (feeling / thing / idea), picture (one short English line: an
   everyday scene for a feeling, what to look for in a photo for a thing),
   sure (true / false).
   The prompt must say: never explain the word's origin or hanja.
   sure = false counts as "idea".
2. New src/lib/word-hook.ts:
   - SQLite table word_hooks (phone only): word_id, word, kind, picture,
     made_at. Each word is asked once. An edited word is asked again.
   - prepareHook(word): call it when the third-miss QUESTION appears, so the
     answer is usually ready. Never call it from third-miss.ts, because the
     simulator uses that file.
   - pickHook(word): the order in the table above. Hanja comes only from
     hanja.ts, never from the AI.
3. meaning-step.tsx shows the one picked hint. If the answer isn't ready,
   wait 3 seconds at most, then show today's screen. Never change the hint
   while I'm reading it.
4. "See photos" opens a Naver image search for the word with
   expo-web-browser. No pictures are saved. Offline: hide the button.
5. A quiet "Another hint" link shows the next hint that fits. Hide it when
   there's only one.
6. Save the hint used in the activity's result ({ hook: 'photo', ... }). If
   the same word gets this activity again, start with a different hint.
7. Hanja meanings are long ("power, capability, influence; Kangxi radical
   19"). In this activity show only the first one or two meanings and leave
   out the radical notes.
8. Developer tools → Third miss: try the activities: let me type which of my
   words to test. Nothing is saved there, except the hint for the word.

Then run npx tsc --noEmit, npx expo lint and the simulator's third-miss check
(check 22). Update CLAUDE.md. Tell me the exact command to deploy the
function.
```

**Check on the phone:** add 쑥스럽다, 무궁화, 협력 and 능력 to a test folder. In Developer tools → Third miss: try the
activities, test the first three. Expect a scene, a photo line, and word parts. Turn on airplane mode and test a new
word: it should look like today.

---

## Part 2: "I mix it up with another word" also tests the meaning

**Why:** today all 4 rounds are by ear. 가르치다 and 가리키다 can be told apart by ear and still be mixed up when
writing. The example sentences are already on the phone, so this needs no AI and no internet.

**What you'll see:** both words with an example sentence each, then 2 rounds by ear and 3 by meaning.

```
Read docs/plans/tricky-word-hooks.md (the rules and Part 2), then
src/components/third-miss/mixup-step.tsx and src/lib/korean-match.ts.
Show me a short plan first and wait for my OK.

1. Side by side screen: under each meaning, show that word's example sentence
   with the word highlighted.
2. Replace the 4 rounds by ear with 5 short rounds: 2 by ear, then 3 by
   meaning, in random order. Each word is the answer at least twice.
3. A meaning round is the word's own example sentence with the word blanked
   out ("손가락으로 문을 ____."). I tap one of the two words.
   - Blank out the whole spaced word, ending included, so the ending doesn't
     give it away. Use the verb forms in korean-match.ts to find it (가리키다
     → 가리켜요).
   - No sentence, the word can't be found in it, or that sentence was already
     used: show the English meaning instead and ask which word it is.
4. A wrong tap shows the right word and its meaning in one line.
5. If I already told the app which word I mix it up with, go straight to side
   by side, with a small "Different word" link.
6. Keep it about 1 minute.

Then run npx tsc --noEmit, npx expo lint and check 22. Update CLAUDE.md.
```

**Check on the phone:** put 가르치다 and 가리키다 in your words, test one of them in Developer tools, and time it.

---

## Part 3: "I can't catch it when I hear it" shows the real sound

**What you'll see:** how the word is really said, then an optional button to hear real people say it.

```
Read docs/plans/tricky-word-hooks.md (the rules and Part 3), then
src/components/third-miss/hear-rounds.tsx, src/lib/hanja.ts (lookUp),
src/lib/krdict.ts (Sense.pron) and the YouGlish rules in
docs/plans/mastery-test.md. Show me a short plan first and wait for my OK.

1. Save the dictionary's pronunciation with the word when it's looked up, so
   it works offline. Words looked up before this get it the next time they're
   needed. Use only the dictionary's answer. Never work it out by rules or AI.
2. After round 1, if the pronunciation is different from the spelling, show
   "Sounds like [혐녁]" under 협력. Same as the spelling, or not known: show
   nothing.
3. After round 3, one optional button: "Hear real people say it". It opens
   https://youglish.com/pronounce/WORD/korean in expo-web-browser, with the
   word encoded. Offline: hide it.
4. Don't embed YouGlish here, and don't save its clips. An in-app player is
   Part 2 of mastery-test.md, which is still on hold.
5. The 3 rounds still finish the activity without the button.

Then run npx tsc --noEmit, npx expo lint and check 22. Update CLAUDE.md.
```

**Check on the phone:** test 협력 in Developer tools. Then test it in airplane mode: the 3 rounds should still work.

---

## Not now
- An emotional voice for feeling words (Gemini-TTS). Try it by hand first.
- Your own photos on a card. (A Pixabay photo in "Make it stick" was added after Part 3, Dec 18.)
- YouGlish inside the app (needs YouGlish's permission before sharing the app).
- Comparing which kind of hint works best. The hint used is saved in Part 1, so this can come later.
