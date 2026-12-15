import type { Href } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';

import { cramOffered, CRAM_CHIP_DAYS, CRAM_DEFAULT_MIN } from './cram';
import { daysUntil, listExams, trickyInExam } from './exams';
import { pct, realScore, type Projection } from './exam-projection';
import { courseHomework } from './homework';
import { t } from './i18n';
import { missedLinkOpen } from './quiz-misses';
import { masteredWords } from './mastery';

// "Ways to raise your grade" on an upcoming exam's details page (Dec 15): a few changes to your studying,
// the most useful first, each one tap away. Worked out from the projection; nothing is saved.
export type Suggestion = {
  key: string;
  icon: SFSymbol;
  title: string;
  detail: string;
  href?: Href;
  minutes?: number; // "Add review time": sets the page's slider to this instead of opening a screen
};

export function examSuggestions(p: Projection, max = 3): Suggestion[] {
  const e = p.exam;
  if (p.days < 1 || e.date === null) return [];
  const out: Suggestion[] = [];

  // 1. Words never studied count 0: homework brings them in
  const hw = p.notStudied > 0 ? courseHomework(e.groupId) : null;
  if (hw) {
    out.push({
      key: 'homework', icon: 'book.fill',
      title: t('Do your homework', '숙제 하기'),
      detail: t(`${p.notStudied} ${p.notStudied === 1 ? 'word isn’t' : 'words aren’t'} studied yet and count 0 until you do.`, `아직 안 배운 단어 ${p.notStudied}개는 공부하기 전까지 0으로 계산돼요.`),
      href: { pathname: '/set/[id]', params: { id: hw.key, group: e.groupId } },
    });
  }

  // 2. More review time a night (the slider), while short and the extra minutes are off
  const b = p.boost;
  if (b && !b.on && p.short && b.minutes > 0) {
    out.push({
      key: 'minutes', icon: 'clock.fill',
      title: t(`Add ${b.minutes} min of review a night`, `매일 밤 복습 ${b.minutes}분 더하기`),
      detail: b.reachable
        ? t(`That gets you to about ${pct(b.forecast)} by exam day.`, `시험 날까지 약 ${pct(b.forecast)}까지 올라가요.`)
        : t(`Your shakiest words get extra reviews: about ${pct(b.forecast)} by exam day.`, `가장 불안한 단어를 더 복습해서 시험 날 약 ${pct(b.forecast)}이 돼요.`),
      minutes: b.minutes,
    });
  }

  // 3. Tricky words of this exam right now
  const tricky = trickyInExam(e);
  if (tricky.now.length >= 3) {
    out.push({
      key: 'tricky', icon: 'exclamationmark.triangle.fill',
      title: t(`Practice ${tricky.now.length} tricky words`, `어려운 단어 ${tricky.now.length}개 연습하기`),
      detail: t('The words you keep missing, with hints.', '자꾸 틀리는 단어를 힌트와 함께 연습해요.'),
      href: { pathname: '/tricky', params: { group: e.groupId } },
    });
  }

  // 4. Cram, in the last week
  if (p.days <= CRAM_CHIP_DAYS && cramOffered(e)) {
    out.push({
      key: 'cram', icon: 'bolt.fill',
      title: t(`Cram for ${CRAM_DEFAULT_MIN} min`, `${CRAM_DEFAULT_MIN}분 벼락치기`),
      detail: t('Your shakiest exam words first, until the time is up.', '가장 불안한 시험 단어부터, 시간이 다 될 때까지.'),
      href: { pathname: '/cram', params: { exam: e.id } },
    });
  }

  // 5. Write with the shakiest words: using a word in a sentence makes it stick
  const shaky = p.pool.slice(0, 8).map((w) => w.word.id);
  if (shaky.length >= 3) {
    out.push({
      key: 'write', icon: 'pencil.and.scribble',
      title: t('Write with your shakiest words', '불안한 단어로 글쓰기'),
      detail: t(`Use ${shaky.length} of them in a few sentences; the AI check gives feedback.`, `${shaky.length}개를 문장에 써 보세요. AI가 피드백을 줘요.`),
      href: { pathname: '/write', params: { group: e.groupId, scope: `tricky:exam-${e.id}`, ids: shaky.join(',') } },
    });
  }

  // 6. Real speech: hear a once-tricky word used by real speakers (not mastered yet)
  const mastered = masteredWords();
  const hear = tricky.ever.find((id) => !mastered.has(id));
  if (hear) {
    out.push({
      key: 'speech', icon: 'waveform',
      title: t('Hear a tricky word in real speech', '어려운 단어를 실제 대화로 듣기'),
      detail: t('A short real conversation with the word, then check what you understood.', '단어가 나오는 짧은 대화를 듣고 이해했는지 확인해요.'),
      href: { pathname: '/mastery', params: { id: hear, from: 'review' } },
    });
  }

  // 7. A recent quiz of this course with no result yet: marking it makes the forecast more accurate
  const quiz = listExams(e.groupId).find((q) => q.kind === 'quiz' && q.date !== null && daysUntil(q.date) < 0 && missedLinkOpen(q) && realScore(q) === null);
  if (quiz) {
    out.push({
      key: 'misses', icon: 'checkmark.circle.fill',
      title: t(`Mark what you missed on ${quiz.name}`, `${quiz.name}에서 틀린 단어 표시하기`),
      detail: t('Your real result makes these numbers more accurate, and missed words come first.', '실제 결과로 숫자가 더 정확해지고, 틀린 단어가 먼저 나와요.'),
      href: { pathname: '/quiz-misses', params: { exam: quiz.id } },
    });
  }

  return out.slice(0, max);
}
