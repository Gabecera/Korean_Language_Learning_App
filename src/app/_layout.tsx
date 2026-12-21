import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { useEffect } from 'react';
import { audioModeReady } from '../lib/audio-mode';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { setCurrentPath } from '@/lib/nav';
import { startReminders } from '@/lib/reminder';
import { palette } from '@/constants/colors';
import { startHanjaPrefetch } from '@/lib/hanja';
import { startSync } from '@/lib/sync';
import { trimSavedAudio } from '@/lib/server-audio';
import { startDevCheck } from '@/lib/dev';
import { recoverInterruptedRestore } from '@/lib/restore';
import { CaptchaHost } from '@/components/captcha-host';
import { startMasteryPrep } from '@/lib/mastery';
import { viewing } from '@/lib/viewer';
import { ViewerBanner } from '@/components/viewer-banner';
import '@/lib/tonight-summary'; // notes every answer for "What tonight did"
import '@/lib/course-plan'; // registers each course's Target recall with the scheduler (study schedule Batch 6)

SplashScreen.preventAutoHideAsync();

// Navigation backgrounds = the app's colors, so there's no off-color flash behind screens
const navDark = { ...DarkTheme, colors: { ...DarkTheme.colors, background: palette.dark.background, card: palette.dark.surface, border: palette.dark.border } };
const navLight = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: palette.light.background, card: palette.light.surface, border: palette.light.border } };

// The tabs always sit under any screen: after a reload (opening or closing a bot's phone) Expo Go reopens
// the last screen, e.g. Developer tools, and without this it had nothing under it, so ✕ couldn't close it
export const unstable_settings = { anchor: '(tabs)' };

// Pretendard, the app's one font (constants/typography.ts). Bundled with the app, so it loads offline.
const FONTS = {
  'Pretendard-Regular': require('../../assets/fonts/pretendard/Pretendard-Regular.otf'),
  'Pretendard-Medium': require('../../assets/fonts/pretendard/Pretendard-Medium.otf'),
  'Pretendard-SemiBold': require('../../assets/fonts/pretendard/Pretendard-SemiBold.otf'),
  'Pretendard-Bold': require('../../assets/fonts/pretendard/Pretendard-Bold.otf'),
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  // The splash stays up until the fonts are ready, so text never flashes in the system font.
  // If they fail to load, the app still opens (in the system font).
  const [fontsLoaded, fontError] = useFonts(FONTS);
  // Signs in (anonymously the first time) and backs up your words in the background
  useEffect(() => {
    // A simulator bot's phone is open (Developer tools → Open bot's phone): no sync, no restore, no
    // lookups or clip requests, no dev-account check. Nothing reaches Supabase (lib/viewer).
    if (viewing()) {
      void audioModeReady();
      return;
    }
    void recoverInterruptedRestore().finally(startSync); // a restore cut short goes back to this phone's login first
    void trimSavedAudio(); // once: cuts the silence before the voice in recordings already on the phone
    startHanjaPrefetch(); // looks up hanja for hints in the background, so they work offline
    startMasteryPrep(); // makes clips for today's real-speech checks ahead of time
    void audioModeReady(); // play even on silent; set now so the first card's word isn't held back
    startDevCheck(); // developer tools only for the developer's account (lib/dev.ts)
  }, []);
  // Tells the double-tap guard (lib/nav.ts) which screen is showing
  const pathname = usePathname();
  useEffect(() => {
    setCurrentPath(pathname);
  }, [pathname]);
  // Taps on the daily reminder, also the one that opened the app (once the screens are there)
  const ready = fontsLoaded || !!fontError;
  useEffect(() => (ready ? startReminders() : undefined), [ready]);
  if (!ready) return null;
  return (
    <ThemeProvider value={colorScheme === 'dark' ? navDark : navLight}>
      <AnimatedSplashOverlay />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="review" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="add-words" options={{ presentation: 'modal' }} />
        <Stack.Screen name="tonight" />
        <Stack.Screen name="group/[id]" />
        <Stack.Screen name="set/[id]" />
        <Stack.Screen name="edit-word" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="haeyo-forms" options={{ presentation: 'modal' }} />
        <Stack.Screen name="progress" options={{ presentation: 'modal' }} />
        <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
        <Stack.Screen name="add/[kind]" options={{ presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [0.92] }} />
        <Stack.Screen name="cram" options={{ presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [0.5] }} />
        <Stack.Screen name="course-settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="hints" options={{ presentation: 'modal' }} />
        <Stack.Screen name="exam" options={{ presentation: 'modal' }} />
        <Stack.Screen name="exam-start" options={{ presentation: 'modal' }} />
        <Stack.Screen name="mock-test" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="free-play" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="listen" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="tricky" options={{ presentation: 'modal' }} />
        <Stack.Screen name="quiz-misses" options={{ presentation: 'modal' }} />
        <Stack.Screen name="event" options={{ presentation: 'modal' }} />
        <Stack.Screen name="mastery" options={{ presentation: 'modal' }} />
        <Stack.Screen name="write" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="writing-tips" options={{ presentation: 'modal' }} />
        <Stack.Screen name="writing" options={{ presentation: 'modal' }} />
        <Stack.Screen name="youglish-test" options={{ presentation: 'modal' }} />
        <Stack.Screen name="exam-details" />
        <Stack.Screen name="exam-plan" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="glass-test" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="training-test" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="wave-moment-test" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="third-miss-test" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="dev-tools" options={{ presentation: 'modal' }} />
        <Stack.Screen name="dev-reports" options={{ presentation: 'modal' }} />
        <Stack.Screen name="choose-companion" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="trophy" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
      </Stack>
      <CaptchaHost />
      <ViewerBanner />
    </ThemeProvider>
  );
}
