// Adds words from words-to-add.txt to src/data/words.json, filled in from 한국어기초사전,
// then makes their voice recordings.
//
//   node scripts/add-words.mjs                       → adds to the "새 단어" group
//   node scripts/add-words.mjs --group mimetic       → adds to an existing group (id or name)
//   node scripts/add-words.mjs --group "여행 표현"    → creates that group if it doesn't exist
//   add --no-audio to skip making recordings, --debug to print the dictionary's raw answers
//
// Needs KRDICT_API_KEY (and GOOGLE_TTS_API_KEY for audio) in .env.local.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INPUT = path.join(root, 'words-to-add.txt');
const WORDS = path.join(root, 'src/data/words.json');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DEBUG = flag('--debug');

const TEMPLATE = `# Words to add: one per line. A meaning after a comma is optional and
# helps pick the right sense, e.g.  배, pear
# Lines starting with # are ignored. Run:  node scripts/add-words.mjs
`;

// ---------- small XML helpers (the dictionary answers in XML) ----------
const decode = (s) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const field = (xml, tag) => { const b = blocks(xml, tag)[0]; return b === undefined ? '' : decode(b); };

// ---------- setup ----------
const env = await fs.readFile(path.join(root, '.env.local'), 'utf8').catch(() => '');
const KEY = (env.match(/^KRDICT_API_KEY=(.+)$/m)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
if (!KEY) { console.error('KRDICT_API_KEY not found in .env.local'); process.exit(1); }

const raw = await fs.readFile(INPUT, 'utf8').catch(() => null);
if (raw === null) {
  await fs.writeFile(INPUT, TEMPLATE);
  console.log('Created words-to-add.txt. Put your words in it (one per line), then run this again.');
  process.exit(0);
}
const lines = raw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
if (!lines.length) { console.log('words-to-add.txt has no words in it yet.'); process.exit(0); }

const data = JSON.parse(await fs.readFile(WORDS, 'utf8'));
const groupArg = option('--group') ?? '새 단어';
let group = data.groups.find((g) => g.id === groupArg || g.name === groupArg);
if (!group) {
  group = { id: groupArg === '새 단어' ? 'new-words' : `g${Date.now().toString(36)}`, name: groupArg, words: [] };
  data.groups.push(group);
  console.log(`New group: ${group.name}`);
}
const existing = new Map(data.groups.flatMap((g) => g.words.map((w) => [w.word, g.name])));

async function api(kind, params) {
  const qs = new URLSearchParams({ key: KEY, translated: 'y', trans_lang: '1', ...params });
  const res = await fetch(`https://krdict.korean.go.kr/api/${kind}?${qs}`);
  const xml = await res.text();
  if (DEBUG) console.log(`\n--- ${kind} ${params.q} ---\n${xml.slice(0, 3000)}`);
  const error = field(xml, 'message') || (res.ok ? '' : `HTTP ${res.status}`);
  if (error && !xml.includes('<item>')) throw new Error(`dictionary: ${error}`);
  await new Promise((r) => setTimeout(r, 120)); // be gentle with the API
  return xml;
}

const isHaeyo = (s) => /요[.?!]?$/.test(s.trim());
// Does the sentence actually use the word? (allows for verb endings, e.g. 촉구하다 → 촉구했어요)
function containsWord(text, word) {
  const t = text.replace(/\s/g, ''), w = word.replace(/\s/g, '');
  if (!w || t.includes(w)) return true;
  if (w.endsWith('다') && w.length >= 2) {
    const stem = w.slice(0, -1);
    if (t.includes(stem) || (stem.length >= 2 && t.includes(stem.slice(0, -1)))) return true;
  }
  return false;
}
const added = [], needsYou = [], check = [];

for (const line of lines) {
  const [word, ...rest] = line.split(/[,\t|]/).map((s) => s.trim());
  const hint = rest.join(' ').toLowerCase();
  if (!word) continue;
  if (existing.has(word)) { needsYou.push(`${line}  → already in ${existing.get(word)} (skipped)`); continue; }

  try {
    // 1) find the word (exact match)
    const search = await api('search', { q: word, part: 'word', advanced: 'y', method: 'exact', num: '10' });
    const items = blocks(search, 'item');
    if (!items.length) { needsYou.push(`${line}  → not in 한국어기초사전 (check spelling, or add it by hand)`); continue; }

    // 2) every sense of every entry, with its English gloss
    const senses = items.flatMap((item) =>
      blocks(item, 'sense').map((s) => ({
        code: field(item, 'target_code'),
        pron: field(item, 'pronunciation'),
        grade: field(item, 'word_grade'),
        order: field(s, 'sense_order'),
        en: field(s, 'trans_word'),
        enDef: field(s, 'trans_dfn'),
      })),
    );
    if (!senses.length) { needsYou.push(`${line}  → found, but no meanings came back`); continue; }

    // 3) pick a sense: the one matching your hint, else the first (usually the most common)
    let pick = senses[0];
    if (hint) {
      const words = hint.split(/\s+/).filter((w) => w.length > 2);
      pick = senses.find((s) => words.some((w) => `${s.en} ${s.enDef}`.toLowerCase().includes(w))) ?? pick;
    }
    if (senses.length > 1) {
      const others = senses.filter((s) => s !== pick).map((s) => s.en).filter(Boolean).slice(0, 4).join('; ');
      check.push(`${word}: used "${pick.en}" — ${senses.length} meanings (others: ${others}). Add a hint after a comma to choose.`);
    }

    // 4) full entry: example sentences and the dictionary's own recording
    const view = await api('view', { method: 'target_code', q: pick.code });
    // Find the same sense in the full entry: by number, then by English gloss, else the first
    const infos = blocks(view, 'sense_info');
    const senseBlock =
      infos.find((s) => pick.order && field(s, 'sense_order') === pick.order) ??
      infos.find((s) => pick.en && field(s, 'trans_word') === pick.en) ??
      infos[0] ?? '';
    const examples = blocks(senseBlock, 'example_info')
      .map((e) => ({ type: field(e, 'type'), text: field(e, 'example') }))
      .filter((e) => containsWord(e.text, word));
    const sentences = examples.filter((e) => e.type === '문장').map((e) => e.text);
    const dialog = examples.filter((e) => e.type === '대화').map((e) => e.text.replace(/^[가나]\s*:\s*/, ''));
    let sentenceKo = sentences.find(isHaeyo) ?? dialog.find(isHaeyo) ?? sentences[0] ?? dialog[0] ?? examples[0]?.text ?? '';
    if (!sentenceKo) { needsYou.push(`${line}  → no example sentence in the dictionary (add one by hand)`); continue; }
    if (!isHaeyo(sentenceKo)) check.push(`${word}: example isn't 해요체 — "${sentenceKo}" (edit it in words.json if you like)`);
    const pronInfo = blocks(view, 'pronunciation_info')[0] ?? '';
    const dictAudioUrl = field(pronInfo, 'link') || undefined;

    const pron = pick.pron && pick.pron.replace(/\s/g, '') !== word.replace(/\s/g, '') ? `  [${pick.pron}]` : '';
    const entry = {
      id: `w${pick.code}`,
      word,
      meaning: `${pick.en || pick.enDef}${pron}`,
      sentenceKo,
      sentenceEn: '',
      level: pick.grade || undefined,
      dictAudioUrl,
    };
    group.words.push(entry);
    existing.set(word, group.name);
    added.push(`${word} — ${entry.meaning}${pick.grade ? ` (${pick.grade})` : ''}`);
  } catch (e) {
    needsYou.push(`${line}  → error: ${e.message}`);
  }
}

await fs.writeFile(WORDS, JSON.stringify(data, null, 2) + '\n');
// Keep only the lines that still need you, so you can fix them and run again
const leftover = needsYou.map((n) => n.split('  →')[0]);
await fs.writeFile(INPUT, TEMPLATE + (leftover.length ? leftover.join('\n') + '\n' : ''));

console.log(`\nAdded ${added.length} to ${group.name}:`);
added.forEach((a) => console.log(`  ✓ ${a}`));
if (check.length) { console.log('\nWorth a quick check:'); check.forEach((c) => console.log(`  • ${c}`)); }
if (needsYou.length) { console.log('\nNeeds you (left in words-to-add.txt):'); needsYou.forEach((n) => console.log(`  ✗ ${n}`)); }

if (added.length) {
  console.log('\nTranslating example sentences…');
  await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(root, 'scripts/translate-sentences.mjs')], { stdio: 'inherit' });
    p.on('close', resolve);
  });
}

if (added.length && !flag('--no-audio')) {
  console.log('\nMaking voice recordings…');
  await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(root, 'scripts/generate-audio.mjs')], { stdio: 'inherit' });
    p.on('close', resolve);
  });
}
