# Plan: Mastery test (real-speech check), focused on hard words

Status: approved by Gabe. **Parts 1 and 3 built (Dec 2026).** Part 2 (YouGlish) on hold. Build **one part at a time**. Show the plan first, then wait for Gabe to test on his iPhone and commit before the next part.

## Why
Getting a flashcard right isn't the same as understanding the word when a real person says it at normal speed, in a sentence you've never seen. Gabe's original idea: once a word seems learned, give it a final test where the learner **listens to a real clip and writes the gist**. That matters most for words that were once hard. A word that was tricky and is now "solid" should prove it in real speech before the app stops worrying about it.

## Two layouts
1. **Real video (YouGlish).** A short clip of a native speaker on YouTube saying the word, found through YouGlish. Captions stay hidden until the learner answers.
2. **Audio only (fallback, always available).** A short clip the app makes itself: a 2–4 line 해요체 dialogue that uses the word, spoken by two different Chirp voices (one male, one female). The text comes from 한국어기초사전 example **dialogues** (type 대화) or a different example sentence than the one on the card, so it's always a sentence the learner hasn't drilled. Made on the server (Supabase Edge Function, same Google key rules as the word audio), then **downloaded and kept on the phone**.

The app uses the video when it's allowed and online; otherwise it uses the audio-only clip. The learner can switch between them.

## When a mastery test happens
- **Once-tricky words (main case).** When a word in the tricky-word history reaches `solid`, it's queued for a real-speech check. Passing confirms `solid` and adds a "Mastered ✓" badge. Failing sends it back to `tricky`.
- **Words that look learned.** Any Keep word that reaches a 21+ day interval with 3 correct reviews in a row (course setting) gets one check. This is optional per course (setting, default on).
- **On demand.** A **"Test me in real speech"** button on the Tricky words screen, on a word's edit page and on the card's written side.
- **Exam prep (optional).** Daily exam prep can include a check for once-tricky words in the exam's units (course setting, default off).
- At most a few checks a day (setting, default 3), added as a small optional step after Today's review, never blocking it.

## The test screen
1. The clip plays, with replay allowed up to N times (setting, default 3) and a slower-speed button for the audio-only layout. No captions, no Korean text on screen.
2. The learner writes **the gist** in a text box, in English or Korean, as short as they like. A **"Didn't catch it"** button skips straight to the answer.
3. **Reveal:** the caption or dialogue text, with the target word highlighted, plus an English translation (Cloud Translation, like the sentence translations).
4. **Self-grade:** **Got it / Partly / Missed.** (Grading the gist automatically with AI could come later; not in this plan.)
5. **Skip buttons:**
   - **"Skip this clip"** for a bad, unclear or off-topic clip. Shows the next clip, with no penalty. Also offers **"Report clip"** (same report system as now).
   - **"Not now"** puts the word back in the queue for another day, with no penalty.

## Effect on the word
- **Got it:** "Mastered ✓" badge. Counts as a correct review in FSRS (Good). A once-tricky word stays `solid`.
- **Partly:** counts as Hard. No badge yet; the word gets another check in about 2 weeks.
- **Missed:** counts as a lapse (Again). The word goes back to `tricky` (source `mastery`) and enters the "keeps slipping" flow.
- Every attempt is logged in SQLite `mastery_checks`: `word_id`, `at`, `layout` (`video` / `audio`), `clip_ref` (YouGlish video id + time, or the dictionary example id), `gist` (the text the learner wrote), `result`. Synced through the outbox like the other user tables. Never deleted, so Gabe can look back at what he wrote.
- Home's **Mastered** stat counts words with a passed check (today it's "interval 21+ days").

