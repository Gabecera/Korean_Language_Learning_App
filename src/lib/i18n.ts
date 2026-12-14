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
  lang === 'ko' ? label.replace(/^Female/, '여성').replace(/^Male/, '남성') : label;
