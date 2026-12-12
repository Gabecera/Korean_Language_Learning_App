import { createContext, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// The iPhone's Reduce Transparency and Reduce Motion settings, kept up to date while the app is open.
// Glass turns solid with Reduce Transparency; motion (orb breathing, springs) stops with Reduce Motion.

// The glass test screen can force the solid look without changing the phone setting
export const ForceSolidGlass = createContext(false);

export function useReduceTransparency(): boolean {
  const forced = useContext(ForceSolidGlass);
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOn);
    return () => sub.remove();
  }, []);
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
