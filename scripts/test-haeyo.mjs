// Test: can 한국어기초사전 give us the 해요체 form of a verb or adjective (듣다 → 들어요)?
// Shows only what the dictionary itself says: the app (src/lib/krdict.ts) also fills in 하다 / 되다 / 시키다 compounds
// the dictionary leaves empty (퇴근하다 → 퇴근해요).
// Changes nothing. Reads KRDICT_API_KEY from .env.local and never prints it.
//
//   node scripts/test-haeyo.mjs                 → the 10 test words, then some harder ones
//   node scripts/test-haeyo.mjs 걷다 굽다        → every verb/adjective entry of these words
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = await fs.readFile(path.join(root, '.env.local'), 'utf8').catch(() => '');
const KEY = (env.match(/^KRDICT_API_KEY=(.+)$/m)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
if (!KEY) { console.error('KRDICT_API_KEY not found in .env.local'); process.exit(1); }

const EXPECTED = {
  듣다: '들어요', 들다: '들어요', 받다: '받아요', 돕다: '도와요', 모르다: '몰라요',
  마시다: '마셔요', 하다: '해요', 되다: '돼요', 예쁘다: '예뻐요', 춥다: '추워요',
};
// Not part of the score: irregular words, short forms, words spelled the same, and 이다/아니다
const HARDER = {
  걷다: '걸어요', 낫다: '나아요', 쓰다: '써요', 푸르다: '푸르러요', 그렇다: '그래요', 하얗다: '하얘요',
  보다: '봐요', 주다: '줘요', 보내다: '보내요', 쉬다: '쉬어요', 놓다: '놓아요', 공부하다: '공부해요',
  맛있다: '맛있어요', 아니다: '(skip)', 이다: '(skip)',
};

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const field = (xml, tag) => { const b = blocks(xml, tag)[0]; return b === undefined ? '' : decode(b); };

async function api(kind, params) {
  let xml;
  try {
    const res = await fetch(`https://krdict.korean.go.kr/api/${kind}?${new URLSearchParams({ key: KEY, translated: 'y', trans_lang: '1', ...params })}`);
    xml = await res.text();
  } catch { throw new Error('could not reach the dictionary'); } // the real error could hold the address with the key
  const error = blocks(xml, 'error')[0];
  if (error) throw new Error(`dictionary: ${field(error, 'message')}`);
  await new Promise((r) => setTimeout(r, 120)); // be gentle with the API
  return xml;
}

// The dictionary doesn't label its forms (듣는, 들어, 들으니, 듣습니다), so the 아/어 form is known by its ending:
// no final consonant, one of the vowels an 아/어 form can end in, and not -니다, -너라 or -거라.
const AEO_VOWELS = new Set([...'ㅏㅐㅑㅒㅓㅔㅕㅖㅘㅙㅝㅞ']);
const VOWELS = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
function isAeo(form) {
  const n = (form.codePointAt(form.length - 1) ?? 0) - 0xac00;
  return n >= 0 && n < 11172 && n % 28 === 0 && AEO_VOWELS.has(VOWELS[Math.floor(n / 28) % 21]) && !/(니다|너라|거라)$/.test(form);
}

// A recording is a link to the dictionary's sound page inside <pronunciation_info> (make-audio uses the same rule)
const hasRecording = (xml) => blocks(xml, 'pronunciation_info').some((p) => field(p, 'link').startsWith('https://krdicmedia.korean.go.kr/'));

function readEntry(view) {
  const found = blocks(view, 'conju_info')
    .map((c) => {
      const info = blocks(c, 'conjugation_info')[0] ?? '';
      const short = blocks(c, 'abbreviation_info')[0] ?? '';
      return {
        full: field(info, 'conjugation'),
        short: field(short, 'abbreviation'),
        fullAudio: hasRecording(info),
        shortAudio: hasRecording(short),
      };
    })
    .filter((c) => isAeo(c.full));
  const forms = [...new Set(found.map((c) => c.short || c.full))];
  return {
    haeyo: forms.length === 1 ? `${forms[0]}요` : '', // none, or two that differ: never guess
    forms, full: [...new Set(found.map((c) => c.full))].join(' / '),
    fullAudio: found.some((c) => c.fullAudio), shortAudio: found.some((c) => c.shortAudio), hasShort: found.some((c) => c.short),
    wordAudio: hasRecording(view.replace(/<conju_info>[\s\S]*?<\/conju_info>/g, '')),
  };
}

async function entriesOf(word) {
  const xml = await api('search', { q: word, part: 'word', advanced: 'y', method: 'exact', num: '10' });
  return blocks(xml, 'item')
    .map((i) => ({ code: field(i, 'target_code'), word: field(i, 'word'), pos: field(i, 'pos'), en: field(i, 'trans_word') }))
    .filter((e) => ['동사', '형용사'].includes(e.pos) && e.word === word && !['이다', '아니다'].includes(word));
}

const audioText = (r) => (!r.full ? '-' : r.hasShort ? `long: ${r.fullAudio ? 'yes' : 'no'}, short: ${r.shortAudio ? 'yes' : 'no'}` : r.fullAudio ? 'yes' : 'no');

async function table(words) {
  let right = 0;
  const rows = [];
  for (const [word, expected] of Object.entries(words)) {
    const [entry] = await entriesOf(word); // the first (most common) verb/adjective entry
    const r = entry ? readEntry(await api('view', { method: 'target_code', q: entry.code })) : null;
    const got = r ? r.haeyo || `(empty: ${r.forms.join(', ') || 'no form'})` : '(skip)';
    if (got === expected) right++;
    rows.push({ word, meaning: entry?.en ?? '', expected, got, result: got === expected ? 'right' : 'WRONG', '아/어 form': r?.full ?? '', 'form recording': r ? audioText(r) : '-', 'word recording': r ? (r.wordAudio ? 'yes' : 'no') : '-' });
  }
  console.table(rows);
  return right;
}

const asked = process.argv.slice(2);
if (asked.length) {
  const rows = [];
  for (const word of asked) {
    for (const e of await entriesOf(word)) {
      const r = readEntry(await api('view', { method: 'target_code', q: e.code }));
      rows.push({ word, code: e.code, pos: e.pos, meaning: e.en, got: r.haeyo, '아/어 forms': r.forms.join(', '), 'form recording': audioText(r) });
    }
  }
  console.table(rows);
} else {
  console.log('The 10 test words');
  const n = await table(EXPECTED);
  console.log(`${n} of 10 right${n < 9 ? ': not good enough, stop here' : ''}\n\nHarder words (not in the score)`);
  const h = await table(HARDER);
  console.log(`${h} of ${Object.keys(HARDER).length} as expected`);
}
