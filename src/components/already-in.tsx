import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../constants/colors';
import { capsule } from './glass/form';

// "식당 is already in 발음 연습." with two choices (Add words, Dec 13):
// Move it here (keeps the word and its progress) or Delete the original (then add it fresh). Both offer Undo.
export function AlreadyIn({ word, where, onMove, onDelete, small = false }: {
  word: string; where: string; onMove: () => void; onDelete: () => void; small?: boolean;
}) {
  const c = useTheme();
  const btn = { ...capsule(c), minHeight: small ? 34 : 40, paddingHorizontal: small ? 12 : 16 };
  const txt = { fontSize: small ? 13 : 15, fontWeight: '600' as const };
  return (
    <View style={{ gap: 8, padding: small ? 0 : 12, borderRadius: 16, borderCurve: 'continuous', ...(small ? {} : { backgroundColor: c.amberBg, borderWidth: 1, borderColor: c.amberEdge }) }}>
      <Text selectable style={{ fontSize: small ? 13 : 14, color: c.amberText }}>{word} is already in {where}.</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pressable onPress={onMove} accessibilityRole="button" accessibilityHint="Keeps the word and its progress"
          style={({ pressed }) => [btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...txt, color: c.ink }}>Move it here</Text>
        </Pressable>
        <Pressable onPress={onDelete} accessibilityRole="button" accessibilityHint={`Deletes ${word} from ${where} so you can add it again`}
          style={({ pressed }) => [btn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ ...txt, color: c.amberText }}>Delete the original</Text>
        </Pressable>
      </View>
    </View>
  );
}
