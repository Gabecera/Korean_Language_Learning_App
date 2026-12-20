// Fills a private course file (words + meanings only) with what the app needs for a card:
// one short 해요체 example sentence, its English, and the 해요체 form of verbs and adjectives.
//
//   node scripts/fill-course.mjs                 shows what it would cost; sends nothing
//   node scripts/fill-course.mjs --dictionary    only the 해요체 forms (한국어기초사전, free)
//   node scripts/fill-course.mjs --send          writes the sentences (paid, stops at $1), checks them, then the forms
//
// Reads private/courses/sogang-4.json (or the .json file you name) and writes next to it:
//   <name>.filled.json   the course with example, exampleEn and haeyo on every word
//   <name>.check.md      20 random examples to read, and the words that need a look
//   <name>.mine.json     optional, written by hand: { "word": { ko, form, en, pos } }. These replace the AI's sentence
//   .<name>.state.json   progress, so a stopped run goes on without paying twice
// The private folder is never committed. This script prints counts only, never the words.
//
// Sentences: claude-haiku-5-5, Message Batches API, SIM_ANTHROPIC_KEY from .env.test.local, as in
// scripts/sim/build-courses.mjs, with the same word-in-sentence check. A second pass asks whether each sentence
// uses the word with the file's meaning; the ones that fail are written again (MAX_ROUNDS times at most).
// Forms: the app's own rules (src/lib/krdict.ts), never the AI. Unclear = left empty and listed.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { build } from 'esbuild';
import { sentenceHasWord } from './sim/word-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE = join(ROOT, 'private');
const MODEL = 'claude-haiku-5-5';
const PRICE = { input: 0.05, output: 0.25 }; // $ per 1M tokens, Batch API (prompts up to 100K tokens)
const MAX_COST = 1.0;
const CHUNK = 40; // words in one request
const MAX_ROUNDS = 4; // the first writing + 3 rewrites of sentences that failed
const MAX_CHECKS = 8; // meaning checks in all, so a failing one isn't sent for ever
const POLL_MS = 30_000;
const SAMPLE = 20;

function stop(message) {
  console.error(`\nSTOPPED: ${message}`);
  process.exit(1);
}
const money = (n) => `$${n.toFixed(4)}`;
const cost = (i, o) => (i * PRICE.input + o * PRICE.output) / 1_000_000;

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
for (const f of flags) if (!['--send', '--dictionary'].includes(f)) stop(`Unknown option ${f}.`);
const FILE = resolve(argv.find((a) => !a.startsWith('--')) ?? join(PRIVATE, 'courses', 'sogang-4.json'));
if (!FILE.startsWith(PRIVATE + sep)) stop('The course file must be inside the private folder (it is never committed).');
if (!existsSync(FILE)) stop(`${relative(ROOT, FILE)} not found.`);
const NAME = basename(FILE, '.json');
const OUT = join(dirname(FILE), `${NAME}.filled.json`);
const CHECK = join(dirname(FILE), `${NAME}.check.md`);
const MINE = join(dirname(FILE), `${NAME}.mine.json`);
const STATE = join(dirname(FILE), `.${NAME}.state.json`);

const course = JSON.parse(readFileSync(FILE, 'utf8'));
const items = course.days.flatMap((d) => d.words ?? []).map((w, id) => ({ id, word: w.word.trim(), meaning: w.meaning.trim() }));
const hash = createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16);

// written: id → sentence that passed the code checks; ok: ids the meaning check passed; why: id → why the last one
// failed; forms: id → { haeyo, options } or null when the dictionary has no such verb or adjective
const save = () => {
  writeFileSync(`${STATE}.tmp`, JSON.stringify(state), { mode: 0o600 });
  renameSync(`${STATE}.tmp`, STATE);
};
let state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null;
if (state && state.hash !== hash) stop(`The course file changed since the last run. Delete ${relative(ROOT, STATE)} to start over (pays again).`);
state ??= { hash, round: 0, written: {}, ok: {}, why: {}, forms: {}, checks: 0, batch: null, usage: { input: 0, output: 0 } };

// ---------- Key (only SIM_ANTHROPIC_KEY) ----------

