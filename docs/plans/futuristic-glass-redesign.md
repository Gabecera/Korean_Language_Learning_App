# Plan: futuristic "liquid glass" look (visual redesign only)

Goal: make the app look like a professional, futuristic, Apple-quality Korean learning app.
**This is a visual redesign. Do not change behavior, data, navigation or any feature.** Everything in
`docs/plans/simple-home-and-add.md` still applies (one primary button per screen, small optional pills, waves,
growth, exams, streak rules). This plan only changes how things look.

Reference: `docs/design/glass/`. **Follow these first (this app restyled): `YourHome2.dc.html` + `YourHome2Light.dc.html`
(Home), `YourReview.dc.html`, `YourListening.dc.html`, `YourWaveDone.dc.html`, `YourExam.dc.html`.** (`YourHome` /
`YourHomeLight` are an older Home; ignore them.) `Main.dc.html`, `Session.dc.html` (listening
card) and `Exam.dc.html` (midterm) are the earlier concept (mint accent): use them for the listening card and exam
screens, but with this app's colors. They are HTML with inline styles: read them for exact sizes, radii, colors,
spacing and layout. Translate to React Native; don't copy HTML.

## The look in one line
Frosted-glass surfaces floating over a soft "aurora" background, one glowing accent, SF Pro type, depth from
blur + light edges + glow instead of solid boxes and borders.

## Tokens (put in `src/constants/colors.ts` / `theme.ts`; no hardcoded colors in screens)

### Dark (the main look)
| Role | Value |
|---|---|
| Background base | `#05060F` |
| Aurora (3 soft blobs behind everything) | indigo `rgba(94,92,230,0.55)` top-left · mint `rgba(48,209,188,0.32)` right · pink `rgba(255,105,180,0.22)` bottom. Each a big radial fade to transparent. Positions vary a little per screen (see reference files). |
| Glass surface | fill `rgba(255,255,255,0.07)`, 1px edge `rgba(255,255,255,0.14)`, top inner highlight `rgba(255,255,255,0.18)`, shadow `0 12 32 rgba(0,0,0,0.35)`, blur 24 |
| Text / secondary / muted | `#F5F6FF` / `rgba(235,235,255,0.62)` / `rgba(235,235,255,0.45)` |
| **Primary button** | keep the app's winter blue `#2C6497` (dark) / `#1F4E79` (light), white text, glow `0 8 28 rgba(64,140,220,0.45)`, 1px light edge |
| Accent (done ✓, highlights) | the app's green `#7CE3A6` (dark) / `#1E9E62` (light) |
| Halo gradient | `#7CE3A6` → `#5B9BE0` (light: `#1E9E62` → `#1F4E79`) |
| Orb | radial: `#C9FFF3` (34% 28%) → `#49D6BC` 30% → `#3346C4` 72% → `#150F45`, outer glow `0 0 60 rgba(111,242,214,0.45)` |
| Streak flame | `#FFB86B` / inner `#FFE2A8` |
| Amber (exam "+5 min") | text `#FFD08A` on `rgba(255,184,107,0.16)` |
| Boss / foe health | `#FF7A8A` |

### Light ("light glass" on the existing sage light mode)
Keep the sage page and winter-blue button already in the app, but make surfaces glass:
| Role | Value |
|---|---|
| Background | the current sage page color, plus two very faint aurora blobs (white `rgba(255,255,255,0.6)` top-left, mint `rgba(111,242,214,0.18)` bottom-right) |
| Glass surface | fill `rgba(255,255,255,0.45)`, edge `rgba(255,255,255,0.7)`, shadow `0 8 24 rgba(20,40,30,0.10)`, blur 24 |
| Text | keep current light text colors |
| Accent | keep the current winter-blue button `#1F4E79` and green `#1E9E62` |

