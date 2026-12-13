// Builds each bot student's course content from scripts/sim/courses/*.json:
// words (Korean, meaning, part of speech, example sentence + translation) per unit, homework sets,
// quizzes, midterms and finals, and Danny's day-1 import of 1,800 중급–고급 words.
//
// Run from the project folder:
//   node scripts/sim/build-courses.mjs --dry-run   count requests + estimate cost, send nothing
//   node scripts/sim/build-courses.mjs             send one batch (stops if over $1), wait, save
//   node scripts/sim/build-courses.mjs --force     also rebuild courses that are already built
//
// Writes scripts/sim/courses/built/<bot>.json. Uses claude-haiku-5-5 through the Message Batches API
// with SIM_ANTHROPIC_KEY from .env.test.local (never ANTHROPIC_API_KEY; the key is never printed).
// The batch id is saved in built/.batch.json: if you close the terminal, run it again and it picks up
// the same batch instead of paying twice.
// Words that fail a check (duplicate, off-level, sentence without the word) are replaced: after a batch,
// any unit (or the import) still short of its target gets a small top-up batch asking for that many more
// words, with a list of words to avoid. At most MAX_ROUNDS top-ups, and the whole run stays under $1.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { sentenceHasWord } from './word-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const COURSES = join(ROOT, 'scripts', 'sim', 'courses');
const BUILT = join(COURSES, 'built');
const BATCH_FILE = join(BUILT, '.batch.json');
const LAST_BATCH_FILE = join(BUILT, '.last-batch.json');

const MODEL = 'claude-haiku-5-5';
// $ per 1M tokens with the Batch API (half of Haiku 5.5's $0.10 / $0.50 for prompts up to 100K tokens)
const PRICE = { input: 0.05, output: 0.25 };
const MAX_COST = 1.0;
const TOKEN_LIMIT = 100_000; // input + max_tokens of every request stays under this
const HEADROOM = 1.2; // ask for 20% more words than needed; the checks then trim back to the target
const IMPORT_COUNT = 1800;
const POLL_MS = 30_000;
const MAX_ROUNDS = 2; // top-up batches for words that failed a check
const TOPUP_CHUNK = 150; // most words one top-up request asks for

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const FORCE = args.has('--force');
for (const a of args) if (!['--dry-run', '--force'].includes(a)) stop(`Unknown option ${a}. Use --dry-run and/or --force.`);

function stop(message, after = 'Nothing was sent.') {
  console.error(`\nSTOPPED: ${message}\n${after}`);
  process.exit(1);
}
const money = (n) => `$${n.toFixed(4)}`;
const cost = (inTok, outTok) => (inTok * PRICE.input + outTok * PRICE.output) / 1_000_000;

// ---------- Key (only SIM_ANTHROPIC_KEY; ANTHROPIC_API_KEY is never read) ----------

function simKey() {
  const path = [join(ROOT, '.env.test.local'), join(ROOT, 'supabase', 'sql', '.env.test.local')].find(existsSync);
  if (!path) stop('.env.test.local not found (looked in the project folder and supabase/sql/).');
  let key = '';
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    if (m[1] === 'ANTHROPIC_API_KEY') {
      stop('.env.test.local defines ANTHROPIC_API_KEY. That key lives only in Supabase secrets; remove it from this file.');
    }
    if (m[1] === 'SIM_ANTHROPIC_KEY') key = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return { key, path: path.slice(ROOT.length + 1) };
}

function client() {
  const { key, path } = simKey();
  if (!key) stop(`SIM_ANTHROPIC_KEY is missing or empty in ${path}.`);
  // Explicit key and address, so nothing is taken from ANTHROPIC_* environment variables
  return new Anthropic({ apiKey: key, baseURL: 'https://api.anthropic.com' });
}

// ---------- Courses ----------

function loadCourses() {
  return readdirSync(COURSES)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      let c;
      try {
        c = JSON.parse(readFileSync(join(COURSES, file), 'utf8'));
      } catch (e) {
        stop(`${file} isn't valid JSON: ${e.message}`);
      }
      if (!c.bot || !/^[a-z0-9]+$/i.test(c.bot)) stop(`${file} has no usable "bot" name.`);
      return { file, c };
    });
}

// "L3 / review / L4" → L3, L4. Review / wrap-up weeks add no new words.
function courseUnits(c) {
  const units = [];
  const byKey = new Map();
  for (const row of c.units ?? []) {
    const parts = String(row.unit).split(/\s+\/\s+/).map((s) => s.trim()).filter(Boolean);
    const split = parts.length > 1;
    for (const key of parts) {
      if (/^(review|wrap-?\s?up)$/i.test(key)) continue;
      if (byKey.has(key)) {
        byKey.get(key).weeks.push(row.week);
        continue;
      }
      const u = {
        key,
        week: row.week,
        weeks: [row.week],
        title_ko: split ? null : (row.title_ko ?? null),
        title_en: split ? null : (row.title_en ?? null),
        topics: split ? [] : (row.topics ?? []).filter(Boolean),
        known: !!row.known,
      };
      units.push(u);
      byKey.set(key, u);
    }
  }
  return units;
}

