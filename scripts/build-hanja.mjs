// Builds src/data/hanja.json: every hanja with a Korean reading, and a short English meaning.
// Source: Unicode's Unihan database (free, https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip).
//
// Usage (only needed again if you want a newer Unihan version):
//   1. Download and unzip Unihan.zip somewhere outside the project.
//   2. node scripts/build-hanja.mjs /path/to/Unihan_Readings.txt
import fs from 'node:fs';

const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/build-hanja.mjs /path/to/Unihan_Readings.txt');
  process.exit(1);
}

const hangul = new Map();
const meaning = new Map();
for (const line of fs.readFileSync(input, 'utf8').split('\n')) {
  const m = line.match(/^U\+([0-9A-F]+)\t(kHangul|kDefinition)\t(.+)$/);
  if (!m) continue;
  const ch = String.fromCodePoint(parseInt(m[1], 16));
  // kHangul looks like "학:0E 각:0N" (reading:source); keep the readings
  if (m[2] === 'kHangul') hangul.set(ch, [...new Set(m[3].split(' ').map((r) => r.split(':')[0]))].join(', '));
  else meaning.set(ch, m[3]);
}

// Shorten long definitions to the first few senses
const short = (d) => {
  const parts = d.split(/;\s*/);
  let out = parts[0];
  for (const p of parts.slice(1)) {
    if ((out + '; ' + p).length > 60) break;
    out += '; ' + p;
  }
  return out;
};

const out = {};
for (const [ch, reading] of hangul) out[ch] = [reading, short(meaning.get(ch) ?? '')];
fs.writeFileSync(new URL('../src/data/hanja.json', import.meta.url), JSON.stringify(out));
console.log(`Wrote ${Object.keys(out).length} hanja to src/data/hanja.json`);
