import { getUiLanguage, type UiLanguage } from './settings';

// The app in English or Korean (Settings → LANGUAGE; docs/plans/korean-ui.md).
// Every piece of app text is written as a pair, English first: t('Save', '저장'). Both sit next to each
// other in the code, so a missing translation is easy to spot. Word meanings and the example sentences'
// English stay English (study content). The language is read once at launch: Settings reloads the app
// after a change, so every screen and every saved-for-later string picks it up.
// Style (Gabe's pick): like real Korean apps: buttons and labels as nouns ("저장", "복습 시작"),
// messages in 해요체 with 합니다 where an app would use it.

const lang: UiLanguage = getUiLanguage();

export const language = (): UiLanguage => lang;
export const isKo = () => lang === 'ko';

// The text in the app's language
export const t = (en: string, ko: string): string => (lang === 'ko' ? ko : en);

// For toLocaleDateString / toLocaleTimeString / Intl: 'ko-KR' in Korean, else the phone's own
export const locale = (): string | undefined => (lang === 'ko' ? 'ko-KR' : undefined);

// "Dec 13" / "12월 13일"
export const shortDate = (ms: number) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
// "Thu" / "목"
export const weekday = (ms: number) => new Date(ms).toLocaleDateString(locale(), { weekday: 'short' });
// "Thursday, Dec 13" / "12월 13일 목요일"
export const longDate = (ms: number) => new Date(ms).toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });

// A voice's name as shown: "Female 2" → "여성 2", "Male 1" → "남성 1" (labels come from voices.ts and the
// generated audio manifest, so they're translated here, where they're shown).
export const voiceName = (label: string): string =>
  lang === 'ko'
    ? label.replace(/\bFemale\b/g, '여성').replace(/\bMale\b/g, '남성').replace(/^Dictionary\b/, '사전').replace(/\bsentence\b/, '문장')
    : label;

// The particle that fits the word's last letter: josa('식당', '은', '는') → '식당은', josa('사과', '을', '를') →
// '사과를'. '으로'/'로' takes 로 after ㄹ too. A word not ending in Hangul gets both: "ABC은(는)".
export const josa = (word: string, afterConsonant: string, afterVowel: string): string => {
  const code = word.trim().charCodeAt(word.trim().length - 1);
  if (!(code >= 0xac00 && code <= 0xd7a3)) return `${word}${afterConsonant}(${afterVowel})`;
  const final = (code - 0xac00) % 28;
  const consonant = final !== 0 && !(afterConsonant === '으로' && final === 8);
  return word + (consonant ? afterConsonant : afterVowel);
};
