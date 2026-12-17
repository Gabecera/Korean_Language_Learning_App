// The app's one font: Pretendard (assets/fonts/pretendard, SIL Open Font License, see OFL.txt there).
// Loaded in src/app/_layout.tsx with expo-font, so it works offline. These names are the files'
// PostScript names, so they also work once the fonts are built into the app (expo-font plugin, app.json).
//
// Every piece of text takes its family, size and line height from here. The shared Text component
// (components/ui/text.tsx) also turns any leftover fontWeight into the right Pretendard file.
// Line heights are at least 1.25 × the size (Pretendard itself needs ~1.2), so Korean letters are never
// cut at the top or bottom, also with Larger Text (iOS scales the line height together with the size).
export const font = {
  regular: 'Pretendard-Regular',
  medium: 'Pretendard-Medium',
  semibold: 'Pretendard-SemiBold',
  bold: 'Pretendard-Bold',
} as const;

// The family for a fontWeight: 400 Regular, 500 Medium, 600 SemiBold, 700 and 800 Bold
export function fontFor(weight: string | number | undefined): string {
  switch (String(weight ?? '400')) {
    case '500':
    case 'medium':
      return font.medium;
    case '600':
    case 'semibold':
      return font.semibold;
    case '700':
    case '800':
    case '900':
    case 'bold':
    case 'heavy':
    case 'black':
      return font.bold;
    default:
      return font.regular;
  }
}

// The text styles. Gabe's six (word, title, button, sentence, body, label), then a few extras for
// the sizes the app needs that aren't one of those.
export const textStyle = {
  /** The Korean word on a card */
  word: { fontFamily: font.bold, fontSize: 40, lineHeight: 52 },
  /** Screen titles and the greeting */
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 36 },
  /** Main buttons (GlowButton) */
  button: { fontFamily: font.bold, fontSize: 17, lineHeight: 22 },
  /** Korean sentences: 1.5 × line height */
  sentence: { fontFamily: font.regular, fontSize: 20, lineHeight: 30 },
  /** Normal text */
  body: { fontFamily: font.regular, fontSize: 17, lineHeight: 24 },
  /** Small labels */
  label: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },

  // Extras
  /** Detail lines under a row or card ("about 1 min"): the label size, Regular */
  note: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  /** Secondary text, row details, chips (was 14–16) */
  small: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  /** A Korean sentence at the small size: 1.5 × line height */
  sentenceSmall: { fontFamily: font.regular, fontSize: 15, lineHeight: 23 },
  /** Fine print, tags, chart labels (was 9–12) */
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 16 },
  /** Section headings, card titles (was 18–26) */
  heading: { fontFamily: font.bold, fontSize: 22, lineHeight: 28 },
  /** Big numbers (was 46) */
  number: { fontFamily: font.bold, fontSize: 46, lineHeight: 56, letterSpacing: -1 },
} as const;

/** One-off big sizes (emoji in scenes, the trophy %), with a line height that fits Korean */
export const display = (size: number) => ({ fontFamily: font.bold, fontSize: size, lineHeight: Math.round(size * 1.25) });

// The older names (glass redesign), now on the scale above
export const typography = {
  title: { ...textStyle.title, letterSpacing: -0.5 },
  greeting: { ...textStyle.title, letterSpacing: -0.5 },
  label: { ...textStyle.label, letterSpacing: 0.4, textTransform: 'uppercase' }, // + color: c.muted
  bigNumber: textStyle.number,
} as const;
