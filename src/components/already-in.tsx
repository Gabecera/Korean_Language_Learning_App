import { Pressable, View } from 'react-native';
import { useTheme } from '../constants/colors';
import { capsule } from './glass/form';
import { josa, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// "식당 is already in 발음 연습 · Unit 2." (Add words, Dec 13; one word in two units, Dec 17):
// - linkTo set (the word can also go where you're adding): the main choice "Add to Unit 5 too" keeps one word
//   and one card in both units; Move it here and Delete the original stay as smaller choices.
// - here = where you're adding ("발음 연습 · Unit 2", or just the folder when it has no unit): it's already there, so
//   nothing to choose.
// All choices offer Undo.
export function AlreadyIn({ word, where, onMove, onDelete, linkTo, onLink, here = null, small = false }: {
  word: string; where: string; onMove: () => void; onDelete: () => void;
  linkTo?: string | null; onLink?: () => void; here?: string | null; small?: boolean;
}) {
  const c = useTheme();
  const btn = { ...capsule(c), minHeight: small ? 34 : 40, paddingHorizontal: small ? 12 : 16 };
  const txt = { ...(small ? textStyle.label : textStyle.small), fontFamily: font.semibold };
  const box = small ? {} : { padding: 12, backgroundColor: c.amberBg, borderWidth: 1, borderColor: c.amberEdge };
  if (here) {
    return (
      <View style={{ borderRadius: 16, borderCurve: 'continuous', ...box }}>
        <Text selectable style={{ ...(small ? textStyle.note : textStyle.small), color: c.amberText }}>
          {t(`${word} is already in ${here}.`, `${josa(word, '은', '는')} 이미 ${here}에 있어요.`)}
        </Text>
      </View>
    );
  }
  const canLink = !!linkTo && !!onLink;
  return (
    <View style={{ gap: 8, borderRadius: 16, borderCurve: 'continuous', ...box }}>
      <Text selectable style={{ ...(small ? textStyle.note : textStyle.small), color: c.amberText }}>{t(`${word} is already in ${where}.`, `${josa(word, '은', '는')} 이미 ${where}에 있어요.`)}</Text>
      {canLink && (
        <Pressable onPress={onLink} accessibilityRole="button"
          accessibilityHint={t('Keeps one card. Its progress counts in both places.', '카드는 하나예요. 진도가 두 곳 모두에 반영돼요.')}
          style={({ pressed }) => [btn, { alignSelf: 'flex-start', backgroundColor: c.primary, borderColor: c.primary, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={{ ...txt, color: c.onPrimary }}>{t(`Add to ${linkTo} too`, `${linkTo}에도 추가`)}</Text>
        </Pressable>
      )}
      {canLink && (
        <Text style={{ ...textStyle.note, color: c.amberText }}>{t('Same word and card in both: progress and homework count in each.', '두 곳 모두 같은 단어와 카드예요. 진도와 숙제가 양쪽에 반영돼요.')}</Text>
      )}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pressable onPress={onMove} accessibilityRole="button" accessibilityHint={t('Keeps the word and its progress', '단어와 진도를 그대로 유지해요')}
          style={({ pressed }) => [canLink ? { minHeight: 34, justifyContent: 'center', paddingHorizontal: 4 } : btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...(canLink ? { ...textStyle.label, fontFamily: font.semibold } : txt), color: c.ink }}>{t('Move it here', '여기로 옮기기')}</Text>
        </Pressable>
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityHint={t(`Deletes ${word} from ${where} so you can add it again`, `${where}에서 ${josa(word, '을', '를')} 지워서 다시 추가할 수 있어요`)}
          style={({ pressed }) => [canLink ? { minHeight: 34, justifyContent: 'center', paddingHorizontal: 4 } : btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...(canLink ? { ...textStyle.label, fontFamily: font.semibold } : txt), color: c.danger }}>{t('Delete the original', '원래 단어 삭제')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
