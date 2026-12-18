import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { audioModeReady, holdAudioSession } from '../lib/audio-mode';
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { GlowButton } from '../components/glass/glow-button';
import { PlayButton } from '../components/glass/play-button';
import { CloseButton, capsule, chipStyle, chipText, glassCard, glassInput } from '../components/glass/form';
import type { Word } from '../data/words';
import { clipFiles, clipsForWord, type Clip } from '../lib/clip-audio';
import { addReport } from '../lib/db';
import { allWords } from '../lib/groups';
import { checkLater, currentClip, recordCheck, requestClip, skipClip, splitOnWord, type MasteryResult } from '../lib/mastery';
import { getMasteryReplays } from '../lib/settings';
import { nav } from '../lib/nav';
import { pushQueue } from '../lib/sync';
import { t as tr } from '../lib/i18n';
import { Text, TextInput } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Real-speech check, audio-only layout: /mastery?id=<word id> (one word, from 🎧) or
// /mastery?ids=a,b,c&from=queue (today's checks, one after another; these count toward Checks a day).
// from=review: started from a flashcard (only the check is saved; the card's rating moves the schedule).
// 1. Get a clip (ask Supabase for one if needed; downloaded by sync) 2. Listen (no Korean on
// screen), write the gist 3. See the text + translation 4. Got it / Partly / Missed.
// Skip this clip and Not now never change anything about the word.

const GAP_MS = 600; // pause between lines

type Phase = 'finding' | 'none' | 'offline' | 'waiting' | 'failed' | 'listen' | 'reveal';

type Done = MasteryResult | 'later';

export default function MasteryScreen() {
  const { id, ids, from } = useLocalSearchParams<{ id?: string; ids?: string; from?: string }>();
  const [list] = useState(() => (ids ? ids.split(',') : id ? [id] : []).filter(Boolean));
  const [results, setResults] = useState<Done[]>([]);
  const queue = from === 'queue';
  const i = results.length;
  if (queue && i >= list.length) return <Finished results={results} />;
  return (
    <WordCheck
      key={list[i] ?? 'none'}
      id={list[i]}
      fromCard={from === 'review'}
      queued={queue}
      step={queue && list.length > 1 ? tr(`${i + 1} of ${list.length}`, `${i + 1}/${list.length}`) : null}
      onDone={(r) => (queue ? setResults((rs) => [...rs, r]) : nav.back())}
    />
  );
}

// After the last queued word
function Finished({ results }: { results: Done[] }) {
  const c = useTheme();
  const n = (r: Done) => results.filter((x) => x === r).length;
  const parts = [[n('got'), tr('got it', '이해함')], [n('partly'), tr('partly', '일부 이해')], [n('missed'), tr('missed', '놓침')], [n('later'), tr('for later', '나중에')]] as const;
  return (
    <AuroraBackground variant="session" style={{ padding: 24, justifyContent: 'center', gap: 16 }}>
      <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{tr('Real-speech checks done ✓', '실제 말하기 듣기 끝 ✓')}</Text>
      <Text style={{ ...textStyle.body, color: c.textSecondary }}>
        {parts.filter(([k]) => k > 0).map(([k, t]) => tr(`${k} ${t}`, `${t} ${k}개`)).join(' · ') || tr('Nothing checked', '확인한 단어가 없어요')}
      </Text>
      <GlowButton label={tr('Close', '닫기')} onPress={() => nav.back()} />
    </AuroraBackground>
  );
}

