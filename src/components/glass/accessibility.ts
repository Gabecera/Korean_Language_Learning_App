import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

// The iPhone's Reduce Transparency and Reduce Motion settings, kept up to date while the app is open.
// Glass turns solid with Reduce Transparency; motion (orb breathing, springs) stops with Reduce Motion.

// The glass test screen can force the solid look without changing the phone setting
export const ForceSolidGlass = createContext(false);

// Reduce Transparency, read once for the whole app (useTheme() reads it in every component, so it
// mustn't add a listener per component)
let transparencyOff = false;
const listeners = new Set<() => void>();
const setTransparencyOff = (on: boolean) => {
  transparencyOff = on;
  listeners.forEach((l) => l());
};
void AccessibilityInfo.isReduceTransparencyEnabled().then(setTransparencyOff);
AccessibilityInfo.addEventListener('reduceTransparencyChanged', setTransparencyOff);
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const read = () => transparencyOff;

export function useReduceTransparency(): boolean {
  const forced = useContext(ForceSolidGlass);
  const on = useSyncExternalStore(subscribe, read);
  return forced || on;
}

export function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => sub.remove();
  }, []);
  return on;
}
