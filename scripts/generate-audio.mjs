// Makes the voice recordings for every word in src/data/words.json.
// Run from the project folder:  node scripts/generate-audio.mjs
// Uses GOOGLE_TTS_API_KEY from .env.local. Files that already exist are skipped,
// so re-running only pays for new words.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VOICES = [
  { name: 'Achernar', gender: 'F', label: 'Female 1' },
  { name: 'Zephyr', gender: 'F', label: 'Female 2' },
  { name: 'Pulcherrima', gender: 'F', label: 'Female 3' },
  { name: 'Charon', gender: 'M', label: 'Male 1' },
  { name: 'Orus', gender: 'M', label: 'Male 2' },
  { name: 'Puck', gender: 'M', label: 'Male 3' },
];
const KINDS = ['word', 'sentence'];

async function loadKey() {
  const env = await fs.readFile(path.join(root, '.env.local'), 'utf8').catch(() => '');
  const m = env.match(/^GOOGLE_TTS_API_KEY=(.+)$/m);
  if (!m) throw new Error('GOOGLE_TTS_API_KEY not found in .env.local');
  return m[1].trim().replace(/^["']|["']$/g, '');
}

// Google allows 200 Chirp 3 requests per minute; stay safely under it.
const MAX_PER_MINUTE = 150;
let nextSlot = Date.now();
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 60000 / MAX_PER_MINUTE;
  if (wait) await new Promise((r) => setTimeout(r, wait));
}

async function synth(text, voice, key) {
  for (let attempt = 1; ; attempt++) {
    await throttle();
    const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: 'ko-KR', name: `ko-KR-Chirp3-HD-${voice}` },
        audioConfig: { audioEncoding: 'MP3' },
      }),
    });
    if (res.ok) {
      const { audioContent } = await res.json();
      return Buffer.from(audioContent, 'base64');
    }
    // Too many requests or a temporary Google error: wait and try again (up to 5 times)
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`Google TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

// Trim silence at the start (so taps play instantly) and keep a short tail.
// Needs ffmpeg (brew install ffmpeg); without it the files are kept as Google sends them.
// (-38 dB at the start: some voices breathe or hum at about -42 before the word)
const TRIM = 'silenceremove=start_periods=1:start_threshold=-38dB:start_silence=0.12,areverse,' +
  'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,apad=pad_dur=0.2';
const hasFfmpeg = await run('ffmpeg', ['-version']).then(() => true, () => false);
async function trimSilence(file) {
  if (!hasFfmpeg) return;
  const tmp = file.replace(/\.mp3$/, '.tmp.mp3');
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-af', TRIM, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '48k', tmp]);
  await fs.rename(tmp, file);
}

const exists = (p) => fs.access(p).then(() => true, () => false);
const fileFor = (wordId, voice, kind) =>
  path.join(root, 'assets', 'audio', wordId, `${voice.name.toLowerCase()}-${kind}.mp3`);

const key = await loadKey();
if (!hasFfmpeg) console.log('Note: ffmpeg not found, so silence won\'t be trimmed. Install it with: brew install ffmpeg');
const { groups } = JSON.parse(await fs.readFile(path.join(root, 'src/data/words.json'), 'utf8'));
const words = groups.flatMap((g) => g.words);

const jobs = [];
for (const w of words)
  for (const voice of VOICES)
    for (const kind of KINDS) jobs.push({ w, voice, kind, out: fileFor(w.id, voice, kind) });

// Safety cap: refuse a run bigger than this unless you add --yes
const MAX_CHARS_PER_RUN = 50000;
const pendingJobs = [];
for (const j of jobs) if (!(await exists(j.out))) pendingJobs.push(j);
const pendingChars = pendingJobs.reduce((n, j) => n + (j.kind === 'word' ? j.w.word : j.w.sentenceKo).length, 0);
console.log(`${pendingJobs.length} recordings to make (${pendingChars} characters).`);
if (pendingChars > MAX_CHARS_PER_RUN && !process.argv.includes('--yes')) {
  console.error(`Stopping: that's over the ${MAX_CHARS_PER_RUN}-character safety cap. Re-run with --yes if this is expected.`);
  process.exit(1);
}

let made = 0, skipped = 0, chars = 0, failed = 0;
const queue = [...jobs];
async function worker() {
  while (queue.length) {
    const { w, voice, kind, out } = queue.shift();
    if (await exists(out)) { skipped++; continue; }
    const text = kind === 'word' ? w.word : w.sentenceKo;
    try {
      const mp3 = await synth(text, voice.name, key);
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.writeFile(out, mp3);
      await trimSilence(out);
      made++; chars += text.length;
      console.log(`✓ ${w.word}  ${voice.label} (${voice.name})  ${kind}`);
    } catch (e) {
      failed++;
      console.error(`✗ ${w.word}  ${voice.name}  ${kind}: ${e.message}`);
    }
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);

// Write the manifest the app reads (only voices with both files present)
let ts = '// AUTO-GENERATED by scripts/generate-audio.mjs. Do not edit by hand.\n';
ts += "import type { AudioVariant } from '../lib/voice-picker';\n\n";
ts += 'export const audio: Record<string, AudioVariant[]> = {\n';
for (const w of words) {
  const rows = [];
  for (const voice of VOICES) {
    if (!(await exists(fileFor(w.id, voice, 'word'))) || !(await exists(fileFor(w.id, voice, 'sentence')))) continue;
    const rel = (kind) => `../../assets/audio/${w.id}/${voice.name.toLowerCase()}-${kind}.mp3`;
    rows.push(`    { id: '${w.id}-${voice.name.toLowerCase()}', label: '${voice.label}', gender: '${voice.gender}', word: require('${rel('word')}'), sentence: require('${rel('sentence')}') },`);
  }
  if (rows.length) ts += `  '${w.id}': [\n${rows.join('\n')}\n  ],\n`;
}
ts += '};\n';
await fs.writeFile(path.join(root, 'src/data/audio-manifest.ts'), ts);

console.log(`\nDone. Made ${made} files (${chars} characters), skipped ${skipped} existing, ${failed} failed.`);
if (failed) process.exitCode = 1;