// A unit's topic is known when the course file gives topics or a real title (not "Lesson 2 begins")
function topicKnown(u) {
  return (
    u.topics.length > 0 ||
    !!u.title_ko ||
    (u.known && !!u.title_en && !/\b(lesson|begins|review|week|module)\b/i.test(u.title_en))
  );
}

// Topics for units whose real topic isn't known (marked modeled). Order matters: first fit wins.
const TOPIC_POOL = {
  초급: [
    'Greetings and introductions', 'School and campus life', 'Daily routine and time', 'Food and ordering at a restaurant',
    'Shopping and prices', 'Family', 'Weekend plans and hobbies', 'Weather and seasons', 'Transportation and directions',
    'Phone calls and appointments', 'Places around town', 'Health and the body', 'Birthdays and gifts', 'Travel',
    'Feelings', 'Housework', 'Clothes', 'Sports',
  ],
  중급: [
    'Holidays and traditional culture', 'Travel trouble and complaints', 'Media and the internet',
    'Healthy lifestyle habits', 'Environment and recycling', 'Economy and consumer life', 'Careers and job hunting',
    'Customs and etiquette', 'Hospitals and medical care', 'Relationships and personality', 'Korean history and landmarks',
    'Volunteering and community life', 'Traffic rules and safety', 'Housing contracts and moving',
    'Workplace meetings and reports', 'Civil-service applications and public offices', 'Writing work emails',
    'Labor rights and employment contracts', "Education and children's schooling", 'Banking and daily-life administration',
  ],
};

const words4 = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) ?? []);
// A course's focus_note (e.g. Danny's workplace / public-office focus) moves matching topics to the front
function pickTopics(units, band, focus) {
  const focusWords = words4(focus ?? '');
  const hits = (t) => [...words4(t)].some((w) => focusWords.has(w));
  const base = TOPIC_POOL[band.startsWith('초') ? '초급' : '중급'];
  const pool = [...base.filter(hits), ...base.filter((t) => !hits(t))];
  const used = new Set();
  for (const u of units.filter(topicKnown)) for (const w of words4([u.title_en, ...u.topics].join(' '))) used.add(w);
  const free = pool.filter((t) => ![...words4(t)].some((w) => used.has(w)));
  let i = 0;
  for (const u of units) {
    u.modeled_topic = !topicKnown(u);
    if (u.modeled_topic) u.suggested_topic = free[i++ % free.length];
  }
}

function levelsFor(band) {
  return String(band).split(/[–\-~]/).map((s) => s.trim()).filter(Boolean);
}

function targetPerUnit(c, n) {
  const v = c.vocab_target ?? {};
  if (v.total) return Math.max(5, Math.round(v.total / n));
  return v.per_unit ?? v.per_week ?? 30;
}

// ---------- Requests ----------

const POS = ['noun', 'verb', 'adjective', 'adverb', 'expression', 'pronoun', 'numeral', 'determiner', 'counter', 'interjection', 'other'];
const LEVELS = ['초급', '중급', '고급'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const wordItem = {
  type: 'object',
  properties: {
    word: { type: 'string' },
    meaning: { type: 'string' },
    pos: { type: 'string', enum: POS },
    level: { type: 'string', enum: LEVELS },
    example_ko: { type: 'string' },
    form_in_sentence: { type: 'string' },
    example_en: { type: 'string' },
  },
  required: ['word', 'meaning', 'pos', 'level', 'example_ko', 'form_in_sentence', 'example_en'],
  additionalProperties: false,
};
const UNIT_SCHEMA = {
  type: 'object',
  properties: {
    title_ko: { type: 'string' },
    title_en: { type: 'string' },
    topics: { type: 'array', items: { type: 'string' } },
    words: { type: 'array', items: wordItem },
  },
  required: ['title_ko', 'title_en', 'topics', 'words'],
  additionalProperties: false,
};
const IMPORT_SCHEMA = {
  type: 'object',
  properties: { words: { type: 'array', items: wordItem } },
  required: ['words'],
  additionalProperties: false,
};
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    assessments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['quiz', 'midterm', 'final', 'other'] },
          name: { type: 'string' },
          week: { type: 'integer' },
          day: { type: 'string', enum: [...DAYS, ''] },
          covers: { type: 'array', items: { type: 'string' } },
          modeled: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['type', 'name', 'week', 'day', 'covers', 'modeled', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['assessments'],
  additionalProperties: false,
};

function styleRule(c) {
  const style = c.course?.style ?? '해요체';
  const formal = /합니다체/.test(style);
  return `Write every Korean sentence in 해요체 (polite -아요/-어요 endings).${
    formal ? ' 합니다체 is also fine for workplace or public-office situations.' : ''
  } Never 반말 or the written -다 style.`;
}

const WORD_SYSTEM = `You write vocabulary for an audio-first Korean flashcard app for learners.
Rules:
- Write fresh words that fit the given topic and level. Do not reproduce a textbook's word list.
- No romanization anywhere.
- word: dictionary form (verbs and adjectives end in 다; nouns without particles). Short set expressions are allowed with pos "expression".
- meaning: a short English gloss (1–5 words).
- level: your honest judgment of the word's difficulty band (초급 / 중급 / 고급), in the spirit of the National Institute of Korean Language learner vocabulary grades. Only include words whose level is in the allowed band.
- example_ko: one natural, everyday sentence that uses the word (conjugated forms are fine), at the course's level.
- form_in_sentence: the exact characters of the word as it appears inside example_ko (e.g. 만났어요 for 만나다, 회의에서 for 회의).
- example_en: a natural English translation of example_ko.
- No word twice in the list.`;

