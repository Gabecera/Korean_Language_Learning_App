import { askDetails } from '../lib/report-prompt';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { nav } from '../lib/nav';
import { SymbolView } from 'expo-symbols';
import { Button as UIButton, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel as uiLabel, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers';
import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { CloseButton, glassCard, glassInput } from '../components/glass/form';
import { FooterScroll } from '../components/footer-scroll';
import { useLeaveGuard } from '../components/leave-guard';
import { audio } from '../data/audio-manifest';
import { getGroups, originalWord, placeName } from '../lib/groups';
import { deleteWordSoon, getSet, haeyoChecked, isUserWord, saveWordEdit, setTrack, undoDeleteWord, wordPlaces } from '../lib/user-words';
import { HaeyoField } from '../components/haeyo-field';
import { TRACKS, TrackPicker } from '../components/track-picker';
import type { Track } from '../data/words';
import { offerUndo } from '../lib/undo';
import { addReport, db } from '../lib/db';
import { SUPPORT_EMAIL } from '../lib/settings';
import { examplesFor, haeyoByMeaning, haeyoFor, searchWord, senseMeaning, sentencesWith, type Sense } from '../lib/krdict';
import { pastChecks, type MasteryCheck } from '../lib/mastery';
import { josa, locale, t as tr } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

const RESULT = { got: tr('Got it', '이해함'), partly: tr('Partly', '일부 이해'), missed: tr('Missed', '놓침') } as const;

// Edit word, kept calm (Dec 18): the word, its meaning and its example, with Save at the bottom. The dictionary
// suggestions and everything else are in two sections that start closed; actions are in the ••• menu.

// Your own translation, not the automatic one (that one is made again when the sentence changes)
const ownTranslation = (id: string) => db.getFirstSync<{ sentence_en: string }>('SELECT sentence_en FROM user_words WHERE id = ?', [id])?.sentence_en !== '';

export default function EditWordScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [found] = useState(() => {
    for (const g of getGroups()) {
      const w = g.words.find((x) => x.id === id && !x.homeGroupId); // its home
      if (w) return { w, groupName: g.name };
    }
    return null;
  });
  const [word, setWord] = useState(found?.w.word ?? '');
  const [meaning, setMeaning] = useState(found?.w.meaning ?? '');
  const [sentenceKo, setSentenceKo] = useState(found?.w.sentenceKo ?? '');
  const [sentenceEn, setSentenceEn] = useState(found?.w.sentenceEn ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  // Keep / Quiz only / Already know: only words you added in the app
  const [userWord] = useState(() => (found ? isUserWord(found.w.id) : false));
  // Its 해요체 form (text null = not a verb or adjective), and the word it belongs to: after the word changes the old
  // form is never shown or saved. forWord null = never checked, so the first lookup fills it in.
  const [haeyo, setHaeyo] = useState<{ forWord: string | null; text: string | null; options: string[] }>(() => ({
    forWord: found && haeyoChecked(found.w.id) ? found.w.word : null, text: found?.w.haeyo ?? '', options: [],
  }));
  // Every unit the word is in (one word in two units): "발음 연습 · Unit 2 · Set 1"
  const [places] = useState(() => (found ? wordPlaces(found.w.id).map((p) => {
    const set = p.setId ? getSet(p.setId) : null;
    return [placeName(p.groupId, p.unitId), set?.name].filter(Boolean).join(' · ');
  }) : []));
  const [haeyoEdited, setHaeyoEdited] = useState(false); // by you, not filled in by a lookup
  const [typedTranslation] = useState(() => (found ? !!found.w.sentenceEn && ownTranslation(found.w.id) : false));
  const [track, setTrackChoice] = useState<Track>(found?.w.track ?? 'keep');
  // Real-speech checks (newest first), read again when you come back from one
  const [checks, setChecks] = useState<MasteryCheck[]>(() => (found ? pastChecks(found.w.id) : []));
  useFocusEffect(useCallback(() => { if (found) setChecks(pastChecks(found.w.id)); }, [found]));

  const [findOpen, setFindOpen] = useState(false); // Find another meaning or example
  const [moreOpen, setMoreOpen] = useState(false);

  // Dictionary suggestions: meanings and example sentences for the current word
  const [senses, setSenses] = useState<Sense[]>([]);
  const [picked, setPicked] = useState<Sense | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);
  // Dictionary sentences from any entry that use the word (also works for phrases and idioms)
  const [usedIn, setUsedIn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const haeyoNow = haeyo.forWord === word.trim();
  // Shown for verbs and adjectives: not for a noun that ends in 다 (바다), unless it has a form saved
  const verbNow = word.trim().endsWith('다') && !(haeyoNow && haeyo.text === null)
    && ((haeyoNow && !!haeyo.text) || !senses.length || senses.some((s) => s.pos === '동사' || s.pos === '형용사'));
  const lookupId = useRef(0); // ignores answers to older lookups after you keep typing
  const lookedUp = useRef<string | null>(null);
  const [lookupNote, setLookupNote] = useState<string | null>(null);

  async function loadExamples(s: Sense) {
    setPicked(s);
    try { setExamples(await examplesFor(s)); } catch { setExamples([]); }
  }

  async function lookUp(q = word) {
    if (!q.trim()) return;
    const id = ++lookupId.current;
    lookedUp.current = q.trim();
    setBusy(true); setLookupNote(null); setSenses([]); setPicked(null); setExamples([]); setUsedIn([]); setShowAll(false);
    try {
      const [found, sentences] = await Promise.all([searchWord(q), sentencesWith(q).catch(() => [])]);
      if (id !== lookupId.current) return;
      setSenses(found);
      setUsedIn(sentences);
      if (userWord && found.length && q.trim() !== haeyo.forWord) {
        haeyoByMeaning(found, q, meaning).then(({ form, options }) => {
          // Unless you typed one for this word in the meantime
          if (id !== lookupId.current) return;
          setHaeyo((h) => (h.forWord === q.trim() ? h : { forWord: q.trim(), text: form, options }));
          if (options.length) setMoreOpen(true); // two possible forms: yours to choose
        }, () => {});
      }
      if (!found.length) {
        setLookupNote(sentences.length
          ? tr('Not a word in 한국어기초사전, but these dictionary sentences use it.', '한국어기초사전에 없는 단어지만, 이 단어를 쓴 사전 예문이 있어요.')
          : tr('Not in 한국어기초사전, so no suggestions.', '한국어기초사전에 없어서 추천이 없어요.'));
      }
      // Start with the meaning that matches what the card already says, else the first
      const current = meaning.toLowerCase();
      const match = found.find((s) => s.en && current.includes(s.en.toLowerCase().split(/[;,]/)[0].trim())) ?? found[0];
      if (match) await loadExamples(match);
    } catch (e) {
      if (id === lookupId.current) setLookupNote((e as Error).message);
    } finally {
      if (id === lookupId.current) setBusy(false);
    }
  }

  // A changed word: its meaning may be wrong now, so look it up when you pause typing and open the suggestions
  function lookUpNewWord() {
    const q = word.trim();
    if (!found || !q || q === lookedUp.current || (lookedUp.current === null && q === found.w.word)) return;
    setFindOpen(true);
    void lookUp(word);
  }
  useEffect(() => {
    const t = setTimeout(lookUpNewWord, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word]);

  // The dictionary is only asked when you open its section
  function toggleFind() {
    if (!findOpen && word.trim() !== lookedUp.current) void lookUp();
    setFindOpen(!findOpen);
  }

  // Leaving with unsaved changes (✕ or swiping the screen down): ask first
  const dirty = !!found && (word !== found.w.word || meaning !== found.w.meaning || sentenceKo !== found.w.sentenceKo
    || sentenceEn !== found.w.sentenceEn || track !== (found.w.track ?? 'keep') || haeyoEdited);
  const { close, leaveNow } = useLeaveGuard(dirty, (leave) => {
    Alert.alert(tr('Save your changes?', '변경 내용을 저장할까요?'), tr(`You changed ${found?.w.word}.`, `${josa(found?.w.word ?? '', '을', '를')} 바꿨어요.`), [
      { text: tr('Keep editing', '계속 편집'), style: 'cancel' },
      { text: tr('Discard', '저장 안 함'), style: 'destructive', onPress: leave },
      { text: tr('Save', '저장'), onPress: () => { if (save()) leave(); } },
    ]);
  });

  function applyMeaning(s: Sense) {
    const pron = s.pron && s.pron.replace(/\s/g, '') !== word.trim().replace(/\s/g, '') ? `  [${s.pron}]` : '';
    setMeaning(`${senseMeaning(s)}${pron}`);
    loadExamples(s);
    // The form of the entry you picked (걷다 walk → 걸어요, roll up → 걷어요)
    const q = word.trim();
    const id = lookupId.current;
    if (userWord) haeyoFor(s, q).then((form) => { if (form !== null && id === lookupId.current) { setHaeyo({ forWord: q, text: form, options: [] }); setHaeyoEdited(true); } }, () => {});
  }

  if (!found) {
    return (
      <AuroraBackground variant="session" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: c.ink }}>{tr('This word no longer exists.', '이 단어는 더 이상 없어요.')}</Text>
      </AuroraBackground>
    );
  }

  const recorded = (audio[found.w.id]?.length ?? 0) > 0;
  const original = originalWord(found.w.id);
  const input = { ...glassInput(c), ...textStyle.small };
  const label = { ...typography.label, color: c.muted } as const;

  // Report a problem with this word (saved on the phone; optionally emailed)
  function report() {
    const send = (kind: string, detail: string) => {
      addReport({ wordId: found!.w.id, word: found!.w.word, kind, detail });
      const email = () => Linking.openURL(
        `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Report: ${found!.w.word}`)}&body=${encodeURIComponent(
          `Word: ${found!.w.word}\nProblem: ${detail}\nSentence: ${found!.w.sentenceKo}\n\nMore details:\n`)}`);
      Alert.alert(tr('Thanks for reporting', '신고해 주셔서 감사해요'), tr('Saved. You can see your reports in Settings.', '저장했어요. 설정에서 신고 내역을 볼 수 있어요.'),
        SUPPORT_EMAIL ? [{ text: tr('OK', '확인') }, { text: tr('Email it', '이메일 보내기'), onPress: email }] : undefined);
    };
    Alert.alert(tr('Report a problem', '문제 신고'), tr(`What's wrong with ${found!.w.word}?`, `${found!.w.word}에 어떤 문제가 있나요?`), [
      { text: tr('Example sentence is wrong or unnatural', '예문이 틀렸거나 어색해요'), onPress: () => send('sentence', 'Example sentence is wrong or unnatural') },
      { text: tr('Meaning is wrong', '뜻이 틀렸어요'), onPress: () => send('meaning', 'Meaning is wrong') },
      { text: tr('English translation is wrong', '영어 번역이 틀렸어요'), onPress: () => send('translation', 'English translation is wrong') },
      { text: tr('Something else', '기타'), onPress: () => askDetails((text) => send('other', text)) },
      { text: tr('Cancel', '취소'), style: 'cancel' },
    ]);
  }

  // false = something is missing, so nothing was saved
  function save(): boolean {
    if (!word.trim() || !meaning.trim() || !sentenceKo.trim()) {
      setProblem(tr('The word, meaning and example sentence can’t be empty.', '단어, 뜻, 예문은 비워 둘 수 없어요.'));
      return false;
    }
    // Not looked up yet for this word = null: Settings → Check 해요체 forms asks later
    saveWordEdit(found!.w.id, { word, meaning, sentenceKo, sentenceEn, haeyo: haeyoNow ? haeyo.text ?? '' : null });
    if (userWord) setTrack([found!.w.id], track);
    return true;
  }

  function remove() {
    const msg = places.length > 1
      ? tr(`Delete ${found!.w.word} and its progress? It's in ${places.length} places (${places.join('; ')}) and goes from all of them. To take it out of one unit only, hold its row in that unit's list. You can undo it for a few seconds.`,
        `${josa(found!.w.word, '과', '와')} 진도를 삭제할까요? ${places.length}곳(${places.join('; ')})에 있고 모두에서 지워져요. 한 단원에서만 빼려면 그 단원 목록에서 단어를 길게 누르세요. 몇 초 동안은 실행 취소할 수 있어요.`)
      : tr(`Delete ${found!.w.word} and its progress from ${found!.groupName}? You can undo it for a few seconds.`, `${found!.groupName}에서 ${josa(found!.w.word, '과', '와')} 진도를 삭제할까요? 몇 초 동안은 실행 취소할 수 있어요.`);
    Alert.alert(tr('Delete word?', '단어를 삭제할까요?'), msg, [
      { text: tr('Cancel', '취소'), style: 'cancel' },
      { text: tr('Delete', '삭제'), style: 'destructive', onPress: () => {
        const id = found!.w.id;
        deleteWordSoon(id);
        offerUndo(tr(`Deleted ${found!.w.word}`, `${found!.w.word} 삭제됨`), () => undoDeleteWord(id));
        leaveNow();
      } },
    ]);
  }

  // A suggested sentence: tap to use it, long-press to report it
  const sentenceChip = (ex: string, drop: (update: (list: string[]) => string[]) => void) => (
    <Pressable key={ex} onPress={() => setSentenceKo(ex)}
      onLongPress={() => Alert.alert(tr('Report this suggestion?', '이 추천을 신고할까요?'), ex, [
        { text: tr('Cancel', '취소'), style: 'cancel' },
        { text: tr('Report', '신고'), style: 'destructive', onPress: () => {
          addReport({ wordId: found!.w.id, word: word.trim(), kind: 'suggestion', detail: ex });
          drop((list) => list.filter((x) => x !== ex));
        } },
      ])}
      style={{ padding: 10, borderRadius: 12, backgroundColor: ex === sentenceKo.trim() ? c.glassChip : c.glassFill, borderWidth: 1, borderColor: ex === sentenceKo.trim() ? c.goodEdge : c.glassEdge }}>
      <Text style={{ ...textStyle.small, color: c.ink }}>{ex}</Text>
    </Pressable>
  );
  const otherSentences = usedIn.filter((ex) => !examples.includes(ex));

  const changesAudio = recorded && original && (word.trim() !== original.word || sentenceKo.trim() !== original.sentenceKo);

  // Your own translation still belongs to the old sentence
  const checkTranslation = typedTranslation && sentenceKo.trim() !== found.w.sentenceKo.trim() && sentenceEn.trim() === found.w.sentenceEn.trim() && !!sentenceEn.trim();

  return (
    <AuroraBackground variant="session">
      <FooterScroll contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 32 }}
        footer={
          <View style={{ gap: 8 }}>
            {problem && <Text accessibilityLiveRegion="polite" style={{ ...textStyle.small, color: c.amberText }}>{problem}</Text>}
            <GlowButton label={tr('Save changes', '변경 사항 저장')} onPress={() => { if (save()) leaveNow(); }} />
          </View>
        }>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, flex: 1, color: c.ink }}>{tr('Edit word', '단어 편집')}</Text>
          <Glass radius={20} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Host matchContents>
              <Menu modifiers={[uiLabel(tr('More options', '더 보기'))]}
                label={<UIImage systemName="ellipsis" size={17} color={c.ink} modifiers={[frame({ width: 40, height: 40 }), contentShape(shapes.circle())]} />}>
                <UIButton label={tr('Test in real speech', '실제 말하기로 확인하기')} systemImage="headphones" onPress={() => nav.push({ pathname: '/mastery', params: { id: found.w.id } })} />
                <UIButton label={tr('Report a problem', '문제 신고')} systemImage="flag" onPress={report} />
                <UIButton label={tr('Delete word', '단어 삭제')} systemImage="trash" role="destructive" onPress={remove} />
              </Menu>
            </Host>
          </Glass>
          <CloseButton c={c} onPress={close} />
        </View>
        <Text style={{ ...textStyle.small, color: c.textSecondary }}>
          {places.length > 1 ? tr(`In ${places.join(', ')}`, places.join(', ')) : tr(`In ${found.groupName}`, found.groupName)}
          {checks[0]?.result === 'got' && <Text style={{ color: c.goodText, fontFamily: font.semibold }}>  ·  {tr('MASTERED ✓', '마스터 ✓')}</Text>}
        </Text>

        <Text style={label}>{tr('WORD', '단어')}</Text>
        <TextInput value={word} onChangeText={setWord} onSubmitEditing={lookUpNewWord} returnKeyType="done" accessibilityLabel={tr('Word', '단어')}
          autoCorrect={false} autoCapitalize="none" style={[input, { ...textStyle.heading, fontFamily: font.semibold }]} />
        <Text style={label}>{tr('MEANING', '뜻')}</Text>
        <TextInput value={meaning} onChangeText={setMeaning} accessibilityLabel={tr('Meaning', '뜻')} style={input} />
        <Text style={label}>{tr('EXAMPLE SENTENCE (해요체)', '예문 (해요체)')}</Text>
        <TextInput value={sentenceKo} onChangeText={setSentenceKo} multiline accessibilityLabel={tr('Example sentence', '예문')} style={[input, textStyle.sentenceSmall, { minHeight: 60 }]} />
        {changesAudio && (
          <Text style={{ ...textStyle.note, color: c.textSecondary }}>
            {tr('The recorded voices say the original word and sentence, so the parts you change will use the iPhone voice.', '녹음된 목소리는 원래 단어와 문장을 읽어요. 바꾼 부분은 iPhone 목소리로 나와요.')}
          </Text>
        )}

        {/* 한국어기초사전: asked when you open this, or when the word itself changes */}
        <Section title={tr('Find another meaning or example', '다른 뜻이나 예문 찾기')} open={findOpen} onToggle={toggleFind}>
          {busy ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={c.muted} />
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{tr('Looking in 한국어기초사전…', '한국어기초사전에서 찾는 중…')}</Text>
            </View>
          ) : (
            <Pressable onPress={() => lookUp()} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{tr('Look up again', '다시 찾기')}</Text>
            </Pressable>
          )}
          {lookupNote && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{lookupNote}</Text>}
          {senses.length > 0 && (
            <>
              <Text style={{ ...textStyle.caption, color: c.textSecondary }}>{tr('Meanings (tap one to use it and see its examples):', '뜻 (누르면 그 뜻을 쓰고 예문을 볼 수 있어요):')}</Text>
              {(showAll ? senses : senses.slice(0, 3)).map((s) => (
                <Pressable key={`${s.code}-${s.order}`} onPress={() => applyMeaning(s)}
                  style={{ paddingVertical: 6, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <SymbolView name={s === picked ? 'largecircle.fill.circle' : 'circle'} size={16} tintColor={s === picked ? c.ink : c.textSecondary} />
                  <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>{senseMeaning(s)} <Text style={{ color: c.textSecondary }}>· {s.ko}</Text></Text>
                </Pressable>
              ))}
              {senses.length > 3 && (
                <Pressable onPress={() => setShowAll((v) => !v)}>
                  <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{showAll ? tr('Show fewer', '접기') : tr(`Show ${senses.length - 3} more meanings`, `뜻 ${senses.length - 3}개 더 보기`)}</Text>
                </Pressable>
              )}
            </>
          )}
          {examples.length > 0 && (
            <>
              <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 4 }}>{tr(`Examples${picked?.en ? ` for “${picked.en}”` : ''} (tap to use, long-press to report):`, `예문${picked?.en ? ` (“${picked.en}”)` : ''} (누르면 사용, 길게 누르면 신고):`)}</Text>
              {examples.slice(0, 6).map((ex) => sentenceChip(ex, setExamples))}
            </>
          )}
          {otherSentences.length > 0 && (
            <>
              <Text style={{ ...textStyle.caption, color: c.textSecondary, marginTop: 4 }}>{tr(`Dictionary sentences that use “${word.trim()}” (any meaning):`, `${josa(word.trim(), '이', '가')} 들어간 사전 예문 (모든 뜻):`)}</Text>
              {otherSentences.slice(0, 6).map((ex) => sentenceChip(ex, setUsedIn))}
            </>
          )}
        </Section>

        <Section title={tr('More', '더 보기')} open={moreOpen} onToggle={() => setMoreOpen(!moreOpen)} tag={checkTranslation ? tr('Check the translation', '번역을 확인하세요') : undefined}>
          <Text style={label}>{tr('ENGLISH TRANSLATION', '영어 번역')}</Text>
          <TextInput value={sentenceEn} onChangeText={setSentenceEn} multiline placeholder={tr('Optional', '선택')} placeholderTextColor={c.textSecondary}
            accessibilityLabel={tr('English translation', '영어 번역')} style={[input, { minHeight: 50 }]} />
          {checkTranslation && <Text style={{ ...textStyle.note, color: c.amberText }}>{tr('This is the translation of the old sentence.', '이전 예문의 번역이에요.')}</Text>}
          {userWord && verbNow && (
            <HaeyoField value={haeyoNow ? haeyo.text ?? '' : ''} options={haeyoNow ? haeyo.options : []}
              onChange={(text) => { setHaeyoEdited(true); setHaeyo((h) => ({ forWord: word.trim(), text, options: h.options })); }} />
          )}
          {userWord && (
            <>
              <Text style={label}>{tr('TRACK', '분류')}</Text>
              <TrackPicker value={track} onChange={setTrackChoice} />
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{TRACKS.find((t) => t.value === track)!.help}</Text>
            </>
          )}
          {checks.length > 0 && (
            <>
              <Text style={label}>{tr('PAST REAL-SPEECH CHECKS', '지난 실제 말하기 확인')}</Text>
              {checks.map((k) => (
                <View key={k.id} style={[glassCard(c), { gap: 2, padding: 12 }]}>
                  <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: k.result === 'got' ? c.goodText : k.result === 'missed' ? c.amberText : c.ink }}>
                    {RESULT[k.result]} · {new Date(k.at).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' })}
                  </Text>
                  <Text selectable style={{ ...textStyle.small, color: k.gist ? c.ink : c.textSecondary }}>{k.gist || tr('Didn’t catch it', '못 알아들음')}</Text>
                </View>
              ))}
            </>
          )}
        </Section>
      </FooterScroll>
    </AuroraBackground>
  );
}

// A glass card that opens and closes when you tap its title. tag = something inside needs a look
function Section({ title, open, onToggle, tag, children }: { title: string; open: boolean; onToggle: () => void; tag?: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[glassCard(c), { gap: 8, paddingHorizontal: 14, paddingVertical: 2 }]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={tag ? `${title}, ${tag}` : title}
        accessibilityHint={open ? tr('Open. Tap to close', '열림. 눌러서 닫기') : tr('Closed. Tap to open', '닫힘. 눌러서 열기')}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flex: 1, gap: 1, paddingVertical: 6 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{title}</Text>
          {tag && <Text style={{ ...textStyle.note, fontFamily: font.semibold, color: c.amberText }}>{tag}</Text>}
        </View>
        <SymbolView name={open ? 'chevron.up' : 'chevron.down'} size={12} tintColor={c.muted} />
      </Pressable>
      {open && <View style={{ gap: 8, paddingBottom: 12 }}>{children}</View>}
    </View>
  );
}
