import { useSyncExternalStore } from 'react';

import { existingWord, placeName, type ExistingWord } from '../../lib/groups';
import { addUserWord, deleteWordSoon, linkCheck, linkWord, moveWordHere, undoDeleteWord } from '../../lib/user-words';
import { offerUndo } from '../../lib/undo';
import type { Track, Word } from '../../data/words';
import type { CourseLevel } from '../../lib/course-settings';
import { examplesFor, haeyoByMeaning, haeyoFor, searchWord, senseMeaning, type Sense } from '../../lib/krdict';
import { explainWord } from '../../lib/explain-word';
import { josa, t as tr } from '../../lib/i18n';

// The words being added (Add words and + → Add homework): the text in the box and one row per looked-up word.
// It lives outside React so that typing in one row redraws only that row, also with 50 words in the list.
// UI: components/paste-list.tsx.

type Status = 'loading' | 'ready' | 'exists' | 'moved' | 'missing' | 'error';
export type Row = {
  key: string;
  word: string;
  hint: string;       // your own English
  fallback?: string;  // used only when nothing is found (a writing check's suggestion)
  ai: boolean;        // looked up by itself: not in the dictionary = ask the AI (never for a list)
  status: Status;
  note?: string;
  ex?: ExistingWord;  // status exists: where it already is
  senses: Sense[];
  sense: Sense | null;
  sensePicked: boolean; // you chose the meaning or typed your own: "3 meanings" goes away
  examples: string[];
  meaning: string;
  sentenceKo: string;
  sentenceEn: string;
  haeyo?: string | null;   // undefined = not looked up (checked later from Settings), null = not a verb or adjective
  haeyoOptions?: string[]; // several verbs spelled the same and your English doesn't tell which
  level?: string;
  track: Track | null;     // null = the course's default
  on: boolean;
  open: boolean;
};

export type Target = { groupId: string; unitId: string | null; setId?: string };
export type Placed = { id: string; word: string; groupId: string; how: 'moved' | 'linked'; undo: () => void };
export type Deps = {
  // The folder (and unit, set) to add to, or null if none is ready (the screen then asks)
  resolveTarget: () => Target | null;
  onAdded: (words: Word[], groupId: string) => void;
  // An existing word was moved here or added here too. With it the row leaves the list; without it it stays with a ✓ note
  onPlaced?: (p: Placed) => void;
  onUnplaced?: (id: string) => void;
  onChanged?: () => void; // words were moved, linked or deleted
  defaultTrack: Track;      // the course's "New words start as"
  courseLevel: CourseLevel;
};

export const MAX_WORDS = 50; // looked up at a time; the rest stays in the box
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// What a row still needs before it can be added
export const needs = (r: Row) => ({ meaning: !r.meaning.trim(), sentence: !r.sentenceKo.trim() });
export const editable = (r: Row) => r.status === 'ready' || r.status === 'missing' || r.status === 'error';
export const incomplete = (r: Row) => editable(r) && (needs(r).meaning || needs(r).sentence);

// The dictionary sometimes returns nothing when it gets requests too quickly, so try twice
async function searchWithRetry(word: string): Promise<Sense[]> {
  try {
    const first = await searchWord(word);
    if (first.length) return first;
  } catch {}
  await wait(1200);
  return searchWord(word);
}

// 드시다 isn't its own entry: the dictionary lists it under 들다 (+시). Guess the base verb.
function baseVerbs(word: string): string[] {
  if (!word.endsWith('시다') || word.length < 3) return [];
  const stem = word.slice(0, -2);
  const last = stem.charCodeAt(stem.length - 1);
  const out = [`${stem}다`];
  // Add a final ㄹ if the syllable has none (드 → 들), since ㄹ drops before 시
  if (last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 === 0) {
    out.unshift(`${stem.slice(0, -1)}${String.fromCharCode(last + 8)}다`);
  }
  return out;
}

// Examples for the chosen meaning; if it has none, borrow ones from the word's other meanings
async function examplesWithFallback(sense: Sense, senses: Sense[], word: string): Promise<{ examples: string[]; borrowed: boolean }> {
  const own = await examplesFor(sense, word).catch(() => [] as string[]);
  if (own.length) return { examples: own, borrowed: false };
  for (const other of senses.filter((x) => x !== sense).slice(0, 3)) {
    await wait(300);
    const ex = await examplesFor(other, word).catch(() => [] as string[]);
    if (ex.length) return { examples: ex, borrowed: true };
  }
  return { examples: [], borrowed: false };
}

