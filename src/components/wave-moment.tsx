import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, View, useColorScheme } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../constants/colors';
import { earnedGear, type GearKey, type TonightGain } from '../lib/exam-projection';
import { growthLabel, type Growth } from '../lib/growth';
import type { MeterPart } from '../lib/today';
import { FoeMeter } from './foe-meter';
import { TonightSummary } from './tonight-summary';
import { StepLine, useStepMoment } from './home/step-moment';
import { Training } from './home/training';
import { PlantWatering, newestWave, soilBandCenter, wateredLine } from './home/watering';
import { gearLabel } from './exam-gear';
import { ReadyGain } from './ready-gain';
import { AuroraBackground } from './glass/aurora-background';
import { Glass } from './glass/glass';
import { GlowButton } from './glass/glow-button';
import { isKo, t } from '../lib/i18n';
import { WAVE_NAMES } from '../lib/waves';
import { Text, AnimatedText } from '@/components/ui/text';
import { font, textStyle, display } from '@/constants/typography';

// The end-of-wave moment (screen 16, docs/plans/simple-home-and-add.md "End-of-wave moment").
// After each required wave of Today's review: title, the can pouring this wave's drop into the
// pot (about 1.2 s; tap anywhere to skip; Reduce Motion = no fall), the drops row sized by effort,
// progress chips, one button. After the optional bonus wave: sunshine only, nothing to fail.
// Glass look (Part 3, docs/design/glass/YourWaveDone.dc.html): aurora, the scene in a glass panel, GlowButton.
// Close-up camera (Dec 13, the "2 · Close-up" boards): the scene zooms 1 → 1.6 on this wave's soil band
// (plant) or the dummy's lower body (warrior), holds until the drop / hit lands plus a beat to see the
// result, then pulls back; the meter under the panel (drops + "1 of 3 waves watered", or the big foe bar)
// fades up after that and plays this wave's landing itself. Tap = jump to the end; Reduce Motion = no move.

export type WaveMomentInfo = {
  wave: 0 | 1 | 2 | 3 | 4;    // 0 = exam words (study schedule Batch 2), 4 = the optional bonus
  last: boolean;              // the last required wave: "Watered today ✓"
  parts: MeterPart[];         // this session's waves, done up to and including this one
  growth: Growth;
  rescued: number;            // words in this wave right on the first try
  gained: number;             // words remembered gained during this wave
  minutesLeft: number;        // required waves still to go
  next: string | null;        // the next wave's name ("Quick check")
  exam: TonightGain | null;   // last wave in an exam window: tonight's readiness gain, once a night (3c-4)
  boss: { name: string; gear: GearKey[] } | null; // exam window: the Warrior faces this boss ("Midterm")
  finished?: boolean;         // that was tonight's last task: the What tonight did card takes the chips' place
  practice?: boolean;         // going over today's words again: same scene, nothing saved or marked on Home
  test?: boolean;             // dev test screen: real copy, but Home's pours / hits are never marked as seen
};

const TITLES: Record<0 | 1 | 2 | 3, string> = {
  0: t('Exam words done ✓', '시험 단어 끝 ✓'), 1: t('Hardest part done ✓', '가장 어려운 부분 끝 ✓'), 2: t('Quick check done ✓', '빠른 확인 끝 ✓'), 3: t('Words kept fresh ✓', '기억 유지 끝 ✓'),
};
const DROP = { min: 22, max: 40 };
const STAGE_SCALE = 1.25;      // the scene's size in the panel
const ZOOM = 1.6;
const EASE = Easing.bezier(0.45, 0, 0.2, 1);
const HOLD = { plant: 450, warrior: 750 }; // after landing: the band turning dark / the white chunk shrinking
const WARRIOR_SPOT = { x: 190, y: 160 };   // the dummy's lower body, between the spark and its bar

