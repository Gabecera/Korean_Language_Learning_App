import { ActionSheetIOS, Alert } from 'react-native';

import type { Group, Place, Track, Word } from '../data/words';
import { TRACKS } from '../components/track-picker';
import { inNoUnit, inSet, placeName, placesOf } from './groups';
import { keepCost } from './stats';
import { nav } from './nav';
import { offerUndo } from './undo';
import { josa, t as tr } from './i18n';
import {
  addSet, addUnit, deleteSet, deleteUnit, keepLinks, moveLink, moveSet, moveWordsToUnit, removePlace, renameSet, setTrack, wordPlaces, type HomeworkSet, type Unit,
} from './user-words';

// The course page's menus (docs/plans/course-path.md), shared by the path (hold a set card) and the
// set page (its ⋯, Select → Track… / Move…). Every change offers Undo for a few seconds.
// here = the list the words were picked in: a set id, 'none' (Not in a unit), or none (All words / the path).
// A word in two units (a link) moves only its place in that list.
export type CourseCtx = { group: Group; units: Unit[]; sets: HomeworkSet[]; refresh: () => void; here?: string };

// The place of a word that the list shows (its first place in this group when the list is All words)
function placeHere(ctx: CourseCtx, w: Word): Place {
  const ps = placesOf(w);
  if (ctx.here === 'none') return ps.find((p) => inNoUnit({ ...w, places: [p] }, new Set(ctx.units.map((u) => u.id)))) ?? ps[0];
  if (ctx.here) return ps.find((p) => p.setId === ctx.here) ?? ps[0];
  return ps[0];
}

type Before = { unitId: string | null; setId: string | null };

// Keep / Quiz only / Already know for several words
export function trackMenu(ctx: CourseCtx, wordIds: string[], title: string, done?: () => void) {
  if (!wordIds.length) return;
  const { group, refresh } = ctx;
  const options = [...TRACKS.map((t) => t.label), tr('Cancel', '취소')];
  const notKept = wordIds.filter((wid) => { const t = group.words.find((w) => w.id === wid)?.track; return t && t !== 'keep'; }).length;
  const cost = keepCost(notKept);
  const message = [...TRACKS.map((t) => `${t.label}: ${t.help}`), ...(cost ? [`\n${TRACKS[0].label}: ${cost}`] : [])].join('\n');
  ActionSheetIOS.showActionSheetWithOptions({ title, message, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i >= TRACKS.length) return;
    const before = new Map<Track, string[]>();
    for (const wid of wordIds) {
      const t = group.words.find((w) => w.id === wid)?.track ?? 'keep';
      before.set(t, [...(before.get(t) ?? []), wid]);
    }
    setTrack(wordIds, TRACKS[i].value);
    offerUndo(tr(`${wordIds.length} word${wordIds.length === 1 ? '' : 's'} → ${TRACKS[i].label}`, `단어 ${wordIds.length}개 → ${TRACKS[i].label}`), () => {
      for (const [t, ids] of before) setTrack(ids, t);
    });
    done?.();
    refresh();
  });
}

// The word's other places, for "Also in Unit 2" on its row ([] = it's only here). linked = the ids of words
// that have any link (lib/user-words listWordLinks), so words without one skip the lookup.
export function otherPlaces(ctx: CourseCtx, w: Word, linked: Set<string>): string[] {
  if (!linked.has(w.id)) return [];
  const here = placeHere(ctx, w);
  const all = wordPlaces(w.id);
  // In All words every place in this course is on the row already (the first one is shown): list the rest
  const same = (p: { groupId: string; unitId: string | null }) => p.groupId === ctx.group.id && p.unitId === here.unitId;
  return all.filter((p) => !same(p)).map((p) => placeName(p.groupId, p.unitId, p.groupId === ctx.group.id) || tr('Not in a unit', '단원 없음'));
}

