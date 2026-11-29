import { Alert } from 'react-native';

// Asks the user to describe the problem in their own words.
// iOS shows a text box; Android has no built-in text-box alert, so it saves a generic note.
export function askDetails(onSubmit: (text: string) => void) {
  if (process.env.EXPO_OS !== 'ios') {
    onSubmit('Something else (no details)');
    return;
  }
  Alert.prompt(
    'Describe the problem',
    'What did you notice? For example: "the sentence doesn’t use the word" or "the voice cuts off".',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send',
        onPress: (text?: string) => {
          const t = (text ?? '').trim();
          onSubmit(t || 'Something else (no details)');
        },
      },
    ],
    'plain-text',
  );
}
