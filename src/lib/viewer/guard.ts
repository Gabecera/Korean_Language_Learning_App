// While a bot's phone is open, the app may only talk to the phone server on the Mac and the Expo dev
// server (reloads, error screens). Every other request (Supabase, Edge Functions, Google, the dictionary)
// is refused before it leaves the phone. Tested by scripts/sim/viewer-guard.test.mjs.

// Hosts as "host:port". A URL is allowed only when its host and port are in the list (any scheme:
// http, https, ws, wss). Anything that isn't a full URL is refused.
export function viewerAllows(url: string, allowed: string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const defaultPort = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443' }[u.protocol];
  if (!defaultPort) return false;
  const hostPort = `${u.hostname}:${u.port || defaultPort}`;
  return allowed.includes(hostPort);
}

export class BlockedWhileViewing extends Error {
  constructor(url: string) {
    let where = url;
    try {
      const u = new URL(url);
      where = `${u.host}${u.pathname}`; // never the query (it can hold a key)
    } catch {}
    super(`Blocked while viewing a bot's phone: ${where}`);
    this.name = 'BlockedWhileViewing';
  }
}

const urlOf = (input: unknown): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : String((input as { url?: string })?.url ?? input);

// Wraps fetch, XMLHttpRequest and WebSocket on `g` (globalThis on the phone; a stand-in in the test).
// `onBlock` is told about each refused request.
export function installNetworkGuard(g: typeof globalThis, allowed: string[], onBlock: (url: string) => void = () => {}) {
  const refuse = (url: string) => {
    onBlock(url);
    return new BlockedWhileViewing(url);
  };
  const realFetch = g.fetch;
  if (realFetch) {
    g.fetch = ((input: unknown, init?: unknown) => {
      const url = urlOf(input);
      if (!viewerAllows(url, allowed)) return Promise.reject(refuse(url));
      return (realFetch as (a: unknown, b?: unknown) => Promise<Response>).call(g, input, init);
    }) as typeof fetch;
  }
  const XHR = g.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open;
    XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      const u = urlOf(url);
      if (!viewerAllows(u, allowed)) throw refuse(u);
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof open;
  }
  const WS = g.WebSocket;
  if (WS) {
    const Guarded = function (this: unknown, url: string | URL, ...rest: unknown[]) {
      const u = urlOf(url);
      if (!viewerAllows(u, allowed)) throw refuse(u);
      return new (WS as unknown as new (...a: unknown[]) => WebSocket)(url, ...rest);
    } as unknown as typeof WebSocket;
    Object.assign(Guarded, WS);
    (Guarded as unknown as { prototype: unknown }).prototype = WS.prototype;
    g.WebSocket = Guarded;
  }
}
