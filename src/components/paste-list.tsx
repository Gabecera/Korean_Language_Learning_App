import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { typography, useTheme } from '../constants/colors';
import { GlowButton } from './glass/glow-button';
import { capsule, chipStyle, chipText, glassCard, glassInput } from './glass/form';
import { existingWord, placeName, type ExistingWord } from '../lib/groups';
import { addUserWord, deleteWordSoon, linkCheck, linkWord, moveWordHere, undoDeleteWord } from '../lib/user-words';
import { offerUndo } from '../lib/undo';
import { AlreadyIn } from './already-in';
import { HaeyoField } from './haeyo-field';
import type { Track, Word } from '../data/words';
import { suggestTrack, type CourseLevel } from '../lib/course-settings';
import { TRACKS, TrackPicker } from './track-picker';
import { keepCost } from '../lib/stats';
import { examplesFor, haeyoByMeaning, haeyoFor, searchWord, senseMeaning, type Sense } from '../lib/krdict';

import { josa, t as tr } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';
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
  haeyo?: string | null;  // undefined = not looked up (checked later from Settings), null = not a verb or adjective
  haeyoOptions?: string[]; // several verbs spelled the same and your English doesn't tell which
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
  return `${senseMeaning(s)}${pron}`;
}

type Props = {
  // Returns the group (and unit) to add to, or null (and shows why) if no group is ready
  resolveTarget: () => { groupId: string; unitId: string | null; setId?: string } | null;
  // Where words go right now, without making anything (null = a folder not made yet): for "Add to Unit 5 too"
  target: { groupId: string; unitId: string | null } | null;
  onAdded: (words: Word[], groupId: string) => void;
  defaultTrack: Track;      // the course's "New words start as"
  courseLevel: CourseLevel; // for the "Already know?" / "Quiz only?" hints
};

