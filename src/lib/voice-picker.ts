export type Gender = 'F' | 'M';

export type AudioVariant = {
  id: string;       // e.g. "banjjak-zephyr"
  label: string;    // e.g. "Female 2"
  gender: Gender;
  // require(...) of a built-in recording, or the file:// address of one downloaded from Supabase
  word: number | string;
  sentence: number | string;
};

// Picks which voice says the word this time:
// 1. Never one of the last 2 voices you heard for this word.
// 2. Switch gender from the previous card's voice when possible.
// 3. Otherwise the voice you haven't heard for the longest time (ties are random).
export function pickVariant(
  variants: AudioVariant[],
  heard: string[],
  lastGender?: Gender,
): AudioVariant | null {
  if (variants.length === 0) return null;
  const recent = heard.slice(-2);
  let pool = variants.filter((v) => !recent.includes(v.id));
  if (pool.length === 0) pool = variants;
  const switched = pool.filter((v) => v.gender !== lastGender);
  if (lastGender && switched.length > 0) pool = switched;
  const lastHeardAt = (id: string) => heard.lastIndexOf(id); // -1 = never heard
  const oldest = Math.min(...pool.map((v) => lastHeardAt(v.id)));
  const candidates = pool.filter((v) => lastHeardAt(v.id) === oldest);
  return candidates[Math.floor(Math.random() * candidates.length)];
}
