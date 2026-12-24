import { useCallback, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheetIOS, Alert, LayoutAnimation, Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Button as UIButton, DatePicker, Host, Image as UIImage, Menu } from '@expo/ui/swift-ui';

import { typography, useTheme } from '../../constants/colors';
import type { Word } from '../../data/words';
import { AuroraBackground } from '../../components/glass/aurora-background';
import { Glass } from '../../components/glass/glass';
import { GlowButton } from '../../components/glass/glow-button';
import { useReduceMotion } from '../../components/glass/accessibility';
import { DropMenu } from '../../components/drop-menu';
import { UndoToast } from '../../components/undo-toast';
import { OfflineLine, useOfflineSnapshot, wordsOffline } from '../../components/offline-status';
import { WordsScreen } from '../../components/course/words-screen';
import { BookNode, CourseTile, ExamFlag, FlagNode, PathPill, PathRow, Ring, SetCard } from '../../components/course/course-path';
import { nav } from '../../lib/nav';
import { getGroups, inNoUnit, inSet, inUnit } from '../../lib/groups';
import { canMarkMisses, markedMisses } from '../../lib/quiz-misses';
import { EVENT_KINDS, awayRange, hasEndDate, eventLabel, listEvents } from '../../lib/events';
import { getCourseSettings } from '../../lib/course-settings';
import {
  addUnit, deleteGroupSoon, deleteUnit, undoDeleteGroup, examsOnlyFor, isUserGroup, listBooks, listGroupSets, listUnits,
  moveUnit, renameUnit, setUnitBook, type HomeworkSet, type Unit,
} from '../../lib/user-words';
import { courseHomework, finishedHomework, openSession, pileName, startSession } from '../../lib/homework';
import { EXAM_KINDS, coversAll, dayStart, examUnits, examWhen, listExams, relativeDay, setUnitQuiz, unitQuiz, type Exam } from '../../lib/exams';
import { examHeading, pct, projection, realPct, realScore, type Projection } from '../../lib/exam-projection';
import { resetWords } from '../../lib/db';
import { allTricky, forgetTricky } from '../../lib/tricky';
import { offerUndo } from '../../lib/undo';
import { writingCount } from '../../lib/writing';
import { setMenu, type CourseCtx } from '../../lib/course-menus';
import { menuSheet, type MenuItem, type MenuSections } from '../../lib/menu-items';
import { josa, shortDate, t, weekday } from '../../lib/i18n';
import { isPaused, pausingCourse } from '../../lib/course-pause';
import { advanceTextbooks, textbookStatus } from '../../lib/textbook';
import { askAddAllSets } from '../../components/textbook-card';
import { comingBack, courseStatus } from '../../lib/course-state';
import { newCourseQuestion } from '../../lib/new-course';
import { NewCourseCard } from '../../components/course/new-course-card';
import { askPause, startAgain as studyAgain } from '../../lib/pause-course';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// A course as a path (docs/plans/course-path.md): one main button (this course's next homework), then a
// vertical line through the units in order, with a flag after the units each exam covers and a divider
// when the book changes. Only one unit is open at a time (its sets as cards); words live on the set page
// (/set/<id>). Rarely used things are in the ⋯ next to the name. Built-in groups keep a plain word list.

type Tone = 'good' | 'amber' | 'plain';

