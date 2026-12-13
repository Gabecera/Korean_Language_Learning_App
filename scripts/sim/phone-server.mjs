// Hands the bots' saved phones (sim.mjs --save-phone) to the app's Developer tools → Open bot's phone.
//
//   node scripts/sim/phone-server.mjs
//
// Read-only, and only for this Mac: it listens on the Mac's network address too (the iOS Simulator reaches the Mac
// there, not at 127.0.0.1), but answers only requests that come from one of this Mac's own addresses; any other
// device on the Wi-Fi gets 403.
//   GET /phones                        every saved phone, newest run first
//   GET /phones/<run>/<bot>-<date>.db  one phone's database
// Stop it with Ctrl+C.
import { createServer } from 'node:http';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { ROOT } from './safety.mjs';

const RUNS = join(ROOT, 'scripts', 'sim', 'runs');
const PORT = 8099;
const RUN_NAME = /^[A-Za-z0-9._-]+$/;
const PHONE_NAME = /^[a-z]+-\d{4}-\d{2}-\d{2}$/;

function phones() {
  if (!existsSync(RUNS)) return [];
  const runs = readdirSync(RUNS).filter((r) => RUN_NAME.test(r) && existsSync(join(RUNS, r, 'phones')))
    .sort((a, b) => statSync(join(RUNS, b, 'phones')).mtimeMs - statSync(join(RUNS, a, 'phones')).mtimeMs);
  const out = [];
  for (const run of runs) {
    for (const f of readdirSync(join(RUNS, run, 'phones')).filter((x) => x.endsWith('.json')).sort()) {
      const id = f.slice(0, -5);
      if (!PHONE_NAME.test(id) || !existsSync(join(RUNS, run, 'phones', `${id}.db`))) continue;
      try {
        const j = JSON.parse(readFileSync(join(RUNS, run, 'phones', f), 'utf8'));
        out.push({ ...j, run, id, size: statSync(join(RUNS, run, 'phones', `${id}.db`)).size });
      } catch {
        // a half-written file: skip it
      }
    }
  }
  return out;
}

// This Mac's own addresses (looked up per request: Wi-Fi can change)
// Addresses are compared without the IPv4-in-IPv6 prefix (::ffff:) and the zone (fe80::1%lo0)
const plain = (a) => String(a ?? '').replace(/^::ffff:/i, '').replace(/%.*$/, '').toLowerCase();
const own = () => new Set(Object.values(networkInterfaces()).flat().filter(Boolean).map((a) => plain(a.address)));
const fromThisMac = (a) => a === '::1' || a.startsWith('127.') || own().has(a);

const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const from = plain(req.socket.remoteAddress);
  if (!fromThisMac(from)) {
    console.log(`${new Date().toLocaleTimeString()} refused ${req.socket.remoteAddress} (not this Mac)`);
    return void res.writeHead(403).end();
  }
  console.log(`${new Date().toLocaleTimeString()} ${req.method} ${path}`);
  if (req.method !== 'GET') return void res.writeHead(405).end();
  if (path === '/phones') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return void res.end(JSON.stringify(phones()));
  }
  const m = /^\/phones\/([^/]+)\/([^/]+)\.db$/.exec(path);
  if (m && RUN_NAME.test(m[1]) && PHONE_NAME.test(m[2])) {
    const file = join(RUNS, m[1], 'phones', `${m[2]}.db`);
    if (existsSync(file)) {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size });
      return void createReadStream(file).pipe(res);
    }
  }
  res.writeHead(404).end();
});
server.listen(PORT, () => {
  const n = phones().length;
  console.log(`Bot phones on port ${PORT} (${n} saved), for this Mac and its iOS Simulator only. In the app: Settings → Developer tools → Open bot's phone. Ctrl+C to stop.`);
});
