import 'expo-sqlite/localStorage/install';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { viewing } from './viewer/state';

// The URL and the publishable key come from .env.local. They're safe to ship in the app:
// row level security in the database is what keeps each person's words private.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// null when the keys are missing: the app still works, it just doesn't back up to Supabase.
// Also null while a simulator bot's phone is open (Developer tools → Open bot's phone): nothing may reach
// Supabase or an Edge Function then (lib/viewer; scripts/sim/viewer-guard.test.mjs).
export const supabase: SupabaseClient | null =
  url && key && !viewing()
    ? createClient(url, key, {
        auth: {
          storage: localStorage, // saves the login on the phone (expo-sqlite)
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

if (viewing()) {
  // the bot viewer: sync is off on purpose
} else if (!supabase) {
  console.warn('Supabase keys missing in .env.local, so words are only saved on this phone.');
} else {
  // Only refresh the login while the app is open
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
