import { useState } from 'react';
import { Alert, Pressable, Share, View } from 'react-native';
import { DatePicker, Host } from '@expo/ui/swift-ui';
import { Paths, File } from 'expo-file-system';

import { useTheme } from '../constants/colors';
import { privateCourse } from '../data/private-course';
import { db } from '../lib/db';
import { shortDate, t, weekday } from '../lib/i18n';
import { nav } from '../lib/nav';
import { addAllSets, dateKey, firstSetDate, keyDate, startTextbook, textbookGroup, textbookStatus, textbookWords } from '../lib/textbook';
import { deleteUserGroup } from '../lib/user-words';
import { askNewCourse } from './course/new-course-card';
import { glassCard } from './glass/form';
import { Text } from '@/components/ui/text';
import { font, textStyle } from '@/constants/typography';

const PLAN_ID = 'sogang-level-4';

// Add all words now (lib/textbook.ts addAllSets): asks first; each set keeps its class day. Here and on the course page
export function askAddAllSets(groupId: string, left: number, done: () => void) {
  if (!left) return;
  Alert.alert(t(`Add all ${left} sets now?`, `세트 ${left}개를 지금 다 추가할까요?`),
    t('Every word of the course goes into the app now. Each set keeps its class day: it\'s still that night\'s homework, and before then you can study it early from the course page or Free play. The dates stop moving: the midterm and final stay where they are. Voices for the new words take a few days to arrive; the iPhone voice reads them until then.',
      '과정의 모든 단어가 지금 앱에 들어가요. 세트마다 수업일은 그대로예요: 그날 밤 숙제이고, 그 전에 과정 페이지나 자유 학습에서 미리 공부할 수 있어요. 날짜는 더 이상 바뀌지 않아요: 중간고사와 기말고사도 그대로예요. 새 단어의 목소리는 며칠 걸려요. 그때까지는 iPhone 목소리로 읽어요.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Add all', '모두 추가'), onPress: () => {
        try {
          const n = addAllSets(groupId);
          done();
          Alert.alert(t(`Added ${n} sets ✓`, `세트 ${n}개 추가됨 ✓`));
        } catch (e) {
          Alert.alert(t('Couldn’t add the sets', '세트를 추가하지 못했어요'), t(`Nothing was changed. ${String(e)}`, `바뀐 것은 없어요. ${String(e)}`));
        }
      } },
    ]);
}

