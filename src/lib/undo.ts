import { useSyncExternalStore } from 'react';

// One "Undo" offer at a time (deleted a word, deleted a set, moved words…), shown by
// components/undo-toast.tsx on the screen you're on. A newer offer replaces the older one.

export const UNDO_MS = 8000;

type Offer = { id: number; label: string; run: () => void };
let current: Offer | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function offerUndo(label: string, run: () => void) {
  const offer = { id: nextId++, label, run };
  current = offer;
  emit();
  setTimeout(() => {
    if (current?.id === offer.id) dismissUndo();
  }, UNDO_MS);
}

export function dismissUndo() {
  current = null;
  emit();
}

// Runs the offer's undo (once) and hides it
export function runUndo() {
  const offer = current;
  dismissUndo();
  offer?.run();
}

export function useUndo(): Offer | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
