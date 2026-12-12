# Glass redesign Part 2: tab bar + Home (take 2)

Design: `docs/design/glass/YourHome2.dc.html` (dark) and `YourHome2Light.dc.html` (light). Visual only: Home keeps
every behavior it has (exam pill, streak, watering, buds, Next card steps, warm-up/quiz skip, done state, Undo).

## 1. One aurora behind all the tabs
- `(tabs)/_layout.tsx` wraps the Tabs in `AuroraBackground`, and the tab screens get a transparent background
  (`sceneStyle`), so the aurora runs behind the tab bar too and the bar looks like it floats.
- The Exams tab drops its own aurora (it gets the shared one). Review, Homework and Groups also show the aurora
  behind them; their cards stay solid until Part 4.

## 2. Tab bar (`components/tab-bar.tsx`)
- Glass pill: height 64, radius 32 (`Glass`), five tabs (Home · Review · Homework · Exams · Groups), each flex 1.
  Icon 22pt SF Symbol + label 10pt; selected = brighter glass capsule behind it (`glassChip`, radius 22), ink text
  600; others `textSecondary` 500.
- The + becomes a 64pt round glass button with an ink + (was a dark filled circle). The + menu keeps working the same;
  only the ✕ it turns into gets the same glass look (the fanned-out buttons are Part 5).
- Container background transparent; spacing stays as now (12 between pill and +, 16 at the sides).

## 3. Home (`app/(tabs)/index.tsx` + home components)
Top to bottom:
- **Header row:** date (14/600, `textSecondary`) or the exam pill inside an exam window (as now) on the left;
  on the right a glass streak pill (40 tall, the flame drawn as in the file instead of the 🔥 emoji, number 16/700)
  and a glass round avatar (40, initial or person icon). Exam pill becomes a glass capsule too (gray / amber /
  green tints kept).
- **Greeting (new):** "좋은 저녁이에요, 게이브" 30/700 + "Good evening, Gabe. Your garden is waiting." 15pt.
  By time of day: 좋은 아침이에요 / Good morning (5–12), 좋은 오후예요 / Good afternoon (12–17),
  좋은 저녁이에요 / Good evening (17–5). Second sentence: "Your garden is waiting." → "Your garden is watered for
  today." when done (warrior: "Your training is waiting." / "Training done for today."). Name: see the question below.
- **Plant stage:** 300pt tall area; soft radial glow behind (dark: green → winter blue; light: white), a flat glass
  ellipse "platform" under the pot (250 × 46), the current watering scene scaled up 1.38×. Art stays the
  placeholder emoji + drawn can and pot (final art is Part 6). Buds stay. Light mode loses the mint panel (the
  design uses the white glow instead).
- **Stage name** 24/700, "15 words remembered" + "+3 today" chip (green tint with a thin green edge), "2 of 3 waves
  watered".
- **Next card** sits at the bottom, just above the tab bar (scrolls if the phone is short): glass card radius 30,
  padding 18, "UP NEXT" label, title 22/700, detail 15pt, then the `GlowButton` "▶ Continue" (54pt). The note
  line, skip link ("I didn't miss any", "Skip warm-up") and done state (수고했어요!, optional pills, "Go over today's
  again") keep their content, restyled to glass (optional pills = small glass capsules).

## Not in this part
Review / Homework / Groups screens (Part 4), the + menu's fanned buttons and add sheets (Part 5), final plant art
(Part 6), the review session (Part 3).

## Question
- The greeting's name: there's no name saved in the app yet. Add a "Your name" field to Settings (empty = no name:
  "좋은 저녁이에요" / "Good evening."), or leave the name out for now?

## Files
edit: `(tabs)/_layout.tsx`, `components/tab-bar.tsx`, `components/plus-menu.tsx` (✕ button look),
`(tabs)/index.tsx`, `components/home/header-pills.tsx`, `components/avatar-button.tsx`,
`components/home/growth-section.tsx`, `components/home/next-card.tsx`, `(tabs)/exams.tsx` (shared aurora),
`(tabs)/review-tab.tsx`, `homework.tsx`, `groups.tsx` (transparent background), possibly `lib/settings.ts` +
`app/settings.tsx` (name), CLAUDE.md
