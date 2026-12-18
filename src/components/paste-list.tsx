import { memo, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Button as UIButton, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel as uiLabel, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers';

import { typography, useTheme } from '../constants/colors';
import { GlowButton } from './glass/glow-button';
import { capsule, glassCard, glassInput } from './glass/form';
import { placeName } from '../lib/groups';
import { linkCheck } from '../lib/user-words';
import { AlreadyIn } from './already-in';
import { HaeyoField } from './haeyo-field';
import type { Track } from '../data/words';
import { suggestTrack, type CourseLevel } from '../lib/course-settings';
import { TRACKS, TrackPicker } from './track-picker';
import { keepCost } from '../lib/stats';
import { senseMeaning } from '../lib/krdict';
import { josa, t as tr } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';
import { WordList, editable, incomplete, needs, parse, useWordList, type Deps } from './word-list/store';

// "Type a word or paste a list" (Add words, and + → Add homework): WordBox on top, WordRows = one compact
// line per looked-up word (tap = open it), WordListButton = the screen's one main button (FooterScroll).
// What they show and do is in word-list/store.ts.

// Where words go right now, without making anything (null = a folder not made yet): for "Add to Unit 5 too"
type Peek = { groupId: string; unitId: string | null } | null;

// One list per screen. deps may change on every render
export function useNewWordList(deps: Deps): WordList {
  const [list] = useState(() => new WordList());
  useEffect(() => { list.setDeps(deps); });
  useEffect(() => { list.setActive(true); return () => list.setActive(false); }, [list]);
  return list;
}

export function WordBox({ list }: { list: WordList }) {
  const c = useTheme();
  const text = useWordList(list, (l) => l.text);
  const empty = useWordList(list, (l) => l.keys.length === 0);
  return (
    <TextInput value={text} onChangeText={(v) => list.setText(v)} multiline autoCorrect={false} autoCapitalize="none"
      accessibilityLabel={tr('Type a word or paste a list', '단어를 입력하거나 목록을 붙여넣으세요')}
      placeholder={empty
        ? tr('Type a word or paste a list\n\nOne word per line. Your own English is kept:\n드시다, to eat', '단어를 입력하거나 목록을 붙여넣으세요\n\n한 줄에 한 단어. 영어 뜻을 쓰면 그대로 써요:\n드시다, to eat')
        : tr('Type a word or paste a list', '단어를 입력하거나 목록을 붙여넣으세요')}
      placeholderTextColor={c.muted}
      style={[glassInput(c), textStyle.sentenceSmall, { minHeight: empty ? 118 : 52, maxHeight: 220, textAlignVertical: 'top' }]} />
  );
}

export function WordRows({ list, peek, newFolder, defaultTrack, courseLevel, voiceNote }: {
  list: WordList; peek: Peek;
  newFolder?: string; // the name of a folder that isn't made yet
  defaultTrack: Track; courseLevel: CourseLevel;
  voiceNote?: ReactNode;
}) {
  const c = useTheme();
  const keys = useWordList(list, (l) => l.keys);
  const problem = useWordList(list, (l) => l.problem);
  const keepN = useWordList(list, (l) => l.rows.filter((r) => r.on && (r.track ?? defaultTrack) === 'keep').length);
  // Words already elsewhere that can also go here (as text, so it's only read again when it changes)
  const elsewhere = useWordList(list, (l) => l.rows.filter((r) => r.status === 'exists' && r.ex).map((r) => `${r.key} ${r.ex!.word.id}`).join('\n'));
  const linkable = elsewhere ? elsewhere.split('\n').map((x) => x.split(' ')).filter(([, id]) => linkCheck(id, peek) === 'yes').map(([key]) => key) : [];
  const all = useWordList(list, (l) => { const first = l.rows[0]?.track ?? defaultTrack; return l.rows.every((r) => (r.track ?? defaultTrack) === first) ? first : null; });
  const cost = keepN ? keepCost(keepN) : null;

  return (
    <>
      {problem && <Text selectable accessibilityLiveRegion="polite" style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
      {keys.length > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: -6 }}>
          <Text style={{ ...typography.label, color: c.muted }}>{tr(`${keys.length} WORDS`, `단어 ${keys.length}개`)}</Text>
          <Host matchContents>
            <Menu modifiers={[uiLabel(tr('List options', '목록 옵션'))]}
              label={<UIImage systemName="ellipsis" size={17} color={c.ink} modifiers={[frame({ width: 44, height: 40 }), contentShape(shapes.rectangle())]} />}>
              {TRACKS.map((x) => (
                <UIButton key={x.value} label={tr(`Mark all as ${x.label}`, `모두 “${x.label}”로 표시`)} systemImage={all === x.value ? 'checkmark' : undefined} onPress={() => list.markAll(x.value)} />
              ))}
            </Menu>
          </Host>
        </View>
      )}
      {linkable.length > 1 && (
        <View style={{ gap: 4 }}>
          <Pressable onPress={() => list.linkAll(linkable)} accessibilityRole="button" style={capsule(c)}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr(`Add all ${linkable.length} here too`, `${linkable.length}개 모두 여기에도 추가`)}</Text>
          </Pressable>
          <Text style={{ ...textStyle.note, color: c.muted, textAlign: 'center' }}>
            {tr(`${linkable.length} words are already in another unit. Same word and card in both places.`, `단어 ${linkable.length}개가 이미 다른 단원에 있어요. 두 곳 모두 같은 단어와 카드예요.`)}
          </Text>
        </View>
      )}
      {keys.length > 0 && (
        <View style={{ gap: 8 }}>
          {keys.map((k) => (
            <WordRow key={k} id={k} list={list} groupId={peek?.groupId ?? null} unitId={peek?.unitId ?? null} newFolder={newFolder} defaultTrack={defaultTrack} courseLevel={courseLevel} />
          ))}
        </View>
      )}
      {cost && <Text style={{ ...textStyle.note, color: c.ink }}>{cost}</Text>}
      {keys.length > 0 && voiceNote}
    </>
  );
}