// One line → Korean word + your English meaning. All of these work:
//   진지, meal (honorific)    진지 - meal    진지: meal    진지 = meal    진지<tab>meal    진지 meal
function splitLine(line: string): { word: string; hint: string } {
  // A separator: comma (also full-width), tab, or a dash, colon or equals sign with spaces around it
  const sep = line.match(/^(.+?)\s*(?:[,，、\t]|\s[-–—:=]\s|[:=])\s*(.*)$/);
  if (sep) return { word: sep[1].trim(), hint: sep[2].trim() };
  // No separator: Korean first, then the first Latin letter starts the English ("양다리 two-timing").
  // "아/어 (보)다" is one grammar pattern: a bracket with Korean right after it isn't English
  const loose = line.match(/^([^A-Za-z]+?)\s+([A-Za-z(].*)$/);
  if (loose && !/^\([^)]*\)[가-힣ㄱ-ㅎ]/.test(loose[2])) return { word: loose[1].trim(), hint: loose[2].trim() };
  return { word: line.trim(), hint: '' };
}

type Line = { word: string; hint: string; raw: string };
export function parse(text: string): Line[] {
  const seen = new Set<string>();
  const out: Line[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const { word, hint } = splitLine(line);
    if (!word || seen.has(word)) continue;
    seen.add(word);
    out.push({ word, hint, raw: line });
  }
  return out;
}

// Pick the dictionary meaning that best matches the hint (or the first one)
const SAME: Record<string, string[]> = { house: ['home'], home: ['house'], meet: ['see'], see: ['meet'] };