export default function GroupScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const { id, unit: unitParam } = useLocalSearchParams<{ id: string; unit?: string }>(); // unit = open this one and scroll to it (Library search)
  const [groups, setGroups] = useState(() => { advanceTextbooks(); return getGroups(); }); // a textbook course: today's set first
  const [units, setUnits] = useState(() => listUnits(id));
  const [sets, setSets] = useState(() => listGroupSets(id));
  const [finished, setFinished] = useState(() => finishedHomework()); // words that have been through homework
  const [writingN, setWritingN] = useState(() => writingCount(id));
  const [exams, setExams] = useState(() => listExams(id));
  const [askTestSkipped, setAskTestSkipped] = useState(() => localStorage.getItem(`course.askTest.${id}`) === 'skip');
  const skipAskTest = () => {
    localStorage.setItem(`course.askTest.${id}`, 'skip');
    setAskTestSkipped(true);
  };
  const [events, setEvents] = useState(() => listEvents(id));
  const [tricky, setTricky] = useState(() => allTricky());
  const [next, setNext] = useState(() => courseHomework(id));
  const [today, setToday] = useState(() => dayStart(Date.now()));
  const offline = useOfflineSnapshot();
  const [plan, setPlan] = useState(() => textbookStatus(id));
  // On a break, light review or paused (course-state.ts)
  const [status, setStatus] = useState(() => courseStatus(id));
  const [back, setBack] = useState(() => comingBack().has(id)); // just studied again, still catching up
  const [newCourse, setNewCourse] = useState(() => newCourseQuestion(id)); // "Pause your other courses?", once
  const refresh = useCallback(() => {
    advanceTextbooks();
    setPlan(textbookStatus(id));
    setStatus(courseStatus(id));
    setBack(comingBack().has(id));
    setNewCourse(newCourseQuestion(id));
    setGroups(getGroups()); setUnits(listUnits(id)); setSets(listGroupSets(id)); setFinished(finishedHomework()); setExams(listExams(id));
    setEvents(listEvents(id)); setTricky(allTricky()); setNext(courseHomework(id)); setToday(dayStart(Date.now())); setWritingN(writingCount(id));
  }, [id]);
  useFocusEffect(refresh);
  const [scrolled, setScrolled] = useState(false);
  const [pastTitle, setPastTitle] = useState(false);
  const [openPick, setOpenPick] = useState<string | null | undefined>(() => (unitParam && units.some((u) => u.id === unitParam) ? unitParam : undefined)); // undefined = the current unit
  const [donePick, setDonePick] = useState<boolean | undefined>(undefined); // finished units shown? undefined = folded, unless Library search opened one
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const jump = useRef<{ path?: number; row?: number; done?: boolean }>({});
  const jumpTo = (part: { path?: number; row?: number }) => {
    const j = Object.assign(jump.current, part);
    if (!unitParam || j.done || j.path === undefined || j.row === undefined) return;
    j.done = true; // once: later layout changes don't move the page
    const y = Math.max(0, j.path + j.row - 12);
    requestAnimationFrame(() => scroller.current?.scrollTo({ y, animated: !reduceMotion }));
  };
  const [dating, setDating] = useState<string | null>(null); // the unit whose quiz date is being set
  const [draftDate, setDraftDate] = useState(new Date());

  const group = groups.find((g) => g.id === id);
  if (!group) {
    return (
      <AuroraBackground>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <Text style={{ ...textStyle.body, color: c.ink }}>{t('This course no longer exists.', '이 과정은 더 이상 없어요.')}</Text>
          <Pressable onPress={() => nav.back()}><Text style={{ color: c.ink, fontWeight: '600' }}>{t('Back', '뒤로')}</Text></Pressable>
        </View>
      </AuroraBackground>
    );
  }
  // Built-in groups have no units: their page is the word list
  if (!isUserGroup(group.id)) return <WordsScreen groupId={group.id} scope="all" />;

  const ctx: CourseCtx = { group, units, sets, refresh };

  // ---------- Progress ----------

  const homeworkShare = (words: Word[]) => {
    const hw = words.filter((w) => w.track !== 'known');
    return hw.length ? hw.filter((w) => finished.has(w.id)).length / hw.length : 0;
  };
  const setWords = (x: HomeworkSet) => group.words.filter((w) => inSet(w, x.id));
  const setDone = (x: HomeworkSet) => { const all = setWords(x); return all.length > 0 && homeworkShare(all) >= 1; };
  const unitWordsOf = (u: Unit) => group.words.filter((w) => inUnit(w, u.id));
  const noUnitWords = group.words.filter((w) => inNoUnit(w, new Set(units.map((u) => u.id))));

  // The current unit: the one with the next homework, else the first unfinished one with words, else the newest
  const nextUnitId = next ? (sets.find((x) => x.id === next.key)?.unitId ?? (units.some((u) => u.id === next.key) ? next.key : null)) : null;
  const currentId = nextUnitId
    ?? units.find((u) => { const w = unitWordsOf(u); return w.length > 0 && homeworkShare(w) < 1; })?.id
    ?? plan?.unitId // a textbook course: its later units are still empty
    ?? units[units.length - 1]?.id ?? (noUnitWords.length ? 'none' : null);
  // Finished units fold into one line ("4 units done") when there are 2 or more; never the current one
  const doneUnits = units.filter((u) => u.id !== currentId && homeworkShare(unitWordsOf(u)) >= 1).map((u) => u.id);
  const canFold = doneUnits.length >= 2;
  const showDone = donePick ?? (!!unitParam && doneUnits.includes(unitParam));
  const folded = new Set(canFold && !showDone ? doneUnits : []);
  const openId = openPick === undefined || (openPick !== null && folded.has(openPick)) ? currentId : openPick;
  const currentIndex = units.findIndex((u) => u.id === currentId);

  function toggleOpen(key: string) {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
    setDating(null);
    setOpenPick(openId === key ? null : key);
  }

  function toggleDone() {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
    setDonePick(!showDone);
  }

  // ---------- Actions ----------

  function startHomework(key: string, sessionId: string | null) {
    const session = sessionId ?? startSession(group!.id, key, group!.words.filter((w) => (inSet(w, key) || (key === 'none' && noUnitWords.includes(w))) && w.track !== 'known').map((w) => w.id));
    nav.push({ pathname: '/review', params: { mode: 'homework', group: group!.id, unit: key, session } });
  }

  // Reset progress (⋯): only words that live in this folder. A word linked here from another course (one word in
  // two units) keeps its progress, since it has one schedule shared by both.
  function confirmResetProgress() {
    const ids = group!.words.filter((w) => !w.homeGroupId).map((w) => w.id);
    Alert.alert(t(`Reset ${group!.name}?`, `${group!.name}: 진도를 초기화할까요?`),
      t(`Forget all ratings for the ${ids.length} ${ids.length === 1 ? 'word' : 'words'} in ${group!.name}? Every word will be new again. You can’t undo this.`,
        `${group!.name}의 단어 ${ids.length}개의 모든 평가를 지울까요? 모든 단어가 다시 새 단어가 되고 되돌릴 수 없어요.`), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Reset', '초기화'), style: 'destructive', onPress: () => {
        resetWords(ids);
        forgetTricky(ids);
        refresh();
      } },
    ]);
  }

  function confirmDeleteGroup() {
    Alert.alert(t('Delete course?', '과정을 삭제할까요?'),
      t(`Delete ${group!.name}, its ${group!.words.length} words and their progress? You can undo for a few seconds.`, `${josa(group!.name, '과', '와')} 단어 ${group!.words.length}개, 진도를 모두 삭제할까요? 몇 초 동안은 되돌릴 수 있어요.`), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Delete', '삭제'), style: 'destructive', onPress: () => {
        const gid = group!.id;
        deleteGroupSoon(gid); // hidden now, really deleted after the Undo time
        offerUndo(t(`Deleted ${group!.name}`, `${group!.name} 삭제됨`), () => undoDeleteGroup(gid));
        nav.back();
      } },
    ]);
  }

  function newUnit() {
    Alert.prompt(t('New unit', '새 단원'), t('For example “Unit 3” or “3과”.', '예: “3과” 또는 “Unit 3”.'), [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Add', '추가'), onPress: (name?: string) => {
        if (!name?.trim()) return;
        const u = addUnit(group!.id, name);
        refresh();
        setOpenPick(u.id);
      } },
    ], 'plain-text', t(`Unit ${units.length + 1}`, `${units.length + 1}과`));
  }

  function addExamMenu() {
    const options = [...EXAM_KINDS.map((k) => k.label), ...EVENT_KINDS.map((k) => k.label), t('Cancel', '취소')];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: t('Add exam or event', '시험이나 일정 추가'), message: t('Projects and presentations make the nights before them lighter.', '프로젝트와 발표가 있으면 그 전날 밤들은 가볍게 해요.'), options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i < EXAM_KINDS.length) nav.push({ pathname: '/exam', params: { group: group!.id, kind: EXAM_KINDS[i].value } });
        else if (i < EXAM_KINDS.length + EVENT_KINDS.length) nav.push({ pathname: '/event', params: { group: group!.id, kind: EVENT_KINDS[i - EXAM_KINDS.length].value } });
      },
    );
  }

  // Puts a unit in a book: one of the group's books, a new one, or none
  function bookMenu(u: Unit) {
    const books = listBooks(group!.id);
    const options = [...books, t('New book…', '새 교재…'), t('No book', '교재 없음'), t('Cancel', '취소')];
    ActionSheetIOS.showActionSheetWithOptions(
      { title: t(`${u.name}: which book?`, `${u.name}: 어느 교재?`), message: t('For example 4A and 4B. Exams can pick a whole book.', '예: 4A, 4B. 시험 범위로 교재 전체를 고를 수 있어요.'), options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i < books.length) setUnitBook(u.id, books[i]);
        else if (i === books.length) {
          Alert.prompt(t('New book', '새 교재'), t('For example “4A”.', '예: “4A”.'), [
            { text: t('Cancel', '취소'), style: 'cancel' },
            { text: t('Save', '저장'), onPress: (name?: string) => { if (name?.trim()) { setUnitBook(u.id, name); refresh(); } } },
          ], 'plain-text');
          return;
        } else if (i === books.length + 1) setUnitBook(u.id, null);
        else return;
        refresh();
      },
    );
  }

  // A unit's ••• (u = null: "Not in a unit", which only has Tricky words and Write). Choices that can't be used are left out.
  function unitMenu(u: Unit | null, index: number, words: Word[]): MenuSections {
    const key = u ? u.id : 'none';
    const trickyN = words.filter((w) => tricky.get(w.id)?.status === 'tricky').length;
    const practice: MenuItem[] = [];
    if (trickyN) practice.push({ label: t(`Tricky words (${trickyN})`, `어려운 단어 (${trickyN})`), icon: 'exclamationmark.triangle', run: () => nav.push({ pathname: '/tricky', params: { group: group!.id, unit: key } }) });
    if (words.length) practice.push({ label: t('Write with these words', '이 단어로 글쓰기'), icon: 'square.and.pencil', run: () => nav.push({ pathname: '/write', params: { group: group!.id, unit: key } }) });
    if (!u) return [practice];

    const move = (way: 'up' | 'down') => { moveUnit(u.id, way); refresh(); };
    const rename = () => Alert.prompt(t('Rename unit', '단원 이름 바꾸기'), undefined, [
      { text: t('Cancel', '취소'), style: 'cancel' },
      { text: t('Save', '저장'), onPress: (v?: string) => { renameUnit(u.id, v ?? ''); refresh(); } },
    ], 'plain-text', u.name);
    const quizDate = () => {
      setDraftDate(new Date(unitQuiz(group!.id, u.id)?.date ?? Date.now() + 24 * 60 * 60 * 1000));
      setDating(u.id);
    };
    const remove = () => {
      const quizzes = examsOnlyFor(u.id).length;
      const also = quizzes ? t(` Its quiz${quizzes > 1 ? 'zes' : ''} will be deleted too.`, ' 이 단원의 퀴즈도 삭제돼요.') : '';
      Alert.alert(t(`Delete ${u.name}?`, `${u.name}을(를) 삭제할까요?`), t(`Its words move to “Not in a unit”. No words are deleted.${also}`, `단어는 “단원 없음”으로 옮겨져요. 단어는 삭제되지 않아요.${also}`), [
        { text: t('Cancel', '취소'), style: 'cancel' },
        { text: t('Delete unit', '단원 삭제'), style: 'destructive', onPress: () => { deleteUnit(u.id); refresh(); } },
      ]);
    };

    const edit: MenuItem[] = [
      { label: t('Rename', '이름 바꾸기'), icon: 'character.cursor.ibeam', run: rename },
      { label: u.book ? t(`Book: ${u.book}`, `교재: ${u.book}`) : t('Set book…', '교재 지정…'), icon: 'book.closed', run: () => bookMenu(u) },
    ];
    if (index > 0) edit.push({ label: t('Move up', '위로 이동'), icon: 'arrow.up', run: () => move('up') });
    if (index < units.length - 1) edit.push({ label: t('Move down', '아래로 이동'), icon: 'arrow.down', run: () => move('down') });
    return [
      practice,
      [
        { label: t('Set quiz date', '퀴즈 날짜 지정'), icon: 'calendar', run: quizDate },
        { label: t('Edit unit', '단원 수정'), icon: 'pencil', items: edit },
      ],
      [{ label: t('Delete unit', '단원 삭제'), icon: 'trash', destructive: true, run: remove }],
    ];
  }

  // ---------- Exams ----------

  const proj = new Map<string, Projection | null>(exams.map((e) => [e.id, e.date !== null ? projection(e) : null]));
  const examTone = (e: Exam): Tone => {
    const p = proj.get(e.id);
    if (!p) return 'plain';
    if (p.days < 0) {
      const real = realScore(e); // your real result decides it once there is one
      return (real !== null ? real >= p.goal : !p.short) ? 'good' : 'plain';
    }
    return p.amber ? 'amber' : 'good';
  };
  const examLine = (e: Exam): string => {
    if (e.date === null) return t('No date yet · tap to set one', '날짜 없음 · 눌러서 지정');
    const p = proj.get(e.id);
    if (!p) return e.date < today ? `${shortDate(e.date)} · ${t('done', '끝')}` : `${relativeDay(e.date)} · ${shortDate(e.date)}`;
    if (p.days < 0) {
      const real = realScore(e); // a typed score, or a quiz's marked misses
      const ok = real !== null ? real >= p.goal : !p.short;
      return `${shortDate(e.date)} · ${real !== null ? t(`your score ${realPct(real)}`, `내 점수 ${realPct(real)}`) : t(`expected ${pct(p.score)}`, `예상 ${pct(p.score)}`)}${ok ? ' ✓' : ''}`;
    }
    if (p.days === 0) return t('Today · good luck!', '오늘 · 화이팅!');
    return `${relativeDay(e.date)} · ${p.amber ? t(`a little short (${pct(p.score)} of ${pct(p.goal)})`, `조금 부족 (${pct(p.score)} / ${pct(p.goal)})`) : `${pct(p.score)} ✓`}`;
  };
  // Where each exam's flag goes: after the last unit it covers; whole-course and undated exams at the end
  const anchor = (e: Exam) => {
    if (e.date === null || coversAll(e)) return units.length;
    const covered = examUnits(e, units).map((u) => units.findIndex((x) => x.id === u.id));
    return covered.length ? Math.max(...covered) : units.length;
  };
  const byDate = (a: Exam, b: Exam) => (a.date ?? Infinity) - (b.date ?? Infinity);
  const flagsAt = (i: number) => exams.filter((e) => anchor(e) === i).sort(byDate);

  // The nearest upcoming exam, for the pill under the name
  const nearest = exams.filter((e) => e.date !== null && e.date >= today).sort(byDate).find((e) => proj.get(e.id));
  // Projects, presentations and away days: every one coming up, and the past week's (they set up a weekend catch-up)
  const shownEvents = events.filter((ev) => ev.endDate >= today - 7 * 86_400_000).sort((a, b) => a.date - b.date);
  const busyNights = getCourseSettings(group.id).busyNights;
  const paused = status.state === 'stop';
  const isCourse = units.length > 0 || exams.length > 0; // else a plain folder
  const startAgain = () => studyAgain(group.id, group.name, refresh);

  // ---------- Pieces ----------

  const flagRow = (e: Exam, first: boolean, last: boolean) => {
    const tone = examTone(e);
    const p = proj.get(e.id);
    const misses = canMarkMisses(e) ? markedMisses(e.id).size : -1;
    const perfect = misses === 0 && realScore(e) === 1; // a typed 100%, or a quiz's "I didn't miss any": nothing to mark
    return (
      <PathRow key={e.id} first={first} last={last} node={<FlagNode tone={tone} />}>
        <ExamFlag title={examHeading(e)} line={examLine(e)} tone={tone}
          onPress={() => (p ? nav.push({ pathname: '/exam-details', params: { id: e.id } }) : nav.push({ pathname: '/exam', params: { group: group.id, id: e.id } }))}
          extra={misses >= 0 && !perfect ? (
            <View style={{ flexDirection: 'row' }}>
              <PathPill icon="xmark.circle" label={misses ? t(`Missed ${misses}`, `틀린 단어 ${misses}개`) : t('Mark missed', '틀린 단어 표시')} accessibilityLabel={t(`Mark the words you missed on ${e.name}`, `${e.name}에서 틀린 단어 표시`)}
                onPress={() => nav.push({ pathname: '/quiz-misses', params: { exam: e.id } })} />
            </View>
          ) : undefined} />
      </PathRow>
    );
  };

  const setCard = (x: HomeworkSet) => {
    const words = setWords(x);
    const hw = words.filter((w) => w.track !== 'known');
    const done = hw.filter((w) => finished.has(w.id)).length;
    const open = openSession(group.id, x.id);
    const resume = !!open && open.state.queue.length > 0;
    const sub = resume ? t(`Resume ${open!.state.done.length}/${open!.state.words.length}`, `이어서 ${open!.state.done.length}/${open!.state.words.length}`)
      : hw.length && done === hw.length ? t(`${words.length} words · done`, `단어 ${words.length}개 · 완료`)
      : done ? t(`${hw.length - done} to go`, `${hw.length - done}개 남음`)
      : t(`${words.length} word${words.length === 1 ? '' : 's'}`, `단어 ${words.length}개`);
    return (
      <SetCard key={x.id} name={x.name} sub={sub} share={hw.length ? done / hw.length : 0} resume={resume}
        onPress={() => nav.push({ pathname: '/set/[id]', params: { id: x.id, group: group.id } })}
        onLongPress={() => menuSheet(x.name, setMenu(ctx, x))} />
    );
  };

  // A unit's stop: one line when closed; a glass card with its sets and a few pills when open
  const unitRow = (u: Unit | null, index: number, first: boolean, last: boolean) => {
    const key = u ? u.id : 'none';
    const words = u ? unitWordsOf(u) : noUnitWords;
    const own = u ? sets.filter((x) => x.unitId === u.id) : [];
    const share = homeworkShare(words);
    const setsDone = own.filter(setDone).length;
    const isOpen = openId === key;
    const name = u ? u.name : t('Not in a unit', '단원 없음');
    const comes = u !== null && words.length === 0 && !!plan?.laterUnits.has(u.id); // a textbook course: not there yet
    const sub = comes ? t('Words come later', '단어는 나중에 나와요') : words.length === 0 ? t('No words yet', '아직 단어 없음')
      : share >= 1 ? t(`${words.length} words · done`, `단어 ${words.length}개 · 완료`)
      : own.length > 1 ? t(`${setsDone} of ${own.length} sets`, `세트 ${own.length}개 중 ${setsDone}개`)
      : share > 0 ? t(`${Math.round(share * 100)}% through homework`, `숙제 ${Math.round(share * 100)}% 완료`)
      : u && index > currentIndex ? t('Not started', '시작 전') : t(`${words.length} word${words.length === 1 ? '' : 's'}`, `단어 ${words.length}개`);
    const dim = !isOpen && share === 0 && u !== null && index > currentIndex;
    const legacy = u ? openSession(group.id, u.id) : null; // whole-unit homework from before sets
    const quiz = u ? unitQuiz(group.id, u.id) : null;

    let body: ReactNode;
    if (!isOpen) {
      body = (
        <Pressable onPress={() => toggleOpen(key)} accessibilityRole="button" accessibilityState={{ expanded: false }} accessibilityLabel={`${name}, ${sub}`} accessibilityHint={t('Opens this unit', '단원 열기')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28, opacity: pressed ? 0.6 : 1 })}>
          <Text numberOfLines={1} lineBreakStrategyIOS="hangul-word" style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, color: c.ink }}>{name}</Text>
          <Text numberOfLines={1} style={{ ...textStyle.note, color: share >= 1 ? c.goodText : c.textSecondary }}>{sub}</Text>
        </Pressable>
      );
    } else {
      body = (
        <Glass radius={24} blur={false} style={{ padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <Pressable onPress={() => toggleOpen(key)} accessibilityRole="button" accessibilityState={{ expanded: true }} accessibilityLabel={`${name}, ${sub}`} accessibilityHint={t('Closes this unit', '단원 닫기')} style={{ flex: 1, gap: 2 }}>
              <Text lineBreakStrategyIOS="hangul-word" maxFontSizeMultiplier={1.3} style={{ ...textStyle.body, fontFamily: font.semibold, color: c.ink }}>{name}</Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`${words.length} word${words.length === 1 ? '' : 's'}`, `단어 ${words.length}개`)}{own.length > 1 ? t(` · ${setsDone} of ${own.length} sets done`, ` · 세트 ${own.length}개 중 ${setsDone}개 완료`) : ''}</Text>
            </Pressable>
            {(u || words.length > 0) && (
              <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
                <DropMenu sections={unitMenu(u, index, words)} accessibilityLabel={t(`${name} options`, `${name} 옵션`)} />
              </View>
            )}
          </View>

          {/* Its sets, side by side (or, for words not in a unit, one card for them all) */}
          {u ? (
            own.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -14 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 14 }}>
                {own.map(setCard)}
              </ScrollView>
            )
          ) : (
            <View style={{ flexDirection: 'row' }}>
              <SetCard name={t('Words', '단어')} sub={t(`${words.length} word${words.length === 1 ? '' : 's'}`, `단어 ${words.length}개`)} share={share} resume={false}
                onPress={() => nav.push({ pathname: '/set/[id]', params: { id: 'none', group: group.id } })} />
            </View>
          )}
          {words.length === 0 && (
            <Text style={{ ...textStyle.note, color: c.textSecondary }}>{comes ? t('Its words come one set at a time, on class days.', '수업일마다 한 세트씩 단어가 나와요.') : t('No words yet. Add some with Add words, or move words here from a set.', '아직 단어가 없어요. 단어 추가로 넣거나 다른 세트에서 옮겨 오세요.')}</Text>
          )}

          {words.length > 0 && !paused && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {legacy && legacy.state.queue.length > 0 && (
                <PathPill icon="arrow.clockwise" main label={t(`Resume ${legacy.state.done.length}/${legacy.state.words.length}`, `이어서 ${legacy.state.done.length}/${legacy.state.words.length}`)}
                  onPress={() => startHomework(u!.id, legacy.id)} />
              )}
              <PathPill icon="play.fill" label={t('Study', '공부')} accessibilityLabel={t(`Study ${name}`, `${name} 공부`)}
                onPress={() => nav.push({ pathname: '/review', params: { group: group.id, unit: key } })} />
            </View>
          )}

          {u && dating === u.id && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip }}>
              <Text style={{ ...textStyle.small, color: c.ink }}>{t('Quiz date', '퀴즈 날짜')}</Text>
              <Host matchContents>
                <DatePicker selection={draftDate} displayedComponents={['date']} onDateChange={setDraftDate} />
              </Host>
              <View style={{ flex: 1 }} />
              {quiz && (
                <Pressable onPress={() => { setUnitQuiz(u, null); setDating(null); refresh(); }} hitSlop={8}>
                  <Text style={{ ...textStyle.small, color: c.danger }}>{t('Remove', '삭제')}</Text>
                </Pressable>
              )}
              <Pressable onPress={() => { setUnitQuiz(u, dayStart(draftDate.getTime())); setDating(null); refresh(); }} hitSlop={8}>
                <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Done', '완료')}</Text>
              </Pressable>
            </View>
          )}
        </Glass>
      );
    }
    return (
      <PathRow key={key} first={first} last={last} dim={dim} node={<Ring share={share} glow={isOpen} />} onTop={key === unitParam ? (y) => jumpTo({ row: y }) : undefined}>
        {body}
      </PathRow>
    );
  };

  // The path, in order: [book divider] unit, its exams' flags … then "Not in a unit", end flags, + New unit.
  // Where the first finished unit was: "4 units done", which shows or hides them (and their finished exams)
  const rows: ((first: boolean, last: boolean) => ReactNode)[] = [];
  // Still shown while its unit is folded: an exam to come, or a past one without a result (Mark missed)
  const needsYou = (e: Exam) => e.date === null || e.date >= today || (realScore(e) === null && canMarkMisses(e) && markedMisses(e.id).size === 0);
  const doneLabel = t(`${doneUnits.length} units done`, `단원 ${doneUnits.length}개 완료`);
  let book: string | null = null;
  units.forEach((u, i) => {
    if (canFold && u.id === doneUnits[0]) {
      rows.push((first, last) => (
        <PathRow key="done-units" first={first} last={last} node={<Ring share={1} />}>
          <Pressable onPress={toggleDone} accessibilityRole="button" accessibilityState={{ expanded: showDone }} accessibilityLabel={doneLabel}
            accessibilityHint={showDone ? t('Hides the finished units', '끝낸 단원 숨기기') : t('Shows the finished units', '끝낸 단원 보기')}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ ...textStyle.body, fontFamily: font.semibold, flex: 1, color: c.goodText }}>{doneLabel}</Text>
            <SymbolView name={showDone ? 'chevron.up' : 'chevron.down'} size={13} tintColor={c.textSecondary} />
          </Pressable>
        </PathRow>
      ));
    }
    const hidden = folded.has(u.id);
    const flags = flagsAt(i).filter((e) => !hidden || needsYou(e));
    if (hidden && !flags.length) return;
    if (u.book && u.book !== book) {
      const b = u.book;
      rows.push((first, last) => (
        <PathRow key={`book-${i}`} first={first} last={last} node={<BookNode />}>
          <Text style={{ ...typography.label, color: c.muted, paddingTop: 6 }}>{b}</Text>
        </PathRow>
      ));
    }
    book = u.book ?? book;
    if (!hidden) rows.push((first, last) => unitRow(u, i, first, last));
    for (const e of flags) rows.push((first, last) => flagRow(e, first, last));
  });
  if (noUnitWords.length) rows.push((first, last) => unitRow(null, units.length, first, last));
  for (const e of flagsAt(units.length)) rows.push((first, last) => flagRow(e, first, last));
  rows.push((first, last) => (
    <PathRow key="add" first={first} last={last} node={<SymbolView name="plus.circle.fill" size={24} tintColor={c.textSecondary} />}>
      <Pressable onPress={newUnit} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 28, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.textSecondary }}>{t('New unit', '새 단원')}</Text>
      </Pressable>
    </PathRow>
  ));

  // The one main button: this course's next homework, else study the whole course; paused = Study again
  const nextName = next ? pileName(group.id, next.key) : null;
  const main = paused
    ? <GlowButton size="lg" icon="play.fill" label={t('Study again', '다시 공부하기')} onPress={startAgain} />
    : next && nextName
    ? <GlowButton size="lg" icon={next.sessionId ? 'arrow.clockwise' : 'play.fill'}
        label={next.sessionId ? t(`Resume ${nextName} · ${next.done} of ${next.total}`, `${nextName} 이어서 · ${next.total}개 중 ${next.done}개`) : t(`Homework: ${nextName}`, `숙제: ${nextName}`)}
        onPress={() => startHomework(next.key, next.sessionId)} />
    : <GlowButton size="lg" icon="play.fill" label={t('Study this course', '이 과정 공부')} disabled={group.words.length === 0}
        onPress={() => nav.push({ pathname: '/review', params: { group: group.id } })} />;

  const everTricky = group.words.filter((w) => tricky.has(w.id));
  const trickyNow = everTricky.filter((w) => tricky.get(w.id)!.status === 'tricky').length;
  const voices = wordsOffline(group.words.map((w) => w.id), offline);
  // A textbook course (lib/textbook.ts): when its next homework set comes
  const planLine = paused || !plan?.next || plan.next.kind === 'final' ? null
    : plan.added === 0 && plan.nextWords ? t(`Your first ${plan.nextWords} words arrive ${weekday(plan.next.date)}, ${shortDate(plan.next.date)}`, `첫 단어 ${plan.nextWords}개는 ${shortDate(plan.next.date)} (${weekday(plan.next.date)})에 나와요`)
    : plan.waiting ? t('The next set comes after you finish this one', '이 세트를 끝내면 다음 세트가 나와요')
    : plan.next.kind !== 'homework' ? t(`No new words until after the ${plan.next.kind === 'review' ? 'review day' : 'midterm'}`, plan.next.kind === 'review' ? '복습하는 날까지 새 단어가 없어요' : '중간고사가 끝날 때까지 새 단어가 없어요')
    : t(`Next set: ${weekday(plan.next.date)}, ${shortDate(plan.next.date)}`, `다음 세트: ${shortDate(plan.next.date)} (${weekday(plan.next.date)})`);
  // Another course is on and holds this one's new words back (lib/course-pause.ts)
  const waitsFor = !paused && isPaused(group.id) ? pausingCourse()?.name : null;
  const nearestP = nearest ? proj.get(nearest.id)! : null;

  return (
    <AuroraBackground>
      {/* Top bar: glass back circle, the name once scrolled, glass "Add words" pill */}
      <View style={{
        paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        borderBottomWidth: 1, borderBottomColor: scrolled ? c.glassEdge : 'transparent',
      }}>
        <Glass radius={20} onPress={() => nav.back()} accessibilityRole="button" accessibilityLabel={t('Back', '뒤로')} hitSlop={8}
          style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <SymbolView name="chevron.left" size={16} weight="semibold" tintColor={c.ink} />
        </Glass>
        <Text numberOfLines={1} pointerEvents="none"
          style={{ ...textStyle.small, fontFamily: font.semibold, position: 'absolute', left: 120, right: 120, bottom: 20, textAlign: 'center', color: c.ink, opacity: pastTitle ? 1 : 0 }}>
          {group.name}
        </Text>
        <Glass radius={20} onPress={() => nav.push({ pathname: '/add-words', params: { group: group.id } })} hitSlop={8}
          accessibilityRole="button" accessibilityLabel={t('Add words to this course', '이 과정에 단어 추가')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 40 }}>
          <SymbolView name="plus" size={14} weight="semibold" tintColor={c.ink} />
          <Text maxFontSizeMultiplier={1.2} style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('Add words', '단어 추가')}</Text>
        </Glass>
      </View>

      <ScrollView
        ref={scroller}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48 + insets.bottom, gap: 18 }}
        scrollEventThrottle={16}
        onScroll={(e) => { const y = e.nativeEvent.contentOffset.y; setScrolled(y > 2); setPastTitle(y > 44); }}>
        {/* Name, ⋯ (the rarely used things), word count, nearest exam, events soon */}
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, color: c.ink }}>{group.name}</Text>
            <Host matchContents>
              <Menu label={<UIImage systemName="ellipsis.circle" size={24} color={c.ink} />}>
                <UIButton label={t('Course settings', '과정 설정')} systemImage="slider.horizontal.3" onPress={() => nav.push({ pathname: '/course-settings', params: { group: group.id } })} />
                <UIButton label={t('Add exam or event', '시험이나 일정 추가')} systemImage="calendar.badge.plus" onPress={addExamMenu} />
                {!paused && (
                  <UIButton label={isCourse ? t('Pause course', '과정 쉬기') : t('Pause folder', '폴더 쉬기')} systemImage="pause.circle" onPress={() => askPause(group.id, group.name, refresh)} />
                )}
                {group.words.some((w) => !w.homeGroupId) && (
                  <UIButton label={t('Reset progress', '진도 초기화')} systemImage="arrow.counterclockwise" role="destructive" onPress={confirmResetProgress} />
                )}
                <UIButton label={t('Delete course', '과정 삭제')} systemImage="trash" role="destructive" onPress={confirmDeleteGroup} />
              </Menu>
            </Host>
          </View>
          <Text style={{ ...textStyle.small, color: c.textSecondary }}>{t(`${group.words.length} words${units.length ? ` · ${units.length} unit${units.length === 1 ? '' : 's'}` : ''}`, `단어 ${group.words.length}개${units.length ? ` · 단원 ${units.length}개` : ''}`)}</Text>
          {planLine && <Text style={{ ...textStyle.small, color: c.textSecondary }}>{planLine}</Text>}
          {plan && !paused && plan.added < plan.sets && (
            <Pressable onPress={() => askAddAllSets(id, plan.sets - plan.added, refresh)} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.accent }}>{t(`Add all ${plan.sets - plan.added} sets now`, `세트 ${plan.sets - plan.added}개 지금 모두 추가`)}</Text>
            </Pressable>
          )}
          {back && !paused && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('Welcome back. Your words return a few each night, the ones you most likely forgot first.', '다시 오셨네요. 매일 밤 조금씩, 잊었을 것 같은 단어부터 나와요.')}</Text>}
          {waitsFor && <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t(`New words here wait until ${waitsFor} ends. Reviews go on.`, `${waitsFor} 과정이 끝날 때까지 새 단어는 쉬어요. 복습은 계속 나와요.`)}</Text>}
          {/* Only while voices are still missing (Library's cards say Ready offline ✓) */}
          {voices && (voices.missing.length > 0 || voices.waiting > 0) && <OfflineLine status={voices} c={c} />}
          {nearest && nearestP && !paused && (
            <Pressable onPress={() => nav.push({ pathname: '/exam-details', params: { id: nearest.id } })} accessibilityRole="button"
              style={({ pressed }) => ({
                alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, paddingHorizontal: 12, minHeight: 32, borderRadius: 16,
                borderWidth: 1, borderColor: nearestP.amber ? c.amberEdge : c.goodEdge, backgroundColor: nearestP.amber ? c.amberBg : c.goodBg, opacity: pressed ? 0.6 : 1,
              })}>
              <SymbolView name="graduationcap.fill" size={13} tintColor={nearestP.amber ? c.amberText : c.goodText} />
              <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ ...textStyle.label, fontFamily: font.semibold, flexShrink: 1, color: nearestP.amber ? c.amberText : c.goodText }}>
                {examWhen(nearest)} · {nearestP.days === 0 ? t('good luck!', '화이팅!') : nearestP.amber ? t('a little short', '조금 부족') : t('on track ✓', '순조로워요 ✓')}
              </Text>
            </Pressable>
          )}
          {shownEvents.map((ev) => {
            const d = Math.round(((hasEndDate(ev.kind) ? ev.endDate : ev.date) - today) / 86_400_000);
            return (
              <Pressable key={ev.id} onPress={() => nav.push({ pathname: '/event', params: { group: group.id, id: ev.id } })} accessibilityRole="button" hitSlop={4}
                style={({ pressed }) => ({
                  alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 32, borderRadius: 16,
                  borderWidth: 1, borderColor: c.glassEdge, backgroundColor: c.glassChip, opacity: pressed ? 0.6 : 1,
                })}>
                <SymbolView name={ev.kind === 'project' ? 'folder.fill' : ev.kind === 'away' ? (ev.name === 'Trip' || ev.name === '여행' ? 'airplane' : 'bed.double.fill') : ev.kind === 'break' ? 'sun.max.fill' : 'person.wave.2.fill'} size={13} tintColor={c.ink} />
                <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ ...textStyle.label, fontFamily: font.semibold, flexShrink: 1, color: d < 0 ? c.textSecondary : c.ink }}>
                  {hasEndDate(ev.kind)
                    ? `${ev.name || eventLabel(ev.kind)} · ${awayRange(ev)}`
                    : `${ev.name || eventLabel(ev.kind)} · ${relativeDay(ev.date)}${d < 0 ? t(' · done', ' · 끝') : d >= 1 && d <= busyNights ? t(' · vocab light tonight', ' · 오늘 밤 단어 가볍게') : ''}`}
                </Text>
              </Pressable>
            );
          })}
          {newCourse && <View style={{ marginTop: 8 }}><NewCourseCard q={newCourse} onChange={refresh} /></View>}
          {(status.state === 'light' || paused) && (
            <Glass radius={20} style={{ marginTop: 8, paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>
                {paused ? t('Paused · progress saved', '쉬는 중 · 진도 저장됨') : t('Light review · Mon, Wed, Fri', '가볍게 복습 · 월, 수, 금')}
              </Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>
                {paused
                  ? t('Nothing is deleted. Its words don’t come up until you study it again.', '아무것도 지워지지 않았어요. 다시 공부할 때까지 단어가 나오지 않아요.')
                  : t('About 5 minutes on those days. No new words or homework.', '그날만 5분 정도예요. 새 단어나 숙제는 없어요.')}
              </Text>
              {!paused && (
                <View style={{ flexDirection: 'row' }}>
                  <PathPill icon="play.fill" label={t('Start again', '다시 시작')} onPress={startAgain} />
                </View>
              )}
            </Glass>
          )}
          {status.state === 'break' && status.breakEvent && (
            <Text style={{ ...textStyle.note, color: c.textSecondary, marginTop: 4 }}>
              {t(`School break until ${shortDate(status.breakEvent.endDate)} · no new words or homework`, `${shortDate(status.breakEvent.endDate)}까지 방학 · 새 단어와 숙제 없음`)}
            </Text>
          )}
          {/* New course (study schedule Batch 3): asked once, until it has a dated exam. Exam words need a date */}
          {!paused && !askTestSkipped && !exams.some((e) => e.date !== null) && (
            <Glass radius={20} style={{ marginTop: 8, paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{t('When’s your next test?', '다음 시험이 언제예요?')}</Text>
              <Text style={{ ...textStyle.note, color: c.textSecondary }}>{t('Exam words start a week or two before it, a few each night.', '시험 1~2주 전부터 매일 밤 시험 단어가 조금씩 나와요.')}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <PathPill icon="calendar.badge.plus" label={t('Add date', '날짜 추가')} onPress={() => nav.push({ pathname: '/exam', params: { group: group.id, kind: 'quiz' } })} />
                <PathPill icon="xmark" label={t('Skip', '건너뛰기')} onPress={skipAskTest} />
              </View>
            </Glass>
          )}
        </View>

        {main}

        {/* The path */}
        <View onLayout={unitParam ? (e) => jumpTo({ path: e.nativeEvent.layout.y }) : undefined}>
          {units.length === 0 && noUnitWords.length === 0 && (
            <Text style={{ ...textStyle.small, color: c.textSecondary, marginBottom: 12 }}>
              {t('Start with a unit (like “Unit 1” or “1과”), then add its words. Each day’s words become a homework set.', '먼저 단원(예: “1과”)을 만들고 단어를 추가하세요. 하루에 추가한 단어가 숙제 세트 하나가 돼요.')}
            </Text>
          )}
          {rows.map((r, i) => r(i === 0, i === rows.length - 1))}
        </View>

        {/* Small tiles: tricky words, writing, every word */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {everTricky.length > 0 && (
            <CourseTile icon="exclamationmark.triangle.fill" tint={c.amberText} label={t('Tricky words', '어려운 단어')} count={t(`${trickyNow} now · ${everTricky.length} ever`, `지금 ${trickyNow} · 전체 ${everTricky.length}`)}
              onPress={() => nav.push({ pathname: '/tricky', params: { group: group.id } })} />
          )}
          {writingN > 0 && (
            <CourseTile icon="pencil" label={t('Writing', '글쓰기')} count={t(`${writingN} piece${writingN === 1 ? '' : 's'}`, `${writingN}편`)}
              onPress={() => nav.push({ pathname: '/writing', params: { group: group.id } })} />
          )}
          <CourseTile icon="list.bullet" label={t('All words', '전체 단어')} count={`${group.words.length}`}
            onPress={() => nav.push({ pathname: '/set/[id]', params: { id: 'all', group: group.id } })} />
        </View>
      </ScrollView>

      <UndoToast onUndo={refresh} />
    </AuroraBackground>
  );
}
