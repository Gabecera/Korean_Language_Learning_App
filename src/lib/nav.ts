import { router } from 'expo-router';

// Changing screens, safely. A fast double tap would otherwise open a screen twice
// (or go back two screens), so:
// 1. Opening the screen that's already showing does nothing (e.g. a second tap on ⚙︎ while
//    Settings is still sliding up). The root layout keeps `current` up to date.
// 2. Any screen change within GAP_MS of the last one is ignored, except that going back is only
//    blocked by another back (so ✕ works right after a test screen closes or this screen opened;
//    a double tap on ✕ still can't close two screens).
// Use nav.push / nav.replace / nav.back instead of router.* in buttons.
const GAP_MS = 500;
let last = 0;
let lastBack = 0;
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

export const currentPath = () => current;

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
  back: () => {
    const now = Date.now();
    if (now - lastBack < GAP_MS) return;
    lastBack = now;
    last = now;
    // Nothing to go back to (a screen reopened on its own after a reload): go Home instead of doing nothing.
    // And if a back didn't change the screen (seen after a bot's phone reload, Dec 15), close every modal
    const before = current;
    if (router.canGoBack()) router.back();
    else router.replace('/');
    setTimeout(() => {
      if (current !== before) return;
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
    }, 450);
  },
};

// Whether nav.back() from a screen lands on Home, from that screen's own navigation.getState(): the screen right
// under it is the tabs with Home selected (or there's nothing under it: nav.back then opens Home). For buttons
// that say "Back to home" only when it's true (review.tsx).
type NavState = { index?: number; routes: { name: string; state?: unknown }[] };
export function backGoesHome(state: NavState | undefined): boolean {
  const under = state?.routes[(state.index ?? state.routes.length - 1) - 1];
  if (!under) return true;
  if (under.name !== '(tabs)') return false;
  const tabs = under.state as NavState | undefined;
  return !tabs || tabs.routes[tabs.index ?? 0]?.name === 'index';
}
