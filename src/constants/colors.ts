import { useColorScheme } from 'react-native';

// Same palette as the Figma light/dark screens
export const palette = {
  light: {
    ink: '#1C1C1E',          // text, primary buttons
    background: '#FFFFFF',
    textSecondary: '#6B6B70',
    border: '#D1D1D6',
    surface: '#F2F2F7',      // cards
    onInk: '#FFFFFF',        // text on primary buttons
    onInkMuted: '#AEAEB2',   // secondary text on dark cards
    success: '#1E8E4E',
    error: '#C93434',
    warning: '#B26A00',     // review wave 2 (once tricky)
  },
  dark: {
    ink: '#F2F2F7',
    background: '#121214',
    textSecondary: '#A1A1A6',
    border: '#3A3A3C',
    surface: '#242426',
    onInk: '#121214',
    onInkMuted: '#636366',
    success: '#3DD07A',
    error: '#FF6B6B',
    warning: '#F2B33D',
  },
};

export type Theme = typeof palette.light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? palette.dark : palette.light;
}
