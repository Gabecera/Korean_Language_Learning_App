import type { Word } from '../data/words';
import { todaysWaves } from './budget';
import { db } from './db';
import { studyDay, studyDayEnd } from './day';
import { allWords } from './groups';
import { t } from './i18n';
import { blockSpentSec, closedWaves } from './night';
import { partOn } from './sched-parts';
import { queueChange } from './sync';
import { ACTIVITY_SEC, getRow, saveRow, type Reason } from './tricky';
export { pendingActivities } from './tricky';

// The third miss (study schedule Batch 7, docs/plans/study-schedule.md, situation 20).
// A word missed on 3 different study days (tricky_words.misses_since_ask, counted in tricky.ts) gets one
// question right after its card: "What's going on with this word?". The answer picks a short activity that
// takes the word's card's place in the Tricky block (tonight if the block has room for it, else first tomorrow):
//   hear     I can't catch it when I hear it   3 listening rounds              ~1 min
//   meaning  The meaning won't stick           hanja hint + write one sentence ~2 min
//   mixup    I mix it up with another word     side by side, then pick by ear  ~1 min
//   slow     I know it, I'm just slow          5 quick rounds                  ~1 min
//   unsure   Not sure                          back to normal cards             0
// One question a night (localStorage thirdMiss.asked = the study day), the most-missed word first. The
// activity replaces the card (Gabe, Dec 16, after testing "added" too): it isn't rated, so the word stays due and
// comes back as a normal card the next night. Its minutes count in the Tricky limit. 3 more
// misses ask again, with the last answer moved to the bottom so another activity comes first.
// Activities done: SQLite tricky_activities (phone only); their time counts in the Tricky block (night.ts).

export type { Reason } from './tricky';
export const REASONS: { key: Reason; label: string; activity: string }[] = [
  { key: 'hear', label: t("I can't catch it when I hear it", '들을 때 잘 안 들려요'), activity: t('3 listening rounds', '듣기 3번') },
  { key: 'meaning', label: t("The meaning won't stick", '뜻이 잘 안 외워져요'), activity: t('A hint, then one sentence', '힌트 보고 문장 하나 쓰기') },
  { key: 'mixup', label: t('I mix it up with another word', '다른 단어랑 헷갈려요'), activity: t('Both words side by side', '두 단어 나란히 보기') },
  { key: 'slow', label: t("I know it, I'm just slow", '아는데 바로 안 떠올라요'), activity: t('5 quick rounds', '빠르게 5번') },
  { key: 'unsure', label: t('Not sure', '잘 모르겠어요'), activity: t('Back to normal cards', '평소 카드로') },
];
export const ASK_AFTER = 3;

const ASKED_KEY = 'thirdMiss.asked';
export function askedTonight(): boolean {
  return Number(localStorage.getItem(ASKED_KEY) ?? 0) === studyDay();
}