function bestSense(all: Sense[], hint: string, query: string): Sense | null {
  // Drop prefixes/suffixes like -댁 unless the user typed one
  const senses = query.startsWith('-') || query.endsWith('-') ? all : all.filter((s) => !s.word.startsWith('-') && !s.word.endsWith('-'));
  if (!senses.length) return all[0] ?? null;
  const polite = /honorific|humble|polite/i.test(hint);
  const tokens = hint.toLowerCase().replace(/[()]/g, ' ').split(/[\s;/]+/)
    .filter((t) => t.length > 2 && !['the', 'and', 'honorific', 'humble'].includes(t));
  if (!tokens.length) return senses[0];
  let best = senses[0];
  let bestScore = 0;
  for (const s of senses) {
    const text = `${s.en} ${s.enDef}`.toLowerCase();
    let score = tokens.filter((t) => text.includes(t) || (SAME[t] ?? []).some((x) => text.includes(x))).length;
    if (polite && /높이|높임|낮추/.test(s.ko)) score += 0.5;
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best;
}

function meaningFor(s: Sense, word: string) {
  const pron = s.pron && s.pron.replace(/\s/g, '') !== word.replace(/\s/g, '') ? `  [${s.pron}]` : '';
  return `${senseMeaning(s)}${pron}`;
}

const borrowedNote = () => tr('This meaning has no example, so these are from another meaning. Check it fits.', '이 뜻에는 예문이 없어서 다른 뜻의 예문을 가져왔어요. 맞는지 확인하세요.');

export class WordList {
  text = '';
  rows: Row[] = [];
  keys: string[] = []; // the rows' order; a new array only when rows come or go
  problem: string | null = null;

  private subs = new Set<() => void>();
  private deps: Deps | null = null;
  private count = 0;
  private running = false;
  private active = true;

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  private changed() { for (const fn of this.subs) fn(); }
  setDeps(deps: Deps) { this.deps = deps; }
  // Leaving the screen stops the lookups that are still waiting
  setActive(on: boolean) { this.active = on; if (on) void this.run(); }

  setText(text: string) { this.text = text; this.changed(); }
  setProblem(p: string | null) { if (p !== this.problem) { this.problem = p; this.changed(); } }
  row(key: string) { return this.rows.find((r) => r.key === key); }

  private setRows(rows: Row[]) {
    this.rows = rows;
    if (rows.length !== this.keys.length || rows.some((r, i) => r.key !== this.keys[i])) this.keys = rows.map((r) => r.key);
    this.changed();
  }
  private patch(key: string, p: Partial<Row>) {
    this.setRows(this.rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  }
  private putBack(r: Row) {
    if (this.row(r.key)) this.patch(r.key, r);
    else this.setRows([r, ...this.rows]);
  }

  // What you type in an open row. A row that was missing something is ticked once it has everything
  edit(key: string, p: Partial<Pick<Row, 'meaning' | 'sentenceKo' | 'sentenceEn' | 'haeyo' | 'track'>>) {
    const r = this.row(key);
    if (!r) return;
    const next = { ...r, ...p, sensePicked: r.sensePicked || p.meaning !== undefined };
    this.problem = null;
    this.patch(key, { ...next, on: r.on || (incomplete(r) && !incomplete(next)) });
  }
  toggleOn(key: string) { const r = this.row(key); if (r) this.patch(key, { on: !r.on }); }
  // One open row at a time, except rows that are missing something
  toggleOpen(key: string) {
    const r = this.row(key);
    if (!r) return;
    this.setRows(this.rows.map((x) => (x.key === key ? { ...x, open: !r.open } : !r.open && x.open && !incomplete(x) ? { ...x, open: false } : x)));
  }
  markAll(track: Track) { this.setRows(this.rows.map((r) => ({ ...r, track }))); }
  remove(key: string) {
    const r = this.row(key);
    if (!r) return;
    this.setRows(this.rows.filter((x) => x.key !== key));
    offerUndo(tr(`Took ${r.word} off the list`, `목록에서 ${r.word} 뺌`), () => this.putBack(r));
  }

  // ---------- Look up ----------

  // The words in the box move to the top of the list. One word by itself may use the AI
  lookUp(opts: { fallback?: string } = {}) {
    const all = parse(this.text);
    const lines = all.slice(0, MAX_WORDS);
    if (!lines.length) return;
    const fresh: Row[] = [];
    const drop = new Set<string>();
    let already: string | null = null;
    for (const l of lines) {
      const old = this.rows.find((r) => r.word === l.word);
      if (old && editable(old) && old.status === 'ready' && (!l.hint || old.hint === l.hint)) { already = old.key; continue; } // on the list already: keep your edits
      if (old && old.status === 'loading' && old.hint === l.hint) continue;
      if (old) drop.add(old.key);
      fresh.push({
        key: `r${++this.count}`, word: l.word, hint: l.hint, fallback: opts.fallback, ai: all.length === 1, status: 'loading', senses: [], sense: null, sensePicked: false,
        examples: [], meaning: l.hint, sentenceKo: '', sentenceEn: '', track: null, on: false, open: false,
      });
    }
    this.text = all.slice(MAX_WORDS).map((l) => l.raw).join('\n');
    this.problem = null;
    this.setRows([...fresh, ...this.rows.filter((r) => !drop.has(r.key))]);
    if (already && !fresh.length && !this.row(already)?.open) this.toggleOpen(already);
    void this.run();
  }

  retry(key: string) {
    this.patch(key, { status: 'loading', note: undefined });
    void this.run();
  }

  // One at a time with a short pause: the dictionary drops requests that come too fast
  private async run() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      const r = this.active ? this.rows.find((x) => x.status === 'loading') : undefined;
      if (!r) break;
      await this.lookUpOne(r);
      await wait(250);
    }
    this.running = false;
  }

  private found(key: string, p: Partial<Row>) {
    const r = this.row(key);
    if (!r) return; // taken off the list meanwhile
    const next = { ...r, ...p };
    const missing = incomplete(next);
    this.patch(key, { ...next, on: next.status === 'ready' && !missing, open: missing }); // missing something: opens by itself
  }

  private async lookUpOne(r: Row) {
    const ex = existingWord(r.word);
    if (ex) { this.patch(r.key, { status: 'exists', ex, note: undefined, on: false, open: false }); return; }
    this.patch(r.key, { note: undefined, ex: undefined, haeyo: undefined, haeyoOptions: undefined });
    try {
      let senses = await searchWithRetry(r.word);
      let foundAs: string | undefined;
      const tried = [r.word];
      const errors: string[] = [];
      for (const base of senses.length ? [] : baseVerbs(r.word)) {
        await wait(250);
        tried.push(base);
        const more = await searchWord(base).catch((e) => { errors.push(`${base}: ${(e as Error).message}`); return [] as Sense[]; });
        if (more.length) { senses = more; foundAs = base; break; }
      }
      const visible = senses.filter((s) => !s.word.startsWith('-') && !s.word.endsWith('-'));
      if (visible.length) senses = visible;
      const sense = bestSense(senses, r.hint, r.word);
      if (!sense) { await this.notFound(r, tried, errors); return; }
      const { examples, borrowed } = await examplesWithFallback(sense, senses, r.word);
      // Your own English decides between verbs spelled the same (걷다, to walk → 걸어요)
      const haeyo = await (r.hint.trim()
        ? haeyoByMeaning(senses, r.word, r.hint)
        : haeyoFor(sense, r.word).then((form) => ({ form, options: [] as string[] }))).catch(() => null);
      const asNote = foundAs ? tr(`Found under ${foundAs} (${r.word} is its polite form).`, `${josa(foundAs, '으로', '로')} 찾았어요 (${josa(r.word, '은', '는')} 높임말이에요).`) : undefined;
      this.found(r.key, {
        status: 'ready', senses, sense, examples,
        // Your English if you typed one; otherwise the dictionary's
        meaning: r.hint.trim() || meaningFor(sense, r.word),
        sentenceKo: examples[0] ?? '',
        haeyo: haeyo?.form, haeyoOptions: haeyo?.options,
        level: sense.level || undefined,
        note: [asNote, !examples.length
          ? tr(`The dictionary has no example using ${r.word}. Type a sentence.`, `사전에 ${josa(r.word, '을', '를')} 쓴 예문이 없어요. 문장을 입력하세요.`)
          : borrowed ? borrowedNote() : undefined]
          .filter(Boolean).join(' ') || undefined,
      });
    } catch (e) {
      this.found(r.key, { status: 'error', note: tr(`${(e as Error).message} You can also fill it in yourself.`, `${(e as Error).message} 직접 입력할 수도 있어요.`), meaning: r.hint || r.fallback || '' });
    }
  }

  // Phrases and grammar patterns (경력을 쌓다, -(으)ㄹ 일이 없다): one word by itself asks the AI
  private async notFound(r: Row, tried: string[], errors: string[]) {
    if (r.ai) {
      const ai = await explainWord(r.word, this.deps?.courseLevel ?? '중급');
      if ('error' in ai) {
        this.found(r.key, { status: 'missing', meaning: r.hint || r.fallback || '', note: tr(`Not in 한국어기초사전. ${ai.error} You can still fill it in yourself below.`, `한국어기초사전에 없어요. ${ai.error} 아래에 직접 입력할 수도 있어요.`) });
      } else {
        this.found(r.key, { status: 'ready', meaning: r.hint || ai.meaning, sentenceKo: ai.example,
          note: tr(`Not in 한국어기초사전, so the AI filled this in. Check it before adding.${ai.note ? `\n${ai.note}` : ''}`, `한국어기초사전에 없어서 AI가 채웠어요. 추가하기 전에 확인하세요.${ai.note ? `\n${ai.note}` : ''}`) });
      }
      return;
    }
    const why = errors.length ? ` (${errors.join('; ')})` : '';
    this.found(r.key, { status: 'missing', meaning: r.hint, haeyo: null,
      note: tr(`Looked up ${tried.join(', ')} in 한국어기초사전: nothing found${why}. Tap Try again, or fill in the meaning and sentence yourself.`, `한국어기초사전에서 ${josa(tried.join(', '), '을', '를')} 찾았지만 결과가 없어요${why}. 다시 시도를 누르거나 뜻과 예문을 직접 입력하세요.`) });
  }

  // Another meaning: its own examples and 해요체 form
  async chooseSense(key: string, s: Sense) {
    const r = this.row(key);
    if (!r) return;
    this.patch(key, { sense: s, sensePicked: true, meaning: meaningFor(s, r.word), level: s.level || undefined, examples: [], sentenceKo: '', haeyo: undefined, haeyoOptions: undefined, note: undefined });
    const { examples, borrowed } = await examplesWithFallback(s, r.senses, r.word);
    const haeyo = await haeyoFor(s, r.word).catch(() => undefined);
    const now = this.row(key);
    if (!now || now.sense !== s) return; // you've picked another meaning since
    const sentenceKo = now.sentenceKo.trim() ? now.sentenceKo : examples[0] ?? ''; // unless you typed one meanwhile
    this.patch(key, {
      haeyo, examples, sentenceKo, open: now.open || !sentenceKo,
      note: !examples.length ? tr('The dictionary has no example for this meaning. Type a sentence.', '사전에 이 뜻의 예문이 없어요. 문장을 입력하세요.')
        : borrowed ? borrowedNote() : undefined,
    });
  }
  nextExample(key: string) {
    const r = this.row(key);
    if (r) this.edit(key, { sentenceKo: r.examples[(r.examples.indexOf(r.sentenceKo) + 1) % r.examples.length] });
  }

  // ---------- Words that are already in another unit ----------

  private place(r: Row, p: Placed, note: string) {
    if (this.deps?.onPlaced) {
      this.setRows(this.rows.filter((x) => x.key !== r.key));
      this.deps.onPlaced(p);
    } else this.patch(r.key, { status: 'moved', note, on: false });
    this.deps?.onChanged?.();
  }
  private unplace(r: Row, p: Placed) {
    p.undo();
    this.deps?.onUnplaced?.(p.id);
    this.putBack({ ...r, status: 'exists', note: undefined, ex: existingWord(r.word) ?? r.ex });
    this.deps?.onChanged?.();
  }

  // "Move it here" keeps the word and its progress
  move(key: string) {
    const r = this.row(key);
    const target = r?.ex ? this.deps?.resolveTarget() : null;
    if (!r?.ex || !target) return;
    const { word, groupName } = r.ex;
    const m = moveWordHere(word, target.groupId, target.unitId, target.setId);
    const p: Placed = { id: m.id, word: word.word, groupId: target.groupId, how: 'moved', undo: m.undo };
    this.place(r, p, tr(`Moved here from ${groupName} ✓`, `${groupName}에서 옮겨 왔어요 ✓`));
    offerUndo(tr(`Moved ${word.word} here from ${groupName}`, `${groupName}에서 ${word.word} 옮김`), () => this.unplace(r, p));
  }

  // "Add to Unit 5 too": the same word (one card) also goes into the unit you're adding to
  link(key: string) {
    const target = this.deps?.resolveTarget();
    if (target) this.linkTo(key, target, false);
  }
  // "Add all N here too": one Undo for all
  linkAll(keys: string[]) {
    const target = this.deps?.resolveTarget();
    if (!target) return;
    const backs = keys.map((k) => this.linkTo(k, target, true)).filter((b): b is () => void => !!b);
    if (backs.length) offerUndo(tr(`Added ${backs.length} words here too`, `단어 ${backs.length}개를 여기에도 추가함`), () => { for (const b of backs) b(); });
  }
  private linkTo(key: string, target: Target, quiet: boolean): (() => void) | null {
    const r = this.row(key);
    if (!r?.ex || linkCheck(r.ex.word.id, target) !== 'yes') return null;
    const l = linkWord(r.ex.word.id, target.groupId, target.unitId, target.setId);
    if (!l) return null;
    const w = r.ex.word.word;
    const there = placeName(target.groupId, target.unitId, target.groupId === r.ex.groupId);
    const p: Placed = { id: l.id, word: w, groupId: target.groupId, how: 'linked', undo: l.undo };
    this.place(r, p, tr(`Also in ${there} now ✓`, `이제 ${there}에도 있어요 ✓`));
    const back = () => this.unplace(r, p);
    if (!quiet) offerUndo(tr(`Added ${w} to ${there} too`, `${there}에도 ${w} 추가함`), back);
    return back;
  }

  // Delete the original (its progress goes after the Undo time), then look the word up fresh
  deleteOriginal(key: string) {
    const r = this.row(key);
    if (!r?.ex) return;
    const { word, groupName } = r.ex;
    deleteWordSoon(word.id);
    offerUndo(tr(`Deleted ${word.word} from ${groupName}`, `${groupName}에서 ${word.word} 삭제됨`), () => {
      undoDeleteWord(word.id);
      if (this.row(key)) this.patch(key, { ...r });
      this.deps?.onChanged?.();
    });
    this.patch(key, { ex: undefined });
    this.deps?.onChanged?.();
    this.retry(key);
  }

  // ---------- Add ----------

  add() {
    const chosen = this.rows.filter((r) => r.on && editable(r));
    const missing = chosen.filter(incomplete);
    if (missing.length) {
      const names = missing.map((r) => r.word).join(', ');
      this.problem = tr(`Add a meaning and a sentence for ${names}, or untick them.`, `${names}의 뜻과 예문을 입력하거나 체크를 해제하세요.`);
      this.setRows(this.rows.map((r) => (missing.includes(r) ? { ...r, open: true } : r)));
      return;
    }
    const deps = this.deps;
    const target = chosen.length ? deps?.resolveTarget() : null;
    if (!deps || !target) return;
    const words = chosen.map((r) => addUserWord(
      target.groupId,
      {
        word: r.word, meaning: r.meaning.trim(), sentenceKo: r.sentenceKo.trim(), sentenceEn: r.sentenceEn.trim(), level: r.level,
        track: r.track ?? deps.defaultTrack, haeyo: r.haeyo === null ? '' : r.haeyo,
      },
      target.unitId, target.setId,
    ));
    this.problem = null;
    this.setRows(this.rows.filter((r) => !chosen.includes(r)));
    deps.onAdded(words, target.groupId);
  }
}

// Reads one thing from the list; the component redraws only when that thing changes.
// pick must return something stable (a row, the keys, a number, text), never a new object or array
export function useWordList<T>(list: WordList, pick: (list: WordList) => T): T {
  return useSyncExternalStore(list.subscribe, () => pick(list));
}

// Something you'd lose by leaving: text in the box, ticked words, words that still need something
export const unsavedWords = (list: WordList) =>
  list.rows.filter((r) => r.status === 'loading' || (editable(r) && (r.on || incomplete(r)))).length + parse(list.text).length;
