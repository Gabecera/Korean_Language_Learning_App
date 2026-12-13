// Ids for things made on this phone (words, groups, units, sets, exams, sessions, events, ...):
// prefix + time in base36 + a counter + 4 random letters.
// The counter goes up on every call and never goes back while the app runs, so two ids made in the same
// millisecond (pasting a long list) still differ. After a restart the time has moved on; if the clock was
// set back, the random letters cover it. Old ids keep their old shape (time + random only).
// No imports here: db.ts and sync.ts use it at startup.

let counter = 0;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randomLetters(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return s;
}

// The time has a fixed length (8 base36 digits until 2059) and the random part always has 4 letters,
// so ids with different counters can't come out the same.
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${randomLetters(4)}`;
}
