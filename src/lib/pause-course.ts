import { Alert } from 'react-native';

import { pauseCourse, studyAgain } from './course-state';
import { examHappenedAt, listExams } from './exams';
import { josa, shortDate, t, weekday } from './i18n';
import { offerUndo } from './undo';

// Pause course / Study again, from any screen: the question when an exam is coming up, then the Undo offer.
// `refresh` = draw the screen again (also after Undo).

export function askPause(groupId: string, name: string, refresh: () => void) {
  const pause = () => {
    const undo = pauseCourse(groupId);
    offerUndo(t(`${name} paused`, `${name} 쉬는 중`), () => { undo(); refresh(); });
    refresh();
  };
  const exams = listExams(groupId).filter((e) => e.date !== null && (examHappenedAt(e) ?? 0) > Date.now());
  if (!exams.length) return pause();
  const lines = exams.slice(0, 3).map((e) => `${e.name} · ${weekday(e.date!)}, ${shortDate(e.date!)}`);
  if (exams.length > 3) lines.push(t(`and ${exams.length - 3} more`, `외 ${exams.length - 3}개`));
  Alert.alert(t(`Pause ${name}?`, `${josa(name, '을', '를')} 쉴까요?`),
    `${t(exams.length === 1 ? 'An exam is coming up:' : 'Exams are coming up:', '다가오는 시험이 있어요:')}\n${lines.join('\n')}\n\n`
    + t('You won’t get its words, homework or exam practice while it’s paused. Your progress is saved.', '쉬는 동안 단어, 숙제, 시험 연습이 나오지 않아요. 진도는 저장돼요.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Pause', '쉬기'), onPress: pause },
    ]);
}

export function startAgain(groupId: string, name: string, refresh: () => void) {
  const undo = studyAgain(groupId);
  offerUndo(t(`Studying ${name} again`, `${name} 다시 공부 중`), () => { undo(); refresh(); });
  refresh();
}