## YouGlish: rules that must be followed
- YouGlish offers an embeddable widget and a JavaScript API (`YG.Widget`, events like `onFetchDone` and `onCaptionConsumed`), loaded from `https://youglish.com/public/emb/widget.js`. In the app it runs inside a WebView (`react-native-webview`; check it's included in Expo Go for SDK 58, otherwise note that this needs a development build). Read YouGlish's current widget and API docs before building; use its options to hide captions and the search box.
- **Permission:** YouGlish says commercial use and **use in mobile apps** need its explicit permission. Gabe can build and test this privately, but **before any public release (TestFlight, App Store, sharing with classmates), Gabe must email YouGlish and get permission.** Until then, the video layout is on only in development builds (Gabe's private use), with a "for private use" note, and off in production builds.
- YouGlish uses YouTube's API, so the app's terms must link to YouTube's Terms of Service and the privacy policy must link to Google's Privacy Policy. Add those links in Settings → About when the video layout ships.
- **Never download or cache YouTube video or audio.** The video layout only streams through the widget, so it's the one online-only feature in the app. When offline, the test uses the audio-only layout automatically (Offline rules in CLAUDE.md).
- Korean has fewer YouGlish results than English. If YouGlish finds no clip for a word (or only clips where the word is a different meaning), fall back to audio-only without making a fuss.

## Parts
1. **Audio-only layout end to end.** Picking a dialogue or example from krdict that isn't the card's sentence, the Edge Function that makes the two-voice clip and its translation, download to the phone, the test screen, self-grade, `mastery_checks`, the effect on FSRS and tricky status, the "Mastered ✓" badge, and the on-demand button. Works fully offline once the clip is downloaded.
2. **YouGlish video layout (Gabe wants this next; private use).** Install `react-native-webview` with `npx expo install` (check it runs in Expo Go on SDK 58). Load the YouGlish widget in the WebView on the same test screen as Part 1, searching the word in Korean (`ko`). Hide captions and the search box until the reveal; at the reveal, show the caption line for the clip with the word highlighted, plus a translation. "Skip this clip" calls the widget's next clip; "Report clip" logs the video id and time. If YouGlish finds nothing, the clip is the wrong meaning, or there's no internet, fall back to the audio-only clip. Log `layout = video` and `clip_ref` in `mastery_checks`. Add the YouTube Terms and Google Privacy Policy links in Settings → About.
   - **Quota guard:** YouGlish limits searches per day by plan. Count YouGlish searches per day in SQLite, stop at a daily cap (setting, default 15, safely under the free limit), and use the audio-only clip after that without an error. One search per mastery check; "Skip this clip" uses the widget's next clip, not a new search. Don't store or reuse YouGlish results beyond the current session unless YouGlish's terms allow it.
   - **Private-use switch:** a course setting "Real video clips (YouGlish)", **on by default in development builds and off in production builds**. Show a one-line note on the setting: "For private use. Ask YouGlish for permission before sharing this app."
3. **Triggers and limits.** The queue (once-tricky → solid, and learned words), the daily cap, the optional step after Today's review, the course settings, and the optional exam-prep link.

## Part 2 status: on hold (Dec 2026)
Built so far (dev only, doesn't change the app): `react-native-webview` 14.0.1 (works in Expo Go on SDK 58), `src/components/youglish-player.tsx` (widget in a WebView, events via postMessage, commands via injectJavaScript, "Powered by YouGlish.com"), and a temporary test screen (Settings → Testing → YouGlish test, `src/app/youglish-test.tsx`; its log survives reloads and can be shared).
Found on Gabe's iPhone:
- Plays inline and autoplays; stopping after the target sentence (pause on `onCaptionConsumed` of the first caption) works; Replay, Next and setSpeed(0.75) work.
- `components: 0` is treated as the default (everything shown); try 64 / 16 / 2048.
- `onCaptionChange` text arrives coded (not plain URL-encoding). If YouGlish scrambles it on purpose, don't decode it: show the widget's own Caption component instead (cover only the caption strip until the reveal) and drop the caption translation.
- **YouGlish has a daily search quota** per user; each test = 1 search. Video can only be an extra; audio stays the fallback.
- After Next, a new clip didn't load; the test screen now calls play() after each video change (untested).
To resume: run the test screen once (Buttons 64, one Next, Speed 16, Minimize 2048), share the log, then build steps 2–4 of the Part 2 plan.

## Part 3 as built (Dec 2026)
- The queue is worked out fresh each time (`masteryDue` in `lib/mastery.ts`): solid once-tricky words, then Partly re-checks after 14 days, then exam-prep tricky words (course setting, off), then words that look learned (course setting, on). Not now = tomorrow; a word with no new clip waits 30 days.
- Checks a day (default 3) and Replays (default 3) are app-wide Settings. **Only checks from the queue count toward the cap; 🎧 checks are extra** (Gabe's choice after testing).
- Clips for today's checks are made ahead (launch, foreground, Home), so the step works offline.
- The optional "🎧 Real-speech check · N ready" card is on Today's review done screen and on Home once reviews are done; Start runs the words one after another; Not today hides it until tomorrow.
- Home's Mastered = words whose latest check was Got it.
- No Supabase changes (course settings sync as JSON; the rest is phone-only).

## Part 1 as built (Dec 2026)
- Text comes from krdict on the phone: the word's own dialogue, else a dialogue from another entry that uses it, else one example sentence (one voice). Many dictionary examples aren't 해요체 (dialogues are often 반말): 해요체 comes first, otherwise the text is used as written (Gabe OK'd).
- Server: `make-clip` Edge Function + cron (SQL 10, 11), one MP3 per line, max 8 clips a run and 50 a day. Clips are used once.
- Checks started from a flashcard only save the check (the card's own rating changes the schedule).
- Home's Mastered stat stays interval-based until Part 2 fills the queue.

## Done when
- A once-tricky word that becomes solid shows up for a real-speech check within a day, and passing or failing updates its status and badge as described.
- The audio-only clip is always a sentence that isn't on the word's card, uses two different voices, and plays in Airplane mode.
- "Skip this clip" and "Not now" never change the word's schedule.
- With the video layout on, a clip plays with captions hidden until the reveal; with no internet or no clip found, the test quietly uses audio-only.
- Everything a learner wrote is kept and can be seen later on the word's page ("Past mastery checks").

## Decisions already made (don't re-ask)
- Learner writes the gist; self-graded for now.
- Audio-only is the offline fallback. Video is on for Gabe's private development builds now; it needs YouGlish permission before any public release (TestFlight, App Store, sharing with classmates).
- Once-tricky words get the check first; general learned words are optional per course.
- Skipping is always free.
