import { getPreviewDone, today } from './today';
import { studyDay, studyDayStart } from './day';
import { db } from './db';
import { awayDays } from './events';
import { locale, t } from './i18n';
import { shortNightToday, type BlockKind } from './night';
import { dayPlan, nightFinished } from './tonight-summary';
import { textbookSetOn } from './textbook';
import { viewing } from './viewer/state';

// The daily reminder: its settings, which of the next 7 days get one, and what it says. No phone code here
// (reminder.ts schedules them). Kind on purpose: it never mentions a streak or being behind.

// ---------- Settings (this phone only, localStorage) ----------
export type ReminderSettings = {
  on: boolean;
  time: number;   // minutes after midnight
  after: string;  // "After I…": "brush my teeth" ('' = not used)
  asked: boolean; // Home asked, or it was turned on in Settings: Home never asks again
};
const KEY = 'reminder';
const DEFAULTS: ReminderSettings = { on: false, time: 19 * 60, after: '', asked: false };
export function getReminder(): ReminderSettings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReminderSettings>) };
  } catch {
    return DEFAULTS;
  }
}
export function setReminder(change: Partial<ReminderSettings>) {
  localStorage.setItem(KEY, JSON.stringify({ ...getReminder(), ...change }));
}

// "7:30 PM" / "오후 7:30"
export const timeLabel = (min: number) =>
  new Date(2000, 0, 1, Math.floor(min / 60), min % 60).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

// When tonight's studying started (the first answer since 4 AM), rounded to 5 minutes. null = nothing studied
export function startedTonight(): number | null {
  const at = db.getFirstSync<{ t: number | null }>(
    `SELECT MIN(reviewed_at) AS t FROM review_log WHERE mode NOT IN ('quiz', 'writing') AND reviewed_at >= ?`, [studyDayStart()],
  )?.t;
  if (!at) return null;
  const d = new Date(at);
  return (Math.round((d.getHours() * 60 + d.getMinutes()) / 5) * 5) % 1440;
}

// Home's Done card, once ever, on a finished night: the time to offer. null = don't ask.
export function reminderOffer(): number | null {
  if (viewing() || getReminder().asked) return null;
  const time = startedTonight();
  return time !== null && (getPreviewDone() || nightFinished()) ? time : null;
}

// ---------- The next 7 days ----------
export type PlannedReminder = { id: string; at: number; title: string; body: string };
const DAYS = 7;

// Today and tomorrow say the minutes; later days can't be known yet. Skipped: a day that's already finished (also
// with Only 5 minutes), away days, days with nothing due (new words alone don't count as due).
export function plannedReminders(now = Date.now()): PlannedReminder[] {
  const { time, after } = getReminder();
  const away = awayDays();
  const tonight = studyDay(now);
  const tomorrow = studyDay(tonight + 36 * 3_600_000);
  const out: PlannedReminder[] = [];
  const d = new Date(now);
  for (let i = 0; i <= DAYS; i++) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, Math.floor(time / 60), time % 60).getTime();
    if (at <= now + 5000) continue;
    if (out.length >= DAYS || at > now + DAYS * 86_400_000) break;
    const day = studyDay(at); // 12:30 AM still belongs to the evening before
    if (away.has(day)) continue;
    const plan = day === tonight ? leftTonight() : dayPlan(day + 12 * 3_600_000, true);
    const newSet = day !== tonight && textbookSetOn(day); // a textbook course's next set: its minutes aren't known yet
    if (!plan?.first && !newSet) continue;
    out.push({ id: `reminder-${day}`, at, ...reminderText(day <= tomorrow && !newSet ? plan : null, at, after) });
  }
  return out;
}

// What's left of tonight's blocks; null = finished or nothing due
function leftTonight(): { min: number; first: { kind: BlockKind; n: number } } | null {
  const { finished, night } = today();
  const left = finished || shortNightToday() ? [] : night.blocks.filter((b) => !b.done);
  if (!left.length) return null;
  const spent = left.reduce((a, b) => a + b.minutes - Math.min(b.minutes, b.kind === 'homework' ? 0 : b.spentMin), 0);
  return { min: Math.max(1, Math.round(spent)), first: { kind: left[0].kind, n: left[0].left } };
}

// The test reminder: tonight's real text
export const tonightText = () => reminderText(leftTonight(), Date.now(), getReminder().after);

// ---------- The words ----------
// "Tonight is 14 minutes" / "Starts with 5 tricky words."; plan null = the minutes aren't known
export function reminderText(plan: { min: number; first: { kind: BlockKind; n: number } | null } | null, at: number, after: string): { title: string; body: string } {
  const h = new Date(at).getHours();
  const day = h >= 4 && h < 17;
  const cue = afterPhrase(after);
  if (!plan?.first) return { title: t('Your Korean words are ready', '한국어 단어가 준비됐어요'), body: cue ? t(`${cue}, open the app for a few minutes.`, `${cue} 앱을 잠깐 열어 보세요.`) : '' };
  const min = t(`${plan.min} minute${plan.min === 1 ? '' : 's'}`, `${plan.min}분`);
  const words = firstWords(plan.first);
  return {
    title: day ? t(`Today is ${min}`, `오늘은 ${min}이에요`) : t(`Tonight is ${min}`, `오늘 밤은 ${min}이에요`),
    body: cue ? t(`${cue}, start with ${words}.`, `${cue} ${words}부터 시작해요.`) : t(`Starts with ${words}.`, `${words}부터 시작해요.`),
  };
}

function firstWords({ kind, n }: { kind: BlockKind; n: number }): string {
  const w = n === 1 ? 'word' : 'words';
  switch (kind) {
    case 'homework': return t(`${n} homework ${w}`, `숙제 단어 ${n}개`);
    case 'catchup': return t(`${n} ${w} from your course`, `과정 단어 ${n}개`); // late homework, without saying so
    case 'exam': return t(`${n} exam ${w}`, `시험 단어 ${n}개`);
    case 'tricky': return t(`${n} tricky ${w}`, `어려운 단어 ${n}개`);
    case 'check': return t(`${n} quick ${w}`, `빠른 확인 단어 ${n}개`);
    case 'early': return t(`${n} ${w} for your trip`, `여행 전에 볼 단어 ${n}개`);
    case 'extra': return t(`${n} extra ${w}`, `추가 단어 ${n}개`);
    case 'mock': return t('a short practice test', '짧은 모의시험');
    case 'fresh': return t(`${n} ${w} to keep fresh`, `기억 유지 단어 ${n}개`);
  }
}

// "brush my teeth" → "After you brush your teeth"; in Korean a noun: "양치" → "양치 후에". '' = none
export function afterPhrase(after: string): string {
  const s = after.trim().replace(/[\s.!?,…]+$/, '');
  if (!s) return '';
  const ko = s.replace(/\s*(후에|후|다음에)$/, '');
  const you: Record<string, string> = { my: 'your', i: 'you', me: 'you', mine: 'yours', myself: 'yourself', "i'm": "you're", "i've": "you've", am: 'are' };
  if (/[가-힣]/.test(s)) return t(`After ${ko}`, `${ko} 후에`); // a habit typed in Korean
  const en = s.replace(/’/g, "'").replace(/^(after\s+)?(i('m|\s+am)\s+)/i, 'are ').replace(/^(after\s+)?(i\s+)?/i, '')
    .replace(/[A-Za-z']+/g, (w) => you[w.toLowerCase()] ?? w)
    .replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase());
  return t(`After you ${en}`, `${ko} 후에`);
}
