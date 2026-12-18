import type { Word } from '../data/words';
import { getGroups, placesOf } from './groups';
import { examWhen, listExams, type Exam, type ExamKind } from './exams';
import { shortDate } from './i18n';
import { itemRank, searchKey, searchRank } from './search-rank';
import { listGroupSets, listUnits } from './user-words';

export type FoundWord = { word: Word; place: string }; // place = "서강대 4A · Unit 2" (every place of a linked word)

// Words in every folder that fit the search, best first, each word once
export function searchWords(typed: string): FoundWord[] {
  const key = searchKey(typed);
  if (!key) return [];
  const found = new Map<string, { word: Word; rank: number; places: string[] }>();
  for (const g of getGroups()) {
    let units: Map<string, string> | null = null; // read only for folders with a match
    for (const w of g.words) {
      const rank = searchRank(key, w);
      if (rank === null) continue;
      units ??= new Map(listUnits(g.id).map((u) => [u.id, u.name]));
      const names = placesOf(w).map((p) => {
        const unit = p.unitId ? units!.get(p.unitId) : undefined;
        return unit ? `${g.name} · ${unit}` : g.name;
      });
      const before = found.get(w.id);
      if (before) before.places.push(...names);
      else found.set(w.id, { word: w, rank, places: names });
    }
  }
  return [...found.values()]
    .sort((a, b) => a.rank - b.rank || a.word.word.length - b.word.word.length)
    .map((f) => ({ word: f.word, place: [...new Set(f.places)].join(', ') }));
}

// A unit, homework set or exam found by the search
export type FoundItem = { kind: 'unit' | 'set' | 'exam'; id: string; groupId: string; name: string; place: string; exam?: Exam };

// Found in either language, whatever the app's own is
const UNIT_WORDS = ['unit', 'units', '단원'];
const SET_WORDS = ['homework', 'homeworks', 'set', '숙제'];
const EXAM_WORDS: Record<ExamKind, string[]> = {
  quiz: ['quiz', 'quizzes', '퀴즈'], midterm: ['midterm', '중간고사'], final: ['final', '기말고사'], other: [],
};
const ANY_EXAM = ['exam', 'exams', 'test', 'tests', '시험'];

export function searchItems(typed: string): FoundItem[] {
  const key = searchKey(typed);
  if (!key) return [];
  const found: { item: FoundItem; rank: number }[] = [];
  const add = (item: FoundItem, where: string, kinds: string[]) => {
    const rank = itemRank(key, item.name, where, kinds);
    if (rank !== null) found.push({ item, rank });
  };
  for (const g of getGroups()) {
    const units = listUnits(g.id);
    for (const u of units) {
      const place = [g.name, u.book].filter(Boolean).join(' · ');
      add({ kind: 'unit', id: u.id, groupId: g.id, name: u.name, place }, place, UNIT_WORDS);
    }
    for (const x of listGroupSets(g.id).sort((a, b) => b.day - a.day)) { // newest first
      const unit = units.find((u) => u.id === x.unitId);
      const place = [g.name, unit?.name].filter(Boolean).join(' · ');
      add({ kind: 'set', id: x.id, groupId: g.id, name: x.name, place: `${place} · ${shortDate(x.day)}` }, [place, unit?.book].join(' '), SET_WORDS);
    }
    for (const e of listExams(g.id)) {
      add({ kind: 'exam', id: e.id, groupId: g.id, name: e.name, place: e.date === null ? g.name : `${g.name} · ${examWhen(e)}`, exam: e },
        g.name, [...EXAM_WORDS[e.kind], ...ANY_EXAM]);
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.item); // equal ones stay in course order
}
