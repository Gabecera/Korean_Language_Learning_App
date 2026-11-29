@AGENTS.md

# Korean listening flashcards (korean-flashcards)

An audio-first spaced-repetition flashcard app for intermediate Korean learners. The owner, Gabe (Gabriel), is the first user: Korean around B2 / TOPIK 4, aiming for TOPIK 5. He's learning frontend development, knows the basics of React, and works on a Mac with an iPhone (Expo Go). Explain things plainly and say what to type or click.

## Product rules
- Listening comes first: a card plays the audio before showing the written word.
- Korean content is in 해요체. No romanization anywhere.
- Rating buttons: Repeat / Hard / Okay / Easy (mapped to FSRS Again / Hard / Good / Easy).
- Each time a word comes up it uses a different voice. Alternate male and female, and avoid the last 2 voices used.
- Voices (Google Chirp 3 HD, Gabe's picks), shown as Female 1–3 and Male 1–3: Achernar, Zephyr, Pulcherrima, Charon, Orus, Puck. The list is defined in `scripts/generate-audio.mjs`; the app gets voices (label, gender) from the generated manifest.
- Light and dark mode on every screen. The design reference is Gabe's Figma wireframes (iPhone 15 Pro).

## Stack
- Expo SDK 58, Expo Router (root folder `src/app`), React 19.3, RN 0.88, React Compiler on. Runs in Expo Go.
- expo-audio for playback; expo-speech as the "phone voice" fallback; expo-asset to prefetch audio.
- expo-sqlite (sync API) for progress and user data; ts-fsrs for scheduling.
- expo-symbols (SF Symbols) for icons.
- No backend yet (see To do).

## Map
- `src/app/_layout.tsx`: root Stack (headers hidden). Screens: `(tabs)`, `review` (fullScreenModal), `add-words`, `edit-word` and `settings` (modals), `group/[id]`.
- `src/app/(tabs)/index.tsx`: Home. Today's review, My groups, Add words, stats (`lib/stats.ts`). `(tabs)/_layout.tsx` is just `<Slot/>`; no tab bar yet.
- `src/app/review.tsx`: the flashcard session. Picks a voice and makes fresh audio players for every card. Has guess box, ratings, Edit, ⚑ Report, show-translation toggle, done screen. Practice mode doesn't save ratings.
- `src/app/add-words.tsx`: "One word" mode (dictionary lookup) and "Paste a list" mode (`components/paste-list.tsx`).
- `src/app/edit-word.tsx`: edit/delete a word. Dictionary suggestions, report button.
- `src/app/group/[id].tsx`: the words in a group, study, delete (user groups only).
- `src/app/settings.tsx`: daily limits (read-only), hidden voices, problem reports.
- `src/lib/db.ts`: SQLite tables cards, review_log, heard, reports, hidden_voices.
- `src/lib/user-words.ts`: user_groups, user_words, word_overrides (edits/deletes of built-in words).
- `src/lib/groups.ts`: `getGroups()` merges `src/data/words.json` + overrides + user words. Always read words through this.
- `src/lib/scheduler.ts`: FSRS, `buildSession`, daily limits from `src/lib/settings.ts` (15 new / 40 reviews a day, relearn window 20 min).
- `src/lib/voice-picker.ts`, `src/lib/audio-cache.ts`: voice rotation, audio prefetch.
- `src/lib/krdict.ts`: 한국어기초사전 API (search/view, regex XML parsing). `containsWord` keeps only examples that use the word; affixes like -댁 are filtered out. Paste-list mode also falls back to the base verb for -시다 forms (드시다 → 들다).
- `src/lib/report-prompt.ts`: iOS text prompt for "Something else" reports.
- `src/data/words.json`: built-in words; `src/data/words.ts` holds the `Word` / `Group` types. `src/data/audio-manifest.ts` is generated; don't edit it by hand.

## Scripts (run on the Mac; they call Google and krdict)
- `node scripts/add-words.mjs [--group "name"]`: reads `words-to-add.txt` (`word, English hint` per line), looks the words up in krdict, writes them to words.json, then runs the two scripts below.
- `node scripts/translate-sentences.mjs`: fills `sentenceEn` with Cloud Translation v2.
- `node scripts/generate-audio.mjs`: Chirp 3 HD audio into `assets/audio/<id>/<voice>-word|sentence.mp3`, rewrites the manifest. Throttled to 150 requests/min, stops at 50,000 characters per run unless `--yes`, skips files that exist, trims silence with ffmpeg if installed.
- After new audio: `npx expo start --clear` so Metro picks up the assets.

## Keys and security (important)
- Keys live only in `.env.local` (gitignored by `.env*.local`): `GOOGLE_TTS_API_KEY` (also used for Translation), `KRDICT_API_KEY`, `EXPO_PUBLIC_KRDICT_API_KEY`.
- Never print, log, commit or hard-code a key. Never put the Google key in app code. `EXPO_PUBLIC_` keys are bundled into the app; the krdict one is OK for testing only and must move behind a backend before the app is shared.
- The Google key is restricted to Text-to-Speech + Cloud Translation in the Google Cloud project "My First Project" (not "Korean Audio Flashcard APP").
- `SUPPORT_EMAIL` in `src/lib/settings.ts` must be a support address, not a personal one.
- Don't run `npm audit fix --force`.

## Known gotchas
- Words added in the app use the phone voice and have no English translation until a backend exists. Edited built-in words switch the changed parts to the phone voice.
- Screens with hidden headers pad the top with `useSafeAreaInsets()` (the `contentInsetAdjustmentBehavior` approach didn't clear the Dynamic Island).
- Audio: create a fresh player per card, add the listener before loading, `await seekTo(0)` before `play()`, release on unmount. Earlier bugs: silent voices, double playback, late autoplay.
- `npx tsc --noEmit` has known, harmless errors: `components/app-tabs.web.tsx` (template leftovers: `/explore` route, Pressable ref) and `group/[id].tsx` (ListFooterComponent returning null). Anything else is new.

## To do (ideas, not yet requested)
- Backend (likely Supabase) to make real voices + translations for app-added words, hold the API keys, and add login.
- Tab bar / Progress tab with voice stats; editable limits in Settings.
- Writing practice (word chips, 해요체/한다체 toggle; timer undecided).
- Mastery test: YouGlish video, with audio-only fallback.
- Dictionary voice in the rotation.
