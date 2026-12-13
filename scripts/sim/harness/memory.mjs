// The bot's hidden memory, separate from the app's FSRS: its real chance to remember a word, from the
// days since it last saw it and a strength per bot. That chance decides Repeat / Hard / Okay / Easy.
const DAY = 86_400_000;

export function makeMemory(persona, rng) {
  const words = new Map(); // id -> { s: days until recall drops to 90%, last: ms }
  const strength = persona.strength ?? 1;

  function recall(id, now = Date.now()) {
    if (persona.listening) return words.has(id) ? persona.listening : 0; // Danny hears almost everything
    const w = words.get(id);
    if (!w) return 0;
    const days = Math.max(0, (now - w.last) / DAY);
    return Math.exp((Math.log(0.9) * days) / w.s);
  }
  // Taught in class (remembered well at first). A word never taught (e.g. the app's starter words)
  // starts at a coin flip the first time it's shown.
  function introduce(id, now = Date.now(), fresh = false) {
    if (words.has(id)) return;
    const s = 0.5 * strength;
    words.set(id, { s, last: fresh ? now - ((s * Math.log(0.5)) / Math.log(0.9)) * DAY : now });
  }
  // One showing: remembered or not, and the memory gets stronger (or resets) either way
  function see(id, now = Date.now()) {
    introduce(id, now, true);
    const w = words.get(id);
    const p = recall(id, now);
    const remembered = rng() < p;
    if (remembered) w.s *= 1.15 + 2.2 * strength * (1 - p); // spaced (p low) helps more than massed
    else w.s = Math.max(0.25, w.s * 0.4);
    w.last = now;
    return { p, remembered };
  }
  // What the bot taps
  function rate(id, now = Date.now()) {
    const { p, remembered } = see(id, now);
    if (remembered) {
      if (p > 0.95 && rng() < 0.3) return { choice: 'easy', p };
      if (p < 0.7 && rng() < 0.5) return { choice: 'hard', p };
      return { choice: 'okay', p };
    }
    return { choice: rng() < 0.25 ? 'hard' : 'repeat', p };
  }
  // A test in class: each word is remembered or not (no learning from it)
  function test(ids, now = Date.now()) {
    const missed = [];
    let sum = 0;
    for (const id of ids) {
      const p = recall(id, now);
      sum += p;
      if (rng() >= p) missed.push(id);
    }
    return { score: ids.length ? (ids.length - missed.length) / ids.length : 0, expected: ids.length ? sum / ids.length : 0, missed };
  }
  return { recall, introduce, see, rate, test, size: () => words.size };
}