// Hold a word's row: Move to… (a word in two units also gets "Remove from Unit 5": this place only)
export function wordMenu(ctx: CourseCtx, w: Word, linked: Set<string>) {
  const moveTitle = tr(`Move ${w.word} to…`, `${w.word} 옮기기…`);
  if (!otherPlaces(ctx, w, linked).length) { moveTo(ctx, [w.id], moveTitle); return; }
  const here = placeHere(ctx, w);
  const hereName = placeName(ctx.group.id, here.unitId, true) || tr('Not in a unit', '단원 없음');
  const options = [tr('Move to…', '옮기기…'), tr(`Remove from ${hereName}`, `${hereName}에서 빼기`), tr('Cancel', '취소')];
  ActionSheetIOS.showActionSheetWithOptions({
    title: w.word, options, destructiveButtonIndex: 1, cancelButtonIndex: 2,
    message: tr(`${w.word} is in more than one unit. Removing it here keeps the word, its card and its other places.`, `${josa(w.word, '은', '는')} 여러 단원에 있어요. 여기서 빼도 단어와 카드, 다른 단원은 그대로예요.`),
  }, (i) => {
    if (i === 0) moveTo(ctx, [w.id], moveTitle);
    if (i !== 1) return;
    const undo = removePlace(w.id, here.linkId);
    if (!undo) return;
    offerUndo(tr(`Removed ${w.word} from ${hereName}`, `${hereName}에서 ${w.word} 뺌`), undo);
    ctx.refresh();
  });
}

// Picks a unit (or "No unit", or a new unit), then a set of that unit, and moves the words there
export function moveTo(ctx: CourseCtx, wordIds: string[], title: string, done?: () => void) {
  const { units } = ctx;
  const options = [...units.map((u) => u.name), tr('No unit', '단원 없음'), tr('New unit…', '새 단원…'), tr('Cancel', '취소')];
  const newIndex = units.length + 1;
  ActionSheetIOS.showActionSheetWithOptions({ title, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === newIndex) {
      Alert.prompt(tr('New unit', '새 단원'), tr(`The ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} will move into it.`, `단어 ${wordIds.length}개가 여기로 옮겨져요.`), [
        { text: tr('Cancel', '취소'), style: 'cancel' },
        { text: tr('Create and move', '만들고 옮기기'), onPress: (name?: string) => {
          if (!name?.trim()) return;
          const unit = addUnit(ctx.group.id, name);
          move(ctx, wordIds, unit.id, null, unit.name, unit.id);
          done?.();
        } },
      ], 'plain-text', tr(`Unit ${units.length + 1}`, `${units.length + 1}과`));
      return;
    }
    if (i >= options.length - 1) return;
    if (i === units.length) {
      move(ctx, wordIds, null, null, tr('No unit', '단원 없음'));
      done?.();
      return;
    }
    pickSet(ctx, wordIds, units[i], done);
  });
}

// Second step of a move: which set of the unit (or a new one)
function pickSet(ctx: CourseCtx, wordIds: string[], u: Unit, done?: () => void) {
  const own = ctx.sets.filter((x) => x.unitId === u.id);
  if (own.length === 0) {
    move(ctx, wordIds, u.id, null, u.name); // a unit with no sets yet: its first set is made
    done?.();
    return;
  }
  const options = [...own.map((x) => x.name), tr('New set', '새 세트'), tr('Cancel', '취소')];
  ActionSheetIOS.showActionSheetWithOptions({ title: tr(`${u.name}: which set?`, `${u.name}: 어느 세트?`), options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === own.length) {
      const created = addSet(u.id);
      move(ctx, wordIds, u.id, created.id, `${created.name} · ${u.name}`, null, created.id);
    } else if (i < own.length) {
      move(ctx, wordIds, u.id, own[i].id, `${own[i].name} · ${u.name}`);
    } else return;
    done?.();
  });
}

// Moves the words and offers Undo
function move(
  ctx: CourseCtx, wordIds: string[], unitId: string | null, setId: string | null, label: string,
  createdUnit: string | null = null, createdSet: string | null = null,
) {
  // A word's home moves; a linked place (one word in two units) moves only that link
  const homes: string[] = [];
  const linkUndos: (() => void)[] = [];
  const before = new Map<string, Before>();
  const links = keepLinks(wordIds);
  for (const wid of wordIds) {
    const w = ctx.group.words.find((x) => x.id === wid);
    const p = w ? placeHere(ctx, w) : null;
    if (p?.linkId) linkUndos.push(moveLink(p.linkId, unitId, setId ?? undefined));
    else {
      homes.push(wid);
      before.set(wid, { unitId: p?.unitId ?? null, setId: p?.setId ?? null });
    }
  }
  if (homes.length) moveWordsToUnit(homes, unitId, setId ?? undefined);
  offerUndo(tr(`Moved ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} to ${label}`, `단어 ${wordIds.length}개를 ${label}(으)로 옮겼어요`), () => {
    for (const u of linkUndos) u();
    undoMove(before, createdUnit, createdSet);
    links();
  });
  ctx.refresh();
}

