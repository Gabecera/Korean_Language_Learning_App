import { Alert } from 'react-native';
import { t as tr } from './i18n';

// Asks the user to describe the problem in their own words.
// iOS shows a text box; Android has no built-in text-box alert, so it saves a generic note.
export function askDetails(onSubmit: (text: string) => void) {
  if (process.env.EXPO_OS !== 'ios') {
    onSubmit('Something else (no details)');
    return;
  }
  Alert.prompt(
    tr('Describe the problem', '문제 설명'),
    tr('What did you notice? For example: "the sentence doesn’t use the word" or "the voice cuts off".', '무엇을 발견했나요? 예: "문장에 그 단어가 없어요", "목소리가 끊겨요".'),
    [
      { text: tr('Cancel', '취소'), style: 'cancel' },
      {
        text: tr('Send', '보내기'),
        onPress: (text?: string) => {
          const t = (text ?? '').trim();
          onSubmit(t || 'Something else (no details)');
        },
      },
    ],
    'plain-text',
  );
}