// The screen's one main button: looks up what's in the box, else adds the ticked words
export function WordListButton({ list }: { list: WordList }) {
  const inBox = useWordList(list, (l) => parse(l.text).length);
  const ticked = useWordList(list, (l) => l.rows.filter((r) => r.on && editable(r)).length);
  const waiting = useWordList(list, (l) => l.rows.filter((r) => r.status === 'loading').length);
  const rows = useWordList(list, (l) => l.keys.length);
  if (inBox || !rows) {
    return (
      <GlowButton size="lg" icon="magnifyingglass" disabled={!inBox} onPress={() => list.lookUp()}
        label={inBox ? tr(`Look up ${inBox} word${inBox === 1 ? '' : 's'}`, `단어 ${inBox}개 찾기`) : tr('Look up', '찾기')} />
    );
  }
  if (waiting) return <GlowButton size="lg" disabled onPress={() => {}} label={tr(`Looking up… ${waiting} left`, `찾는 중… ${waiting}개 남음`)} />;
  return (
    <GlowButton size="lg" disabled={!ticked} onPress={() => list.add()}
      label={ticked ? tr(`Add ${ticked} word${ticked === 1 ? '' : 's'}`, `단어 ${ticked}개 추가`) : tr('Tick the words to add', '추가할 단어를 체크하세요')} />
  );
}

// ---------- One word ----------

const SHOW_SENSES = 4;