### Type
System font (SF Pro / Apple SD Gothic Neo for Korean). Titles 34 bold, tracking −0.5. Section labels 12 semibold
UPPERCASE with +0.4 tracking at muted color ("NEXT · WAVE 2"). Big numbers 46 bold, tracking −1.

### Shape
Cards radius 22–34 (`borderCurve: 'continuous'`). Buttons are capsules (height 54, radius 27). Round icon buttons
40 (header) and 64 (+ button, tab bar height).

### Decisions in Part 1 (the design files win over the table above)
- Dark aurora: 3rd blob is winter blue `rgba(44,100,151,0.45)` at 50% 100% (not pink). Light aurora has 3 blobs: white .65 (18% 8%), mint `rgba(111,242,214,0.22)` (88% 34%), blue `rgba(31,78,121,0.20)` (50% 100%).
- Light glass: edge `rgba(255,255,255,0.75)`, top highlight .9, shadow `0 8 24 rgba(20,40,30,0.12)`.
- Dark text: secondary `rgba(235,235,255,0.64)`, labels `0.5`.
- Orb: `#D6FFE8` → `#7CE3A6` 30% → `#2C6497` 74% → `#0E1C3A` at 34% 28%, glow `0 0 50 rgba(124,227,166,0.45)`.
- Light-mode button stays `#1F4E79` (the file shows `#2C6497`).
- `Halo` not built (optional, unused for now).

## Shared components (build these first, then reuse everywhere)
1. **`AuroraBackground`**: full-screen base color + the 3 blobs. Use `experimental_backgroundImage` radial
   gradients (New Arch) or absolutely positioned large circles with heavy blur. Static, no animation (optional:
   blobs drift very slowly, off when Reduce Motion is on).
2. **`Glass`** (card/pill/round button): `GlassView` from `expo-glass-effect` where available (iOS 26 Liquid
   Glass), else `BlurView` from `expo-blur` (intensity about 40, tint dark/light) + the fill, edge and highlight
   above. **When Reduce Transparency is on** (`AccessibilityInfo.isReduceTransparencyEnabled`), use a solid
   surface (`#171A2C` dark / `#F2F6F2` light) instead.
3. **`GlowButton`**: the one primary button: accent capsule with soft glow, optional leading SF Symbol
   (`play.fill`). Pressed: scale 0.97 + light haptic.