// One word's check
function WordCheck({ id, fromCard, queued, step, onDone }: {
  id: string | undefined;
  fromCard: boolean;
  queued: boolean;
  step: string | null; // "2 of 3" in a queue
  onDone: (r: Done) => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [word] = useState<Word | null>(() => allWords().find((w) => w.id === id) ?? null);
  // The clip in progress for this word, if any; otherwise start by finding one
  const [start] = useState(() => {
    const have = word ? currentClip(word.id) : null;
    return { clip: have, phase: (have ? (clipFiles(have) ? 'listen' : 'waiting') : 'finding') as Phase };
  });
  const [clip, setClip] = useState<Clip | null>(start.clip);
  const [phase, setPhase] = useState<Phase>(start.phase);
  const [phoneVoice, setPhoneVoice] = useState(false); // the clip isn't here yet: read it with the iPhone voice
  const [plays] = useState(() => getMasteryReplays() + 1); // the first play + replays (Settings)
  const [playsLeft, setPlaysLeft] = useState(plays);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [gist, setGist] = useState('');

  // Finding: ask the dictionary for a new clip (needs internet)
  useEffect(() => {
    if (!word || phase !== 'finding') return;
    let alive = true;
    requestClip(word)
      .then((made) => {
        if (!alive) return;
        setClip(made);
        setPhase(made ? 'waiting' : 'none');
      })
      .catch(() => alive && setPhase('offline'));
    return () => { alive = false; };
  }, [word, phase]);

  // A clip that's still on its way when the screen opens: check on it now
  useEffect(() => {
    if (start.phase === 'waiting') void pushQueue();
  }, [start]);

  // While Supabase makes it: look every 2 s for the downloaded files (sync checks back every 20 s)
  useEffect(() => {
    if (phase !== 'waiting' || !clip || phoneVoice) return;
    const t = setInterval(() => {
      const latest = clipsForWord(clip.wordId).find((x) => x.id === clip.id);
      if (!latest) return;
      if (latest.status === 'failed') setPhase('failed');
      else if (clipFiles(latest)) {
        setClip(latest);
        setPhase('listen');
      }
    }, 2000);
    return () => clearInterval(t);
  }, [phase, clip, phoneVoice]);

  // ---------- Playing ----------
  const players = useRef<AudioPlayer[]>([]);
  const run = useRef(0); // each play gets a number; an older one stops when a newer starts
  const cancelPlay = () => { run.current++; };

  function stop() {
    run.current++;
    for (const p of players.current) p.pause();
    Speech.stop();
    setPlaying(false);
  }

  // New clip on screen: load its lines (recorded files, or nothing if the phone voice reads it)
  const files = clip && phase === 'listen' && !phoneVoice ? clipFiles(clip) : null;
  const filesKey = files?.join('|') ?? '';
  useEffect(() => {
    void audioModeReady();
    const ps = filesKey ? filesKey.split('|').map((uri) => createAudioPlayer({ uri })) : [];
    players.current = ps;
    return () => {
      cancelPlay();
      for (const p of ps) p.release();
    };
  }, [filesKey]);

  function play() {
    if (!clip || playsLeft <= 0) return;
    stop();
    const me = ++run.current;
    setPlaysLeft((n) => n - 1);
    setPlaying(true);
    const done = () => { if (run.current === me) setPlaying(false); };
    const next = (i: number) => {
      if (run.current !== me) return;
      if (i >= clip.lines.length) return done();
      const after = () => { setTimeout(() => next(i + 1), GAP_MS); };
      const p = players.current[i];
      if (!p) {
        // No recording: the iPhone's Korean voice reads the line (never silent)
        Speech.speak(clip.lines[i], { language: 'ko-KR', rate: slow ? 0.75 : 1, onDone: after, onError: after });
        return;
      }
      const go = async () => {
        const sub = p.addListener('playbackStatusUpdate', (s) => {
          if (s.didJustFinish) { sub.remove(); after(); }
        });
        p.setPlaybackRate(slow ? 0.75 : 1);
        await p.seekTo(0);
        if (run.current !== me) { sub.remove(); return; }
        p.play();
      };
      if (p.isLoaded) void go();
      else {
        const wait = p.addListener('playbackStatusUpdate', (s) => {
          if (s.isLoaded) { wait.remove(); void go(); }
        });
      }
    };
    next(0);
  }

  // Play once by itself when the clip is ready
  const autoKey = phase === 'listen' ? `${clip?.id}|${filesKey}|${phoneVoice}` : '';
  const autoPlayed = useRef('');
  useEffect(() => {
    if (!autoKey || autoPlayed.current === autoKey) return;
    autoPlayed.current = autoKey;
    const t = setTimeout(play, 400);
    return () => clearTimeout(t);
  });

  useEffect(() => holdAudioSession(), []);
  useEffect(() => () => { run.current++; Speech.stop(); }, []);

  // ---------- Buttons ----------
  function reveal() {
    stop();
    setPhase('reveal');
  }

  function grade(result: MasteryResult) {
    if (!word || !clip) return;
    recordCheck(word.id, clip, gist, result, fromCard, queued);
    onDone(result);
  }

  function skip() {
    if (!clip) return;
    stop();
    skipClip(clip);
    setPhoneVoice(false);
    setPlaysLeft(plays);
    setGist('');
    setClip(null);
    setPhase('finding');
  }

  function report() {
    if (!word || !clip) return;
    Alert.alert(tr('Report this clip?', '이 클립을 신고할까요?'), tr('It will be skipped, and the report is saved in Settings.', '이 클립은 건너뛰고, 신고는 설정에 저장돼요.'), [
      { text: tr('Cancel', '취소'), style: 'cancel' },
      {
        text: tr('Report', '신고'), style: 'destructive', onPress: () => {
          addReport({ wordId: word.id, word: word.word, kind: 'clip', detail: `${clip.lines.join(' / ')} (${clip.ref})` });
          skip();
        },
      },
    ]);
  }

  // No change to the word. A clip whose text you've already seen won't be played again.
  function notNow() {
    stop();
    if (word) checkLater(word.id); // back tomorrow
    if (clip && phase === 'reveal') skipClip(clip);
    onDone('later');
  }

  function usePhone() {
    setPhoneVoice(true);
    setPhase('listen');
  }

  // ---------- Screen ----------
  const label = { ...typography.label, color: c.muted } as const;
  const card = { ...glassCard(c), gap: 12 };
  const link = { ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary } as const;
  const translation = (clip?.textEn ?? '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const perLine = translation.length === clip?.lines.length;

  return (
    <AuroraBackground variant="session">
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 20, paddingTop: 20, gap: 16, paddingBottom: insets.bottom + 32 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ ...typography.title, color: c.ink }}>{tr('Real-speech check', '실제 말하기 듣기')}{step ? ` · ${step}` : ''}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {phase === 'reveal' ? tr('How did you do?', '어땠어요?') : tr('Listen, then write what it was about', '듣고 무슨 내용이었는지 써 보세요')}
          </Text>
        </View>
        <CloseButton c={c} onPress={() => { stop(); nav.back(); }} />
      </View>

      {!word && <Text style={{ ...textStyle.small, color: c.ink }}>{tr('This word isn’t in your folders anymore.', '이 단어는 이제 폴더에 없어요.')}</Text>}

      {word && phase === 'finding' && (
        <View style={[card, { alignItems: 'center', paddingVertical: 32 }]}>
          <ActivityIndicator />
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('Finding a dialogue in the dictionary…', '사전에서 대화를 찾고 있어요…')}</Text>
        </View>
      )}

      {word && phase === 'none' && (
        <View style={card}>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('No new clip for this word', '이 단어의 새 클립이 없어요')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {tr('The dictionary has no other dialogue or sentence with this word that you haven’t heard already.', '사전에 이 단어가 들어간, 아직 안 들은 대화나 문장이 없어요.')}
          </Text>
        </View>
      )}

      {word && phase === 'offline' && (
        <View style={card}>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Needs internet once', '한 번은 인터넷이 필요해요')}</Text>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {tr('Making a clip needs the dictionary and Supabase. Once it’s on your phone, the test works offline.', '클립을 만들려면 사전과 서버가 필요해요. 휴대폰에 받은 뒤에는 오프라인에서도 돼요.')}
          </Text>
          <GlowButton label={tr('Try again', '다시 시도')} onPress={() => setPhase('finding')} />
        </View>
      )}

      {word && phase === 'waiting' && (
        <View style={card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator />
            <Text style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, color: c.ink }}>{tr('Making your clip…', '클립을 만들고 있어요…')}</Text>
          </View>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>
            {tr('Usually 1–2 minutes. You can close this: it keeps going, and the clip stays on your phone for next time.', '보통 1–2분 걸려요. 닫아도 계속 만들어지고, 클립은 다음을 위해 휴대폰에 남아요.')}
          </Text>
          <Pressable onPress={usePhone} style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Text style={link}>{tr('Use the iPhone voice now', '지금 아이폰 음성으로 듣기')}</Text>
          </Pressable>
        </View>
      )}

      {word && phase === 'failed' && (
        <View style={card}>
          <Text style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{tr('Couldn’t make this clip', '클립을 만들 수 없었어요')}</Text>
          <GlowButton label={tr('Try another clip', '다른 클립 시도')} onPress={skip} />
          <Pressable onPress={usePhone} style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Text style={link}>{tr('Use the iPhone voice', '아이폰 음성으로 듣기')}</Text>
          </Pressable>
        </View>
      )}

      {word && clip && phase === 'listen' && (
        <>
          <View style={[card, { alignItems: 'center', gap: 16, paddingVertical: 24 }]}>
            {/* Play button: rings ripple while the clip plays, dims when no replays are left */}
            <PlayButton size={96} icon={playing ? 'speaker.wave.2.fill' : 'play.fill'} playing={playing}
              onPress={play} disabled={playsLeft <= 0} accessibilityLabel={tr('Play the clip', '클립 듣기')} />
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>
              {playsLeft > 0 ? tr(`Replay · ${playsLeft} left`, `다시 듣기 · ${playsLeft}번 남음`) : tr('No replays left', '다시 듣기를 다 썼어요')}
              {clip.lines.length > 1 ? tr(` · ${clip.lines.length} lines, 2 speakers`, ` · ${clip.lines.length}줄, 화자 2명`) : ''}
              {phoneVoice ? tr(' · iPhone voice', ' · 아이폰 음성') : ''}
            </Text>
            <Pressable onPress={() => setSlow((s) => !s)} accessibilityRole="switch" accessibilityState={{ checked: slow }}
              style={[chipStyle(c, slow), { paddingHorizontal: 14, paddingVertical: 7 }]}>
              <Text style={chipText(c, slow)}>{tr('🐢 Slower', '🐢 느리게')}</Text>
            </Pressable>
          </View>

          <Text style={label}>{tr('THE GIST', '요지')}</Text>
          <TextInput value={gist} onChangeText={setGist} multiline placeholder={tr('What was it about? English or Korean, as short as you like', '무슨 내용이었어요? 영어나 한국어로, 짧게 써도 돼요')}
            placeholderTextColor={c.muted}
            style={[glassInput(c), { minHeight: 90, ...textStyle.small, textAlignVertical: 'top' }]} />

          <GlowButton label={tr('Check', '확인')} onPress={reveal} disabled={!gist.trim()} />
          <Pressable onPress={() => { setGist(''); reveal(); }} style={{ alignItems: 'center', paddingVertical: 6 }}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Didn’t catch it', '못 알아들었어요')}</Text>
          </Pressable>
        </>
      )}

      {word && clip && phase === 'reveal' && (
        <>
          <View style={card}>
            <Text style={label}>{tr('WHAT THEY SAID', '실제 내용')}</Text>
            {clip.lines.map((line, i) => (
              <View key={i} style={{ gap: 4 }}>
                <Text selectable style={{ ...textStyle.body, lineHeight: 28, color: c.ink }}>
                  {clip.lines.length > 1 && <Text style={{ color: c.textSecondary }}>{i % 2 === 0 ? '가: ' : '나: '}</Text>}
                  {splitOnWord(line, word.word).map((p, j) => (
                    <Text key={j} style={p.hit ? { fontWeight: '800', textDecorationLine: 'underline' } : undefined}>{p.text}</Text>
                  ))}
                </Text>
                {perLine && <Text selectable style={{ ...textStyle.small, color: c.textSecondary }}>{translation[i]}</Text>}
              </View>
            ))}
            {!perLine && translation.length > 0 && <Text selectable style={{ ...textStyle.small, color: c.textSecondary }}>{translation.join(' ')}</Text>}
            {!translation.length && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{tr('The English translation comes with the recorded clip.', '영어 번역은 녹음된 클립과 함께 와요.')}</Text>}
            <Text style={{ ...textStyle.small, color: c.ink }}>
              <Text style={{ fontWeight: '700' }}>{word.word}</Text> · {word.meaning}
            </Text>
          </View>

          <View style={card}>
            <Text style={label}>{tr('YOU WROTE', '내가 쓴 내용')}</Text>
            <Text selectable style={{ ...textStyle.small, color: gist.trim() ? c.ink : c.textSecondary }}>{gist.trim() || tr('Didn’t catch it', '못 알아들었어요')}</Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['missed', tr('Missed', '놓침')], ['partly', tr('Partly', '일부 이해')], ['got', tr('Got it', '이해함')]] as const).map(([r, text]) => (
              <Pressable key={r} onPress={() => grade(r)} accessibilityRole="button"
                style={(st) => [capsule(c)(st), { flex: 1, minHeight: 54, borderRadius: 27 },
                  r === 'got' && { borderColor: c.goodEdge, backgroundColor: c.goodBg },
                  r === 'missed' && { borderColor: c.amberEdge }]}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: r === 'got' ? c.goodText : r === 'missed' ? c.amberText : c.ink }}>{text}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {word && clip && (phase === 'listen' || phase === 'reveal') && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, flexWrap: 'wrap' }}>
          <Pressable onPress={skip} hitSlop={6}><Text style={link}>{tr('Skip this clip', '이 클립 건너뛰기')}</Text></Pressable>
          <Pressable onPress={report} hitSlop={6}><Text style={link}>{tr('⚑ Report clip', '⚑ 클립 신고')}</Text></Pressable>
          <Pressable onPress={notNow} hitSlop={6}><Text style={link}>{tr('Not now', '나중에')}</Text></Pressable>
        </View>
      )}

      {/* In today's checks: a word that can't be checked right now doesn't hold up the rest */}
      {queued && (!word || ['none', 'offline', 'waiting', 'failed'].includes(phase)) && (
        <Pressable onPress={notNow} style={{ alignItems: 'center', paddingVertical: 8 }}>
          <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tr('Next word', '다음 단어')}</Text>
        </Pressable>
      )}
    </ScrollView>
    </AuroraBackground>
  );
}
