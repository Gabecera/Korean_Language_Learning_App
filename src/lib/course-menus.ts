import { ActionSheetIOS, Alert } from 'react-native';

import type { Group, Track } from '../data/words';
import { TRACKS } from '../components/track-picker';
import { keepCost } from './stats';
import { nav } from './nav';
import { offerUndo } from './undo';
import {
  addSet, addUnit, deleteSet, deleteUnit, moveSet, moveWordsToUnit, renameSet, setTrack, type HomeworkSet, type Unit,
} from './user-words';

// The course page's menus (docs/plans/course-path.md), shared by the path (hold a set card) and the
// set page (its ⋯, Select → Track… / Move…). Every change offers Undo for a few seconds.
export type CourseCtx = { group: Group; units: Unit[]; sets: HomeworkSet[]; refresh: () => void };

type Before = { unitId: string | null; setId: string | null };

// Keep / Quiz only / Already know for several words
export function trackMenu(ctx: CourseCtx, wordIds: string[], title: string, done?: () => void) {
  if (!wordIds.length) return;
  const { group, refresh } = ctx;
  const options = [...TRACKS.map((t) => t.label), 'Cancel'];
  const notKept = wordIds.filter((wid) => { const t = group.words.find((w) => w.id === wid)?.track; return t && t !== 'keep'; }).length;
  const cost = keepCost(notKept);
  const message = [...TRACKS.map((t) => `${t.label}: ${t.help}`), ...(cost ? [`\nKeep: ${cost}`] : [])].join('\n');
  ActionSheetIOS.showActionSheetWithOptions({ title, message, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i >= TRACKS.length) return;
    const before = new Map<Track, string[]>();
    for (const wid of wordIds) {
      const t = group.words.find((w) => w.id === wid)?.track ?? 'keep';
      before.set(t, [...(before.get(t) ?? []), wid]);
    }
    setTrack(wordIds, TRACKS[i].value);
    offerUndo(`${wordIds.length} word${wordIds.length === 1 ? '' : 's'} → ${TRACKS[i].label}`, () => {
      for (const [t, ids] of before) setTrack(ids, t);
    });
    done?.();
    refresh();
  });
}

// Picks a unit (or "No unit", or a new unit), then a set of that unit, and moves the words there
export function moveTo(ctx: CourseCtx, wordIds: string[], title: string, done?: () => void) {
  const { units } = ctx;
  const options = [...units.map((u) => u.name), 'No unit', 'New unit…', 'Cancel'];
  const newIndex = units.length + 1;
  ActionSheetIOS.showActionSheetWithOptions({ title, options, cancelButtonIndex: options.length - 1 }, (i) => {
    if (i === newIndex) {
      Alert.prompt('New unit', `The ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} will move into it.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Create and move', onPress: (name?: string) => {
          if (!name?.trim()) return;
          const unit = addUnit(ctx.group.id, name);
          move(ctx, wordIds, unit.id, null, unit.name, unit.id);
          done?.();
        } },
      ], 'plain-text', `Unit ${units.length + 1}`);
      return;
    }
    if (i >= options.length - 1) return;
    if (i === units.length) {
      move(ctx, wordIds, null, null, 'No unit');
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
  const options = [...own.map((x) => x.name), 'New set', 'Cancel'];
  ActionSheetIOS.showActionSheetWithOptions({ title: `${u.name}: which set?`, options, cancelButtonIndex: options.length - 1 }, (i) => {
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
  const before = new Map(wordIds.map((wid) => {
    const w = ctx.group.words.find((x) => x.id === wid);
    return [wid, { unitId: w?.unitId ?? null, setId: w?.setId ?? null }] as const;
  }));
  moveWordsToUnit(wordIds, unitId, setId ?? undefined);
  offerUndo(`Moved ${wordIds.length} word${wordIds.length === 1 ? '' : 's'} to ${label}`, () => undoMove(before, createdUnit, createdSet));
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
  const options = ['Rename', 'Move up', 'Move down', 'Delete set', 'Mark all as…', 'Write with this set', 'Cancel'];
  const disabled = [i === 0 ? 1 : -1, i === own.length - 1 ? 2 : -1, own.length === 1 ? 3 : -1].filter((n) => n >= 0);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: x.name, options, destructiveButtonIndex: 3, cancelButtonIndex: 6, disabledButtonIndices: disabled,
      message: own.length === 1 ? 'A unit always has at least one set. Delete the unit instead.' : undefined,
    },
    (n) => {
      if (n === 0) {
        Alert.prompt('Rename set', 'For example “Day 3” or “p. 42–45”.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save', onPress: (name?: string) => { renameSet(x.id, name ?? ''); refresh(); } },
        ], 'plain-text', x.name);
      } else if (n === 1 || n === 2) {
        moveSet(x.id, n === 1 ? 'up' : 'down');
        refresh();
      } else if (n === 3) {
        const into = own[i - 1] ?? own[i + 1];
        Alert.alert(`Delete ${x.name}?`, `Its words move to ${into.name}. No words are deleted.`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete set', style: 'destructive', onPress: () => {
            const restore = deleteSet(x.id);
            if (restore) offerUndo(`Deleted ${x.name}`, restore);
            refresh();
            onDeleted?.();
          } },
        ]);
      } else if (n === 4) {
        trackMenu(ctx, group.words.filter((w) => w.setId === x.id).map((w) => w.id), `Mark all of ${x.name} as…`);
      } else if (n === 5) {
        nav.push({ pathname: '/write', params: { group: group.id, set: x.id } });
      }
    },
  );
}
