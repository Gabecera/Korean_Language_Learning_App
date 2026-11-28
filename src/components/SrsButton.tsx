import { Pressable, StyleSheet, Text } from 'react-native';
import type { Theme } from '../constants/colors';

type Props = {
  label: string;
  interval: string;
  onPress: () => void;
  theme: Theme;
};

// Repeat / Hard / Okay / Easy — matches the "SRS Button" component in Figma
export function SrsButton({ label, interval, onPress, theme }: Props) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { borderColor: theme.border, backgroundColor: pressed ? theme.surface : theme.background },
      ]}
    >
      <Text style={[styles.label, { color: theme.ink }]}>{label}</Text>
      <Text style={[styles.interval, { color: theme.textSecondary }]}>{interval}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  label: { fontSize: 15, fontWeight: '600' },
  interval: { fontSize: 12, marginTop: 2 },
});