export function PasteList({ resolveTarget, target: peek, onAdded, defaultTrack, courseLevel }: Props) {
  const c = useTheme();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const input = { ...glassInput(c), ...textStyle.small, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 };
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
    update(r.key, { status: 'moved', note: tr(`Moved here from ${ex.groupName} ✓`, `${ex.groupName}에서 옮겨 왔어요 ✓`), on: false });
    offerUndo(tr(`Moved ${ex.word.word} here from ${ex.groupName}`, `${ex.groupName}에서 ${ex.word.word} 옮김`), () => {
      m.undo();
      update(r.key, { status: 'exists', note: undefined, ex: existingWord(ex.word.word) ?? ex });
    });
  }
  // "Add to Unit 5 too": the same word also goes into the unit you're adding to (one card)
  const linkInfo = (r: Row) => {
    if (r.status !== 'exists' || !r.ex) return { check: 'no' as const, to: null };
    const check = linkCheck(r.ex.word.id, peek);
    const to = check !== 'yes' ? null : peek ? placeName(peek.groupId, peek.unitId, peek.groupId === r.ex.groupId) : tr('the new folder', '새 폴더');
    return { check, to };
  };
  // Returns how to take it back out (null = nothing was linked)
  function linkRow(r: Row, quiet = false): (() => void) | null {
    if (!r.ex) return null;
    const target = resolveTarget();
    if (!target) return null;
    const ex = r.ex;
    const l = linkWord(ex.word.id, target.groupId, target.unitId, target.setId);
    if (!l) return null;
    const back = () => { l.undo(); update(r.key, { status: 'exists', note: undefined, ex }); };
    const there = placeName(target.groupId, target.unitId, target.groupId === ex.groupId);
    update(r.key, { status: 'moved', note: tr(`Also in ${there} now ✓`, `이제 ${there}에도 있어요 ✓`), on: false });
    if (!quiet) offerUndo(tr(`Added ${ex.word.word} to ${there} too`, `${there}에도 ${ex.word.word} 추가함`), back);
    return back;
  }
  // "Add all N here too": every word already elsewhere that can also go here, one Undo for all
  function linkAll() {
    const backs = rows.filter((r) => linkInfo(r).check === 'yes').map((r) => linkRow(r, true)).filter((b): b is () => void => !!b);
    if (!backs.length) return;
    offerUndo(tr(`Added ${backs.length} words here too`, `단어 ${backs.length}개를 여기에도 추가함`), () => { for (const b of backs) b(); });
  }
  const linkable = rows.filter((r) => linkInfo(r).check === 'yes');
  function deleteOriginalRow(r: Row) {
    if (!r.ex) return;
    const ex = r.ex;
    deleteWordSoon(ex.word.id);
    offerUndo(tr(`Deleted ${ex.word.word} from ${ex.groupName}`, `${ex.groupName}에서 ${ex.word.word} 삭제됨`), () => {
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
    update(r.key, { status: 'loading', note: undefined, ex: undefined, haeyo: undefined, haeyoOptions: undefined });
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
        update(r.key, { status: 'missing', note: tr(`Looked up ${tried.join(', ')} in 한국어기초사전: nothing found${why}. Tap Try again, or fill in the meaning and sentence yourself.`, `한국어기초사전에서 ${josa(tried.join(', '), '을', '를')} 찾았지만 결과가 없어요${why}. 다시 시도를 누르거나 뜻과 예문을 직접 입력하세요.`), meaning: r.hint, haeyo: null, on: false });
        return;
      }
      const { examples, borrowed } = await examplesWithFallback(sense, senses, r.word);
      // Your own English decides between verbs spelled the same (걷다, to walk → 걸어요)
      const haeyo = await (r.hint.trim()
        ? haeyoByMeaning(senses, r.word, r.hint)
        : haeyoFor(sense, r.word).then((form) => ({ form, options: [] as string[] }))).catch(() => null);
      const asNote = foundAs ? tr(`Found under ${foundAs} (${r.word} is its polite form).`, `${josa(foundAs, '으로', '로')} 찾았어요 (${josa(r.word, '은', '는')} 높임말이에요).`) : undefined;
      update(r.key, {
        status: 'ready', senses, sense, examples,
        // Your English if you typed one; otherwise the dictionary's
        meaning: r.hint.trim() || meaningFor(sense, r.word),
        sentenceKo: examples[0] ?? '',
        haeyo: haeyo?.form, haeyoOptions: haeyo?.options,
        level: sense.level || undefined,
        note: [asNote, !examples.length
          ? tr(`The dictionary has no example using ${r.word}. Type a sentence.`, `사전에 ${josa(r.word, '을', '를')} 쓴 예문이 없어요. 문장을 입력하세요.`)
          : borrowed ? tr('This meaning has no example, so these are from another meaning. Check it fits.', '이 뜻에는 예문이 없어서 다른 뜻의 예문을 가져왔어요. 맞는지 확인하세요.') : undefined]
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
    update(r.key, { sense: s, meaning: meaningFor(s, r.word), level: s.level || undefined, open: false, examples: [], sentenceKo: '', haeyo: undefined, haeyoOptions: undefined });
    const { examples, borrowed } = await examplesWithFallback(s, r.senses, r.word);
    const haeyo = await haeyoFor(s, r.word).catch(() => undefined);
    // Skipped if you've picked another meaning since
    setRows((rs) => rs.map((x) => (x.key !== r.key || x.sense !== s ? x : {
      ...x,
      haeyo,
      examples, sentenceKo: examples[0] ?? '',
      note: !examples.length ? tr('The dictionary has no example for this meaning. Type a sentence.', '사전에 이 뜻의 예문이 없어요. 문장을 입력하세요.')
        : borrowed ? tr('This meaning has no example, so these are from another meaning. Check it fits.', '이 뜻에는 예문이 없어서 다른 뜻의 예문을 가져왔어요. 맞는지 확인하세요.') : undefined,
    })));
  }

  const chosen = rows.filter((r) => r.on);

  function addAll() {
    const incomplete = chosen.filter((r) => !r.meaning.trim() || !r.sentenceKo.trim());
    if (incomplete.length) {
      setProblem(tr(`Add a meaning and a sentence for ${incomplete.map((r) => r.word).join(', ')}, or untick them.`, `${incomplete.map((r) => r.word).join(', ')}의 뜻과 예문을 입력하거나 체크를 해제하세요.`));
      return;
    }
    if (!chosen.length) return;
    const target = resolveTarget();
    if (!target) return;
    const words = chosen.map((r) =>
      addUserWord(
        target.groupId,
        { word: r.word, meaning: r.meaning.trim(), sentenceKo: r.sentenceKo.trim(), sentenceEn: '', level: r.level, track: r.track, haeyo: r.haeyo === null ? '' : r.haeyo },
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
      <Text style={label}>{tr('PASTE YOUR LIST', '목록 붙여넣기')}</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoCorrect={false}
        autoCapitalize="none"
        placeholder={tr('One word per line, with your English after it (it\u2019s kept as the meaning):\n드시다, to eat\n진지 - meal\n성함', '한 줄에 한 단어, 뒤에 영어 뜻을 쓰면 그대로 뜻이 돼요:\n드시다, to eat\n진지 - meal\n성함')}
        placeholderTextColor={c.muted}
        style={[input, { minHeight: 140, textAlignVertical: 'top', ...textStyle.sentenceSmall, borderRadius: 18 }]}
      />
      {/* Look up: the main button until there are results, then a quiet capsule (Add is the main one) */}
      {busy ? (
        <View style={{ height: 54, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.ink} /></View>
      ) : rows.length === 0 ? (
        <GlowButton label={lines.length ? tr(`Look up ${lines.length} word${lines.length === 1 ? '' : 's'}`, `단어 ${lines.length}개 찾기`) : tr('Look up', '찾기')}
          icon="magnifyingglass" disabled={!lines.length} onPress={lookUpAll} />
      ) : lines.length > 0 ? (
        <Pressable onPress={lookUpAll} accessibilityRole="button" style={capsule(c)}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr(`Look up ${lines.length} more`, `${lines.length}개 더 찾기`)}</Text>
        </Pressable>
      ) : null}

      {/* Mark all as: Keep / Quiz only / Already know */}
      {rows.length > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text style={label}>{tr('MARK ALL AS', '모두 표시')}</Text>
          {TRACKS.map((t) => {
            const on = rows.every((r) => r.track === t.value);
            return (
              <Pressable key={t.value} onPress={() => setRows((rs) => rs.map((r) => ({ ...r, track: t.value })))}
                accessibilityState={{ selected: on }}
                style={{ paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', ...chipStyle(c, on) }}>
                <Text style={{ ...chipText(c, on), ...textStyle.label, fontFamily: font.semibold }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {linkable.length > 1 && (
        <View style={{ gap: 4 }}>
          <Pressable onPress={linkAll} accessibilityRole="button" style={capsule(c)}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
              {tr(`Add all ${linkable.length} here too`, `${linkable.length}개 모두 여기에도 추가`)}
            </Text>
          </Pressable>
          <Text style={{ ...textStyle.note, color: c.muted, textAlign: 'center' }}>
            {tr(`${linkable.length} words are already in another unit. Same word and card in both places.`, `단어 ${linkable.length}개가 이미 다른 단원에 있어요. 두 곳 모두 같은 단어와 카드예요.`)}
          </Text>
        </View>
      )}

      {rows.map((r) => (
        <View key={r.key} style={{ ...glassCard(c), gap: 8, padding: 12, opacity: r.status === 'moved' ? 0.6 : 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => update(r.key, { on: !r.on })} disabled={r.status === 'loading' || r.status === 'exists' || r.status === 'moved'} hitSlop={8}>
              <SymbolView name={r.on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={r.on ? c.good : c.muted} />
            </Pressable>
            <Text style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, color: c.ink }}>{r.word}</Text>
            {r.status === 'loading' && <ActivityIndicator />}
          </View>
          {r.note && <Text style={{ ...textStyle.note, color: r.status === 'moved' ? c.goodText : c.amberText }}>{r.note}</Text>}
          {r.status === 'exists' && r.ex && (
            <AlreadyIn small word={r.word} where={r.ex.where} here={linkInfo(r).check === 'here' && peek ? placeName(peek.groupId, peek.unitId) : null} linkTo={linkInfo(r).to}
              onLink={() => linkRow(r)} onMove={() => moveRow(r)} onDelete={() => deleteOriginalRow(r)} />
          )}
          {(r.status === 'missing' || r.status === 'error') && !busy && (
            <Pressable onPress={() => lookUpOne(r)} hitSlop={6}>
              <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{tr('Try again', '다시 시도')}</Text>
            </Pressable>
          )}
          {r.status !== 'loading' && r.status !== 'exists' && r.status !== 'moved' && (
            <>
              <TextInput value={r.meaning} onChangeText={(v) => update(r.key, { meaning: v })} placeholder={tr('Meaning in English', '영어 뜻')}
                placeholderTextColor={c.muted} style={input} />
              {typeof r.haeyo === 'string' && (
                <HaeyoField value={r.haeyo} options={r.haeyoOptions} onChange={(v) => update(r.key, { haeyo: v })} />
              )}
              <TextInput value={r.sentenceKo} onChangeText={(v) => update(r.key, { sentenceKo: v, on: r.on || !!v.trim() })} multiline
                placeholder={tr('Example sentence (해요체)', '예문 (해요체)')} placeholderTextColor={c.muted} style={[input, textStyle.sentenceSmall]} />
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {r.senses.length > 1 && (
                  <Pressable onPress={() => update(r.key, { open: !r.open })} hitSlop={6}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{r.open ? tr('Hide meanings', '뜻 숨기기') : tr(`Other meanings (${r.senses.length - 1})`, `다른 뜻 (${r.senses.length - 1})`)}</Text>
                  </Pressable>
                )}
                {r.examples.length > 1 && (
                  <Pressable hitSlop={6} onPress={() => {
                    const i = r.examples.indexOf(r.sentenceKo);
                    update(r.key, { sentenceKo: r.examples[(i + 1) % r.examples.length] });
                  }}>
                    <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{tr('Next example', '다음 예문')}</Text>
                  </Pressable>
                )}
              </View>
              {r.open && r.senses.map((s) => (
                <Pressable key={`${s.code}-${s.order}`} onPress={() => chooseSense(r, s)}
                  style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 4 }}>
                  <SymbolView name={s === r.sense ? 'largecircle.fill.circle' : 'circle'} size={16} tintColor={s === r.sense ? c.good : c.muted} />
                  <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>{senseMeaning(s)} <Text style={{ color: c.textSecondary }}>· {s.ko}</Text></Text>
                </Pressable>
              ))}
              <TrackPicker small value={r.track} onChange={(t) => update(r.key, { track: t })} />
              {(() => {
                const hint = suggestTrack(r.level, courseLevel);
                if (!hint || hint === r.track) return null;
                return (
                  <Pressable onPress={() => update(r.key, { track: hint })} hitSlop={6}>
                    <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                      {tr(`${r.level} word`, `${r.level} 단어`)} ·{' '}
                      <Text style={{ fontWeight: '600', color: c.ink }}>{hint === 'known' ? tr('Already know?', '이미 알아요?') : tr('Quiz only?', '퀴즈만?')}</Text>
                    </Text>
                  </Pressable>
                );
              })()}
            </>
          )}
        </View>
      ))}

      {problem && <Text selectable style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}

      {rows.length > 0 && !busy && (
        <>
          {(() => {
            const cost = keepCost(chosen.filter((r) => r.track === 'keep').length);
            return cost ? <Text style={{ ...textStyle.note, color: c.ink }}>{cost}</Text> : null;
          })()}
          <Text style={{ ...textStyle.caption, color: c.textSecondary }}>
            {tr('New words use the iPhone voice for now. Tap ✎ Edit on a card later to add an English translation.', '새 단어는 당분간 iPhone 목소리를 써요. 나중에 카드에서 ✎ 편집을 누르면 영어 번역을 추가할 수 있어요.')}
          </Text>
          <GlowButton onPress={addAll} disabled={!chosen.length} size="lg"
            label={chosen.length ? tr(`Add ${chosen.length} word${chosen.length === 1 ? '' : 's'}`, `단어 ${chosen.length}개 추가`) : tr('Tick the words to add', '추가할 단어를 체크하세요')} />
        </>
      )}
    </View>
  );
}