function simKey() {
  const path = [join(ROOT, '.env.test.local'), join(ROOT, 'supabase', 'sql', '.env.test.local')].find(existsSync);
  if (!path) stop('.env.test.local not found.');
  const text = readFileSync(path, 'utf8');
  if (/^\s*(?:export\s+)?ANTHROPIC_API_KEY\s*=/m.test(text)) stop('.env.test.local defines ANTHROPIC_API_KEY. That key lives only in Supabase secrets; remove it.');
  return (text.match(/^\s*(?:export\s+)?SIM_ANTHROPIC_KEY\s*=\s*(.*?)\s*$/m)?.[1] ?? '').replace(/^(['"])(.*)\1$/, '$2');
}

// ---------- Requests ----------

const POS = ['noun', 'verb', 'adjective', 'adverb', 'expression', 'pronoun', 'numeral', 'determiner', 'counter', 'interjection', 'other'];
const list = (properties) => ({
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } } },
  required: ['items'],
  additionalProperties: false,
});
const str = { type: 'string' };
const WRITE_SCHEMA = list({ id: { type: 'integer' }, pos: { type: 'string', enum: POS }, example_ko: str, form_in_sentence: str, example_en: str });
const CHECK_SCHEMA = list({ id: { type: 'integer' }, verdict: { type: 'string', enum: ['ok', 'other_meaning', 'unnatural', 'wrong_translation'] } });

const WRITE_SYSTEM = `You write example sentences for an audio-first Korean flashcard app for intermediate learners (중급, about TOPIK 4).
For every item you get an id, a Korean word or expression, and its English meaning. Return exactly one entry per id.
- example_ko: one short, natural, everyday sentence (about 5 to 10 spaced words) in 해요체: it ends in -요. Never 반말, -다 style or 합니다체, unless the expression itself is a fixed 합니다체 sentence. Write your own sentence; don't quote a textbook.
- It must use the given word or expression with exactly the given meaning. Many Korean words have several meanings: follow the English. The rest of the sentence should make that meaning clear.
- Keep the word recognisable: conjugate verbs and adjectives, add particles to nouns, but don't swap in a synonym. Use all parts of an expression, in order. For a pattern starting with "-", attach it to a suitable word.
- Keep every other word at or below intermediate level. No romanization and no names of real people.
- form_in_sentence: the exact characters of the word as it stands in example_ko (만났어요 for 만나다, 회의에서 for 회의).
- example_en: a natural English translation of example_ko.`;
const CHECK_SYSTEM = `You check example sentences of a Korean flashcard app. For every id you get a word, the meaning the card teaches, a Korean sentence and its English.
Return one verdict per id:
- other_meaning: the sentence doesn't use this word, or uses it (or a word spelled the same) with a different meaning than the one given.
- unnatural: a native speaker would find the Korean wrong or clearly odd.
- wrong_translation: the English doesn't say what the Korean says.
- ok: none of these. Small matters of taste are ok.`;

const chunks = (a) => Array.from({ length: Math.ceil(a.length / CHUNK) }, (_, i) => a.slice(i * CHUNK, (i + 1) * CHUNK));
const request = (kind, system, schema, rows, perItem) => ({
  kind,
  count: rows.length,
  params: {
    model: MODEL,
    max_tokens: rows.length * perItem + 500,
    thinking: { type: 'disabled' },
    system,
    messages: [{ role: 'user', content: rows.map((r) => JSON.stringify(r)).join('\n') }],
    output_config: { format: { type: 'json_schema', schema } },
  },
});
const WHY = {
  form: 'the word was not found in the sentence',
  style: 'it did not end in 해요체, or was too long or too short',
  other_meaning: 'it used a different meaning of the word',
  unnatural: 'the Korean was unnatural',
  wrong_translation: 'the translation was wrong',
};
const writeRequests = (words) =>
  chunks(words).map((c) => request('write', WRITE_SYSTEM, WRITE_SCHEMA,
    c.map((w) => ({ id: w.id, word: w.word, meaning: w.meaning, ...(WHY[state.why[w.id]] ? { last_try_rejected_because: WHY[state.why[w.id]] } : {}) })), 170));
const checkRequests = (words) =>
  chunks(words).map((c) => request('check', CHECK_SYSTEM, CHECK_SCHEMA,
    c.map((w) => ({ id: w.id, word: w.word, meaning: w.meaning, sentence: state.written[w.id].ko, english: state.written[w.id].en })), 40));

// Input: Korean is about one token a character at worst, so characters ÷ 2 for this mix is on the high side
function estimate(requests) {
  const input = requests.reduce((n, r) => n + Math.ceil(JSON.stringify(r.params).length / 2), 0);
  const likely = requests.reduce((n, r) => n + r.count * (r.kind === 'write' ? 100 : 20), 0);
  const most = requests.reduce((n, r) => n + r.params.max_tokens, 0);
  return { likely: cost(input, likely), most: cost(input, most) };
}

