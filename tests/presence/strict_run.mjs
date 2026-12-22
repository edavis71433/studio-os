// ── One suite, with whatever answers its requests held to the real database (builder item 885) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/strict_run.mjs tests/presence/x_test.mjs
// About 160 suites answer the app with a small stand-in database of their own, which takes anything it is sent, and
// 200 more put one in front of fake_pgrst.mjs. Here each request is put to fake_pgrst.mjs first: one the real database
// would refuse is refused and said aloud, as in a suite that uses it, and the rest go on to the suite's own, whose rows
// come back with the columns the request named. The nightly strict run starts every suite this way
// (scripts/ci-pure-tests.sh, with FAKE_PGRST_NOT_NULL=all).

/** From here on, whatever a suite puts in globalThis.fetch is asked only what the real database would take. */
export async function holdEveryStandIn() {
  const { columnsOf, installFakePostgrest, withOnly } = await import('./fake_pgrst.mjs');
  const KEYS = ['SUPABASE_URL', 'SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'], were = KEYS.map((k) => Deno.env.get(k)), first = globalThis.fetch;
  const db = installFakePostgrest(), ask = globalThis.fetch;
  KEYS.forEach((k, i) => (were[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, were[i])));   // the suite sets its own
  // its rows with those columns, from a real Response or from an object made to look like one
  const cut = async (given, cols) => {
    const r = await given, some = (v) => (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? withOnly(cols, x) : x)) : v);
    if (!(r instanceof Response)) return r && typeof r === 'object' ? Object.create(r, { json: { value: async () => some(await r.json()) }, text: { value: async () => { const t = await r.text(); try { return JSON.stringify(some(JSON.parse(t))); } catch { return t; } } } }) : r;
    try { return new Response(JSON.stringify(some(await r.clone().json())), { status: r.status, headers: r.headers }); } catch { return r; }   // no rows in it
  };
  const held = (answer) => (answer?.strict || typeof answer !== 'function' ? answer : Object.assign(function (url, init = {}) {
    const to = new URL(String(url?.url || url), 'https://db.test');   // a suite may give its database no address
    const toDb = to.pathname.startsWith('/rest/v1/');
    if (toDb) {
      const headers = new Headers(init.headers); headers.set('Authorization', 'Bearer svc-key');   // a person's own sign-in is held to the same
      db.reset(); const said = ask(to.href, { ...init, headers }); said.catch(() => {});
      if (db.refused.length) return said;
    }
    const given = answer.call(this, url, init), cols = toDb && columnsOf(to.searchParams.get('select'));
    return cols ? cut(given, cols) : given;
  }, { strict: true }));
  let now = held(first);
  Object.defineProperty(globalThis, 'fetch', { configurable: true, get: () => now, set: (f) => { now = held(f); } });
}

if (import.meta.main) {
  if (!Deno.args[0].endsWith('/strict_db_885_test.mjs')) await holdEveryStandIn();   // that one tests all this itself
  await import(new URL(Deno.args[0], `file://${Deno.cwd()}/`).href);
}
