// A counter that goes up whenever words or groups change on the phone.
// getGroups() keeps its result until this changes, so reading groups many times is cheap.
// Bumped by queueChange() (every edit to your words, groups, units or edits of built-in words)
// and when Supabase's automatic translation arrives (server-audio.ts).
let version = 0;

export function dataChanged() {
  version++;
}

export function dataVersion() {
  return version;
}
