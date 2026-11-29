// Fills in missing English translations of example sentences in src/data/words.json
// using Google Cloud Translation (Basic). Run:  node scripts/translate-sentences.mjs
// Needs the Cloud Translation API enabled and allowed on your key (see the README steps
// Claude gave you). Uses GOOGLE_TRANSLATE_API_KEY if set, otherwise GOOGLE_TTS_API_KEY.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS = path.join(root, 'src/data/words.json');
const TARGET = 'en'; // the learner's language (English for now)

const env = await fs.readFile(path.join(root, '.env.local'), 'utf8').catch(() => '');
const read = (name) => (env.match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
const KEY = read('GOOGLE_TRANSLATE_API_KEY') || read('GOOGLE_TTS_API_KEY');
if (!KEY) { console.error('No Google API key found in .env.local'); process.exit(1); }

const data = JSON.parse(await fs.readFile(WORDS, 'utf8'));
const todo = data.groups.flatMap((g) => g.words).filter((w) => w.sentenceKo && !w.sentenceEn);
if (!todo.length) { console.log('All example sentences already have translations.'); process.exit(0); }

let done = 0;
for (let i = 0; i < todo.length; i += 50) {
  const batch = todo.slice(i, i + 50);
  const res = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: batch.map((w) => w.sentenceKo), source: 'ko', target: TARGET, format: 'text' }),
  });
  if (!res.ok) {
    const msg = (await res.text()).slice(0, 300);
    console.error(`Translation failed (${res.status}): ${msg}`);
    if (res.status === 403) console.error('→ Enable "Cloud Translation API" in Google Cloud and add it to your API key\'s allowed APIs.');
    break;
  }
  const { data: out } = await res.json();
  out.translations.forEach((t, j) => { batch[j].sentenceEn = t.translatedText; done++; });
}

await fs.writeFile(WORDS, JSON.stringify(data, null, 2) + '\n');
const chars = todo.slice(0, done).reduce((n, w) => n + w.sentenceKo.length, 0);
console.log(`Translated ${done} of ${todo.length} sentences (${chars} characters).`);