function unitRequest(bot, c, units, u, i, band) {
  const levels = levelsFor(band);
  const ask = Math.ceil(u.target * HEADROOM) + 2;
  const notes = ['focus_note', 'lesson_titles_note', 'scope_note'].map((k) => c[k]).filter(Boolean);
  const others = units
    .filter((o) => o !== u)
    .map((o) => `${o.key}: ${o.modeled_topic ? o.suggested_topic : [o.title_en, ...o.topics].filter(Boolean).join(' / ')}`);
  const topic = u.modeled_topic
    ? `The real topic of this unit isn't known. Use this topic: "${u.suggested_topic}". Write a short Korean and English unit title for it and 2–4 subtopics.`
    : `Unit title: ${[u.title_ko, u.title_en].filter(Boolean).join(' / ') || '(none)'}. Topics: ${u.topics.join(', ') || '(from the title)'}. Return the title and topics as given (fill a missing Korean or English title).`;
  const user = `Course: ${c.course?.school} – ${c.course?.program}
Level: ${c.course?.level}. Allowed word level: ${levels.join(' or ')}.
Textbook (for level and style only, don't copy it): ${c.course?.textbook ?? 'none'}
${notes.length ? `Notes: ${notes.join(' ')}\n` : ''}
Unit ${u.key} (week ${u.week}). ${topic}
Other units of this course (stay on this unit's topic; leave their words to them):
${others.map((o) => `- ${o}`).join('\n')}

${styleRule(c)}${levels.includes('초급') && levels.length === 1 ? ' Keep sentences short and simple (under about 25 syllables).' : ''}

Write ${ask} words for this unit.`;
  return {
    custom_id: `${bot}__u${i}`,
    meta: { bot, kind: 'unit', unit: u.key, ask },
    params: {
      model: MODEL,
      max_tokens: Math.min(32_000, ask * 160 + 1500),
      thinking: { type: 'disabled' },
      system: WORD_SYSTEM,
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema: UNIT_SCHEMA } },
    },
  };
}

function planRequest(bot, c, units) {
  const days = (c.term?.class_days ?? []).filter((d) => DAYS.includes(d));
  const user = `Turn this course's assessment descriptions into a dated list for a flashcard app.

Term: ${c.term?.weeks} weeks. Class days: ${days.join(', ') || 'self-paced (no fixed days)'}.
Units (key, week it starts):
${units.map((u) => `- ${u.key} (week ${u.week})`).join('\n')}

Assessments as described:
${JSON.stringify(c.assessments ?? [], null, 1)}

Rules:
- One entry per actual test. Expand patterns: "end of each unit" = one quiz per unit in that unit's last week; "after every 2 lessons" = one quiz per pair; "twice a week" = two quizzes each week, covering the units of the last few days.
- week: the week number it happens (it may be after the last week, e.g. an exam period). day: a class day when known, else "".
- covers: unit keys exactly as listed above. "whole course" / "everything" = every unit up to that week. Skip review weeks, they have no key.
- Leave out speaking-only tasks (oral exams, skits, presentations).
- modeled: copy the "modeled" value of the description it came from. note: a few words on how you read it.`;
  return {
    custom_id: `${bot}__plan`,
    meta: { bot, kind: 'plan' },
    params: {
      model: MODEL,
      max_tokens: 16_000,
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema: PLAN_SCHEMA } },
    },
  };
}

// Danny's day-1 import: split by subject area so the chunks don't repeat each other
const IMPORT_DOMAINS = [
  'work and the workplace', 'government, law and public administration', 'health, the body and medicine',
  'economy, money and banking', 'society and social issues', 'education and academic life',
  'nature, environment and science', 'culture, arts and traditions', 'media, technology and communication',
  'emotions, character and relationships', 'abstract nouns for opinions, reasons and argument',
  'verbs of change, process and action', 'adjectives and adverbs of description and degree',
  'home, housing and family life', 'travel, transport, places and geography',
];

function importRequests(bot, c) {
  const total = Math.ceil(IMPORT_COUNT * HEADROOM);
  const per = Math.ceil(total / IMPORT_DOMAINS.length);
  return IMPORT_DOMAINS.map((domain, k) => ({
    custom_id: `${bot}__imp${k}`,
    meta: { bot, kind: 'import', domain, ask: per },
    params: {
      model: MODEL,
      max_tokens: Math.min(32_000, per * 160 + 1500),
      thinking: { type: 'disabled' },
      system: WORD_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `A heritage speaker preparing for KIIP (Korea Immigration & Integration Program) imports a big intermediate–advanced word list on day one.
Allowed word level: 중급 or 고급 (about 60% 중급, 40% 고급). No 초급 words.
Subject area for this part of the list: ${domain}. Cover the area broadly with useful, common words; mix nouns, verbs, adjectives and adverbs.

${styleRule(c)}

Write ${per} words.`,
        },
      ],
      output_config: { format: { type: 'json_schema', schema: IMPORT_SCHEMA } },
    },
  }));
}

// ---------- Top-ups: replacements for words that failed a check ----------

