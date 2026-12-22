// ── One server of its own, for a question or a few (builder item 761) ────────
// Not a test itself: `askServer` starts it as a worker, for fresh_server_761_test.mjs and start_up_761_test.mjs. A worker
// has its own copy of every file, as a fresh server does, so nothing another question loaded is there. It stands a
// pretend database up, loads the real presence/index.ts, then the files in `before` (none, for a fresh server), asks each
// question in turn, and says what came back and what the tables held then. `broken` names a file that can't load there:
// one that asks for a stand-in at its top (lib/lazy.ts makes a Proxy) throws as it does, and `threw` says how often. Its
// clock stands still, so the 15-minute job has the same chores to do whatever day this runs.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const PRESENCE = new URL('../../supabase/functions/presence/', import.meta.url);

/** Ask one server these questions, in turn: [{ status, body, tables }], each with `error` when the server itself failed. */
export const askServer = (asks, { users = {}, ownSite = {}, tables = {}, before = [], broken = '', at = '2026-12-21T19:00:00Z' } = {}) => new Promise((resolve) => {
  const w = new Worker(import.meta.url, { type: 'module' });
  const end = ({ error, answers, threw = 0 }) => { w.terminate(); resolve(Object.assign(asks.map((_, i) => answers?.[i] || { status: 0, body: null, tables: {}, error }), { threw })); };
  w.onmessage = ({ data }) => end(data);
  w.onerror = (e) => { e.preventDefault(); end({ error: e.message }); };
  w.postMessage({ users, ownSite, tables, before, broken, at, asks });
});

const inWorker = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
if (inWorker) for (const k of ['log', 'warn', 'error']) console[k] = () => {};   // the router's server says where it listens, and a chore why it failed
if (inWorker) self.onmessage = async ({ data: { users, ownSite, tables, before, broken, at, asks } }) => {
  pinClock(at);
  let threw = 0;
  if (broken) { const Real = Proxy; globalThis.Proxy = new Real(Real, { construct: (T, a) => { if (new Error().stack.includes(broken)) { threw++; throw new Error(`${broken} could not be loaded`); } return Reflect.construct(T, a); } }); }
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
    for (const { route, method = 'GET', jwt, body, headers = {} } of asks) {
      const res = await new Promise((resolve) => {
        const request = new Request(`https://db.test/functions/v1/presence${route}`, { method, headers: { 'Content-Type': 'application/json', ...(jwt ? { 'x-dds-user-jwt': jwt } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
        const ev = { request, respondWith: async (r) => { resolve(await r); } };
        if (wake) { const w = wake; wake = null; w(ev); } else queue.push(ev);
      });
      answers.push({ status: res.status, body: await res.json(), tables: JSON.parse(JSON.stringify(db.tables)) });
    }
    self.postMessage({ answers, threw });
  } catch (e) { self.postMessage({ error: String(e?.stack || e), threw }); }
};