// ---------- Checks in code ----------

const norm = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
// A list entry isn't always a plain word: "-(으)ㄹ 만하다", "A/B", "…?" → the spellings that may be in a sentence
function spellings(word) {
  const base = word.replace(/[.?!]+$/, '').trim();
  // "A는 B가 …": the letters stand for any word, so only the rest has to be there
  const fixed = base.replace(/(^|\s)[A-Z](은|는|이|가|을|를)(?=\s)/g, '').trim();
  if (fixed && fixed !== base) return [fixed];
  const options = base.includes('(') ? [base.replace(/\([^)]*\)/g, ''), base.replace(/[()]/g, '')] : [base];
  return [...new Set(options.flatMap((o) => {
    const m = o.match(/^(.*?)([^\s/]+)\/([^\s/]+)(.*)$/);
    return m ? [`${m[1]}${m[2]}${m[4]}`, `${m[1]}${m[3]}${m[4]}`] : [o];
  }).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}
function problem(w, r) {
  if (!r.ko || !r.en || /[가-힣]/.test(r.en)) return 'style';
  const fixed = /(니다|니까)[.?!]*$/.test(w.word);
  if (!(fixed ? /(요|죠|니다|니까)[.?!]+$/ : /(요|죠)[.?!]+$/).test(r.ko) || r.ko.length < 6 || r.ko.length > 70) return 'style';
  return spellings(w.word).some((word) => sentenceHasWord({ word, pos: r.pos, example_ko: r.ko, form_in_sentence: r.form })) ? null : 'form';
}

// ---------- Sentences ----------

function replyItems(res) {
  if (res.result.type !== 'succeeded') return null;
  const m = res.result.message;
  state.usage.input += m.usage.input_tokens ?? 0;
  state.usage.output += m.usage.output_tokens ?? 0;
  if (m.stop_reason !== 'end_turn') return null;
  try {
    return JSON.parse(m.content.filter((b) => b.type === 'text').map((b) => b.text).join('')).items;
  } catch {
    return null;
  }
}

async function collect(api) {
  const { id, kind, groups } = state.batch;
  for (;;) {
    const b = await api.messages.batches.retrieve(id);
    if (b.processing_status === 'ended') break;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  let failed = 0;
  for await (const res of await api.messages.batches.results(id)) {
    const asked = new Set(groups[res.custom_id]);
    const got = replyItems(res);
    if (!got) { failed++; continue; }
    for (const r of got) {
      if (!asked.delete(r.id)) continue; // an id that wasn't asked, or twice
      const w = items[r.id];
      if (kind === 'write') {
        const s = { pos: r.pos, ko: norm(r.example_ko), form: norm(r.form_in_sentence), en: norm(r.example_en) };
        const bad = problem(w, s);
        if (bad) state.why[w.id] = bad;
        else { state.written[w.id] = s; delete state.why[w.id]; }
      } else if (r.verdict === 'ok') state.ok[w.id] = true;
      else { state.why[w.id] = r.verdict; delete state.written[w.id]; }
    }
  }
  state.batch = null;
  save();
  const spent = money(cost(state.usage.input, state.usage.output));
  console.log(`  ${kind === 'write' ? 'Writing' : 'Meaning check'} finished: ${Object.keys(state.written).length} of ${items.length} words have a sentence, ${Object.keys(state.ok).length} checked. Spent ${spent}.${failed ? ` ${failed} request(s) failed.` : ''}`);
}

// The next batch to send, or null when there's nothing left to do
function nextRequests() {
  const unchecked = items.filter((w) => state.written[w.id] && !state.ok[w.id]);
  if (unchecked.length && state.checks < MAX_CHECKS) return checkRequests(unchecked);
  const missing = items.filter((w) => !state.written[w.id]);
  return missing.length && state.round < MAX_ROUNDS ? writeRequests(missing) : null;
}

async function sentences() {
  const key = simKey();
  if (!key) stop('SIM_ANTHROPIC_KEY is missing in .env.test.local.');
  const api = new Anthropic({ apiKey: key, baseURL: 'https://api.anthropic.com' });
  for (;;) {
    if (state.batch) await collect(api);
    const requests = nextRequests();
    if (!requests) return;
    const spent = cost(state.usage.input, state.usage.output);
    const e = estimate(requests);
    if (spent + e.most > MAX_COST) stop(`The next step could bring the total over $${MAX_COST.toFixed(2)} (spent ${money(spent)}, up to ${money(e.most)} more). Nothing more was sent.`);
    const { kind } = requests[0];
    const groups = Object.fromEntries(requests.map((r, i) => [`${kind}-${i}`, r.params.messages[0].content.split('\n').map((l) => JSON.parse(l).id)]));
    const batch = await api.messages.batches.create({ requests: requests.map((r, i) => ({ custom_id: `${kind}-${i}`, params: r.params })) });
    if (kind === 'write') state.round++;
    else state.checks++;
    state.batch = { id: batch.id, kind, groups };
    save();
    console.log(`Sent ${kind === 'write' ? `round ${state.round} of writing` : 'the meaning check'}: ${requests.reduce((n, r) => n + r.count, 0)} words, about ${money(e.likely)}.`);
  }
}

// ---------- 해요체 forms ----------

// src/lib/krdict.ts itself, with its Supabase proxy replaced by a direct call with the Mac's own key
async function dictionary() {
  const env = existsSync(join(ROOT, '.env.local')) ? readFileSync(join(ROOT, '.env.local'), 'utf8') : '';
  const key = (env.match(/^KRDICT_API_KEY=(.+)$/m)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
  if (!key) stop('KRDICT_API_KEY not found in .env.local.');
  globalThis.__krdict = async (kind, params) => {
    for (let attempt = 1; ; attempt++) {
      await new Promise((r) => setTimeout(r, 700 * attempt ** 3));
      try {
        const res = await fetch(`https://krdict.korean.go.kr/api/${kind}?${new URLSearchParams({ key, translated: 'y', trans_lang: '1', ...params })}`, { signal: AbortSignal.timeout(15_000) });
        if (res.ok) return { data: await res.text(), error: null };
      } catch {} // the real error could hold the address with the key
      if (attempt === 4) return { data: null, error: new Error('could not reach the dictionary') };
    }
  };
  const FAKE = {
    './supabase': 'export const supabase = { auth: { getSession: async () => ({ data: { session: {} } }) }, functions: { invoke: (_n, { body }) => globalThis.__krdict(body.kind, body.params) } };',
    './i18n': 'export const t = (en) => en;',
    '@supabase/supabase-js': 'export class FunctionsFetchError extends Error {} export class FunctionsHttpError extends Error {}',
  };
  const out = await build({
    entryPoints: [join(ROOT, 'src', 'lib', 'krdict.ts')], bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{
      name: 'mac-dictionary',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) => (FAKE[a.path] ? { path: a.path, namespace: 'fake' } : undefined));
        b.onLoad({ filter: /.*/, namespace: 'fake' }, (a) => ({ contents: FAKE[a.path], loader: 'js' }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
}

// Verbs and adjectives only; phrases and patterns have no form in the dictionary (the app's rule)
const asksForm = (w) => /^[가-힣]+다$/.test(w.word) && !['이다', '아니다'].includes(w.word);
async function forms() {
  const todo = items.filter((w) => asksForm(w) && state.forms[w.id] === undefined);
  if (!todo.length) return;
  console.log(`Looking up ${todo.length} verbs and adjectives in the dictionary…`);
  const { searchWord, haeyoByMeaning } = await dictionary();
  let failed = 0;
  let n = 0;
  for (const w of todo) {
    try {
      const r = await haeyoByMeaning(await searchWord(w.word), w.word, w.meaning);
      state.forms[w.id] = { haeyo: r.form ?? '', options: r.options, found: r.form !== null };
      failed = 0;
    } catch (e) {
      if (++failed === 3) { save(); stop(`The dictionary isn't answering (${e.message}). Run again later; what's done is kept.`); }
    }
    if (++n % 25 === 0) save();
  }
  save();
}

// ---------- Files ----------

function writeFiles() {
  let id = 0;
  const days = course.days.map((d) => (!d.words ? d : {
    ...d,
    words: d.words.map((w) => {
      const s = state.written[id];
      const f = state.forms[id];
      const asks = asksForm(items[id]);
      id++;
      // haeyo: '' = none, null = not looked up yet
      return { ...w, example: s?.ko ?? '', exampleEn: s?.en ?? '', haeyo: asks ? (f ? f.haeyo : null) : '' };
    }),
  }));
  writeFileSync(OUT, `${JSON.stringify({ ...course, days }, null, 1)}\n`, { mode: 0o600 });

  const done = items.filter((w) => state.written[w.id] && state.ok[w.id]);
  const pool = [...done];
  const sample = Array.from({ length: Math.min(SAMPLE, pool.length) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  const noSentence = items.filter((w) => !state.written[w.id]);
  const unchecked = items.filter((w) => state.written[w.id] && !state.ok[w.id]);
  const asked = items.filter((w) => asksForm(w) && state.forms[w.id]);
  const unclear = asked.filter((w) => !state.forms[w.id].haeyo && state.forms[w.id].options.length);
  const noForm = asked.filter((w) => !state.forms[w.id].haeyo && !state.forms[w.id].options.length);
  const line = (w) => `- **${w.word}** (${w.meaning})`;
  const part = (title, rows) => (rows.length ? `\n## ${title} (${rows.length})\n\n${rows.join('\n')}\n` : '');
  writeFileSync(CHECK, `# ${NAME}: please check\n${
    part('Random examples', sample.map((w) => `${line(w)}${state.forms[w.id]?.haeyo ? ` · ${state.forms[w.id].haeyo}` : ''}\n  - ${state.written[w.id].ko}\n  - ${state.written[w.id].en}`))
  }${part('No sentence passed the checks', noSentence.map(line))
  }${part('Sentence not checked for its meaning', unchecked.map(line))
  }${part('Two possible 해요체 forms, left empty', unclear.map((w) => `${line(w)}: ${state.forms[w.id].options.join(' / ')}`))
  }${part('No 해요체 form in the dictionary, left empty', noForm.map(line))}`, { mode: 0o600 });

  console.log(`\nSentences: ${done.length} of ${items.length} written and checked${noSentence.length ? `, ${noSentence.length} missing` : ''}${unchecked.length ? `, ${unchecked.length} unchecked` : ''}.`);
  console.log(`해요체 forms: ${asked.filter((w) => state.forms[w.id].haeyo).length} of ${items.filter(asksForm).length} verbs and adjectives found; ${unclear.length} unclear, ${noForm.length} not in the dictionary.`);
  console.log(`Spent so far: ${money(cost(state.usage.input, state.usage.output))}.`);
  console.log(`Wrote ${relative(ROOT, OUT)} and ${relative(ROOT, CHECK)}.`);
}

// Sentences written by hand pass the same checks in code (no meaning check by the AI)
function addMine() {
  if (!existsSync(MINE)) return;
  const bad = [];
  let used = 0;
  Object.entries(JSON.parse(readFileSync(MINE, 'utf8'))).forEach(([word, m], i) => {
    const w = items.find((x) => x.word === word);
    const s = { pos: m.pos, ko: norm(m.ko), form: norm(m.form), en: norm(m.en) };
    const why = w ? problem(w, s) : 'not in the course';
    if (why) { bad.push(`${i + 1} (${why})`); return; }
    state.written[w.id] = s;
    state.ok[w.id] = true;
    delete state.why[w.id];
    used++;
  });
  save();
  console.log(`Sentences written by hand: ${used} used.${bad.length ? ` Not used, entry ${bad.join(', ')}.` : ''}`);
}

// ---------- Main ----------

if (!state.batch) addMine();

if (flags.has('--send')) {
  await sentences();
  writeFiles(); // kept even if the dictionary doesn't answer
  await forms();
  writeFiles();
} else if (flags.has('--dictionary')) {
  await forms();
  writeFiles();
} else {
  const missing = items.filter((w) => !state.written[w.id]);
  const write = estimate(writeRequests(missing));
  // The meaning check reads the sentences back: about 60 more characters a word than the list itself
  const check = missing.length * 120;
  const likely = write.likely + cost(check, missing.length * 20);
  const most = write.most + cost(check, missing.length * 55);
  console.log(`${items.length} words, ${missing.length} without a sentence yet, ${items.filter(asksForm).length} verbs and adjectives to look up.`);
  console.log(`Model ${MODEL}, Message Batches API, ${Math.ceil(missing.length / CHUNK)} requests of up to ${CHUNK} words + the same for the meaning check.`);
  console.log(`Expected cost: about ${money(likely)}. At most ${money(most)} if every reply is as long as allowed.`);
  console.log(`Rewrites of sentences that fail come on top; the script stops before the total could pass $${MAX_COST.toFixed(2)}.`);
  console.log(`SIM_ANTHROPIC_KEY ${simKey() ? 'found ✓' : 'is missing in .env.test.local'}. Nothing was sent. Add --send to start.`);
}