function topUpParams(content, ask) {
  return {
    model: MODEL,
    max_tokens: Math.min(32_000, ask * 160 + 1500),
    thinking: { type: 'disabled' },
    system: WORD_SYSTEM,
    messages: [{ role: 'user', content }],
    output_config: { format: { type: 'json_schema', schema: IMPORT_SCHEMA } },
  };
}

const avoidLine = (avoid) =>
  `These words are already used in this course. Don't write any of them again:\n${avoid.join(', ')}`;

// need = [{ kind: 'unit', i, n } | { kind: 'import', n }], from assembleCourse
function topUpRequests(bot, c, band, outUnits, need, avoid, round) {
  const requests = [];
  for (const nd of need) {
    // Ask for extra, since some replacements may fail the checks too
    const total = Math.ceil(nd.n * 1.5) + 3;
    if (nd.kind === 'unit') {
      const u = outUnits[nd.i];
      const levels = levelsFor(band);
      const content = `Course: ${c.course?.school} – ${c.course?.program}
Level: ${c.course?.level}. Allowed word level: ${levels.join(' or ')}.
Textbook (for level and style only, don't copy it): ${c.course?.textbook ?? 'none'}

Unit ${u.key} (week ${u.week}): ${[u.title_ko, u.title_en].filter(Boolean).join(' / ')}. Topics: ${(u.topics ?? []).join(', ')}.
This unit needs ${nd.n} more word(s) because some words were rejected (repeated, wrong level, or the sentence didn't contain the word).

${avoidLine(avoid)}

${styleRule(c)}${levels.includes('초급') && levels.length === 1 ? ' Keep sentences short and simple (under about 25 syllables).' : ''}

Write ${total} new words for this unit. Make sure form_in_sentence appears exactly in example_ko.`;
      requests.push({ custom_id: `${bot}__u${nd.i}__r${round}`, meta: { bot, kind: 'topup', unit: u.key, ask: total }, params: topUpParams(content, total) });
    } else {
      const chunks = Math.ceil(total / TOPUP_CHUNK);
      for (let k = 0; k < chunks; k++) {
        const ask = Math.ceil(total / chunks);
        const areas = IMPORT_DOMAINS.filter((_, d) => d % chunks === k);
        const content = `A heritage speaker preparing for KIIP (Korea Immigration & Integration Program) imports a big intermediate–advanced word list on day one.
Allowed word level: 중급 or 고급 (about 60% 중급, 40% 고급). No 초급 words.
The list needs more words because some were rejected (repeated, wrong level, or the sentence didn't contain the word).
Subject areas: ${areas.join('; ')}. Useful, common words; mix nouns, verbs, adjectives and adverbs.

${avoidLine(avoid)}

${styleRule(c)}

Write ${ask} new words. Make sure form_in_sentence appears exactly in example_ko.`;
        requests.push({ custom_id: `${bot}__imp__r${round}__${k}`, meta: { bot, kind: 'topup', ask }, params: topUpParams(content, ask) });
      }
    }
  }
  return requests;
}

function buildPlan(courses) {
  const requests = [];
  const plans = {};
  for (const { file, c } of courses) {
    const band = c.vocab_target?.level_band ?? '초급';
    const units = courseUnits(c);
    if (!units.length) stop(`${file} has no units.`);
    const target = targetPerUnit(c, units.length);
    for (const u of units) u.target = target;
    pickTopics(units, band, c.focus_note);
    plans[c.bot] = { file, band, units };
    units.forEach((u, i) => requests.push(unitRequest(c.bot, c, units, u, i, band)));
    requests.push(planRequest(c.bot, c, units));
    if (c.import_on_day_1) requests.push(...importRequests(c.bot, c));
  }
  return { requests, plans };
}

// ---------- Estimate ----------

function estimate(requests) {
  let inTok = 0;
  let outEst = 0;
  let outMax = 0;
  for (const r of requests) {
    // ~3 characters a token for this mostly-English prompt text, plus the schema
    const input = Math.ceil(JSON.stringify(r.params).length / 3);
    if (input + r.params.max_tokens >= TOKEN_LIMIT) {
      stop(`${r.custom_id} would use about ${input + r.params.max_tokens} tokens (limit ${TOKEN_LIMIT}).`);
    }
    inTok += input;
    outMax += r.params.max_tokens;
    outEst += r.meta.ask ? r.meta.ask * 100 + 300 : 3000;
  }
  return { inTok, outEst, outMax, est: cost(inTok, outEst), worst: cost(inTok, outMax) };
}

// ---------- Checks ----------

// sentenceHasWord (word-check.mjs): the app's matcher, else a strict check of the stated form
const norm = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

