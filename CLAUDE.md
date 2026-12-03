@AGENTS.md

# Korean listening flashcards (korean-flashcards)

An audio-first spaced-repetition flashcard app for intermediate Korean learners. The owner, Gabe (Gabriel), is the first user: Korean around B2 / TOPIK 4, aiming for TOPIK 5. He's learning frontend development, knows the basics of React, and works on a Mac with an iPhone (Expo Go). Explain things plainly and say what to type or click.

## Product rules
- Listening comes first: a card plays the audio before showing the written word.
- Korean content is in 해요체. No romanization anywhere.
- Rating buttons: Repeat / Hard / Okay / Easy (mapped to FSRS Again / Hard / Good / Easy).
- Each time a word comes up it uses a different voice. Alternate male and female, and avoid the last 2 voices used.
- Voices (Google Chirp 3 HD, Gabe's picks), shown as Female 1–3 and Male 1–3: Achernar, Zephyr, Pulcherrima, Charon, Orus, Puck. The list is in three places that must match: `scripts/generate-audio.mjs`, `src/lib/voices.ts` and `supabase/functions/make-audio/index.ts`.
- Light and dark mode on every screen. The design reference is Gabe's Figma wireframes (iPhone 15 Pro).

## Stack
- Expo SDK 58, Expo Router (root folder `src/app`), React 19.3, RN 0.88, React Compiler on. Runs in Expo Go.
- expo-audio for playback; expo-speech as the "phone voice" fallback; expo-asset to prefetch audio.
- expo-sqlite (sync API) for progress and user data; ts-fsrs for scheduling.
- expo-symbols (SF Symbols) for icons.
- Backend: Supabase project `korean-flashcards` (free plan, Americas) holds a backup of user groups/words and makes voices + translations for app-added words (steps 1–3 done). Data API on, new tables get API access and RLS automatically, anonymous sign-ins on, CAPTCHA off. Plan in "Backend plan" below.

## Map
- `src/app/_layout.tsx`: root Stack (headers hidden). Screens: `(tabs)`, `review` (fullScreenModal), `add-words`, `edit-word`, `settings`, `course-settings` and `hints` (modals), `group/[id]`, `groups` (All groups, with search).
- `src/app/(tabs)/index.tsx`: Home. "Homework done! 잘했어요" card until midnight (`homeworkDoneToday()`: words, minutes, tricky words → hints), Tonight card (homework, `tonight()` in `lib/homework.ts`; above Today's review), Today's review, My groups (top 5 by `groupSummaries()` in `lib/stats.ts`: due first, then most recently studied/added; "See all N groups" → `/groups`; card = `components/group-card.tsx`), Add words, stats. Pinned top bar. `(tabs)/_layout.tsx` is just `<Slot/>`; no tab bar yet.
- `src/app/review.tsx`: the flashcard session. Picks a voice and makes fresh audio players for every card. Has guess box, ratings, Edit, ⚑ Report, show-translation toggle, done screen. Practice mode doesn't save ratings. Homework mode (`mode=homework&group&unit&session=<id>`) uses the saved pile instead of the daily limits; its done screen shows time + tricky words and can start a `tricky` session.
- `src/app/add-words.tsx`: group chips = selected + most recently used (5); with more than 7 groups a "More groups" chip opens a search. "One word" mode (dictionary lookup) and "Paste a list" mode (`components/paste-list.tsx`).
- `src/app/edit-word.tsx`: edit/delete a word. Dictionary suggestions, report button.
- `src/app/group/[id].tsx`: the words in a group, study, delete (user groups only). User groups with units show a `SectionList`: one section per unit (header: name, word count, quiz date, ⋯ menu via `ActionSheetIOS`; a row with Homework (or Resume n/m) and Study), "No unit" last; + New unit; long-press a word or Select to move words. Quiz date uses `DatePicker` from `@expo/ui/swift-ui` (works in Expo Go). ⋯ next to the group name: Course settings, Delete group.
- `src/app/course-settings.tsx`: per-course (user group) homework settings + Tonight card setting, Reset to defaults. Data in `src/lib/course-settings.ts` (`getCourseSettings` merges saved changes over `COURSE_DEFAULTS`; only changed values are saved; built-in groups use defaults). SQLite `course_settings` (created in user-words.ts), outbox kind `course` → Supabase `user_course_settings`. Presets: later (Gabe's choice).
- `src/lib/hanja.ts` + `src/app/hints.tsx`: hanja hints (`/hints?ids=a,b`; opened from 💡 Hint on a card's written side, tricky words on the homework done screen and Home's done card). Word hanja = krdict search `origin` (picked by matching the word's English meaning; `沙果/砂果` → first), saved in SQLite `word_hanja` (phone only, '' = native word); looked up in the background (`prefetchHanja`: every word not looked up yet, newest first; at launch, foreground and when Home appears; a failing word is skipped, 3 failures in a row = offline, stop) so hints work offline. Background lookups only cover words needed soon (`wantedSoon`: open/tonight's homework, due in 3 days, Repeat/Hard this week, added this week), about 1 per second; other words are looked up when their hint opens. Character readings + English meanings: `src/data/hanja.json` (8.5k chars, built from Unicode Unihan by `node scripts/build-hanja.mjs <Unihan_Readings.txt>`). Also shows your other words sharing a character.
- `src/lib/homework.ts`: Phase 2 Homework mode. State (pile, streaks, seen, done, misses, activeMs) is JSON in SQLite `homework_sessions`, saved after every card; `homework_done` = words that finished homework. `answer()`: Repeat/Hard reinsert after N cards and reset the streak; Okay/Easy go to the back; done after `correctInARow` (or Easy on first sight). Words still learning in FSRS (new or `State.Learning`) feed each answer to FSRS (`applyRating(..., 'homework')`) until they graduate; graduated words only log (`logAnswer`). Two Okays in a row always graduate a new word; with correctInARow = 1 a single Okay leaves it in learning (~10 min), so it shows once in Today's review.
- `src/app/settings.tsx`: daily limits (New words a day stepper; "Limit reviews" switch, off by default), hidden voices, problem reports.
- `src/lib/db.ts`: SQLite tables cards, review_log (with `mode`: `review` / `homework`; only `review` counts in `countToday`), heard, reports, hidden_voices, homework_sessions, homework_done. `wordsInOpenHomework()`: `buildSession` leaves out still-learning words waiting in an unfinished homework session.
- `src/lib/user-words.ts`: user_groups, user_words, word_overrides (edits/deletes of built-in words), and `units` (Phase 1 of `docs/plans/units-homework-finals.md`: Group → Unit → words, user groups only). `user_words.unit_id` (null = "No unit"); `addUnit`, `renameUnit`, `setQuizDate`, `moveUnit`, `deleteUnit` (words move to No unit, never deleted), `moveWordsToUnit`, `latestUnitId`. Outbox kind `unit` → Supabase `user_units`. Review takes `&unit=<id>` (or `none`) and still respects the daily limits.
- `src/lib/groups.ts`: `getGroups()` merges `src/data/words.json` + overrides + user words. Always read words through this. It's cached until `dataChanged()` (`lib/data-version.ts`, called by `queueChange` and when `sentence_en_auto` arrives); don't mutate the returned arrays. A direct SQLite write to words/groups that skips `queueChange` must call `dataChanged()`.
- `src/lib/scheduler.ts`: FSRS, `buildSession`. Limits come from `getNewPerDay()` / `getReviewsPerDay()` in `src/lib/settings.ts`, saved in SQLite `app_settings` (defaults: 15 new a day, no review limit = `null`; relearn window 20 min). Don't cap reviews by default: a cap makes overdue cards pile up (semester simulation: ~650 overdue). A new word's later showings on its first day are logged with `was_new = 0` but aren't reviews: `countToday()` leaves them out and `buildSession` always includes them (`newToday()` in db.ts), so they never use up the review limit.
- `src/lib/stats.ts`: Home numbers. `newWordBacklog()` gives the "adding faster than learning" message shown on Home and Add words. The minutes estimate = (due × 1.2 + new × 3) showings × 15 s.
- `src/lib/voice-picker.ts`, `src/lib/audio-cache.ts`: voice rotation, audio prefetch. `AudioVariant.word/sentence` is a `require()` number (built-in) or a `file://` string (downloaded).
- `src/lib/server-audio.ts`: step 3. `variantsFor(wordId)` = built-in recordings if any, else downloaded ones; always get a word's voices through this, not `audio[...]`. `pullAudio()` (run by sync.ts after every push) reads finished words in pages of 200 (Supabase returns at most 1000 rows per request), only those finished since a bookmark in localStorage (`audio.checkedUntil.<user>`), with one full check per app launch; it records them in SQLite `ready_audio` and copies `sentence_en_auto`, but doesn't download. Storage rule (fix 3): `ensureAudio(audioToDownload())` downloads words due within 3 days plus the next new words (new-per-day × 3); `trimAudio()` deletes the phone copy of words not due for 14+ days (Supabase keeps them; they're re-downloaded when due). The review screen calls `fetchAudioFor()` + `holdAudio()` for its session's words. Files: `Paths.document/word-audio/<id>/<version>/`; SQLite `server_audio` = on this phone, only once all 12 arrived and the local text still matches. `forgetAudio()` runs when a user word's word/sentence changes or it's deleted. Settings shows words + MB on the phone (`audioStorage()`).
- `src/lib/krdict.ts`: 한국어기초사전 API (search/view, regex XML parsing). `containsWord` keeps only examples that use the word; affixes like -댁 are filtered out. Paste-list mode also falls back to the base verb for -시다 forms (드시다 → 들다).
- `src/lib/test-data.ts`: dev-only stress test (Settings → Testing): 50 groups × 40 words on the phone, ids `ugtest…`/`utest…`, no upload; "Remove test groups" deletes them.
- `src/lib/report-prompt.ts`: iOS text prompt for "Something else" reports.
- `src/lib/supabase.ts`: Supabase client (session saved with `expo-sqlite/localStorage`). It's `null` when the env vars are missing, and then the app runs without sync.
- `src/lib/sync.ts`: backs up user groups, units, user words, word_overrides and course settings to Supabase (`user_groups`, `user_units`, `user_words`, `word_edits`, `user_course_settings`). It's an outbox: `user-words.ts` writes SQLite, then calls `queueChange()`, which adds a line to `sync_queue`. `pushQueue()` sends the queue when online and keeps failed lines for the next try (next change, app foreground, launch). Signs in anonymously on first launch. The one-time upload of existing words runs whenever the signed-in user differs from localStorage `sync.uploadedFor`. The app reads words from SQLite only; nothing is downloaded from Supabase yet.
- IDs: built-in words are `w` + krdict target_code (e.g. `w74119b`); app-added words are `u` + base36 timestamp + 4 random chars; app-added groups are `ug` + the same. Keep these stable (progress in `cards` and `review_log` is keyed by word id).
- `supabase/`: server side. `functions/make-audio/index.ts` is the Edge Function (Deno, not part of the app; `tsconfig.json` and ESLint skip `supabase/`). `sql/` has every SQL script run in the dashboard, in order (01 tables, 02 audio jobs, 03 cron, 04 units, 05 course settings). `config.jsonc` was made by `supabase init`.
- `src/data/words.json`: built-in words; `src/data/words.ts` holds the `Word` / `Group` types. `src/data/audio-manifest.ts` is generated; don't edit it by hand.

## Scripts (run on the Mac; they call Google and krdict)
- `node scripts/add-words.mjs [--group "name"]`: reads `words-to-add.txt` (`word, English hint` per line), looks the words up in krdict, writes them to words.json, then runs the two scripts below.
- `node scripts/translate-sentences.mjs`: fills `sentenceEn` with Cloud Translation v2.
- `node scripts/generate-audio.mjs`: Chirp 3 HD audio into `assets/audio/<id>/<voice>-word|sentence.mp3`, rewrites the manifest. Throttled to 150 requests/min, stops at 50,000 characters per run unless `--yes`, skips files that exist, trims silence with ffmpeg if installed.
- After new audio: `npx expo start --clear` so Metro picks up the assets.

## Keys and security (important)
- Keys live only in `.env.local` (gitignored by `.env*.local`): `GOOGLE_TTS_API_KEY` (also used for Translation), `KRDICT_API_KEY`, `EXPO_PUBLIC_KRDICT_API_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Supabase: only the URL and the publishable key (`sb_publishable_…`) go in the app; RLS is what protects the data, so every table needs owner-only policies (`user_id = auth.uid()`). The secret key (`sb_secret_…`) and the database password never go in the app, the repo or chat; server code (Edge Functions) gets secrets via `supabase secrets set`.
- Gabe pastes keys into `.env.local` himself. When a new key is needed, tell him the variable name and where to find it; don't ask him to paste it in chat.
- Never print, log, commit or hard-code a key. Never put the Google key in app code. `EXPO_PUBLIC_` keys are bundled into the app; the krdict one is OK for testing only and must move behind a backend before the app is shared.
- The Google key is restricted to Text-to-Speech + Cloud Translation in the Google Cloud project "My First Project" (not "Korean Audio Flashcard APP").
- `SUPPORT_EMAIL` in `src/lib/settings.ts` must be a support address, not a personal one.
- Don't run `npm audit fix --force`.

## How Gabe tests and saves work
- He runs `npx expo start` and opens the app in Expo Go on his iPhone. After code changes: press `r` in the Expo terminal; after new assets or `.env.local` changes: `npx expo start --clear`.
- Run `npx tsc --noEmit` before saying a change is done, and tell him what to tap on the phone to check it.
- Commit in small steps with clear messages once he's tested a change, and push to GitHub. Never commit `.env.local`.

## Offline rules (non-negotiable)
1. Audio is downloaded and kept on the phone, never streamed at review time.
2. Fallback chain: Google voice file → iPhone Korean voice → text. A card is never silent or stuck.
3. Adding a word offline saves it as "waiting"; dictionary lookup and voices fill in later.
4. Show "Ready offline ✓" per unit/group (later; with the storage rule it should mean every word due in the next 3 days is downloaded).
5. Run the Airplane mode test after every big change.

## Known gotchas
- Words added in the app use the phone voice until their Supabase recordings are downloaded (a few minutes after adding/editing; while any added word has no voices yet, sync checks every 20 s for up to 5 min after uploading a word or at launch; also on foreground). Shown English = `sentence_en` (typed) or else `sentence_en_auto`. Edited built-in words still switch the changed parts to the phone voice (word_edits audio not done yet).
- Change screens with `nav.push` / `nav.replace` / `nav.back` from `src/lib/nav.ts`, not `router.*` directly: it ignores a second tap within 0.5 s and pushing the screen that's already showing (the root layout reports the current path via `setCurrentPath`), so fast double taps don't open screens twice.
- Keep slow work out of a screen's first render (e.g. Settings measures recordings storage in an effect after it appears), or opening the screen feels delayed.
- Screens with hidden headers pad the top with `useSafeAreaInsets()` (the `contentInsetAdjustmentBehavior` approach didn't clear the Dynamic Island).
- Audio: create a fresh player per card, add the listener before loading, `await seekTo(0)` before `play()`, release on unmount. Earlier bugs: silent voices, double playback, late autoplay.
- `npx tsc --noEmit` should report 0 errors; any error is new and needs fixing. (List props like `ListFooterComponent` take `undefined`, not `null`. On RN 0.88 a ScrollView ref is typed `ScrollViewInstance`.) The app is iOS-only; the few `.web.ts(x)` files left from the Expo template only matter in a browser. `components/app-tabs.tsx` is kept for the future tab bar.

## Backend plan (Supabase)
Supabase tables: `user_groups`, `user_words`, `word_edits`. All have `user_id` and owner-only RLS (`for all to authenticated`). A trigger keeps `audio_status` at `waiting` for app requests (on insert and when word/sentence_ko changes), so only server code with the secret key can set `ready`. Schema changes go in the dashboard SQL Editor.
1. ✅ Store user groups and words in Supabase (owner `user_id`, `audio_status` waiting/ready), with RLS. Anonymous sign-in on first launch. SQLite stays as the offline copy; one-time upload of words already added in the app.
2. ✅ Edge Function makes the 6 Chirp voices + English translation for new words (Google key as a Supabase secret), stores audio in Supabase Storage, sets `audio_status` = ready.
   - How it runs: pg_cron job `make-audio` calls the function every minute when a word is `waiting` (Vault secrets `project_url` and `secret_key`; `secret_key` must be an `sb_secret_` key, not the publishable one). The function claims up to 8 words (`claim_audio_jobs`), makes 12 MP3s per word into the private bucket `word-audio` at `<user_id>/<word_id>/<voice>-word|sentence.mp3`, fills `sentence_en_auto` when `sentence_en` is empty, then sets `ready` + `audio_ready_at`. Limits: 200 words/day, 3 tries per word, errors in `audio_error`. No silence trimming (no ffmpeg on the server).
   - Deploy after changing it: `npx supabase@latest functions deploy make-audio --no-verify-jwt --use-api` (the CLI asks for confirmation; JWT check is off because the function checks the secret key itself). Google key is the Edge Function secret `GOOGLE_API_KEY`.
   - Debug: `npx supabase@latest logs --remote --service functions --since 15m`, and read-only SQL with `npx supabase@latest db query --remote --read-only "<sql>"` (cron.job_run_details, net._http_response, user_words). A null response in net._http_response is normal (the job only waits 5 s). Never select from vault.decrypted_secrets or net.http_request_queue (they contain the key).
3. ✅ App downloads and caches that audio, and uses it in the voice rotation like the built-in files.
4. Real login (linking the anonymous account so words aren't lost), then turn on CAPTCHA and move the krdict lookup behind an Edge Function before the app is shared.
- Study progress (cards, review_log) stays on the phone for now; syncing it is later.

## To do (ideas, not yet requested)
- Tab bar / Progress tab with voice stats.
- Writing practice (word chips, 해요체/한다체 toggle; timer undecided).
- Mastery test: YouGlish video, with audio-only fallback.
- Dictionary voice in the rotation.
