import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect, type Socket } from 'node:net';

// No browser test may reach the live servers (the Nov 30 speed test, bug 2). CI's browsers called
// production about 580 times a day: a thank-you page asking about a made-up invoice, and the sign-in
// pages falling back to the retired old server when the pretend server gave no answer. A test that
// depends on the live server is not a test, and one that writes would write to production.
//
// Every browser goes through this proxy (playwright.config.ts `use.proxy`). An address a test
// answers itself (page.route) never reaches it; the test server on this machine bypasses it; any
// other address passes through as before. The live hosts are refused, and each refusal is noted
// with its time for tests/e2e/live-guard.reporter.ts, which fails the run naming the test that
// asked. Run with other reporters only (--reporter on the command line), this fails the run itself.
export const LIVE_HOSTS = [
  'qksstlqzbhesadrrofgn.supabase.co',   // the production project: the API, the old server, sign-in
  'app.davisdigitalstudio.com', 'davisdigitalstudio.com', 'www.davisdigitalstudio.com', 'tools.davisdigitalstudio.com',
];
const live = (host: string) => LIVE_HOSTS.includes(host.toLowerCase().replace(/:\d+$/, ''));
/** Parallel slots a run may use, one proxy each (CI runs 2; a laptop up to its cores). */
export const SLOTS = 16;

export default async function liveGuard() {
  const base = Number(process.env.LIVE_GUARD_PORT);
  // shared with live-guard.reporter.ts, which runs in this same process
  const box = ((globalThis as { __liveGuard?: { hits: Array<{ at: number; what: string; slot: number }>; reporter: boolean } }).__liveGuard ??= { hits: [], reporter: false });
  const servers = await Promise.all(Array.from({ length: SLOTS }, (_, slot) => proxy(base + slot, (what) => box.hits.push({ at: Date.now(), what, slot }))));
  return async () => {
    await Promise.all(servers.map((server) => new Promise<void>((ok) => server.close(() => ok()))));
    if (box.reporter || !box.hits.length) return;   // the reporter gives the verdict, naming the tests
    const when = box.hits.slice(0, 12).map((h) => `${new Date(h.at).toISOString().slice(11, 23)} ${h.what}`).join('; ');
    throw new Error(`A browser test reached the live servers ${box.hits.length} time(s), at ${when} (UTC). Answer the address in the test (page.route, or installApp's api) so it never leaves this machine.`);
  };
}

/** One slot's proxy: refuses the live hosts (noting each), passes everything else through. */
async function proxy(port: number, note: (what: string) => void) {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // a plain http:// address, asked in full
    let url: URL;
    try { url = new URL(req.url || ''); } catch { res.writeHead(400).end(); return; }
    if (live(url.host)) { note(`http://${url.host}${url.pathname}`); res.writeHead(403, { 'Content-Type': 'text/plain' }).end('A test reached the live server.'); return; }
    const out = httpRequest({ host: url.hostname, port: url.port || 80, path: url.pathname + url.search, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); });
    out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(out);
  });
  // an https:// address: the browser asks for a tunnel to host:port
  server.on('connect', (req: IncomingMessage, client: Socket, head: Buffer) => {
    const target = String(req.url || '');
    const [host, p] = target.split(':');
    client.on('error', () => client.destroy());
    if (live(host)) { note(`https://${host}`); client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const upstream = connect(Number(p) || 443, host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(client); client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
  });
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => ok()); });
  return server;
}
