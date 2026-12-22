// ── One server of its own, for a question or a few (builder item 761) ────────
// Not a test itself: fresh_server_761_test.mjs starts it as a worker. A worker has its own copy of every file, as a
// fresh server does, so nothing another question loaded is there. It stands a pretend database up, loads the real
// presence/index.ts, then the files in `before` (none, for a fresh server), asks each question in turn, and says what
// came back and what the tables held then. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);

console.log = () => {};   // the router's server says where it listens
self.onmessage = async ({ data: { users, ownSite, tables, before, asks } }) => {
  try {
    const db = installFakePostgrest({ users, ownSite });
    Object.assign(db.tables, tables);
    // the router's own server, handed one request at a time
    const queue = []; let wake = null;
    Deno.listen = () => { let first = true; return { addr: { transport: 'tcp', hostname: 'stub', port: 1 }, accept: () => { if (first) { first = false; return Promise.resolve({ localAddr: {}, remoteAddr: {}, close() {} }); } return new Promise(() => {}); }, close() {} }; };
    Deno.serveHttp = () => ({ nextRequest: () => new Promise((res) => { if (queue.length) res(queue.shift()); else wake = res; }), close() {} });
    await import(new URL('index.ts', PRESENCE).href);
    for (const f of before) await import(new URL(f, PRESENCE).href);
    const answers = [];
    for (const { route, method = 'GET', jwt, body } of asks) {
      const res = await new Promise((resolve) => {
        const request = new Request(`https://db.test/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': jwt }, body: body ? JSON.stringify(body) : undefined });
        const ev = { request, respondWith: async (r) => { resolve(await r); } };
        if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev);
      });
      answers.push({ status: res.status, body: await res.json(), tables: JSON.parse(JSON.stringify(db.tables)) });
    }
    self.postMessage({ answers });
  } catch (e) { self.postMessage({ error: String(e?.stack || e) }); }
};
