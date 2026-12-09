# Plan: Writing practice

Status: **Parts 1–3 built** (Dec 2026, see the "as built" sections below). Part 4 (TOPIK 54) dropped by Gabe, Dec 2026. Build **one part at a time**. Show the plan (and any SQL) first, then wait for Gabe to test on his iPhone and commit before the next part.

## Why
The app trains listening. Writing is where the words have to come back out. Gabe's writing loop (from his study notes): **write → get graded → see how to improve → add the new words and grammar to his cards → reuse them in new writing.** His placement test also showed a specific weak spot: mixing styles (using -요 or the wrong endings in an essay). Writing practice should catch that every time, offline, and give deeper feedback when online.

## What it is
An optional mode where the learner writes with a list of target words shown as **word chips**, in a chosen **style** (해요체 or 한다체), and gets feedback.

### Defaults (all are course settings)
| Setting | Default | Options |
|---|---|---|
| Words to use | Tonight's homework set (else the current unit) | This set / whole unit / tricky words / pick words |
| Number of chips | 6 | 3–12 |
| Style | 해요체 | 해요체 / 한다체 (essays, TOPIK 53–54, Sogang writing tests) |
| Format | Short paragraph (3–5 sentences) | One sentence per word / short paragraph / TOPIK 54 essay (Part 4) |
| Timer | Off | Off / count up / countdown (paragraph 10 min, TOPIK 54 50 min) |
| AI checks per day | 10 | 0–30 (0 = offline checks only) |
| Words marked "needs a fix" go to tricky words | On | On / off |

## The writing screen (see Gabe's sketch)
- Title: "Writing · 4A · 2 직장 생활" (course, book, unit).
- **Style toggle:** 해요체 / 한다체. Changing it re-runs the style check.
- **Word chips:** grey = not used yet, **green** = used (and, after an AI check, used correctly), **red** = used but something's off. Tapping a chip shows its meaning and example sentence, with a play button (audio first, as everywhere in the app).
- **Writing box:** a large multiline input with a character count (글자 수, spaces included, as TOPIK counts it) and a sentence count.
- **Tips** button: a short, original tips sheet for the course level and style, e.g. connectors (그래서, 그런데 / 따라서, 반면에, 이처럼), grammar patterns (-기 때문에, -는 반면에, -(으)ㄹ 뿐만 아니라), and for 한다체 the essay rules (no -요, no spoken endings like -거든요 / -잖아요 / -네요 / -더라고요, spacing for 수 · 것 · 지 · 때). Written by us, stored in the app, works offline.
- **Optional timer** in the top corner. It never blocks submitting; time spent is saved.
- **Check my writing** button. Drafts autosave after every change (SQLite), so closing the app never loses writing.

## Checks
### Offline checks (always, instant, free)
1. **Word used:** each chip turns green when its word appears in any form. Reuse and extend `containsWord` from `lib/krdict.ts` for verb/adjective conjugations (하다 → 해/했/하는, ㅂ/ㄷ/르/ㅅ/ㅎ irregulars, -시- honorifics) and nouns with particles.
2. **Style check:** split into sentences and flag endings that don't match the chosen style:
   - 해요체 mode: sentences that don't end in -요 (or -(스)ㅂ니다, which counts as polite but gets a gentle note).
   - 한다체 mode: any sentence ending in -요 or -(스)ㅂ니다, and spoken endings (-거든(요), -잖아(요), -네(요), -더라고(요), -는데(요) at the end of a sentence).
   Flagged sentences get a red underline and a one-line reason.
3. **Length:** character and sentence count against the format (e.g. "3–5 sentences", "600–700자" for TOPIK 54).

### AI check (online, "Check my writing")
- A new Supabase Edge Function `check-writing` sends the text, chosen style, format, course level and target words to an AI model and returns **structured JSON**:
  - for each target word: used / used correctly / note
  - corrections: original → fixed, type (grammar / word choice / spacing / style / spelling), short reason in English
  - a more natural version of the whole text
  - level estimate (TOPIK level and Sogang-style level)
  - 1–2 "next step" upgrades (a grammar point or connector one level up)
  - for the TOPIK 54 format: rubric scores (content and task, structure, language use) with one comment each