const WordRow = memo(function WordRow({ id, list, groupId, unitId, newFolder, defaultTrack, courseLevel }: {
  id: string; list: WordList; groupId: string | null; unitId: string | null; newFolder?: string; defaultTrack: Track; courseLevel: CourseLevel;
}) {
  const c = useTheme();
  const big = useWindowDimensions().fontScale > 1.3; // Larger Text: the meaning goes under the word
  const r = useWordList(list, (l) => l.row(id));
  const [senseList, setSenseList] = useState<boolean | null>(null); // null = open while a meaning still needs choosing
  const [allSenses, setAllSenses] = useState(false);
  if (!r) return null;

  const can = editable(r);
  const open = can && r.open;
  const track = r.track ?? defaultTrack;
  const choose = r.senses.length > 1 && !r.hint.trim() && !r.sensePicked; // several meanings and you didn't say which
  const need = needs(r);
  const missing = !can || !incomplete(r) ? null
    : need.meaning && need.sentence ? tr('Needs a meaning and an example sentence', '뜻과 예문이 필요해요')
    : need.meaning ? tr('Needs a meaning', '뜻이 필요해요') : tr('Needs an example sentence', '예문이 필요해요');
  const whichForm = !!r.haeyoOptions?.length && !r.haeyo?.trim();
  const tags = !can ? [] : [
    choose ? tr(`${r.senses.length} meanings`, `뜻 ${r.senses.length}개`) : null,
    whichForm ? tr('Which 해요체 form?', '해요체 형태 선택') : null,
    track !== 'keep' ? TRACKS.find((x) => x.value === track)!.label : null,
  ].filter((x): x is string => !!x);
  const input = { ...glassInput(c), ...textStyle.small, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 };
  const link = { ...textStyle.label, fontFamily: font.semibold, color: c.ink } as const;
  const showSenses = senseList ?? choose;
  const senses = allSenses ? r.senses : r.senses.slice(0, SHOW_SENSES);
  const hint = suggestTrack(r.level, courseLevel);

  const peek = groupId ? { groupId, unitId } : null;
  const check = r.status === 'exists' && r.ex ? linkCheck(r.ex.word.id, peek) : 'no';

  return (
    <View style={{ ...glassCard(c), borderRadius: 18, gap: 8, paddingHorizontal: 12, paddingVertical: 4, opacity: r.status === 'moved' ? 0.6 : 1, ...(missing ? { borderColor: c.amberEdge } : null) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {r.status === 'loading' ? <View style={{ width: 34, alignItems: 'flex-start' }}><ActivityIndicator size="small" color={c.muted} /></View> : (
          <Pressable onPress={() => list.toggleOn(r.key)} disabled={!can} hitSlop={6} accessibilityRole="checkbox" accessibilityState={{ checked: r.on, disabled: !can }}
            accessibilityLabel={tr(`Add ${r.word}`, `${r.word} 추가`)} style={{ width: 34, minHeight: 44, justifyContent: 'center' }}>
            <SymbolView name={r.status === 'moved' || r.on ? 'checkmark.circle.fill' : 'circle'} size={22} tintColor={r.status === 'moved' || r.on ? c.good : c.muted} />
          </Pressable>
        )}
        <Pressable onPress={() => list.toggleOpen(r.key)} disabled={!can} accessibilityRole="button" accessibilityState={{ expanded: open, disabled: !can }}
          accessibilityLabel={[r.word, r.meaning, ...tags, missing].filter(Boolean).join(', ')}
          accessibilityHint={!can ? undefined : open ? tr('Open. Tap to close', '열림. 눌러서 닫기') : tr('Closed. Tap to open', '닫힘. 눌러서 열기')}
          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ flex: 1, flexDirection: big ? 'column' : 'row', alignItems: big ? 'flex-start' : 'center', gap: big ? 2 : 8, paddingVertical: big ? 8 : 0 }}>
            <Text numberOfLines={big ? 2 : 1} style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink, ...(big ? null : { maxWidth: '62%' }) }}>{r.word}</Text>
            {can && !!r.meaning.trim() && (
              <Text numberOfLines={big ? 2 : 1} style={{ ...textStyle.small, color: c.textSecondary, ...(big ? null : { flex: 1 }) }}>{r.meaning}</Text>
            )}
          </View>
          {can && <SymbolView name={open ? 'chevron.up' : 'chevron.down'} size={12} tintColor={c.muted} />}
        </Pressable>
      </View>

      {/* What needs a look, also while the line is closed */}
      {tags.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 38, marginTop: -8, paddingBottom: 6 }}>
          {tags.map((x, i) => {
            const ask = i < (choose ? 1 : 0) + (whichForm ? 1 : 0);
            return (
              <Pressable key={x} onPress={() => { if (!open) list.toggleOpen(r.key); }} accessible={false}
                style={{ paddingHorizontal: 9, paddingVertical: 2, borderRadius: 10, backgroundColor: ask ? c.amberBg : c.glassChip, borderWidth: 1, borderColor: ask ? c.amberEdge : c.glassEdge }}>
                <Text style={{ ...textStyle.caption, fontFamily: font.semibold, color: ask ? c.amberText : c.textSecondary }}>{x}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {(missing || r.note) && (
        <View style={{ gap: 2, paddingLeft: 38, marginTop: -6, paddingBottom: 6 }}>
          {missing && <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.amberText }}>{missing}</Text>}
          {r.note && <Text selectable style={{ ...textStyle.note, color: r.status === 'moved' ? c.goodText : c.amberText }}>{r.note}</Text>}
        </View>
      )}

      {r.status === 'exists' && r.ex && (
        <View style={{ paddingLeft: 38, paddingBottom: 8, marginTop: -6 }}>
          <AlreadyIn small word={r.word} where={r.ex.where} here={check === 'here' && peek ? placeName(peek.groupId, peek.unitId) : null}
            linkTo={check !== 'yes' ? null : peek ? placeName(peek.groupId, peek.unitId, peek.groupId === r.ex.groupId) : newFolder || tr('the new folder', '새 폴더')}
            onLink={() => list.link(r.key)} onMove={() => list.move(r.key)} onDelete={() => list.deleteOriginal(r.key)} />
        </View>
      )}

      {open && (
        <View style={{ gap: 8, paddingBottom: 10 }}>
          <TextInput value={r.meaning} onChangeText={(v) => list.edit(r.key, { meaning: v })} placeholder={tr('Meaning in English', '영어 뜻')} placeholderTextColor={c.muted}
            accessibilityLabel={tr(`Meaning of ${r.word}`, `${r.word}의 뜻`)} style={input} />
          {r.senses.length > 1 && (
            <View style={{ gap: 2, paddingHorizontal: 4 }}>
              <Pressable onPress={() => setSenseList(!showSenses)} accessibilityRole="button" accessibilityState={{ expanded: showSenses }} hitSlop={4} style={{ minHeight: 32, justifyContent: 'center' }}>
                <Text style={link}>{showSenses ? tr('Hide meanings', '뜻 숨기기') : tr(`Other meanings (${r.senses.length - 1})`, `다른 뜻 (${r.senses.length - 1})`)}</Text>
              </Pressable>
              {showSenses && senses.map((s) => (
                <Pressable key={`${s.code}-${s.order}`} onPress={() => { setSenseList(true); void list.chooseSense(r.key, s); }} accessibilityRole="radio" accessibilityState={{ checked: s === r.sense }}
                  style={{ flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 40, paddingVertical: 4 }}>
                  <SymbolView name={s === r.sense ? 'largecircle.fill.circle' : 'circle'} size={16} tintColor={s === r.sense ? c.good : c.muted} />
                  <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>{senseMeaning(s)} <Text style={{ color: c.textSecondary }}>· {s.ko}</Text></Text>
                </Pressable>
              ))}
              {showSenses && r.senses.length > SHOW_SENSES && (
                <Pressable onPress={() => setAllSenses(!allSenses)} accessibilityRole="button" hitSlop={4} style={{ minHeight: 32, justifyContent: 'center' }}>
                  <Text style={link}>{allSenses ? tr('Show fewer meanings', '뜻 접기') : tr(`Show ${r.senses.length - SHOW_SENSES} more meanings`, `뜻 ${r.senses.length - SHOW_SENSES}개 더 보기`)}</Text>
                </Pressable>
              )}
            </View>
          )}
          <TextInput value={r.sentenceKo} onChangeText={(v) => list.edit(r.key, { sentenceKo: v })} multiline placeholder={tr('Example sentence (해요체)', '예문 (해요체)')} placeholderTextColor={c.muted}
            accessibilityLabel={tr(`Example sentence for ${r.word}`, `${r.word} 예문`)} style={[input, textStyle.sentenceSmall]} />
          {r.examples.length > 1 && (
            <Pressable onPress={() => list.nextExample(r.key)} accessibilityRole="button" hitSlop={4} style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 4 }}>
              <Text style={link}>{tr('Next example', '다음 예문')}</Text>
            </Pressable>
          )}
          {typeof r.haeyo === 'string' && <HaeyoField value={r.haeyo} options={r.haeyoOptions} onChange={(v) => list.edit(r.key, { haeyo: v })} />}
          <TextInput value={r.sentenceEn} onChangeText={(v) => list.edit(r.key, { sentenceEn: v })} placeholder={tr('English translation (optional)', '영어 번역 (선택)')} placeholderTextColor={c.muted}
            accessibilityLabel={tr(`English translation of the example for ${r.word}`, `${r.word} 예문의 영어 번역`)} style={input} />
          <TrackPicker small value={track} onChange={(x) => list.edit(r.key, { track: x })} />
          {hint && hint !== track && (
            <Pressable onPress={() => list.edit(r.key, { track: hint })} accessibilityRole="button" hitSlop={6}>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {tr(`${r.level} word`, `${r.level} 단어`)} · <Text style={{ fontWeight: '600', color: c.ink }}>{hint === 'known' ? tr('Already know?', '이미 알아요?') : tr('Quiz only?', '퀴즈만?')}</Text>
              </Text>
            </Pressable>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 }}>
            {r.status !== 'ready' ? (
              <Pressable onPress={() => list.retry(r.key)} accessibilityRole="button" hitSlop={6} style={{ minHeight: 32, justifyContent: 'center' }}>
                <Text style={link}>{tr('Try again', '다시 시도')}</Text>
              </Pressable>
            ) : <View />}
            <Pressable onPress={() => list.remove(r.key)} accessibilityRole="button" accessibilityLabel={tr(`Remove ${r.word} from the list`, `목록에서 ${josa(r.word, '을', '를')} 빼기`)} hitSlop={6} style={{ minHeight: 32, justifyContent: 'center' }}>
              <Text style={{ ...link, color: c.danger }}>{tr('Remove', '빼기')}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
});
