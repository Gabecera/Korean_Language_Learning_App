import { useState } from 'react';
import { usePreventRemove } from 'expo-router';

import { nav } from '../lib/nav';

// "Leave without saving?" for a screen with unsaved changes. ask(leave) shows the question and calls leave() if you go.
// close = what ✕ does: it asks before going back, because a blocked nav.back() would try again by closing every
// modal (lib/nav.ts) and so ask twice. Swiping the screen down is caught by usePreventRemove.
// leaveNow = go back without asking (after Save or Delete).
export function useLeaveGuard(dirty: boolean, ask: (leave: () => void) => void): { close: () => void; leaveNow: () => void } {
  const [leaving, setLeaving] = useState(false);
  const on = dirty && !leaving;
  const letGo = usePreventRemove(on, ({ repeat }) => ask(() => { setLeaving(true); repeat(); }));
  const leaveNow = () => {
    if (on) { setLeaving(true); letGo(); }
    nav.back();
  };
  return { close: () => { if (on) ask(leaveNow); else nav.back(); }, leaveNow };
}