- **Keys:** the AI provider key lives only in Supabase secrets (`supabase secrets set`), never in the app (same rule as the Google key). Pick the model and check its current pricing before building; show Gabe the estimated cost per check in the plan.
- **Limits:** the function requires a signed-in user (the anonymous session counts), enforces the daily cap per user on the server, and rejects text over a size limit (e.g. 2,000 characters).
- **Offline:** if there's no internet, save the entry as "waiting for check" and run the check automatically when back online (through the existing sync loop). The offline checks still show right away. Never make the learner wait on a spinner to keep their work.
- Text is sent only for the check and stored under RLS; add a line to Settings → About saying writing is sent to an AI service for feedback when "Check my writing" is used.

## Feedback screen
- The text with corrections shown inline: tap a red underline to see "before → after" and the reason.
- Chips with final results (green / red with the note).
- **Natural version** (collapsible), with a play button that reads it with a Chirp voice when online (or the iPhone voice offline).
- Level estimate and the 1–2 upgrades.
- **Learning loop buttons:**
  - **"Use as this word's example sentence"** on a corrected sentence: replaces the card's Korean sentence with the learner's own corrected sentence (goes through `saveWordEdit`, so server audio is remade and the translation filled in).
  - **"Add to my words"** for a new word or expression the AI suggested (opens Add words prefilled, in the same unit).
  - Words marked red go into tricky-word history with source `writing` (setting).
- **Try again:** rewrite the same prompt with the feedback hidden, then compare.

## History
- SQLite `writing_entries`: `id`, `group_id`, `unit_id`, `set_id`, `format`, `style`, `prompt`, `words` (JSON ids), `text`, `offline_checks` (JSON), `ai_feedback` (JSON, nullable), `status` (`draft` / `waiting` / `checked`), `seconds_spent`, `created_at`, `updated_at`. Synced through the outbox to Supabase `user_writing` (same owner + RLS pattern).
- A **Writing** list per course and unit: date, first line, words used (e.g. 5/6), style errors, level estimate. Open any entry to see its feedback again.
- Home stat (later): words written this week.

## Entry points
- The "Homework done! 잘했어요" card on Home: **"Write with tonight's words"** (uses that set).
- Unit header and homework set: **Write**.
- Tricky words screen: **Write with these**.
- Home's "Writing · Coming soon" becomes real.

## Parts
1. **Writing screen + offline checks + drafts + history.** Chips, style toggle, writing box, counts, tips sheet, timer, autosave, offline word and style checks, `writing_entries` + sync, Writing list, entry points. No AI yet.
2. **AI check.** `check-writing` Edge Function (key in secrets, daily cap, size limit, structured JSON), feedback screen, offline "waiting for check" queue, privacy line.
3. **Learning loop.** Use corrected sentence as the word's example, add suggested words, red words to tricky history, Try again.
4. **TOPIK 54 format.** A bank of original practice prompts (written for this app, not copied from past TOPIK papers), 600–700자 target, 한다체 forced, 50-minute countdown option, rubric scores, and an essay structure tip (서론 · 본론 · 결론).

## Done when
- With 6 chips from tonight's set, each chip turns green as soon as its word appears in a conjugated form (e.g. 퇴근하다 → 퇴근해서), offline.
- In 한다체 mode, a sentence ending in -요 or -거든요 is underlined with a reason, offline.
- Closing the app mid-sentence and reopening shows the draft exactly as it was.
- Online, "Check my writing" returns feedback in a few seconds; offline, the entry waits and gets checked when back online.
- The daily AI cap is enforced on the server, and the AI key is never in the app.
- A corrected sentence can become the word's example sentence, and its audio is remade.
- Works in Airplane mode for everything except the AI check.

## Part 1 as built (differences from the plan above)
- Files: `src/lib/korean-match.ts` (word used, any form), `src/lib/writing-check.ts` (style notes, 글자 수, length), `src/lib/writing.ts` (entries, chips, drafts, Write button targets), `src/app/write.tsx`, `src/app/writing.tsx` (list), `src/app/writing-tips.tsx`. Supabase `user_writing` = `supabase/sql/12-writing.sql`.
- Word matching is its own Hangul-letter matcher (`usesWord`), not krdict's `containsWord`. It's generous on purpose (the AI check in Part 2 judges correct use). One-syllable stems must start a word and be followed by an ending syllable, so 오늘 ≠ 오다 and 가방 ≠ 가다.
- Style notes are listed under the box (sentence + reason, red = wrong style, grey = 합니다 note in 해요체). A TextInput can't underline parts of its text.
- Chips are grey or green only; red needs the AI check (Part 2).
- The button is **Finish** for now (status `finished`); Part 2 turns it into "Check my writing" (`waiting` / `checked`).
- One draft per scope (set id, unit id, `none` or `tricky:<scope>`); chips are picked when the draft starts (words never written with first, then random) and stay fixed. Write again = a new draft with the same chips.
- Autosave 0.5 s after typing stops and when the app goes to the background. Drafts are backed up when you leave the screen (an empty draft is deleted), finished pieces right away. `ai_feedback` is never sent from the phone.
- Course settings: `writingWords` (set / unit / tricky; "pick words" not built), `writingChips` 3–12, `writingStyle`, `writingFormat` (paragraph / sentences; TOPIK 54 is Part 4), `writingTimer` (off / up / 10-min countdown). AI checks per day and "needs a fix → tricky" come with Parts 2–3.
- Entry points: Home's Writing tile → the list for the course you last wrote in or did homework for; Home's Homework-done card → Write with tonight's words; group page → unit Write, set ⋯ Write with this set, Writing (n) row; Tricky words → Write.