// Right after a rated card: ask about this word now? queueIds = the cards still to come in this session (a
// more-missed word waiting there gets tonight's question instead).
export function shouldAsk(wordId: string, queueIds: string[]): boolean {
  if (askedTonight() || !partOn('thirdmiss')) return false; // (the simulator can turn it off: --parts)
  const row = getRow(wordId);
  if (!row || (row.misses_since_ask ?? 0) < ASK_AFTER) return false;
  const others = queueIds.filter((id) => id !== wordId);
  if (!others.length) return true;
  const marks = others.map(() => '?').join(',');
  const more = db.getFirstSync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM tricky_words WHERE word_id IN (${marks}) AND misses_since_ask >= ? AND miss_count > ?`,
    [...others, ASK_AFTER, row.miss_count],
  );
  return (more?.n ?? 0) === 0;
}

// The buttons in order: the answer given last time goes to the bottom (Not sure stays last)
export function reasonOrder(wordId: string): typeof REASONS {
  const last = getRow(wordId)?.reason;
  const main = REASONS.filter((r) => r.key !== 'unsure');
  const ordered = last && last !== 'unsure' ? [...main.filter((r) => r.key !== last), main.find((r) => r.key === last)!] : main;
  return [...ordered, REASONS.find((r) => r.key === 'unsure')!];
}

// Seconds the Tricky block still has tonight (0 when closed). limitMin = the block's limit if the caller has it
// (Today's review), else it's worked out from tonight's waves.
export function trickyRoomSec(limitMin?: number): number {
  if (closedWaves().has(1)) return 0;
  const limit = limitMin ?? todaysWaves(allWords()).limits?.limitMin.tricky ?? 0;
  return Math.max(0, limit * 60 - blockSpentSec()[1]);
}

// Saves the answer. Returns true when the activity is planned for tonight (the Tricky block has room for it).
// markAsked = false: asked outside Today's review (the mock test's results), so tonight's one question isn't used up
export function saveReason(wordId: string, reason: Reason, roomSec: number, at = Date.now(), markAsked = true): boolean {
  const row = getRow(wordId);
  if (markAsked) localStorage.setItem(ASKED_KEY, String(studyDay(at)));
  if (!row) return false;
  const tonight = reason !== 'unsure' && roomSec >= ACTIVITY_SEC[reason];
  const day = studyDay(at);
  saveRow({
    ...row, misses_since_ask: 0, reason, asked_at: at,
    activity_day: reason === 'unsure' ? null : tonight ? day : studyDay(day + 36 * 3_600_000), // tomorrow (safe across a DST change)
  });
  queueChange('tricky', wordId, 'upsert');
  return tonight;
}

// An activity finished: its time goes into the Tricky block, and the word is back to normal cards
export function finishActivity(wordId: string, reason: Reason, startedAt: number, result: unknown = null, at = Date.now()) {
  const seconds = Math.max(1, Math.round((at - startedAt) / 1000));
  db.runSync(
    'INSERT INTO tricky_activities (word_id, reason, day, started_at, finished_at, seconds, result) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [wordId, reason, studyDay(at), startedAt, at, seconds, result === null ? null : JSON.stringify(result)],
  );
  const row = getRow(wordId);
  if (row) {
    saveRow({ ...row, activity_day: null });
    queueChange('tricky', wordId, 'upsert');
  }
}

// "I mix it up with another word": remember which word
export function setConfusedWith(wordId: string, otherId: string) {
  const row = getRow(wordId);
  if (!row) return;
  saveRow({ ...row, confused_with: otherId });
  queueChange('tricky', wordId, 'upsert');
}
export function confusedWith(wordId: string): string | null {
  return getRow(wordId)?.confused_with ?? null;
}

// Other words to pick from (yours, the Keep ones with a meaning), best guesses first: the word it was mixed up
// with last time, then words sharing a syllable, then words that sound alike in length.
export function mixupSuggestions(word: Word, all: Word[], n = 6): Word[] {
  const last = confusedWith(word.id);
  const syll = new Set([...word.word]);
  const score = (w: Word) => (w.id === last ? 100 : 0) + [...w.word].filter((ch) => syll.has(ch)).length * 10 - Math.abs(w.word.length - word.word.length);
  return all
    .filter((w) => w.id !== word.id && w.word !== word.word)
    .map((w) => ({ w, s: score(w) }))
    .filter((x) => x.s > 0 || x.w.id === last)
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.w);
}

// ---------- Developer tools ----------
// Sets a tricky word's count to 2 (one more miss asks) and clears tonight's asked mark. Picks a tricky word
// that's due tonight if there is one, so it shows up in Today's review. A miss today moves back a day (the count
// only goes up on a new study day). Returns the word id.
export function setMissCountForTest(): string | null {
  const pick = (sql: string, args: (string | number)[]) => db.getFirstSync<{ word_id: string }>(sql, args)?.word_id;
  const id = pick(
    `SELECT t.word_id FROM tricky_words t JOIN cards c ON c.word_id = t.word_id
     WHERE t.status IN ('tricky', 'improving') AND c.due <= ? ORDER BY t.miss_count DESC LIMIT 1`, [studyDayEnd()],
  ) ?? pick('SELECT word_id FROM tricky_words ORDER BY miss_count DESC LIMIT 1', []);
  if (!id) return null;
  const yesterday = studyDay() - 43_200_000; // the evening before tonight's study day
  db.runSync('UPDATE tricky_words SET misses_since_ask = ?, last_missed_at = MIN(last_missed_at, ?) WHERE word_id = ?', [ASK_AFTER - 1, yesterday, id]);
  localStorage.removeItem(ASKED_KEY);
  return id;
}
