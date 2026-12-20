import { pauseTold } from './course-pause';
import { courseState, pauseCourse } from './course-state';
import { examHappenedAt, listExams } from './exams';
import { shortDate, t, weekday } from './i18n';
import { textbookStatus } from './textbook';
import { courseAsk, courseAsked, hasCourse, listUserGroups } from './user-words';

// "Pause your other courses?", asked once when you start a new course: a folder gets its first unit or exam
// (noteCourseStart in user-words.ts), or a textbook course starts. Only about courses (units or exams) you're still
// studying, never plain folders. Asked on the course's page and on Home until it's answered
// (components/course/new-course-card.tsx); a textbook course asks right after Start.

export type NewCourseQuestion = {
  groupId: string;
  title: string;
  lines: string[];  // the other courses, each with its next exam's date
  body: string;
  yes: string;
  no: string;
  ids: string[];
};

const SHOWN = 4;

// groupId = only if it's about this course (its own page)
export function newCourseQuestion(groupId?: string): NewCourseQuestion | null {
  const id = courseAsk();
  if (!id || (groupId && id !== groupId)) return null;
  const groups = listUserGroups();
  // Deleted, paused, or its first unit was undone: nothing to ask now
  if (!groups.some((g) => g.id === id) || !hasCourse(id) || courseState(id) === 'stop') return null;
  const others = groups.filter((g) => g.id !== id && hasCourse(g.id) && courseState(g.id) !== 'stop');
  if (!others.length) {
    courseAsked(id); // your only course: never asked later
    return null;
  }
  const one = others.length === 1;
  const lines = others.slice(0, SHOWN).map((g) => {
    const e = listExams(g.id).find((x) => x.date !== null && (examHappenedAt(x) ?? 0) > Date.now());
    return e ? `${g.name} · ${e.name} ${weekday(e.date!)}, ${shortDate(e.date!)}` : g.name;
  });
  if (others.length > SHOWN) lines.push(t(`and ${others.length - SHOWN} more`, `외 ${others.length - SHOWN}개`));
  // A textbook course holds the other lists' new words back until its final (course-pause.ts)
  const book = textbookStatus(id) !== null;
  return {
    groupId: id,
    title: one ? t('Pause your other course?', '다른 과정을 쉴까요?') : t('Pause your other courses?', '다른 과정들을 쉴까요?'),
    lines,
    body: t('While paused, no words, homework or exam practice from there. Nothing is deleted, and Study again in the Library brings it back.', '쉬는 동안 그 과정의 단어, 숙제, 시험 연습이 나오지 않아요. 지워지는 건 없고, 보관함에서 다시 공부하기를 누르면 돌아와요.')
      + (book ? t(' If you keep studying, reviews go on, but new words there wait until this course ends.', ' 계속 공부하면 복습은 나오지만, 새 단어는 이 과정이 끝날 때까지 쉬어요.') : ''),
    yes: one ? t('Pause it', '쉬기') : t('Pause them', '모두 쉬기'),
    no: one ? t('Keep studying it', '계속 공부하기') : t('Keep studying them', '모두 계속 공부하기'),
    ids: others.map((g) => g.id),
  };
}

// The answer. Pausing returns its undo (every course back as it was); keeping changes nothing
export function answerNewCourse(q: NewCourseQuestion, pause: boolean): (() => void) | null {
  courseAsked(q.groupId);
  if (!pause) {
    if (textbookStatus(q.groupId)) pauseTold(q.groupId); // the question just said it: Home needn't
    return null;
  }
  const undos = q.ids.map((id) => pauseCourse(id));
  return () => undos.reverse().forEach((undo) => undo());
}