// Developer tools → Start Sogang Level 4 (lib/textbook.ts): the start date, then the course's state and Remove
export function TextbookCard() {
  const c = useTheme();
  const [course] = useState(privateCourse);
  const [groupId, setGroupId] = useState(() => textbookGroup(PLAN_ID));
  const [start, setStart] = useState(() => new Date(keyDate(course?.defaultStart ?? '2026-12-21')));
  const title = { ...textStyle.small, fontFamily: font.semibold, color: c.ink };
  const note = { ...textStyle.caption, color: c.textSecondary };
  // Weekends and days off have no class: say which day the words really start
  const first = !groupId && course ? firstSetDate(course, dateKey(start.getTime())) : null;
  const firstLine = first === null ? '' : t(`Your first words arrive ${weekday(first)}, ${shortDate(first)}.`, `첫 단어는 ${shortDate(first)} (${weekday(first)})에 나와요.`)
    + (first > start.getTime() && dateKey(first) !== dateKey(start.getTime()) ? t(' Weekends and days off are skipped.', ' 주말과 쉬는 날은 건너뛰어요.') : '');
  const [, setTick] = useState(0);
  const status = groupId ? textbookStatus(groupId) : null;
  const left = status ? status.sets - status.added : 0;

  function addAll() {
    if (groupId) askAddAllSets(groupId, left, () => setTick((x) => x + 1));
  }


  function begin() {
    if (!course) return;
    const sets = course.days.filter((d) => d.kind === 'homework').length;
    Alert.alert(t('Start Sogang Level 4?', '서강 4급을 시작할까요?'),
      t(`${firstLine} ${sets} homework sets, one on each class day.`, `${firstLine} 숙제 세트 ${sets}개가 수업일마다 하나씩 나와요.`), [
        { text: t('Cancel', '취소'), style: 'cancel' },
        { text: t('Start', '시작'), onPress: () => {
          try {
            const id = startTextbook(course, dateKey(start.getTime())).groupId;
            setGroupId(id);
            askNewCourse(id, () => {});
          } catch (e) {
            Alert.alert(t('Couldn’t start the course', '과정을 시작하지 못했어요'), t(`Nothing was changed. ${String(e)}`, `바뀐 것은 없어요. ${String(e)}`));
          }
        } },
      ]);
  }

  function remove() {
    if (!groupId) return;
    const n = textbookWords(groupId);
    Alert.alert(t('Remove course?', '과정을 삭제할까요?'),
      t(`Deletes Sogang Level 4, the ${n.added} words it added and their progress. ${n.kept ? `The ${n.kept} words you already had stay, with their progress. ` : ''}You can’t undo this.`,
        `서강 4급과 추가된 단어 ${n.added}개, 그 진도를 삭제해요. ${n.kept ? `원래 있던 단어 ${n.kept}개와 진도는 그대로 있어요. ` : ''}되돌릴 수 없어요.`), [
        { text: t('Cancel', '취소'), style: 'cancel' },
        { text: t('Remove', '삭제'), style: 'destructive', onPress: () => { deleteUserGroup(groupId); setGroupId(null); } },
      ]);
  }

  // A copy of the phone's database, to test on the Mac. (The login is in another file and isn't in it.)
  async function shareCopy() {
    try {
      const copy = new File(Paths.cache, 'flashcards-copy.db');
      if (copy.exists) copy.delete();
      db.execSync(`VACUUM INTO '${decodeURIComponent(copy.uri.replace(/^file:\/\//, '')).replace(/'/g, "''")}'`);
      await Share.share({ url: copy.uri });
      if (copy.exists) copy.delete();
    } catch (e) {
      Alert.alert(t('Couldn’t make the copy', '사본을 만들지 못했어요'), String(e));
    }
  }

  return (
    <View style={{ ...glassCard(c), gap: 10 }}>
      <View>
        <Text style={title}>{groupId ? t('Sogang Level 4', '서강 4급') : t('Start Sogang Level 4', '서강 4급 시작')}</Text>
        <Text style={note}>
          {status
            ? [t(`${status.added} of ${status.sets} sets added`, `세트 ${status.sets}개 중 ${status.added}개 추가됨`), status.next ? t(`next: ${weekday(status.next.date)}, ${shortDate(status.next.date)}`, `다음: ${shortDate(status.next.date)} (${weekday(status.next.date)})`) : null].filter(Boolean).join(' · ')
            : course ? t('Makes the course with its units and exams. Its words come one set at a time, on class days.', '단원과 시험이 있는 과정을 만들어요. 단어는 수업일마다 한 세트씩 나와요.')
            : t('The course file isn’t on this Mac (private/courses).', '이 Mac에 과정 파일이 없어요 (private/courses).')}
        </Text>
      </View>
      {!groupId && course && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Host matchContents>
            <DatePicker selection={start} displayedComponents={['date']} onDateChange={setStart} />
          </Host>
          <Pressable onPress={begin} accessibilityRole="button" hitSlop={10}><Text style={title}>{t('Start', '시작')}</Text></Pressable>
        </View>
      )}
      {first !== null && <Text style={note}>{firstLine}</Text>}
      {groupId && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 8 }}>
          <Pressable onPress={() => nav.push({ pathname: '/group/[id]', params: { id: groupId } })} accessibilityRole="button" hitSlop={10}><Text style={title}>{t('Open course', '과정 열기')}</Text></Pressable>
          {left > 0 && <Pressable onPress={addAll} accessibilityRole="button" hitSlop={10}><Text style={title}>{t('Add all words now', '단어 모두 추가')}</Text></Pressable>}
          <Pressable onPress={remove} accessibilityRole="button" hitSlop={10}><Text style={{ ...title, color: c.danger }}>{t('Remove course', '과정 삭제')}</Text></Pressable>
        </View>
      )}
      <View style={{ height: 1, backgroundColor: c.glassEdge }} />
      <Pressable onPress={() => void shareCopy()} accessibilityRole="button">
        <Text style={title}>{t('Share a copy of my database', '내 데이터베이스 사본 공유')}</Text>
        <Text style={note}>{t('AirDrop it to your Mac to test on. It has your words and progress, so don’t send it to anyone.', 'Mac으로 AirDrop해서 테스트해요. 단어와 진도가 들어 있으니 다른 사람에게 보내지 마세요.')}</Text>
      </Pressable>
    </View>
  );
}
