import { router } from 'expo-router';

// Changing screens, safely. A fast double tap would otherwise open a screen twice
// (or go back two screens), so:
// 1. Opening the screen that's already showing does nothing (e.g. a second tap on ⚙︎ while
//    Settings is still sliding up). The root layout keeps `current` up to date.
// 2. Any screen change within GAP_MS of the last one is ignored.
// Use nav.push / nav.replace / nav.back instead of router.* in buttons.
const GAP_MS = 500;
let last = 0;
let current = '';

type Href = Parameters<typeof router.push>[0];

// '/group/[id]' + { id: 'ug1' } → '/group/ug1'. Query params are kept ('/exam-details?id=ex1'), so the
// same screen with other params (a milestone quiz's details from the midterm's) still opens.
function pathOf(href: Href): string {
  if (typeof href === 'string') return href;
  const params = (href.params ?? {}) as Record<string, unknown>;
  const used = new Set<string>();
  const path = String(href.pathname).replace(/\[(\w+)\]/g, (_, k: string) => {
    used.add(k);
    return String(params[k] ?? '');
  });
  const query = Object.keys(params).filter((k) => !used.has(k) && params[k] != null).sort()
    .map((k) => `${k}=${String(params[k])}`).join('&');
  return query ? `${path}?${query}` : path;
}

// Called by the root layout whenever the screen changes (including back and closing a modal)
export function setCurrentPath(path: string) {
  current = path;
}

function once(go: () => void) {
  const now = Date.now();
  if (now - last < GAP_MS) return;
  last = now;
  go();
}

function open(how: 'push' | 'replace', href: Href) {
  const target = pathOf(href);
  if (how === 'push' && target === current) return; // already there (or on its way)
  once(() => {
    current = target; // right away, before the new screen has finished appearing
    router[how](href);
  });
}

export const nav = {
  push: (href: Href) => open('push', href),
  replace: (href: Href) => open('replace', href),
  back: () => once(() => router.back()),
};
