import { useColorScheme } from 'react-native';
import { useReduceTransparency } from '../components/glass/accessibility';

// The app's colors (docs/plans/simple-home-and-add.md, "Look"; glass tokens from
// docs/plans/futuristic-glass-redesign.md and the HTML files in docs/design/glass/).
// Dark is the main look: near-black with an aurora behind frosted glass. Light keeps the sage page,
// winter-blue button and text colors, with whitish glass on top.
// Older solid keys (surface, border, raised…) stay until each screen moves to glass.

// One aurora blob: a radial fade from `color` at (x%, y%) to transparent at `fade`%
export type AuroraBlob = { x: number; y: number; color: string; fade: number };

export const palette = {
  light: {
    ink: '#1F1B16',          // main text (and old-style dark buttons)
    background: '#C9DECD',   // sage (Gabe, Dec 12; was latte #F2E8DC, plan doc cream #FBF7F2)
    textSecondary: '#454B47', // Part 6a: darker for contrast (was #6E655C, 4.0:1)
    muted: '#565D58',        // tab labels, small notes (Part 6a: was #A39A90, 2:1 on sage)
    border: '#E6DACB',       // outlines on older screens; new cards use shadows instead
    hairline: '#EFE6DC',     // lines between rows inside a card
    surface: '#DEEDE0',      // cards: light sage
    raised: '#F3ECE4',       // selected tab, chips
    onInk: '#FFFFFF',        // text on ink buttons
    onInkMuted: '#AEA59B',   // secondary text on dark cards
    accent: '#1E9E62',       // green labels, ✓
    chipBg: '#E3F5EA',       // green chips ("+3 today")
    chipText: '#14794A',
    primary: '#1F4E79',      // the one filled button: deep winter blue (Gabe, Dec 12; was indigo, coral-peach)
    onPrimary: '#FFFFFF',
    plus: '#1F1B16',         // the round + : the one dark anchor on the light screen
    onPlus: '#FFFFFF',
    stage: '#E4F4EA',        // panel behind the plant (mint)
    dropFull: '#4AA8F0',
    dropEmpty: '#C9BFB3',
    success: '#1E9E62',
    error: '#C93434',
    warning: '#9A5B00',      // review wave 2 (once tricky)
    // Glass (redesign): whitish frosted surfaces over the sage page
    glassFill: 'rgba(255,255,255,0.45)',
    glassEdge: 'rgba(255,255,255,0.75)',
    glassShadow: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 8px 24px rgba(20,40,30,0.12)',
    glassSolid: '#F2F6F2',   // Reduce Transparency: no blur, solid surface
    glassChip: 'rgba(255,255,255,0.75)', // selected pill / tab
    auroraBase: '#C9DECD',
    aurora: [
      { x: 18, y: 8, color: 'rgba(255,255,255,0.65)', fade: 46 },
      { x: 88, y: 34, color: 'rgba(111,242,214,0.22)', fade: 42 },
      { x: 50, y: 100, color: 'rgba(31,78,121,0.20)', fade: 50 },
    ] as AuroraBlob[],
    glow: '0 8px 24px rgba(31,78,121,0.35)', // under the GlowButton
    flame: '#F08A2C',
    flameInner: '#FFC46B',
    // "amber" is a name only since Dec 15: Gabe doesn't like orange, so warnings are a calm slate blue
    amberText: '#3A4763',
    amberBg: '#E3E8F2',
    foe: '#C93A4C',
    drop: '#4AA8F0',
    // Exam projections (Exams tab): "on track" green, "a little short" amber (never red)
    good: '#1E8A52',
    goodBg: 'rgba(30,138,82,0.12)',
    goodEdge: 'rgba(30,138,82,0.35)',
    goodText: '#155C37',
    onGood: '#FFFFFF',       // icon on a filled `good` circle (earned gear)
    amberLine: '#56647F',
    amberEdge: 'rgba(58,71,99,0.30)',
    // Exam milestones (quiz diamonds) reached: blue, so they stand apart from the green You line (Dec 14)
    milestone: '#2A6CAB',
    milestoneText: '#1C4F80',
    milestoneBg: 'rgba(42,108,171,0.12)',
    milestoneEdge: 'rgba(42,108,171,0.35)',
    // Exam chart: the minutes slider's line and its % labels (slate since Dec 15: grade colors took violet)
    boostLine: '#4A5468',
    // Milestones not reached (Dec 15: was amber; Gabe didn't like orange for missed quizzes)
    missLine: '#B23A7A',
    missText: '#8C2A5E',
    missBg: 'rgba(178,58,122,0.12)',
    missEdge: 'rgba(178,58,122,0.35)',
    // Letter grades (Dec 15), by what they mean: C dusty lavender (passing; not mustard, teal looked like A+, bright purple was too bold), B lime (good), A green (the goal), A+ blue (top)
    gradeC: '#76699A',
    gradeB: '#5C7A00',
    gradeA: '#1E8A52',
    gradeAPlus: '#2A6CAB',
    onGrade: '#FFFFFF',
    boostText: '#333B4D',
    chartGrid: 'rgba(31,40,34,0.10)',
    waveIdle: 'rgba(31,40,34,0.18)',   // sound wave bars not played yet
    // Progress's THIS WEEK card (Batch 6): light green = your last session, yellow = daily goal, blue = catch-up pace
    goodLight: '#8FD9AE',
    goodNew: '#5CC98A',   // exam charts: the newest change on the You line (lighter than good, flashes once)
    goalLine: '#8A6A00',
    catchUpLine: '#1F6FB8',
    // THIS WEEK actions (Batch 6c): muted, clearly different from each other
    actHomework: '#2F7A55',
    actReviews: '#3F6A9E',
    actCram: '#A2552F',
    actExtra: '#76579A',
  },
  dark: {
    ink: '#F5F6FF',
    background: '#05060F',
    textSecondary: 'rgba(235,235,255,0.64)',
    muted: 'rgba(235,235,255,0.5)',
    border: '#34353A',
    surface: '#1D1E22',
    raised: '#26272C',
    onInk: '#05060F',
    onInkMuted: '#6B6B73',
    hairline: '#34353A',
    accent: '#7CE3A6',
    chipBg: 'rgba(124,227,166,0.14)',
    chipText: '#7CE3A6',
    primary: '#2C6497',      // deep winter blue, a touch brighter so it stands out on near-black (was peach #E8C2AC)
    onPrimary: '#FFFFFF',
    plus: '#26272C',
    onPlus: '#F4F4F5',
    stage: 'transparent',    // dark mode: a soft green glow instead of a panel
    dropFull: '#7CC4F2',
    dropEmpty: '#6B6B73',
    success: '#3DD07A',
    error: '#FF6B6B',
    warning: '#F2B33D',
    // Glass (redesign, YourHome2.dc.html): frosted surfaces over the aurora
    glassFill: 'rgba(255,255,255,0.07)',
    glassEdge: 'rgba(255,255,255,0.14)',
    glassShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 12px 32px rgba(0,0,0,0.35)',
    glassSolid: '#171A2C',   // Reduce Transparency: no blur, solid surface
    glassChip: 'rgba(255,255,255,0.14)', // selected pill / tab
    auroraBase: '#05060F',
    aurora: [
      { x: 18, y: 8, color: 'rgba(94,92,230,0.55)', fade: 46 },   // indigo, top left
      { x: 88, y: 34, color: 'rgba(48,209,188,0.30)', fade: 42 },  // teal, right
      { x: 50, y: 100, color: 'rgba(44,100,151,0.45)', fade: 50 }, // winter blue, bottom
    ] as AuroraBlob[],
    glow: '0 8px 28px rgba(64,140,220,0.45)',
    flame: '#FFB86B',
    flameInner: '#FFE2A8',
    amberText: '#D7DEF0',
    amberBg: 'rgba(180,195,225,0.14)',
    foe: '#FF7A8A',
    drop: '#7CC4F2',
    // Exam projections (YourExam.dc.html)
    good: '#7CE3A6',
    goodBg: 'rgba(124,227,166,0.14)',
    goodEdge: 'rgba(124,227,166,0.38)',
    goodText: '#C9FFE0',
    onGood: '#04201A',
    amberLine: '#AEBBD8',
    amberEdge: 'rgba(180,195,225,0.40)',
    milestone: '#8EC5FF',
    milestoneText: '#D6EAFF',
    milestoneBg: 'rgba(142,197,255,0.14)',
    milestoneEdge: 'rgba(142,197,255,0.40)',
    boostLine: '#D5DAE6',
    missLine: '#F29AC8',
    missText: '#FFD3EA',
    missBg: 'rgba(242,154,200,0.14)',
    missEdge: 'rgba(242,154,200,0.40)',
    gradeC: '#B8AED6',
    gradeB: '#C5E46A',
    gradeA: '#7CE3A6',
    gradeAPlus: '#8EC5FF',
    onGrade: '#05060F',
    boostText: '#EEF1F7',
    chartGrid: 'rgba(255,255,255,0.08)',
    waveIdle: 'rgba(255,255,255,0.22)',
    goodLight: 'rgba(124,227,166,0.45)',
    goodNew: '#C9FFE0',
    goalLine: '#F5D547',
    catchUpLine: '#7CC4F2',
    actHomework: '#5DB98A',
    actReviews: '#7EA6DC',
    actCram: '#E0976B',
    actExtra: '#B49AD9',
  },
};

