import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { GlowButton } from './glass/glow-button';
import { capsule, chipStyle, chipText, glassCard, glassInput } from './glass/form';
import { existingWord, type ExistingWord } from '../lib/groups';
import { addUserWord, deleteWordSoon, moveWordHere, undoDeleteWord } from '../lib/user-words';
import { offerUndo } from '../lib/undo';
import { AlreadyIn } from './already-in';
import type { Track, Word } from '../data/words';
import { suggestTrack, type CourseLevel } from '../lib/course-settings';
import { TRACKS, TrackPicker } from './track-picker';
import { keepCost } from '../lib/stats';
import { examplesFor, searchWord, type Sense } from '../lib/krdict';

type Status = 'loading' | 'ready' | 'exists' | 'moved' | 'missing' | 'error';
type Row = {
  key: string;
  word: string;
  hint: string;
  status: Status;
  note?: string;
  ex?: ExistingWord; // status exists: where it already is
  senses: Sense[];
  sense: Sense | null;
  examples: string[];
  meaning: string;
  sentenceKo: string;
  level?: string;
  track: Track;
  on: boolean;
  open: boolean;
};

const MAX_WORDS = 50;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  // No separator: Korean first, then the first Latin letter starts the English ("양다리 two-timing")
  const loose = line.match(/^([^A-Za-z]+?)\s+([A-Za-z(].*)$/);
  if (loose) return { word: loose[1].trim(), hint: loose[2].trim() };
  return { word: line.trim(), hint: '' };
}

function parse(text: string) {
  const seen = new Set<string>();
  const out: { word: string; hint: string }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const { word, hint } = splitLine(line);
    if (!word || seen.has(word)) continue;
    seen.add(word);
    out.push({ word, hint });
  }
  return out.slice(0, MAX_WORDS);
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
  return `${s.en || s.enDef}${pron}`;
}

type Props = {
  // Returns the group (and unit) to add to, or null (and shows why) if no group is ready
  resolveTarget: () => { groupId: string; unitId: string | null; setId?: string } | null;
  onAdded: (words: Word[], groupId: string) => void;
  defaultTrack: Track;      // the course's "New words start as"
  courseLevel: CourseLevel; // for the "Already know?" / "Quiz only?" hints
};