4. **`Halo`** (optional, Home doesn't use it now): a COMPLETE gradient ring around the companion (react-native-svg or Skia): a thin 3pt line at
   about 55% opacity plus a soft 12pt glow at 10%. It is decoration, **not a progress ring: it never shows a gap
   or a fill amount**. (Gabe removed the next-level bar because seeing "not finished yet" every time the app opens
   felt bad. Never show progress toward the next stage on Home: no bar, no partial ring, no "35 to Sprout".)
5. **`Orb`**: the glowing sphere (radial gradient + glow + inner shadow). Used for the home memory orb and the
   listening card's play button.

## Screens (match the reference files)
- **Tab bar** (`components/tab-bar.tsx`): glass pill (height 64) + separate 64 glass circle for +. Selected tab
  = brighter glass chip behind icon + label. SF Symbols for icons.
- **Home = "take 2"** (`YourHome2.dc.html` dark, `YourHome2Light.dc.html` light; these REPLACE `YourHome` /
  `YourHomeLight`, which are the older boxed version). It must feel like a home, not a list of cards:
  1. Top row: small date (muted) on the left · streak glass pill (🔥 + days) · avatar glass circle.
  2. **Greeting** (title, 30 bold): by time of day: 좋은 아침이에요 (5–11), 좋은 오후예요 (12–17), 좋은 저녁이에요
     (18–4), + ", 게이브" (the user's Korean name from settings; fall back to no name). Under it, muted: "Good evening,
     Gabe. Your garden is waiting." (English matches the time of day.)
  3. **The garden is the hero, NOT in a card**: the existing watering scene (`components/home/watering.tsx`,
     unchanged logic: can with tonight's drops, the pour, soil bands that turn wet, the plant) drawn about 1.4× bigger,
     floating over a soft radial glow, standing on a subtle glass "platform" ellipse.
  4. Right under it, centered: stage name (no "1 of 5"), "15 words remembered" + glass "+3 today" chip,
     "2 of 3 waves watered". No progress toward the next stage.
  5. **"UP NEXT" glass card anchored just above the tab bar** (label UP NEXT, title, detail, GlowButton
     "Continue"). The Done state uses the same anchored card (수고했어요! + small optional pills).
  On small screens the garden scales down so nothing overlaps the Up Next card.
- **Review session / listening card** (`YourListening.dc.html`; keep every feature of `review.tsx`): glass Close circle
  + group name in a glass pill; wave progress bar (one part per wave, sized by count: done waves = green with glow,
  current wave fills in drop-blue, later waves = glass track; **no red**) + "7 / 21"; the wave line ("Wave 2 · Quick
  check · one answer each · 7 left") in drop-blue. Audio side: ONE big glass card with the **sound wave** (bars;
  the part already played lights up green while audio plays, animated with the real playback position if easy,
  otherwise a simple left-to-right sweep) and the **Orb play button** (green → winter-blue sphere with a speaker
  symbol) replacing the 🔊 emoji, "Tap to play again", glass 1× / 0.75× chips (selected = brighter glass). Then
  "Guess the written form", a glass text field ("들은 단어를 써 보세요") and the GlowButton "Flip". Written side: same
  glass system (word big, glass Replay chip, glass example card, Hint/Real speech/Report as small glass pills with
  SF Symbols instead of emoji, SRS buttons as glass capsules). Correct = green edge + glow; wrong = amber edge.
- **Exam details page** (`YourExam.dc.html`; NEW screen from `simple-home-and-add.md` screens 25/26, opened by tapping
  the exam pill): back circle, "중간고사 · Midterm" + date and units, glowing green "On track for 95%" card (amber
  "+5 min tonight" version when short), glass **goal-vs-you chart** (words ready count; solid green "You" line with
  a soft area fade and a dot on today, dotted forecast, dashed muted goal path), glass gear row (Shield earned =
  green circle with glow; Helmet / Sword = dashed outlines), glass "Still shaky" list. Use react-native-svg for
  the chart.
- **Everything else** (Review tab, Homework, Groups, add sheets, + menu, wave moments, done states): same
  system: Aurora background, Glass cards/rows, GlowButton for the one primary action, glass pills for optional
  actions. Sheets: glass sheet over a dimmed + blurred screen.

## Motion (subtle, Apple-like)
Springs, not linear. Cards fade + rise 8pt on appear (stagger 40ms). The halo fades in with a soft glow when Home opens.
Orb has a very slow breathing glow (3s) only while audio plays. All motion off with Reduce Motion.

## Quality bar
- Text contrast ≥ 4.5:1 on glass in both modes (check the muted text especially).
- Touch targets ≥ 44pt. No emoji as icons: SF Symbols (`expo-symbols`).
- Test on the iPhone 15 Pro in both Dark and Light, with Reduce Transparency and Reduce Motion on and off.
- Performance: blur is expensive; don't nest blurs, and don't put BlurView inside long FlatList rows (use the
  solid glass fill there).

## Build order (one part at a time, plan mode, show me before each)
1. Tokens + `AuroraBackground`, `Glass`, `GlowButton`, `Halo`, `Orb` (with a test screen if needed).
2. Tab bar + Home (take 2).
3. Review session / listening card (`YourListening.dc.html`) + end-of-wave moment (`YourWaveDone.dc.html`: same watering scene, bigger, inside a glass panel; drops row; chips; one GlowButton).
4. Review tab, Homework, Groups.
5. Add sheets + menu, the exam details page with the graph (`YourExam.dc.html`), settings/progress.
6. Light mode pass + accessibility pass (Reduce Transparency, Reduce Motion, contrast).
