import { useColorScheme } from 'react-native';

// The app's colors (docs/plans/simple-home-and-add.md, "Look"). Dark is the design's main look;
// light is "warm paper" (plan doc, Light mode) on a sage background: light-sage cards with soft shadows
// instead of borders, a coral-peach button, a dark + button.
export const palette = {
  light: {
    ink: '#1F1B16',          // main text (and old-style dark buttons)
    background: '#C9DECD',   // sage (Gabe, Dec 12; was latte #F2E8DC, plan doc cream #FBF7F2)
    textSecondary: '#6E655C',
    muted: '#A39A90',        // tab labels, small notes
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
  },
  dark: {
    ink: '#F4F4F5',
    background: '#121316',
    textSecondary: '#A1A1AA',
    muted: '#6B6B73',
    border: '#34353A',
    surface: '#1D1E22',
    raised: '#26272C',
    onInk: '#121316',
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
  },
};

export type Theme = typeof palette.light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? palette.dark : palette.light;
}

// A card: bordered in dark mode, white with a soft warm shadow (no border) in light mode
export function cardStyle(c: Theme) {
  const light = c === palette.light;
  return {
    backgroundColor: c.surface, borderRadius: radius.card, borderCurve: 'continuous',
    borderWidth: light ? 0 : 1, borderColor: c.border,
    boxShadow: light ? '0 1px 2px rgba(60,40,20,0.06), 0 6px 16px rgba(60,40,20,0.07)' : undefined,
  } as const;
}
export const BAR_SHADOW_LIGHT = '0 2px 10px rgba(60,40,20,0.10)';

// Corner radii from the design
export const radius = { button: 18, card: 24, pill: 34 } as const;

// The one filled button on a screen: deep winter blue, 56pt tall. Use with a Pressable; text style = primaryText.
export function primaryButton(c: Theme, disabled = false) {
  return {
    height: 56, borderRadius: radius.button, borderCurve: 'continuous', backgroundColor: c.primary,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, opacity: disabled ? 0.45 : 1,
  } as const;
}
export function primaryText(c: Theme) {
  return { fontSize: 17, fontWeight: '600', color: c.onPrimary } as const;
}