const POLITE = /(요|니다|니까|죠)\s*[.?!…"”]*$/;

// Returns { kept, dropped } with drop reasons counted
function checkWords(items, levels, seen) {
  const kept = [];
  const dropped = { empty: 0, duplicate: 0, level: 0, sentence: 0 };
  for (const raw of items) {
    const w = {
      word: norm(raw.word),
      meaning: norm(raw.meaning),
      pos: raw.pos,
      level: raw.level,
      example_ko: norm(raw.example_ko),
      form_in_sentence: norm(raw.form_in_sentence),
      example_en: norm(raw.example_en),
    };
    if (!w.word || !w.meaning || !w.example_ko || !w.example_en) dropped.empty++;
    else if (seen.has(w.word)) dropped.duplicate++;
    else if (!levels.includes(w.level)) dropped.level++;
    else if (!sentenceHasWord(w)) dropped.sentence++;
    else {
      seen.add(w.word);
      kept.push(w);
    }
  }
  return { kept, dropped };
}

const addDrops = (a, b) => Object.fromEntries(Object.keys(b).map((k) => [k, (a[k] ?? 0) + b[k]]));

// ---------- Homework sets ----------

// Each unit's words are split over the class days from its start week until the next unit starts.
// Units starting the same week share that week's class days.
function homeworkSets(c, units, wordsByUnit) {
  let days = (c.term?.class_days ?? []).filter((d) => DAYS.includes(d));
  const selfPaced = !days.length;
  if (selfPaced) days = ['Mon', 'Wed', 'Fri'];
  const starts = [...new Set(units.map((u) => u.week))].sort((a, b) => a - b);
  const sets = [];
  starts.forEach((week, si) => {
    const group = units.filter((u) => u.week === week);
    const end = si + 1 < starts.length ? starts[si + 1] - 1 : Math.max(week, ...group.flatMap((u) => u.weeks));
    const slots = [];
    for (let w = week; w <= end; w++) for (const d of days) slots.push({ week: w, day: d });
    group.forEach((u, gi) => {
      let mine;
      if (slots.length >= group.length) {
        const size = slots.length / group.length;
        mine = slots.slice(Math.round(gi * size), Math.round((gi + 1) * size));
      } else mine = [slots[Math.min(gi, slots.length - 1)]];
      const ids = wordsByUnit.get(u.key) ?? [];
      const n = Math.max(1, Math.min(mine.length, ids.length));
      for (let k = 0; k < n; k++) {
        sets.push({
          id: `${u.key}-set${k + 1}`.replace(/\s+/g, '_'),
          unit: u.key,
          name: `Set ${k + 1}`,
          week: mine[k].week,
          day: mine[k].day,
          word_ids: ids.slice(Math.round((k * ids.length) / n), Math.round(((k + 1) * ids.length) / n)),
          modeled: true,
        });
      }
    });
  });
  return { sets, note: selfPaced ? 'Self-paced course: sets placed Mon/Wed/Fri (modeled).' : `Sets on class days (${days.join(', ')}).` };
}

// ---------- Results ----------

function parseResult(res) {
  if (res.result.type !== 'succeeded') return { error: res.result.type };
  const m = res.result.message;
  const usage = { input: m.usage.input_tokens ?? 0, output: m.usage.output_tokens ?? 0 };
  if (m.stop_reason === 'max_tokens') return { error: 'cut off (max_tokens)', usage };
  if (m.stop_reason === 'refusal') return { error: 'refused', usage };
  const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return { data: JSON.parse(text), usage };
  } catch {
    return { error: 'reply was not valid JSON', usage };
  }
}

