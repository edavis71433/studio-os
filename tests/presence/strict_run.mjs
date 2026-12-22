// ── One suite, with whatever answers its requests held to the real database (builder item 885) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/strict_run.mjs tests/presence/x_test.mjs
// About 160 suites answer the app with a small stand-in database of their own, which takes anything it is sent, and
// 200 more put one in front of fake_pgrst.mjs. Here each request is put to fake_pgrst.mjs first: one the real database
// would refuse is refused and said aloud, as in a suite that uses it, and the rest go on to the suite's own. The
// nightly strict run starts every suite this way (scripts/ci-pure-tests.sh, with FAKE_PGRST_NOT_NULL=all).

/** From here on, whatever a suite puts in globalThis.fetch is asked only what the real database would take. */
export async function holdEveryStandIn() {
  const { installFakePostgrest } = await import('./fake_pgrst.mjs');
  const KEYS = ['SUPABASE_URL', 'SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'], were = KEYS.map((k) => Deno.env.get(k)), first = globalThis.fetch;
  const db = installFakePostgrest(), ask = globalThis.fetch;
  KEYS.forEach((k, i) => (were[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, were[i])));   // the suite sets its own
  const held = (answer) => (answer?.strict || typeof answer !== 'function' ? answer : Object.assign(function (url, init = {}) {
    const to = String(url?.url || url);
    if (to.includes('/rest/v1/')) {
      const headers = new Headers(init.headers); headers.set('Authorization', 'Bearer svc-key');   // a person's own sign-in is held to the same
      db.reset(); const said = ask(to, { ...init, headers }); said.catch(() => {});
      if (db.refused.length) return said;
    }
    return answer.call(this, url, init);
  }, { strict: true }));
  let now = held(first);
  Object.defineProperty(globalThis, 'fetch', { configurable: true, get: () => now, set: (f) => { now = held(f); } });
}

if (import.meta.main) {
  if (!Deno.args[0].endsWith('/strict_db_885_test.mjs')) await holdEveryStandIn();   // that one tests all this itself
  await import(new URL(Deno.args[0], `file://${Deno.cwd()}/`).href);
}
