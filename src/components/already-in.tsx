import { Pressable, View } from 'react-native';
import { useTheme } from '../constants/colors';
import { capsule } from './glass/form';
import { josa, t } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

// "식당 is already in 발음 연습." with two choices (Add words, Dec 13):
// Move it here (keeps the word and its progress) or Delete the original (then add it fresh). Both offer Undo.
export function AlreadyIn({ word, where, onMove, onDelete, small = false }: {
  word: string; where: string; onMove: () => void; onDelete: () => void; small?: boolean;
}) {
  const c = useTheme();
  const btn = { ...capsule(c), minHeight: small ? 34 : 40, paddingHorizontal: small ? 12 : 16 };
  const txt = { ...(small ? textStyle.label : textStyle.small), fontFamily: font.semibold };
  return (
    <View style={{ gap: 8, padding: small ? 0 : 12, borderRadius: 16, borderCurve: 'continuous', ...(small ? {} : { backgroundColor: c.amberBg, borderWidth: 1, borderColor: c.amberEdge }) }}>
      <Text selectable style={{ ...(small ? textStyle.note : textStyle.small), color: c.amberText }}>{t(`${word} is already in ${where}.`, `${josa(word, '은', '는')} 이미 ${where}에 있어요.`)}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pressable onPress={onMove} accessibilityRole="button" accessibilityHint={t('Keeps the word and its progress', '단어와 진도를 그대로 유지해요')}
          style={({ pressed }) => [btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...txt, color: c.ink }}>{t('Move it here', '여기로 옮기기')}</Text>
        </Pressable>
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityHint={t(`Deletes ${word} from ${where} so you can add it again`, `${where}에서 ${josa(word, '을', '를')} 지워서 다시 추가할 수 있어요`)}
          style={({ pressed }) => [btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...txt, color: c.amberText }}>{t('Delete the original', '원래 단어 삭제')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
