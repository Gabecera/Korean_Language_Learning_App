import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme, type Theme } from '../../constants/colors';
import type { MemoryStage } from '../../lib/growth';
import { t } from '../../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// The set pages' memory strip (Dec 14, after Quizlet's Not studied / Still learning / Mastered): three
// rings with how many of the list's Keep words are New, Learning and Remembered (lib/growth.ts
// memoryStages, the same 21-day rule that grows the plant). Tap one = show only those words below; tap
// again = all. Each ring fills by its share of the counted words.

export const STAGE_ORDER: MemoryStage[] = ['new', 'learning', 'remembered'];

export const stageLabel = (s: MemoryStage) =>
  s === 'new' ? t('New', '새 단어') : s === 'learning' ? t('Learning', '학습 중') : t('Remembered', '기억함');

// One line on what the bucket means, shown while it's picked
export const stageMeaning = (s: MemoryStage) =>
  s === 'new' ? t('Not studied yet. Homework and new words bring them in.', '아직 공부하지 않은 단어예요. 숙제나 새 단어 공부에서 나와요.')
    : s === 'learning' ? t('Studied, but not solid yet: without reviews you might forget them within 3 weeks.', '공부했지만 아직 탄탄하지 않아요. 복습하지 않으면 3주 안에 잊을 수 있어요.')
      : t('Solid: you’d still know them 3 weeks from now. These are what grows on Home.', '탄탄해요. 3주 뒤에도 기억할 거예요. 홈에서 자라는 건 이 단어들이에요.');

const stageColor = (c: Theme, s: MemoryStage) => (s === 'new' ? c.drop : s === 'learning' ? c.amberLine : c.good);

export function MemoryStrip({ counts, total, picked, onPick }: {
  counts: Record<MemoryStage, number>; total: number; picked: MemoryStage | null; onPick: (s: MemoryStage | null) => void;
}) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {STAGE_ORDER.map((s) => {
        const on = picked === s;
        const n = counts[s];
        return (
          <Pressable key={s} onPress={() => onPick(on ? null : s)} accessibilityRole="button" accessibilityState={{ selected: on }}
            accessibilityLabel={t(`${n} ${stageLabel(s)}`, `${stageLabel(s)} ${n}개`)}
            accessibilityHint={on ? t('Shows all words again', '모든 단어를 다시 보여 줘요') : t('Shows only these words', '이 단어만 보여 줘요')}
            style={({ pressed }) => ({
              flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 20, borderCurve: 'continuous', borderWidth: 1,
              borderColor: on ? stageColor(c, s) : c.glassEdge, backgroundColor: on ? c.glassChip : c.glassFill, opacity: pressed ? 0.7 : 1,
            })}>
            <StageRing share={total ? n / total : 0} color={stageColor(c, s)} label={String(n)} c={c} />
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit
              style={{ ...textStyle.label, fontFamily: font.semibold, color: on ? c.ink : c.textSecondary, paddingHorizontal: 4 }}>
              {stageLabel(s)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function StageRing({ share, color, label, c, size = 52 }: { share: number; color: string; label: string; c: Theme; size?: number }) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.glassEdge} strokeWidth={stroke} fill="none" />
        {share > 0 && (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
            strokeDasharray={`${len * Math.min(1, share)} ${len}`} />
        )}
      </Svg>
      <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.button, color: c.ink, fontVariant: ['tabular-nums'] }}>{label}</Text>
    </View>
  );
}
