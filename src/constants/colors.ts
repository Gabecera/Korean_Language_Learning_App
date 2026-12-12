import { useColorScheme } from 'react-native';

// The app's colors (docs/plans/simple-home-and-add.md, "Look"). Dark is the design's main look;
// light is the same idea on a white background, with a darker green so it reads on white.
export const palette = {
  light: {
    ink: '#18181B',          // main text (and old-style dark buttons)
    background: '#F6F6F7',
    textSecondary: '#5F5F67',
    muted: '#9A9AA2',        // tab labels, small notes
    border: '#E2E2E6',
    surface: '#FFFFFF',      // cards
    raised: '#ECECEF',       // selected tab, round buttons, chips
    onInk: '#FFFFFF',        // text on ink buttons
    onInkMuted: '#AEAEB2',   // secondary text on dark cards
    accent: '#1F9D5B',       // green labels and icons
    primary: '#E8C2AC',      // the one filled button on a screen (peach)
    onPrimary: '#1A1A1A',    // text on it
    success: '#1E8E4E',
    error: '#C93434',
    warning: '#B26A00',      // review wave 2 (once tricky)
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
    accent: '#7CE3A6',
    primary: '#E8C2AC',
    onPrimary: '#1A1A1A',
    success: '#3DD07A',
    error: '#FF6B6B',
    warning: '#F2B33D',
  },
};

export type Theme = typeof palette.light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? palette.dark : palette.light;
}

// Corner radii from the design
export const radius = { button: 18, card: 24, pill: 34 } as const;

// The one filled button on a screen: peach, 56pt tall. Use with a Pressable; text style = primaryText.
export function primaryButton(c: Theme, disabled = false) {
  return {
    height: 56, borderRadius: radius.button, borderCurve: 'continuous', backgroundColor: c.primary,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, opacity: disabled ? 0.45 : 1,
  } as const;
}
export function primaryText(c: Theme) {
  return { fontSize: 17, fontWeight: '600', color: c.onPrimary } as const;
}
