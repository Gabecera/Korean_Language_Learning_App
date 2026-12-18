import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';

import { currentPath, nav } from './nav';
import { nextHref, today } from './today';
import { viewing } from './viewer/state';

// One daily reminder, as local notifications only: no push token, no server.
// Nothing here runs while a bot's phone is open (viewing()).

// Our notifications carry this in `data`; test = Developer tools → Send a test reminder
type Data = { reminder: true; test?: boolean };
const dataOf = (n: Notifications.Notification): Data | null => {
  const d = n.request.content.data as Partial<Data> | null;
  return d?.reminder ? (d as Data) : null;
};

// iOS shows its permission prompt only the first time; after a No this just says false
export async function askPermission(): Promise<boolean> {
  const now = await Notifications.getPermissionsAsync();
  if (now.granted) return true;
  return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
}

// ---------- A tap on a reminder ----------
// The same tap can arrive twice (the listener and "last response", or again after the app reloads), so the
// last one handled is remembered on the phone.
const TAPPED_KEY = 'reminder.tapped';
// Screens a tap must not cover: you're already studying (or about to save something)
const BUSY = ['/review', '/mastery', '/write', '/quiz-misses', '/trophy', '/choose-companion'];

function handleTap(response: Notifications.NotificationResponse) {
  const n = response.notification;
  if (!dataOf(n) || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const key = `${n.request.identifier}|${n.date}`;
  if (localStorage.getItem(TAPPED_KEY) === key) return;
  localStorage.setItem(TAPPED_KEY, key);
  Notifications.clearLastNotificationResponse();
  openNext();
}

// The same thing as Home's Continue. No study block waiting (done, an exam to mark, a warm-up, no words yet) = Home
function openNext() {
  const path = currentPath().split('?')[0];
  if (BUSY.includes(path)) return;
  const { next } = today();
  const studies = next.kind === 'homework' || next.kind === 'wave' || next.kind === 'catchup' || next.kind === 'early' || next.kind === 'new';
  const href = studies ? nextHref(next) : null;
  if (href) return nav.push(href);
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/');
}

// Called once by the root layout when the screens are ready. Returns the cleanup.
export function startReminders(): () => void {
  if (viewing()) return () => {};
  // App open: only a test reminder shows a banner (a real one would interrupt you)
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const show = !!dataOf(n)?.test;
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
  const sub = Notifications.addNotificationResponseReceivedListener(handleTap);
  // The app was closed: the tap that opened it. Home appears first (it may open a trophy or the companion choice)
  const timer = setTimeout(() => {
    const last = Notifications.getLastNotificationResponse();
    if (last) handleTap(last);
  }, 700);
  return () => { sub.remove(); clearTimeout(timer); };
}

// ---------- Developer tools ----------
export async function sendTestReminder(): Promise<boolean> {
  if (viewing() || !(await askPermission())) return false;
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Test reminder', body: 'Tap me: the same as Continue on Home.', sound: true, data: { reminder: true, test: true } satisfies Data },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 10 },
  });
  return true;
}