export function WaveMoment({ info, onNext, onDone, bonus }: {
  info: WaveMomentInfo;
  onNext: () => void;              // next wave (or Done after the last)
  onDone: () => void;              // "Done for now" / Done
  bonus: { minutes: number; start: () => void; label?: string } | null; // after the last wave: "Optional: easy words" (or "exam words")
}) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const [skip, setSkip] = useState(false);
  const [landed, setLanded] = useState(false);
  const [pop] = useState(() => new Animated.Value(1));
  const [fade] = useState(() => new Animated.Value(0));
  const [sparkle] = useState(() => new Animated.Value(0));
  const isBonus = info.wave === 4;
  const done = info.parts.filter((p) => p.done).length;
  const plant = info.growth.name[1].toLowerCase();
  const warrior = info.growth.companion === 'warrior';
  const boss = warrior ? info.boss : null;

  // The screen fades in; with Reduce Motion that's all that moves
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [fade]);

  // ---- The close-up camera (not after the bonus: nothing lands there) ----
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduce); }, []);
  const [cam] = useState(() => new Animated.Value(1));
  const [meter] = useState(() => new Animated.Value(0));
  const [pulledBack, setPulledBack] = useState(false);
  const zoomStart = useRef(0);
  const camera = !isBonus && reduce === false && !skip;
  // Zoom point, in the camera's own coordinates (the 250 × 200 stage × 1.25)
  const waveIdx = newestWave(info.parts); // among the waves only
  const spot = warrior ? WARRIOR_SPOT : soilBandCenter(info.parts, Math.max(0, waveIdx));
  // On mount: 1 → 1.6 over 550 ms
  useEffect(() => {
    if (reduce !== false || isBonus) return;
    zoomStart.current = Date.now();
    Animated.timing(cam, { toValue: ZOOM, duration: 550, easing: EASE, useNativeDriver: true }).start();
  }, [reduce, isBonus, cam]);
  // Hold until it lands, plus a beat, then pull back (never before the zoom-in has finished). If nothing
  // ever lands, pull back after 2.5 s anyway.
  useEffect(() => {
    if (!camera) return;
    const since = Date.now() - zoomStart.current;
    const wait = landed ? Math.max(warrior ? HOLD.warrior : HOLD.plant, 550 - since) : Math.max(0, 2500 - since);
    const t = setTimeout(() => {
      Animated.timing(cam, { toValue: 1, duration: 500, easing: EASE, useNativeDriver: true })
        .start(({ finished }) => { if (finished) setPulledBack(true); });
    }, wait);
    return () => clearTimeout(t);
  }, [camera, landed, warrior, cam]);
  // Tap to skip: straight to scale 1 and the meter; Reduce Motion: the meter right away
  const meterShown = pulledBack || skip || reduce === true;
  useEffect(() => {
    if (!skip && reduce !== true) return;
    cam.stopAnimation();
    cam.setValue(1);
  }, [skip, reduce, cam]);
  // The meter fades up (0 → 1, 6 pt up, 350 ms); skipped / Reduce Motion = just there
  useEffect(() => {
    if (!meterShown) return;
    if (skip || reduce) { meter.setValue(1); return; }
    Animated.timing(meter, { toValue: 1, duration: 350, useNativeDriver: true }).start();
  }, [meterShown, skip, reduce, meter]);
  // The night's last screen: a growth step reached in stage 1 plays once the camera is back
  const stepMoment = useStepMoment(info.growth, !!info.finished && meterShown, pop, { delay: skip ? 0 : 400, save: !info.test });
  // The meter plays this wave's landing once it's on screen (the drop fills with a pop / the bar's chunk)
  const meterLanded = (landed || skip) && meterShown;
  const meterMoves = !skip && reduce === false;
  const [dropPop] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!meterLanded || !meterMoves || warrior) return;
    dropPop.setValue(0.6);
    Animated.sequence([
      Animated.timing(dropPop, { toValue: 1.12, duration: 150, useNativeDriver: true }),
      Animated.timing(dropPop, { toValue: 1, duration: 150, useNativeDriver: true }),
    ]).start();
  }, [meterLanded, meterMoves, warrior, dropPop]);
  // The big foe bar's piece for this wave (index in info.parts)
  const hitIdx = (() => {
    for (let i = info.parts.length - 1; i >= 0; i--) if (!info.parts[i].homework && info.parts[i].done) return i;
    return -1;
  })();

  // After the last wave (and the bonus): a short sparkle once the water has landed
  const showSparkle = (info.last && !info.parts.some((p) => p.homework && !p.done)) || isBonus;
  useEffect(() => {
    if (!showSparkle || !(landed || skip || isBonus)) return; // the bonus has no pour: sun right away
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { sparkle.setValue(1); return; }
      Animated.spring(sparkle, { toValue: 1, useNativeDriver: true, damping: 10, stiffness: 180 }).start();
    });
  }, [showSparkle, landed, skip, isBonus, sparkle]);

  // The last wave ends the night only if homework isn't still waiting (homework = the gold part)
  const hwLeft = info.parts.some((p) => p.homework && !p.done);
  const allDone = info.last && !hwLeft;
  const practice = !!info.practice;
  const title = practice ? (info.last ? t('Practice done ✓', '연습 끝 ✓') : (info.wave === 0 ? t('Exam words again ✓', '시험 단어 다시 끝 ✓') : t(`Wave ${info.wave} again ✓`, `웨이브 ${info.wave} 다시 끝 ✓`)))
    : isBonus ? t('Bonus done ✓', '보너스 끝 ✓')
    : allDone ? (warrior ? (boss ? t('Boss down for tonight ✓', '오늘 밤 보스 쓰러뜨림 ✓') : t('Foe defeated ✓', '상대 쓰러뜨림 ✓')) : t('Watered today ✓', '오늘 물 주기 끝 ✓'))
    : TITLES[info.wave as 0 | 1 | 2 | 3];
  const n = info.parts.filter((p) => !p.homework).length; // waves
  const sub = isKo() ? koSub() : practice ? `Practice round · ${info.last ? 'every wave gone over again' : 'nothing is saved'}`
    : warrior ? (isBonus
    ? 'Bonus loot. Nothing more needed tonight.'
    : info.last && hwLeft
      ? `All ${n} ${n === 1 ? 'wave' : 'waves'}. Homework lands the last hit.`
    : info.last
      ? boss ? `All ${n} ${n === 1 ? 'wave' : 'waves'}. The ${boss.name.toLowerCase()} boss took a big hit.` : `All ${n} ${n === 1 ? 'wave' : 'waves'}. Today’s foe is down.`
      : info.wave === 0
        ? 'Exam words. Another hit.'
      : info.wave === 1
        ? 'Wave 1 · Tricky. The biggest hit landed.'
        : `Wave ${info.wave} · ${info.wave === 2 ? 'Quick check' : 'Words to keep fresh'}. Another hit.`)
    : isBonus
    ? `Extra sunshine for your ${plant}. Nothing more needed tonight.`
    : info.last && hwLeft
      ? `All ${n} ${n === 1 ? 'wave' : 'waves'} watered. Homework brings the sun.`
    : info.last
      ? `${info.wave === 0 ? 'Exam words' : `Wave ${info.wave} · ${info.wave === 1 ? 'Tricky' : info.wave === 2 ? 'Quick check' : 'Words to keep fresh'}`}. Your ${plant} is watered for today.`
      : info.wave === 0
        ? `Exam words. More water for your ${plant}.`
      : info.wave === 1
        ? `Wave 1 · Tricky. Your ${plant} got its first water.`
        : `Wave ${info.wave} · ${info.wave === 2 ? 'Quick check' : 'Words to keep fresh'}. More water for your ${plant}.`;
  // The same lines in Korean (the plant's Korean stage name, e.g. 새싹)
  function koSub() {
    const wave = info.wave === 0 ? WAVE_NAMES[0] : info.wave < 4 ? `웨이브 ${info.wave} · ${WAVE_NAMES[info.wave as 1 | 2 | 3]}` : '';
    const plantKo = info.growth.name[0];
    if (practice) return `연습 · ${info.last ? '모든 웨이브를 다시 했어요' : '저장된 건 없어요'}`;
    if (warrior) {
      if (isBonus) return '보너스 전리품. 오늘 밤은 더 안 해도 돼요.';
      if (info.last && hwLeft) return `웨이브 ${n}개 끝. 마지막 한 방은 숙제예요.`;
      if (info.last) return boss ? `웨이브 ${n}개 끝. ${boss.name} 보스가 큰 타격을 입었어요.` : `웨이브 ${n}개 끝. 오늘의 상대가 쓰러졌어요.`;
      return info.wave === 1 ? `${wave}. 가장 큰 한 방이 들어갔어요.` : `${wave}. 한 방 더.`;
    }
    if (isBonus) return `${plantKo}에 햇살이 더 비쳤어요. 오늘 밤은 더 안 해도 돼요.`;
    if (info.last && hwLeft) return `웨이브 ${n}개 물 주기 끝. 숙제를 하면 해가 떠요.`;
    if (info.last) return `${wave}. 오늘 ${plantKo}에 물을 다 줬어요.`;
    return info.wave === 1 ? `${wave}. ${plantKo}에 첫 물을 줬어요.` : `${wave}. ${plantKo}에 물을 더 줬어요.`;
  }
  const under = isBonus || info.last || practice ? null
    : info.wave === 1 ? t(`The rest gets easier · about ${info.minutesLeft} min left`, `나머지는 더 쉬워요 · 약 ${info.minutesLeft}분 남음`)
    : t(`About ${info.minutesLeft} min left`, `약 ${info.minutesLeft}분 남음`);
  const most = Math.max(1, ...info.parts.map((p) => p.minutes));

  return (
    <AuroraBackground>
    <Animated.View style={{ flex: 1, opacity: fade, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>
      {/* Tap anywhere above the buttons skips to the end */}
      {/* Scrolls only when it doesn't fit (the What tonight did card, Larger Text) */}
      <ScrollView style={{ flex: 1, marginHorizontal: -20 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: 12 }} alwaysBounceVertical={false}>
      <Pressable style={{ flexGrow: 1, alignItems: 'center', gap: 6 }} onPress={() => setSkip(true)}
        accessibilityHint={t('Skips the animation', '애니메이션 건너뛰기')}>
        <Text accessibilityRole="header" style={{ ...textStyle.title, letterSpacing: -0.5, color: c.ink, textAlign: 'center' }}>{title}</Text>
        <Text style={{ ...textStyle.small, color: c.textSecondary, textAlign: 'center' }}>{sub}</Text>

        {/* The scene in a glass panel (330 × 300, radius 40) with a soft green glow; the panel clips the
            close-up camera so the zoom stays inside the glass */}
        <Glass radius={40} style={{ marginTop: 14, width: 330, height: 300, alignItems: 'center', justifyContent: 'center' }}>
        <View pointerEvents="none" style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 40,
          backgroundImage: dark ? 'radial-gradient(circle at 50% 62%, rgba(124,227,166,0.22), transparent 62%)' : 'radial-gradient(circle at 50% 62%, rgba(255,255,255,0.7), transparent 62%)',
        }} />
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 40, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ transformOrigin: [spot.x * STAGE_SCALE, spot.y * STAGE_SCALE, 0], transform: [{ scale: cam }] }}>
        <View accessible accessibilityLabel={(warrior
          ? (isBonus ? t('Bonus loot', '보너스 전리품') : t(`${done} of ${info.parts.length} hits landed`, `${info.parts.length}번 중 ${done}번 명중`))
          : (isBonus ? t('The plant in the sun', '햇살 받는 식물') : t(`${done} of ${info.parts.length} watered`, `${info.parts.length}개 중 ${done}개 물 주기 끝`)))
          + (info.growth.step === null ? '' : `. ${growthLabel({ ...info.growth, step: stepMoment.step })}`)}>
          {warrior ? (
            <Training parts={info.parts} done={done} stage={info.growth.stage} belt={stepMoment.step} pop={pop} scale={STAGE_SCALE}
              boss={!!boss} gear={boss?.gear ?? []} closeUp
              from={isBonus ? done : Math.max(0, done - 1)} skip={skip} onLanded={() => setLanded(true)} test={practice || !!info.test} />
          ) : (
          <PlantWatering parts={info.parts} done={done} art={info.growth.art} step={stepMoment.step} tree={info.growth.companion === 'plant' && info.growth.stage === 5} pop={pop} scale={STAGE_SCALE} closeUp
            buds={info.exam ? earnedGear(info.exam.after) : null} budKind={info.growth.stage <= 2 ? 'dew' : 'bud'}
            from={isBonus ? done : Math.max(0, done - 1)} skip={skip} onLanded={() => setLanded(true)} test={practice || !!info.test} />
          )}
          {showSparkle && (
            <AnimatedText allowFontScaling={false} style={{
              position: 'absolute', top: 6, right: 10, ...display(34),
              opacity: sparkle, transform: [{ scale: sparkle.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
            }}>
              {isBonus ? (warrior ? '🎁' : '☀️') : '✨'}
            </AnimatedText>
          )}
        </View>
        </Animated.View>
        </View>
        </Glass>
        {info.finished && <StepLine line={stepMoment.line} on={stepMoment.on} />}

        {/* The meter, faded up once the camera has pulled back (not after the bonus: nothing to fail).
            Plant: the day's drops sized by effort, this wave's filling when it lands, and "1 of 3 waves
            watered". Warrior: the big copy of the dummy's health bar. */}
        {!isBonus && (
          <Animated.View style={{ alignItems: 'center', marginTop: 14, gap: 8, opacity: meter, transform: [{ translateY: meter.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
            {warrior ? (
              <FoeMeter parts={info.parts} done={done} hit={hitIdx} landed={meterLanded} boss={!!boss} animate={meterMoves} />
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
                  {info.parts.filter((p) => !p.homework).map((p, i) => {
                    const full = p.done && (i !== waveIdx || meterLanded);
                    const icon = (
                      <SymbolView name={full ? 'drop.fill' : 'drop'}
                        size={DROP.min + (DROP.max - DROP.min) * (p.minutes / most)}
                        tintColor={full ? c.dropFull : c.dropEmpty} />
                    );
                    return i === waveIdx
                      ? <Animated.View key={i} style={{ transform: [{ scale: dropPop }] }}>{icon}</Animated.View>
                      : <View key={i}>{icon}</View>;
                  })}
                </View>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{wateredLine(info.parts, done)}</Text>
              </>
            )}
          </Animated.View>
        )}
        {info.exam && <ReadyGain g={info.exam} boss={warrior} />}
        {under && <Text style={{ ...textStyle.small, color: c.textSecondary, marginTop: 10 }}>{under}</Text>}

        {/* Progress chips: hidden when 0 (the night's last screen: only the gear, the card says the rest) */}
        {!isBonus && ((!info.finished && (info.rescued > 0 || info.gained > 0)) || !!info.exam?.earned.length) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 }}>
            {/* A gear checkpoint crossed tonight (announced once) */}
            {info.exam?.earned.map((k) => (
              <View key={k} style={{ backgroundColor: c.goodBg, borderWidth: 1, borderColor: c.goodEdge, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText }}>{t(`${gearLabel(k, !warrior)} earned ✓`, `${gearLabel(k, !warrior)} 획득 ✓`)}</Text>
              </View>
            ))}
            {!info.finished && info.rescued > 0 && (
              <View style={{ backgroundColor: c.goodBg, borderWidth: 1, borderColor: c.goodEdge, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.goodText }}>{t(`${info.rescued} ${info.rescued === 1 ? 'word' : 'words'} rescued`, `단어 ${info.rescued}개 구출`)}</Text>
              </View>
            )}
            {!info.finished && info.gained > 0 && (
              <Glass radius={10} blur={false} style={{ paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.textSecondary }}>{t(`+${info.gained} remembered`, `+${info.gained} 기억함`)}</Text>
              </Glass>
            )}
          </View>
        )}
        {/* What tonight did, after the scene (fades up with the meter) */}
        {info.finished && (
          <Animated.View style={{ alignSelf: 'stretch', marginTop: 12, opacity: meter }}>
            <TonightSummary hideExam={!!info.exam} />
          </Animated.View>
        )}
      </Pressable>
      </ScrollView>

      {/* One button; everything else is quiet */}
      <View style={{ gap: 8 }}>
        <GlowButton label={info.next ? t(`Next: ${info.next}`, `다음: ${info.next}`) : t('Done', '완료')} size="lg" onPress={info.next ? onNext : onDone} />
        {info.next ? (
          <Pressable onPress={onDone} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t('Done for now', '여기까지 할게요')}</Text>
          </Pressable>
        ) : bonus ? (
          <Pressable onPress={bonus.start} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`Optional: ${bonus.label ?? 'easy words'} · ${bonus.minutes} min`, `선택: ${bonus.label ?? '쉬운 단어'} · ${bonus.minutes}분`)}</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
    </AuroraBackground>
  );
}
