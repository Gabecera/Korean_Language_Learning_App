import { supabase } from './supabase';

// Developer tools (Settings → Developer tools, test switches) are for the developer's account only.
// On: a development build (Expo dev server), or an account whose Supabase app_metadata has dev = true.
// app_metadata can only be changed on the server (SQL Editor), never by the app, so other users can't
// turn it on. The answer is kept on the phone so it also works offline.
const KEY = 'dev.account';

export const isDev = (): boolean => __DEV__ || localStorage.getItem(KEY) === '1';

// Asks Supabase for the signed-in user (fresh from the server, not the saved token). Offline = keep
// the last answer.
export async function checkDevAccount(): Promise<void> {
  if (!supabase) return;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) return;
    if (data.user?.app_metadata?.dev === true) {
      localStorage.setItem(KEY, '1');
      // The saved login was made before the flag: get a new one, so Supabase (RLS) sees it too
      const { data: s } = await supabase.auth.getSession();
      if (s.session && s.session.user.app_metadata?.dev !== true) await supabase.auth.refreshSession();
    } else localStorage.removeItem(KEY);
  } catch {
    // offline: keep what we knew
  }
}

// At launch and whenever the login changes (email added, restore, sign-out). Deferred: supabase-js
// mustn't be called from inside its own auth callback.
export function startDevCheck() {
  if (!supabase) return;
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') localStorage.removeItem(KEY);
    else setTimeout(() => void checkDevAccount(), 0);
  });
}
