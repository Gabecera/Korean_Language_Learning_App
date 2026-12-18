// Cuts the silence at the start of a recording, so a word is heard the moment it plays.
//
// Google puts 0.3 to 0.8 s of near-silence before the voice. The Mac script trims it with ffmpeg, but recordings
// made by Supabase (words added in the app) come as Google sends them. An MP3 is a row of small frames (24 ms each
// here), and each frame's header says how loud it is, so whole quiet frames can be dropped without decoding or
// re-encoding anything: the voice itself isn't touched.
const VOICE_GAIN = 150;  // "global gain" of a frame: room noise is about 130–146, a voice 155 and up
const KEEP_FRAMES = 6;   // left before the voice (about 0.15 s): a soft first sound isn't cut, and an MP3 frame
                         // can borrow data from the few frames before it (4 made the first instant rough)

const BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]; // kbit/s, MPEG-2 layer III
const RATES = [22050, 24000, 16000];

// The recording without its leading silence, or null when there's nothing to cut (or it isn't a file like Google's:
// mono MPEG-2 layer III without tags; the dictionary's recordings are left as they are)
export function trimLead(b: Uint8Array): Uint8Array | null {
  const starts: number[] = [];
  let i = 0;
  while (i + 12 < b.length) {
    if (b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xf2 || b[i + 3] >> 6 !== 3) return null;
    const kbps = BITRATES[b[i + 2] >> 4];
    const rate = RATES[(b[i + 2] >> 2) & 3];
    if (!kbps || !rate) return null;
    starts.push(i);
    // Side info: 9 bits + 12 + 9, then 8 bits of global gain (after a 2-byte checksum if there is one)
    const side = i + (b[i + 1] & 1 ? 4 : 6);
    const gain = ((b[side + 3] & 0x03) << 6) | (b[side + 4] >> 2);
    if (gain >= VOICE_GAIN) {
      const cut = starts.length - 1 - KEEP_FRAMES;
      return cut > 0 ? b.slice(starts[cut]) : null;
    }
    i += Math.floor((72000 * kbps) / rate) + ((b[i + 2] >> 1) & 1);
  }
  return null; // no voice found: leave it alone
}
