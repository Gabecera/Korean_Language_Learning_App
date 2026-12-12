import { useLocalSearchParams } from 'expo-router';

import { WordsScreen } from '../../components/course/words-screen';

// /set/<set id>?group=  ·  /set/none?group=  ·  /set/all?group=  (docs/plans/course-path.md)
export default function SetScreen() {
  const { id, group } = useLocalSearchParams<{ id: string; group: string }>();
  return <WordsScreen groupId={group} scope={id} />;
}