export type Theme = typeof palette.light;

// With Reduce Transparency on (or the Glass test screen's switch), every glass surface is solid and
// the aurora is off, in every screen: rows and chips that use glassFill / glassChip directly too.
const solid = {
  light: { ...palette.light, glassFill: palette.light.glassSolid, glassChip: '#FFFFFF', aurora: [] as AuroraBlob[] },
  dark: { ...palette.dark, glassFill: palette.dark.glassSolid, glassChip: '#262A40', aurora: [] as AuroraBlob[] },
};

export function useTheme(): Theme {
  const dark = useColorScheme() === 'dark';
  return useReduceTransparency() ? (dark ? solid.dark : solid.light) : dark ? palette.dark : palette.light;
}

// Corner radii from the design (glass: cards 30, capsule buttons 27, round 40pt buttons 20)
export const radius = { button: 18, card: 24, pill: 34, glassCard: 30, capsule: 27, round: 20 } as const;

// Type scale (redesign): system font (SF Pro; Korean in Apple SD Gothic Neo)
export const typography = {
  title: { fontSize: 34, fontWeight: '700', letterSpacing: -0.5 },
  greeting: { fontSize: 30, fontWeight: '700', letterSpacing: -0.5 },
  label: { fontSize: 12, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' }, // + color: c.muted
  bigNumber: { fontSize: 46, fontWeight: '700', letterSpacing: -1 },
} as const;
