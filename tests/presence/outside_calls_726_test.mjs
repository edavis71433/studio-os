// ── Builder item 726: every call out of the server has a time limit ──────────────────────
//   deno run --allow-read --allow-env tests/presence/outside_calls_726_test.mjs
//
// Dec 13 review, report 22 #4 (00-all-findings.md F300): item 401 gave the database calls a 10-second
// limit, but about 80 calls to outside services had none (Google's tokens and reports, DNS, the host,
// fonts at publish, the domain seller, the Stripe webhook's own calls), so one slow service could hang
// a request or the 15-minute run. This suite holds:
//   1. _shared/fetch_t.ts fetchT: gives up after its limit, keeps the caller's own signal, and answers
//      as fetch does otherwise;
//   2. the Google calls in the nightly reads and the token exchange go through it;
//   3. a rule: no call out with no limit beyond the Dec 13 list (outside_calls_allowed.json, by file,
//      only ever going down), and none in this round's own files.
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const F = await import('../../supabase/functions/_shared/fetch_t.ts').catch(() => null);

// ═══ 1. fetchT ═══
if (!F || typeof F.fetchT !== 'function') ok('one helper, fetchT, in _shared/fetch_t.ts', false, 'not there');
else {
  const real = globalThis.fetch;
  const seen = [];
  // a service that never answers until the call is given up
  globalThis.fetch = (url, init = {}) => { seen.push(init.signal); return new Promise((_, reject) => { init.signal?.addEventListener('abort', () => reject(init.signal.reason)); }); };
  const t0 = Date.now();
  let err = null;
  try { await F.fetchT('https://slow.example/', {}, 50); } catch (e) { err = e; }
  ok('a service that never answers is given up after the limit, as a failed call', !!err && err.name === 'TimeoutError' && Date.now() - t0 < 2000, String(err?.name));
  const mine = new AbortController();
  const p = F.fetchT('https://slow.example/', { signal: mine.signal }, 10_000).catch((e) => e);
  mine.abort(new DOMException('stopped', 'AbortError'));
  const e2 = await p;
  ok('the caller\'s own signal still stops it', e2?.name === 'AbortError');
  globalThis.fetch = (url, init = {}) => { seen.push(init); return Promise.resolve(new Response('{"a":1}', { status: 201, headers: { 'content-type': 'application/json' } })); };
  const r = await F.fetchT('https://fine.example/', { method: 'POST', headers: { x: '1' }, body: 'b' });
  const sentInit = seen[seen.length - 1];
  ok('an answer comes back as fetch gives it, with the method, headers and body sent as asked', r.status === 201 && (await r.json()).a === 1 && sentInit.method === 'POST' && sentInit.headers.x === '1' && sentInit.body === 'b' && sentInit.signal instanceof AbortSignal);
  ok('the limit is 10 seconds unless a call asks for another', F.OUTSIDE_TIMEOUT_MS === 10_000);
  globalThis.fetch = real;
}

// ═══ 2 and 3. the rule, over the server's code ═══
{
  const ROOT = new URL('../../supabase/functions/', import.meta.url);
  const allowed = JSON.parse(Deno.readTextFileSync(new URL('outside_calls_allowed.json', import.meta.url))).files;
  // the review's own reading (scratch/22/fetch_no_timeout.ts): a fetch( call whose text names no signal
  // and passes on no caller's init
  const bareIn = (src) => {
    let n = 0;
    const re = /(?<![A-Za-z_.])fetch\(/g; let m;
    while ((m = re.exec(src))) {
      let depth = 0, end = -1;
      for (let i = m.index + 5; i < src.length; i++) { const c = src[i]; if (c === '(') depth++; else if (c === ')') { depth--; if (depth === 0) { end = i; break; } } }
      const call = src.slice(m.index, end + 1);
      if (!/signal/.test(call) && !/\binit\b|\.\.\.opts|\.\.\.init|reqInit/.test(call)) n++;
    }
    return n;
  };
  const counts = {};
  const walk = (rel) => {
    for (const e of Deno.readDirSync(new URL(rel, ROOT))) {
      if (e.isDirectory) { walk(rel + e.name + '/'); continue; }
      if (!e.name.endsWith('.ts') || e.name.endsWith('_test.ts')) continue;
      const n = bareIn(Deno.readTextFileSync(new URL(rel + e.name, ROOT)));
      if (n) counts[rel + e.name] = n;
    }
  };
  walk('');
  const NIGHTLY = ['presence/ops/ga4_sync.ts', 'presence/ops/gsc_sync.ts', 'presence/connected/auth.ts'];
  const nightlyBare = NIGHTLY.filter((f) => counts[f]);
  ok('the nightly Google reads and Google\'s token exchange have a time limit', nightlyBare.length === 0, nightlyBare.join(', '));
  const over = Object.entries(counts).filter(([f, n]) => n > (allowed[f] || 0)).map(([f, n]) => `${f}: ${n} (allowed ${allowed[f] || 0})`);
  ok('no call out without a time limit beyond the Dec 13 list, and none in a new file', over.length === 0, over.join('; '));
  // PR 702 review S3: a call given a limit must take its file's number down in the list too
  const lower = Object.entries(allowed).filter(([f, n]) => (counts[f] || 0) < n).map(([f, n]) => `${f} ${counts[f] || 0} of ${n}`);
  ok('the list only shrinks: a file with fewer calls out with no limit than listed takes its number down', lower.length === 0, lower.join(', '));
  const MINE = Object.keys(allowed).filter((f) => /^presence\/(ops\/(?!monthly_report|ai_checks)|routes\/system\.ts|lib\/health|routes\/health_page|agency\/usage|lib\/usage_meters|lib\/gbp|lib\/gsc|lib\/google_reviews|routes\/google_reviews|connected\/|lib\/site_trash|lib\/db\.ts)/.test(f));
  ok('this round\'s own files are on the list only for page scripts that run in a visitor\'s browser', MINE.length === 0, MINE.join(', '));
  ok('the rule finds what it looks for', bareIn('await fetch(u, { method: "POST" })') === 1 && bareIn('fetch(u, { signal: s })') === 0 && bareIn('fetchT(u)') === 0);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ OUTSIDE CALLS HAVE A TIME LIMIT (builder item 726): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