function assembleCourse(bot, saved, results, batchIds, rounds) {
  const batchId = batchIds[0];
  const { file, band, units } = saved;
  const c = JSON.parse(readFileSync(join(COURSES, file), 'utf8'));
  const levels = levelsFor(band);
  const usage = { input: 0, output: 0 };
  const failed = [];
  const get = (id) => {
    const r = results.get(id);
    if (!r) {
      failed.push(`${id}: no result`);
      return null;
    }
    if (r.usage) {
      usage.input += r.usage.input;
      usage.output += r.usage.output;
    }
    if (r.error) {
      failed.push(`${id}: ${r.error}`);
      return null;
    }
    return r.data;
  };
  // Top-up replies: a failed one only leaves the unit short, it doesn't stop the course
  const topUpNotes = [];
  const getTopUp = (id) => {
    const r = results.get(id);
    if (!r) return null;
    if (r.usage) {
      usage.input += r.usage.input;
      usage.output += r.usage.output;
    }
    if (r.error) {
      topUpNotes.push(`${id}: ${r.error}`);
      return null;
    }
    return r.data.words;
  };
  const need = [];

  const seen = new Set();
  let drops = {};
  const words = [];
  const wordsByUnit = new Map();
  const shortfalls = [];
  let styleWarnings = 0;
  const outUnits = units.map((u, i) => {
    const data = get(`${bot}__u${i}`);
    const out = {
      key: u.key,
      week: u.week,
      weeks: u.weeks,
      title_ko: u.title_ko,
      title_en: u.title_en,
      topics: u.topics,
      modeled: !!u.modeled_topic,
      target: u.target,
      word_ids: [],
    };
    if (!data) return out;
    if (u.modeled_topic) Object.assign(out, { title_ko: data.title_ko, title_en: data.title_en, topics: data.topics });
    else {
      out.title_ko ??= data.title_ko || null;
      out.title_en ??= data.title_en || null;
      if (!out.topics.length) out.topics = data.topics;
    }
    const replies = [data.words];
    for (let r = 1; r <= rounds; r++) replies.push(getTopUp(`${bot}__u${i}__r${r}`) ?? []);
    const { kept, dropped } = checkWords(replies.flat(), levels, seen);
    drops = addDrops(drops, dropped);
    // Words beyond the target go back out of `seen`, so a later unit may still use them
    for (const extra of kept.slice(u.target)) seen.delete(extra.word);
    for (const w of kept.slice(0, u.target)) {
      const id = `${bot}-w${String(words.length + 1).padStart(4, '0')}`;
      if (!POLITE.test(w.example_ko)) styleWarnings++;
      words.push({ id, unit: u.key, ...w, modeled: true });
      out.word_ids.push(id);
    }
    if (out.word_ids.length < u.target) {
      shortfalls.push(`${u.key}: ${out.word_ids.length} of ${u.target}`);
      need.push({ kind: 'unit', i, n: u.target - out.word_ids.length });
    }
    wordsByUnit.set(u.key, out.word_ids);
    return out;
  });

  // Assessments
  const plan = get(`${bot}__plan`);
  const keys = new Set(units.map((u) => u.key));
  const assessmentWarnings = [];
  const assessments = (plan?.assessments ?? []).map((a, i) => {
    let covers = a.covers.filter((k) => keys.has(k));
    const unknown = a.covers.filter((k) => !keys.has(k));
    if (unknown.length) assessmentWarnings.push(`${a.name}: unknown units ${unknown.join(', ')} left out`);
    if (!covers.length) {
      covers = units.filter((u) => u.week <= a.week).map((u) => u.key);
      assessmentWarnings.push(`${a.name}: no units given, using every unit up to week ${a.week}`);
    }
    return {
      id: `${bot}-ex${i + 1}`,
      type: a.type,
      name: a.name,
      week: a.week,
      day: a.day || null,
      covers,
      word_ids: covers.flatMap((k) => wordsByUnit.get(k) ?? []),
      modeled: a.modeled,
      note: a.note,
    };
  });

  const hw = homeworkSets(c, units, wordsByUnit);

  // Danny's import
  let importOut;
  if (c.import_on_day_1) {
    const importSeen = new Set(seen); // course words come first; the import never repeats them
    let impDrops = {};
    const impWords = [];
    const domains = [];
    IMPORT_DOMAINS.forEach((domain, k) => {
      const data = get(`${bot}__imp${k}`);
      if (!data) return;
      const { kept, dropped } = checkWords(data.words, levelsFor(c.import_on_day_1.level_band), importSeen);
      impDrops = addDrops(impDrops, dropped);
      domains.push({ domain, asked: Math.ceil(Math.ceil(IMPORT_COUNT * HEADROOM) / IMPORT_DOMAINS.length), kept: kept.length });
      impWords.push(...kept);
    });
    // Take words round-robin from the areas so trimming to 1,800 doesn't cut whole subjects
    const byDomain = [];
    let pos = 0;
    for (const d of domains) byDomain.push(impWords.slice(pos, (pos += d.kept)));
    const picked = [];
    for (let r = 0; picked.length < IMPORT_COUNT && byDomain.some((l) => r < l.length); r++) {
      for (const l of byDomain) if (r < l.length && picked.length < IMPORT_COUNT) picked.push(l[r]);
    }
    // Replacements from top-up rounds fill what's missing
    const extra = [];
    for (let r = 1; r <= rounds; r++) {
      for (let k = 0; results.has(`${bot}__imp__r${r}__${k}`); k++) extra.push(...(getTopUp(`${bot}__imp__r${r}__${k}`) ?? []));
    }
    const topUp = checkWords(extra, levelsFor(c.import_on_day_1.level_band), importSeen);
    impDrops = addDrops(impDrops, topUp.dropped);
    const topUpUsed = topUp.kept.slice(0, IMPORT_COUNT - picked.length);
    picked.push(...topUpUsed);
    if (picked.length < IMPORT_COUNT) {
      shortfalls.push(`import: ${picked.length} of ${IMPORT_COUNT}`);
      need.push({ kind: 'import', n: IMPORT_COUNT - picked.length });
    }
    importOut = {
      count: picked.length,
      level_band: c.import_on_day_1.level_band,
      words: picked.map((w, i) => ({ id: `${bot}-i${String(i + 1).padStart(4, '0')}`, ...w, modeled: true })),
      how_made: {
        modeled: true,
        source:
          'Not a published word list. Written fresh by claude-haiku-5-5 (Message Batches API) for this simulation, so no copyrighted list is copied.',
        model: MODEL,
        batch_id: batchId,
        built_at: new Date().toISOString(),
        method: [
          `Asked for ${Math.ceil(IMPORT_COUNT * HEADROOM)} words (${HEADROOM}× the ${IMPORT_COUNT} needed) in ${IMPORT_DOMAINS.length} subject areas, one request each, so the parts don't repeat each other.`,
          'Level: the model labels each word 초급/중급/고급, guided by the National Institute of Korean Language learner vocabulary grades; asked for about 60% 중급 and 40% 고급; 초급 words dropped.',
          'Every word has a 해요체 example sentence that must contain the word or a conjugated form (checked with the app\'s own matcher, src/lib/korean-match.ts).',
          'Duplicates dropped, both inside the import and against Danny\'s course words (course words win).',
          `Trimmed to ${IMPORT_COUNT} by taking words from the areas in turn.`,
          ...(topUpUsed.length ? [`${topUpUsed.length} words came from top-up requests that replaced words failing the checks.`] : []),
        ],
        domains,
        top_up_words: topUpUsed.length,
        dropped: impDrops,
        level_mix: Object.fromEntries(LEVELS.map((l) => [l, picked.filter((w) => w.level === l).length])),
      },
    };
  }

  // Final checks on what is saved
  const all = [...words, ...(importOut?.words ?? [])];
  const dupes = all.length - new Set(all.map((w) => w.word)).size;
  const badLevel = words.filter((w) => !levels.includes(w.level)).length;
  const noWord = all.filter((w) => !sentenceHasWord(w)).length;

  return {
    failed,
    usage,
    need,
    c,
    avoid: [...new Set(all.map((w) => w.word))],
    out: {
      bot,
      source_file: file,
      built_at: new Date().toISOString(),
      model: MODEL,
      batch_id: batchId,
      ...(batchIds.length > 1 ? { top_up_batch_ids: batchIds.slice(1) } : {}),
      course: c.course,
      term: c.term,
      level_band: band,
      units: outUnits,
      words,
      homework_sets: hw.sets,
      homework_note: hw.note,
      assessments,
      ...(importOut ? { import_on_day_1: importOut } : {}),
      checks: {
        passed: dupes === 0 && badLevel === 0 && noWord === 0,
        duplicate_words: dupes,
        off_level_words: badLevel,
        sentences_without_word: noWord,
        dropped_before_saving: drops,
        sentences_not_polite_style: styleWarnings,
        shortfalls,
        top_up_rounds: rounds,
        ...(topUpNotes.length ? { top_up_failures: topUpNotes } : {}),
        assessment_warnings: assessmentWarnings,
      },
      usage: { input_tokens: usage.input, output_tokens: usage.output, cost_usd: Number(cost(usage.input, usage.output).toFixed(4)) },
    },
  };
}