// Puts every word back where it was (and removes a unit or set that was made just for this move)
function undoMove(before: Map<string, Before>, createdUnit: string | null, createdSet: string | null) {
  const byPlace = new Map<string, { to: Before; ids: string[] }>();
  for (const [wid, to] of before) {
    const k = `${to.unitId}|${to.setId}`;
    byPlace.set(k, { to, ids: [...(byPlace.get(k)?.ids ?? []), wid] });
  }
  for (const { to, ids } of byPlace.values()) moveWordsToUnit(ids, to.unitId, to.setId ?? undefined);
  if (createdUnit) deleteUnit(createdUnit); // it's empty again
  else if (createdSet) deleteSet(createdSet);
}

// A set's menu: rename, reorder, delete (words join the set before it), mark all as…, write
export function setMenu(ctx: CourseCtx, x: HomeworkSet, onDeleted?: () => void) {
  const { group, sets, refresh } = ctx;
  const own = sets.filter((y) => y.unitId === x.unitId);
  const i = own.findIndex((y) => y.id === x.id);
  const options = [tr('Rename', '이름 바꾸기'), tr('Move up', '위로 이동'), tr('Move down', '아래로 이동'), tr('Delete set', '세트 삭제'), tr('Mark all as…', '모두 다음으로 표시…'), tr('Write with this set', '이 세트로 글쓰기'), tr('Cancel', '취소')];
  const disabled = [i === 0 ? 1 : -1, i === own.length - 1 ? 2 : -1, own.length === 1 ? 3 : -1].filter((n) => n >= 0);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: x.name, options, destructiveButtonIndex: 3, cancelButtonIndex: 6, disabledButtonIndices: disabled,
      message: own.length === 1 ? tr('A unit always has at least one set. Delete the unit instead.', '단원에는 세트가 최소 하나 있어야 해요. 대신 단원을 삭제하세요.') : undefined,
    },
    (n) => {
      if (n === 0) {
        Alert.prompt(tr('Rename set', '세트 이름 바꾸기'), tr('For example “Day 3” or “p. 42–45”.', '예: “3일차” 또는 “42–45쪽”.'), [
          { text: tr('Cancel', '취소'), style: 'cancel' },
          { text: tr('Save', '저장'), onPress: (name?: string) => { renameSet(x.id, name ?? ''); refresh(); } },
        ], 'plain-text', x.name);
      } else if (n === 1 || n === 2) {
        moveSet(x.id, n === 1 ? 'up' : 'down');
        refresh();
      } else if (n === 3) {
        const into = own[i - 1] ?? own[i + 1];
        Alert.alert(tr(`Delete ${x.name}?`, `${x.name}을(를) 삭제할까요?`), tr(`Its words move to ${into.name}. No words are deleted.`, `단어는 ${into.name}(으)로 옮겨져요. 단어는 삭제되지 않아요.`), [
          { text: tr('Cancel', '취소'), style: 'cancel' },
          { text: tr('Delete set', '세트 삭제'), style: 'destructive', onPress: () => {
            const restore = deleteSet(x.id);
            if (restore) offerUndo(tr(`Deleted ${x.name}`, `${x.name} 삭제됨`), restore);
            refresh();
            onDeleted?.();
          } },
        ]);
      } else if (n === 4) {
        trackMenu(ctx, group.words.filter((w) => inSet(w, x.id)).map((w) => w.id), tr(`Mark all of ${x.name} as…`, `${x.name} 전체를 다음으로 표시…`));
      } else if (n === 5) {
        nav.push({ pathname: '/write', params: { group: group.id, set: x.id } });
      }
    },
  );
}