export function PasteList({ resolveTarget, onAdded, defaultTrack, courseLevel }: Props) {
  const c = useTheme();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const input = { ...glassInput(c), borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 };
  const label = { ...typography.label, color: c.muted } as const;
  const lines = parse(text);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // "Already in <group>": Move it here keeps the word and its progress; Delete the original looks it up fresh
  function moveRow(r: Row) {
    if (!r.ex) return;
    const target = resolveTarget();
    if (!target) return;
    const ex = r.ex;
    const m = moveWordHere(ex.word, target.groupId, target.unitId, target.setId);
    update(r.key, { status: 'moved', note: `Moved here from ${ex.groupName} ✓`, on: false });
    offerUndo(`Moved ${ex.word.word} here from ${ex.groupName}`, () => {
      m.undo();
      update(r.key, { status: 'exists', note: undefined, ex: existingWord(ex.word.word) ?? ex });
    });
  }
  function deleteOriginalRow(r: Row) {
    if (!r.ex) return;
    const ex = r.ex;
    deleteWordSoon(ex.word.id);
    offerUndo(`Deleted ${ex.word.word} from ${ex.groupName}`, () => {
      undoDeleteWord(ex.word.id);
      update(r.key, { status: 'exists', ex, note: undefined, on: false });
    });
    void lookUpOne({ ...r, ex: undefined });
  }

  async function lookUpOne(r: Row) {
    const ex = existingWord(r.word);
    if (ex) {
      update(r.key, { status: 'exists', ex, note: undefined, on: false });
      return;
    }
    update(r.key, { status: 'loading', note: undefined, ex: undefined });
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
      if (!sense) {
        const why = errors.length ? ` (${errors.join('; ')})` : '';
        update(r.key, { status: 'missing', note: `Looked up ${tried.join(', ')} in 한국어기초사전: nothing found${why}. Tap Try again, or fill in the meaning and sentence yourself.`, meaning: r.hint, on: false });
        return;
      }
      const { examples, borrowed } = await examplesWithFallback(sense, senses, r.word);
      const asNote = foundAs ? `Found under ${foundAs} (${r.word} is its polite form).` : undefined;
      update(r.key, {
        status: 'ready', senses, sense, examples,
        // Your English if you typed one; otherwise the dictionary's
        meaning: r.hint.trim() || meaningFor(sense, r.word),
        sentenceKo: examples[0] ?? '',
        level: sense.level || undefined,
        note: [asNote, !examples.length
          ? `The dictionary has no example using ${r.word}. Type a sentence.`
          : borrowed ? 'This meaning has no example, so these are from another meaning. Check it fits.' : undefined]
          .filter(Boolean).join(' ') || undefined,
        on: examples.length > 0,
      });
    } catch (e) {
      update(r.key, { status: 'error', note: (e as Error).message, meaning: r.hint, on: false });
    }
  }

  async function lookUpAll() {
    if (!lines.length) return;
    setProblem(null);
    const fresh: Row[] = lines.map((l, i) => ({
      key: `${l.word}-${i}`, word: l.word, hint: l.hint, status: 'loading', senses: [], sense: null,
      examples: [], meaning: l.hint, sentenceKo: '', track: defaultTrack, on: false, open: false,
    }));
    setRows(fresh);
    setBusy(true);
    // One at a time with a short pause: the dictionary drops requests that come too fast
    for (const r of fresh) {
      await lookUpOne(r);
      await wait(250);
    }
    setBusy(false);
  }

  async function chooseSense(r: Row, s: Sense) {
    update(r.key, { sense: s, meaning: meaningFor(s, r.word), level: s.level || undefined, open: false, examples: [], sentenceKo: '' });
    const { examples, borrowed } = await examplesWithFallback(s, r.senses, r.word);
    update(r.key, {
      examples, sentenceKo: examples[0] ?? '',
      note: !examples.length ? 'The dictionary has no example for this meaning. Type a sentence.'
        : borrowed ? 'This meaning has no example, so these are from another meaning. Check it fits.' : undefined,
    });
  }

  const chosen = rows.filter((r) => r.on);

  function addAll() {
    const incomplete = chosen.filter((r) => !r.meaning.trim() || !r.sentenceKo.trim());
    if (incomplete.length) {
      setProblem(`Add a meaning and a sentence for ${incomplete.map((r) => r.word).join(', ')}, or untick them.`);
      return;
    }
    if (!chosen.length) return;
    const target = resolveTarget();
    if (!target) return;
    const words = chosen.map((r) =>
      addUserWord(
        target.groupId,
        { word: r.word, meaning: r.meaning.trim(), sentenceKo: r.sentenceKo.trim(), sentenceEn: '', level: r.level, track: r.track },
        target.unitId,
        target.setId,
      ),
    );
    onAdded(words, target.groupId);
    setRows((rs) => rs.filter((r) => !r.on));
    setText('');
    setProblem(null);
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={label}>PASTE YOUR LIST</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoCorrect={false}
        autoCapitalize="none"
        placeholder={'One word per line, with your English after it (it\u2019s kept as the meaning):\n드시다, to eat\n진지 - meal\n성함'}
        placeholderTextColor={c.muted}
        style={[input, { minHeight: 140, textAlignVertical: 'top', fontSize: 16, borderRadius: 18 }]}
      />
      {/* Look up: the main button until there are results, then a quiet capsule (Add is the main one) */}
      {busy ? (
        <View style={{ height: 54, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.ink} /></View>
      ) : rows.length === 0 ? (
        <GlowButton label={lines.length ? `Look up ${lines.length} word${lines.length === 1 ? '' : 's'}` : 'Look up'}
          icon="magnifyingglass" disabled={!lines.length} onPress={lookUpAll} />
      ) : lines.length > 0 ? (
        <Pressable onPress={lookUpAll} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: c.ink }}>Look up {lines.length} more</Text>
        </Pressable>
      ) : null}

      {/* Mark all as: Keep / Quiz only / Already know */}
      {rows.length > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text style={label}>MARK ALL AS</Text>
          {TRACKS.map((t) => {
            const on = rows.every((r) => r.track === t.value);
            return (
              <Pressable key={t.value} onPress={() => setRows((rs) => rs.map((r) => ({ ...r, track: t.value })))}
                accessibilityState={{ selected: on }}
                style={{ paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on), fontSize: 13 }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {rows.map((r) => (
        <View key={r.key} style={{ ...glassCard(c), gap: 8, padding: 12, opacity: r.status === 'moved' ? 0.6 : 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => update(r.key, { on: !r.on })} disabled={r.status === 'loading' || r.status === 'exists' || r.status === 'moved'} hitSlop={8}>
              <SymbolView name={r.on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={r.on ? c.good : c.muted} />
            </Pressable>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.ink }}>{r.word}</Text>
            {r.status === 'loading' && <ActivityIndicator />}
          </View>
          {r.note && <Text style={{ fontSize: 13, color: r.status === 'moved' ? c.goodText : c.amberText }}>{r.note}</Text>}
          {r.status === 'exists' && r.ex && (
            <AlreadyIn small word={r.word} where={r.ex.groupName} onMove={() => moveRow(r)} onDelete={() => deleteOriginalRow(r)} />
          )}
          {(r.status === 'missing' || r.status === 'error') && !busy && (
            <Pressable onPress={() => lookUpOne(r)} hitSlop={6}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Try again</Text>
            </Pressable>
          )}
          {r.status !== 'loading' && r.status !== 'exists' && r.status !== 'moved' && (
            <>
              <TextInput value={r.meaning} onChangeText={(v) => update(r.key, { meaning: v })} placeholder="Meaning in English"
                placeholderTextColor={c.muted} style={input} />
              <TextInput value={r.sentenceKo} onChangeText={(v) => update(r.key, { sentenceKo: v, on: r.on || !!v.trim() })} multiline
                placeholder="Example sentence (해요체)" placeholderTextColor={c.muted} style={input} />
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {r.senses.length > 1 && (
                  <Pressable onPress={() => update(r.key, { open: !r.open })} hitSlop={6}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>{r.open ? 'Hide meanings' : `Other meanings (${r.senses.length - 1})`}</Text>
                  </Pressable>
                )}
                {r.examples.length > 1 && (
                  <Pressable hitSlop={6} onPress={() => {
                    const i = r.examples.indexOf(r.sentenceKo);
                    update(r.key, { sentenceKo: r.examples[(i + 1) % r.examples.length] });
                  }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.ink }}>Next example</Text>
                  </Pressable>
                )}
              </View>
              {r.open && r.senses.map((s) => (
                <Pressable key={`${s.code}-${s.order}`} onPress={() => chooseSense(r, s)}
                  style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 4 }}>
                  <SymbolView name={s === r.sense ? 'largecircle.fill.circle' : 'circle'} size={16} tintColor={s === r.sense ? c.good : c.muted} />
                  <Text style={{ flex: 1, fontSize: 14, color: c.ink }}>{s.en || s.enDef} <Text style={{ color: c.textSecondary }}>· {s.ko}</Text></Text>
                </Pressable>
              ))}
              <TrackPicker small value={r.track} onChange={(t) => update(r.key, { track: t })} />
              {(() => {
                const hint = suggestTrack(r.level, courseLevel);
                if (!hint || hint === r.track) return null;
                return (
                  <Pressable onPress={() => update(r.key, { track: hint })} hitSlop={6}>
                    <Text style={{ fontSize: 13, color: c.textSecondary }}>
                      {r.level} word ·{' '}
                      <Text style={{ fontWeight: '600', color: c.ink }}>{hint === 'known' ? 'Already know?' : 'Quiz only?'}</Text>
                    </Text>
                  </Pressable>
                );
              })()}
            </>
          )}
        </View>
      ))}

      {problem && <Text selectable style={{ fontSize: 14, color: c.amberText }}>{problem}</Text>}

      {rows.length > 0 && !busy && (
        <>
          {(() => {
            const cost = keepCost(chosen.filter((r) => r.track === 'keep').length);
            return cost ? <Text style={{ fontSize: 13, color: c.ink }}>{cost}</Text> : null;
          })()}
          <Text style={{ fontSize: 12, color: c.textSecondary }}>
            New words use the iPhone voice for now. Tap ✎ Edit on a card later to add an English translation.
          </Text>
          <GlowButton onPress={addAll} disabled={!chosen.length} size="lg"
            label={chosen.length ? `Add ${chosen.length} word${chosen.length === 1 ? '' : 's'}` : 'Tick the words to add'} />
        </>
      )}
    </View>
  );
}