// ---------- Batch: send, wait, process ----------

let sigintSet = false;
async function waitForBatch(api, id) {
  if (!sigintSet) sigintSet = true;
  else return waitLoop(api, id);
  process.on('SIGINT', () => {
    console.log('\n\nStopped waiting. The batch keeps running at Anthropic; run the same command again to pick it up (no extra cost).');
    process.exit(0);
  });
  return waitLoop(api, id);
}

async function waitLoop(api, id) {
  for (;;) {
    let b;
    try {
      b = await api.messages.batches.retrieve(id);
    } catch (e) {
      if (e instanceof Anthropic.NotFoundError) {
        stop(`Batch ${id} wasn't found with this key.`, `If you're sure it's gone, delete ${BATCH_FILE.slice(ROOT.length + 1)} and run again (that sends a new, paid batch).`);
      }
      throw e;
    }
    const n = b.request_counts;
    const line = `Batch ${b.processing_status}: ${n.succeeded} done, ${n.errored} errored, ${n.processing} still working`;
    if (b.processing_status === 'ended') {
      console.log(`\n${line}`);
      return b;
    }
    process.stdout.write(`\r${line} (checking every ${POLL_MS / 1000} s; Ctrl-C is safe)   `);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

async function processBatch(api, saved) {
  saved.batch_ids ??= [saved.batch_id];
  saved.round ??= 0;
  let results;
  let built;
  for (;;) {
    await waitForBatch(api, saved.batch_ids.at(-1));
    results = new Map();
    for (const id of saved.batch_ids) {
      for await (const res of await api.messages.batches.results(id)) results.set(res.custom_id, parseResult(res));
    }
    built = Object.fromEntries(
      Object.keys(saved.plans).map((bot) => [bot, assembleCourse(bot, saved.plans[bot], results, saved.batch_ids, saved.round)]),
    );
    if (saved.round >= MAX_ROUNDS) break;

    // Top-up: ask again for the words that failed a check
    const round = saved.round + 1;
    const requests = Object.entries(built)
      .filter(([, b]) => !b.failed.length && b.need.length)
      .flatMap(([bot, b]) => topUpRequests(bot, b.c, saved.plans[bot].band, b.out.units, b.need, b.avoid, round));
    if (!requests.length) break;
    const spent = Object.values(built).reduce((s, b) => s + cost(b.usage.input, b.usage.output), 0);
    const e = estimate(requests);
    const short = Object.entries(built)
      .filter(([, b]) => !b.failed.length && b.need.length)
      .map(([bot, b]) => `${bot} ${b.need.reduce((s, n) => s + n.n, 0)}`);
    console.log(`\nWords short after checks: ${short.join(', ')}.`);
    if (spent + e.worst > MAX_COST) {
      console.log(`Top-up round ${round} skipped: spent ${money(spent)} + up to ${money(e.worst)} would pass $${MAX_COST.toFixed(2)}.`);
      break;
    }
    const batch = await api.messages.batches.create({ requests: requests.map(({ custom_id, params }) => ({ custom_id, params })) });
    saved.batch_ids.push(batch.id);
    saved.round = round;
    writeFileSync(BATCH_FILE, JSON.stringify(saved, null, 2) + '\n');
    console.log(`Sent top-up round ${round}: ${requests.length} request(s), batch ${batch.id}, about ${money(e.est)} (at most ${money(e.worst)}).`);
  }

  let totalIn = 0;
  let totalOut = 0;
  const notBuilt = [];
  console.log('');
  for (const bot of Object.keys(saved.plans)) {
    const { failed, usage, out } = built[bot];
    totalIn += usage.input;
    totalOut += usage.output;
    if (failed.length) {
      notBuilt.push(bot);
      console.log(`✗ ${bot}: not saved, ${failed.length} request(s) failed:\n    ${failed.join('\n    ')}`);
      continue;
    }
    writeFileSync(join(BUILT, `${bot}.json`), JSON.stringify(out, null, 2) + '\n');
    const ch = out.checks;
    const imp = out.import_on_day_1 ? ` + import ${out.import_on_day_1.count}` : '';
    console.log(
      `${ch.passed ? '✓' : '✗'} ${bot}: ${out.words.length} words${imp}, ${out.units.length} units, ${out.homework_sets.length} homework sets, ${out.assessments.length} quizzes/exams → courses/built/${bot}.json`,
    );
    const d = ch.dropped_before_saving;
    console.log(`    dropped: ${d.duplicate ?? 0} duplicates, ${d.level ?? 0} off-level, ${d.sentence ?? 0} sentences without the word, ${d.empty ?? 0} empty`);
    if (ch.shortfalls.length) console.log(`    short: ${ch.shortfalls.join('; ')}`);
    if (ch.top_up_rounds) console.log(`    top-up rounds: ${ch.top_up_rounds}${ch.top_up_failures ? ` (${ch.top_up_failures.length} failed)` : ''}`);
    if (ch.sentences_not_polite_style) console.log(`    note: ${ch.sentences_not_polite_style} sentences don't end in a polite ending`);
    for (const w of ch.assessment_warnings) console.log(`    note: ${w}`);
  }
  console.log(`\nActual usage: ${totalIn.toLocaleString()} input + ${totalOut.toLocaleString()} output tokens = ${money(cost(totalIn, totalOut))}`);

  renameSync(BATCH_FILE, LAST_BATCH_FILE);
  const finished = JSON.parse(readFileSync(LAST_BATCH_FILE, 'utf8'));
  writeFileSync(
    LAST_BATCH_FILE,
    JSON.stringify({ ...finished, finished_at: new Date().toISOString(), usage: { input_tokens: totalIn, output_tokens: totalOut } }, null, 2) + '\n',
  );
  if (notBuilt.length) console.log(`Not built: ${notBuilt.join(', ')}. Run again to retry just those.`);
}

// ---------- Main ----------

mkdirSync(BUILT, { recursive: true });

if (existsSync(BATCH_FILE)) {
  const saved = JSON.parse(readFileSync(BATCH_FILE, 'utf8'));
  console.log(`A batch is already waiting: ${saved.batch_id} (sent ${saved.created_at}, ${saved.request_count} requests, for ${Object.keys(saved.plans).join(', ')}).`);
  if (DRY) {
    console.log('Dry run: nothing sent. Run without --dry-run to collect it (no extra cost).');
    process.exit(0);
  }
  if (FORCE) console.log('(--force is ignored until this batch is collected.)');
  await processBatch(client(), saved);
  process.exit(0);
}

const all = loadCourses();
const todo = all.filter(({ c }) => FORCE || !existsSync(join(BUILT, `${c.bot}.json`)));
for (const { c } of all.filter((x) => !todo.includes(x))) console.log(`- ${c.bot}: already built, skipped (--force rebuilds it)`);
if (!todo.length) {
  console.log('Nothing to build.');
  process.exit(0);
}

const { requests, plans } = buildPlan(todo);
const e = estimate(requests);
console.log(`\nCourses: ${todo.map(({ c }) => c.bot).join(', ')}`);
for (const [bot, p] of Object.entries(plans)) {
  const modeled = p.units.filter((u) => u.modeled_topic).length;
  console.log(`  ${bot}: ${p.units.length} units × ${p.units[0].target} words (${p.band})${modeled ? `, ${modeled} with invented topics` : ''}`);
}
console.log(`Requests: ${requests.length} (model ${MODEL}, Message Batches API)`);
console.log(`Estimated cost: ${money(e.est)}  (~${e.inTok.toLocaleString()} input + ~${e.outEst.toLocaleString()} output tokens)`);
console.log(`Most it can cost (every reply at its max length): ${money(e.worst)}`);
console.log(`Plus up to ${MAX_ROUNDS} small top-up batches if words fail the checks (the whole run stays under $${MAX_COST.toFixed(2)}).`);
if (e.worst > MAX_COST) stop(`That could cost more than $${MAX_COST.toFixed(2)}.`);

if (DRY) {
  console.log(`\nDry run: nothing sent. SIM_ANTHROPIC_KEY ${simKey().key ? 'found ✓' : 'is missing in .env.test.local'}.`);
  process.exit(0);
}

const api = client();
const batch = await api.messages.batches.create({
  requests: requests.map(({ custom_id, params }) => ({ custom_id, params })),
});
writeFileSync(
  BATCH_FILE,
  JSON.stringify(
    { batch_id: batch.id, batch_ids: [batch.id], round: 0, created_at: new Date().toISOString(), model: MODEL, request_count: requests.length, estimate_usd: Number(e.est.toFixed(4)), plans },
    null,
    2,
  ) + '\n',
);
console.log(`\nSent batch ${batch.id}. Saved in courses/built/.batch.json.`);
await processBatch(api, JSON.parse(readFileSync(BATCH_FILE, 'utf8')));