## Part 2 as built (AI check)
- Model: Claude Opus 5.5 (`claude-opus-5-5`, effort `medium`, structured JSON output, server-side refusal fallback on). About 5–7¢ a check (Gabe's choice).
- Edge Function `supabase/functions/check-writing/index.ts` (deploy: `npx supabase@latest functions deploy check-writing --no-verify-jwt --use-api`; secret `ANTHROPIC_API_KEY` via `npx supabase@latest secrets set`). It checks the user's token, enforces 10 checks per user per rolling 24 h and 200 for the whole project, max 2,000 characters, max 12 target words. Each check is logged in `user_writing_checks` (SQL 16, users can only read their own rows) and the feedback is copied to `user_writing.ai_feedback`.
- Feedback shape: summary, one result per target word (used / correct / note), corrections (original copied exactly from the text, fixed, type, reason), a more natural version, level (TOPIK + Sogang + comment), 1–2 next steps.
- App (`src/lib/writing-ai.ts`): Check my writing → status `waiting` (`requestCheck`); sync runs `checkWaiting()` after every push, so a piece checked offline is sent later by itself. Success → `checked` + `ai_feedback`. Limit / offline / busy → stays waiting with `check_error` shown; declined or too long → back to `finished` with the reason.
- Write screen: "Check my writing" + "Finish without checking"; finished pieces get "Check my writing". Checked pieces: chips green (correct) / red (used but wrong, note in the chip details), corrections underlined in the text (tap = details), summary, CORRECTIONS list, MORE NATURAL VERSION (folded, 🔊 iPhone voice), LEVEL, NEXT STEP. The writing list shows Waiting for AI check / Checked · TOPIK n.
- Settings → WRITING CHECKS explains what's sent and the daily limit.
- Not done: "needs a fix → tricky" and saving a sentence as an example (Part 3).

## Part 3 as built (learning loop)
- Wrong words → tricky: when a check arrives, `markWrongWordsTricky` (lib/writing-ai.ts) sends every word marked used-but-wrong to tricky history with source `writing` (= `noteAnswer(id, 'repeat', 'writing')`; FSRS untouched), once per piece (`writing_entries.tricky_done`, phone only). Course setting `writingTricky` (on). The feedback shows "Added to tricky words: …". SQL 17 lets Supabase accept the source.
- Your sentence as the example: a chip's details show YOUR SENTENCE (CORRECTED) (`sentenceWith` = the sentence using the word after all corrections are applied) and Use as this word's example (confirm, then `exampleFromWriting` → `saveWordEdit` with English cleared, so the server remakes voices + translation; Undo). Words added in the app only; built-in words keep theirs.
- WORDS TO ADD: the function returns `new_words` (0–2: word, meaning, why, example in 해요체). Add = one tap (`addSuggestedWord`: the piece's course + unit, today's set, course default track, AI meaning + example; Undo); shows "In <group> ✓" once you have it. Older checks without an example open `/add-words?group=&unit=&word=&meaning=` (looked up straight away; the AI meaning fills in if krdict doesn't have it).
- Try again: Write again stores `again_of` (phone only); once the new try is checked, LAST TRY → THIS TRY compares corrections, words used right and level.
- Not built: "AI checks per day" course setting (the server limit stays 10).

## Decisions already made (don't re-ask)
- Offline checks always; AI feedback only on "Check my writing", online, capped per day.
- Default words: tonight's homework set; default style 해요체; default format short paragraph; timer off. All changeable per course.
- Tips and TOPIK prompts are original content written for the app.
- Writing feeds the existing tricky-word history and can replace a word's example sentence.
