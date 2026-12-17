// Text and TextInput for the whole app: always Pretendard. Import these, never Text / TextInput from
// 'react-native' (ESLint stops that). A style's fontWeight picks the Pretendard file (400 Regular,
// 500 Medium, 600 SemiBold, 700+ Bold) and is then dropped, so iOS never draws a fake bold; with no
// family at all the text is Regular. Text inside another Text keeps its parent's family unless it
// sets a weight or family itself. Korean lines break between words, not inside one.
import { createContext, use } from 'react';
import { Animated, StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps, type TextStyle } from 'react-native';
import { font, fontFor } from '../../constants/typography';

const ours = new Set<string>(Object.values(font));
const Nested = createContext(false);

function withFont(style: TextProps['style'], nested: boolean): TextStyle {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const { fontWeight, fontFamily, ...rest } = flat;
  // A family set on purpose (e.g. Menlo in a dev screen) stays; ours or none follows the weight
  if (fontFamily && !ours.has(fontFamily)) return flat;
  if (fontWeight !== undefined) return { ...rest, fontFamily: fontFor(fontWeight) };
  if (fontFamily) return { ...rest, fontFamily };
  return nested ? rest : { ...rest, fontFamily: font.regular }; // nested: the parent's family carries on
}

export function Text({ style, lineBreakStrategyIOS = 'hangul-word', ...props }: TextProps) {
  const nested = use(Nested);
  const text = <RNText {...props} lineBreakStrategyIOS={lineBreakStrategyIOS} style={withFont(style, nested)} />;
  return nested ? text : <Nested value>{text}</Nested>;
}

export function TextInput({ style, ...props }: TextInputProps) {
  const flat = { ...withFont(style, false) };
  // A one-line field with a line height draws its text too low on iOS: only multiline fields keep it
  if (!props.multiline) delete flat.lineHeight;
  return <RNTextInput {...props} style={flat} />;
}

export const AnimatedText = Animated.createAnimatedComponent(Text);
