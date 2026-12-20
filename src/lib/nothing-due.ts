import { isKept, type Word } from '../data/words';
import { isPaused, pausingCourse } from './course-pause';
import { courseState, tonightWords } from './course-state';
import { studyDay } from './day';
import { loadSavedCards, wordsInOpenHomework } from './db';
import { t } from './i18n';
import { savedStillLearning, sessionPieces } from './scheduler';
import { getNewPerDay, getReviewsPerDay } from './settings';
import { reviewSecondsPerCard } from './timing';
import { newWordsMinutes } from './today';
import { newWordsSession, type WaveCard } from './waves';

// The screen when a session opens with 0 cards (components/review/nothing-due.tsx): the most useful thing left
// in this folder or unit. Only reads: opening it never counts as studying.
//   review  required reviews after all (rare: it was opened from New words or Easy words)
//   new     new words you can learn today: exactly `newIds`, which the session gets as &ids=
//   easy    only optional words are due
//   none    nothing left: `lines` say when the words come back, or what holds them
export type NothingDue = {
  kind: 'review' | 'new' | 'easy' | 'none';
  reviews: number;
  newIds: string[];
  newMin: number;
  easy: number;
  easyMin: number;
  easyOnly: boolean; // false = some of the optional words are at-risk or exam words (Today's review only)
  limitLine: string | null;
  lines: string[];
};

export function nothingDue(groupId: string, words: Word[], waves: { required: WaveCard[]; bonus: WaveCard[]; exam: Set<string> }): NothingDue {
  const sec = reviewSecondsPerCard();
  const reviews = waves.required.length;
  const easy = waves.bonus.length;
  const newIds = newWordsSession(tonightWords(words)).map((w) => w.id); // none from a course on a break or stopped
  const kind = reviews ? 'review' : newIds.length ? 'new' : easy ? 'easy' : 'none';

  // Due reviews that Settings' limit (or a comeback night) leaves for tomorrow
  const limited = new Set(reviews || easy ? [] : sessionPieces(words).reviews.map((w) => w.id));
  const n = limited.size;
  const own = getReviewsPerDay() !== null;
  const limitLine = n
    ? t(`${n} review${n === 1 ? ' is' : 's are'} waiting for tomorrow${own ? ' (your daily limit)' : ''}`, `복습 ${n}개는 내일 해요${own ? ' (하루 한도)' : ''}`)
    : null;

  return {
    kind, reviews, newIds, newMin: newWordsMinutes(newIds.length, sec), easy,
    easyMin: Math.max(1, Math.round((easy * sec) / 60)),
    easyOnly: waves.bonus.every((c) => c.wave === 4 && !waves.exam.has(c.word.id)),
    limitLine,
    lines: kind === 'none' ? waitingLines(groupId, words, limited, limitLine) : [],
  };
}

function waitingLines(groupId: string, words: Word[], limited: Set<string>, limitLine: string | null): string[] {
  if (!words.length) return [t('No words here yet', '아직 단어가 없어요')];
  const kept = words.filter(isKept);
  if (!kept.length) return [t('These words don’t come up in reviews', '이 단어들은 복습에 나오지 않아요')];
  if (groupId !== 'all' && courseState(groupId) === 'stop') return [t('This course is stopped, so its words are paused', '멈춘 과목이라 단어도 쉬고 있어요')];

  const lines: string[] = [];
  const saved = loadSavedCards();
  const wait = groupId !== 'all' && isPaused(groupId) && kept.some((w) => !saved.has(w.id)) ? pausingCourse() : null;
  if (wait) lines.push(t(`New words here wait until ${wait.name} ends`, `${wait.name} 과정이 끝날 때까지 새 단어는 쉬어요`));
  // Still being learned in an unfinished homework: they come up there, not here
  const open = wordsInOpenHomework();
  const inHomework = new Set(kept.filter((w) => open.has(w.id) && (!saved.has(w.id) || savedStillLearning(saved.get(w.id)!.fsrs))).map((w) => w.id));
  const h = inHomework.size;
  if (h) lines.push(t(`${h} word${h === 1 ? ' is' : 's are'} waiting in your homework`, `단어 ${h}개는 숙제에서 기다리고 있어요`));
  if (limitLine) lines.push(limitLine);

  // Never-studied words here can only be over today's limit (else they'd be offered as new words)
  const fresh = sessionPieces(tonightWords(words)).fresh.length;
  const perDay = getNewPerDay();
  const unlock = Math.min(fresh, perDay);
  if (unlock) lines.push(t(`${unlock} new word${unlock === 1 ? ' unlocks' : 's unlock'} tomorrow`, `새 단어 ${unlock}개는 내일 열려요`));
  else if (fresh) lines.push(t('New words a day is set to 0 in Settings', '설정에서 하루 새 단어가 0개로 되어 있어요'));

  const now = Date.now();
  const dues = kept.filter((w) => !limited.has(w.id) && !inHomework.has(w.id)).map((w) => saved.get(w.id)?.due ?? 0).filter((d) => d > now);
  if (dues.length) lines.push(comeBack(Math.min(...dues), now, words.length === 1));
  return lines;
}

// By study day (4 AM): "later today", "tomorrow", "in 3 days"
function comeBack(due: number, now: number, one: boolean): string {
  const days = Math.round((studyDay(due) - studyDay(now)) / 86_400_000);
  const en = days <= 0 ? 'later today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  const ko = days <= 0 ? '오늘 이따가' : days === 1 ? '내일' : `${days}일 뒤에`;
  return one ? t(`This word comes back ${en}`, `이 단어는 ${ko} 다시 나와요`) : t(`These words start coming back ${en}`, `이 단어들은 ${ko} 다시 나오기 시작해요`);
}
