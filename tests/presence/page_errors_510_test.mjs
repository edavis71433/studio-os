// ── Builder item 510 (Dec 7 2026): a page's script errors reach the crash list ──
//   deno run --allow-read --allow-env --allow-net tests/presence/page_errors_510_test.mjs
// Drives the real route and readers on the in-memory PostgREST:
//   · POST /page-error keeps one row in ops_page_errors (migration 0500) with nothing personal in it:
//     the page's path alone, the words with links cut at their path and emails, ids, codes and long
//     numbers taken out, the file and line, a browser's name and the server's version.
//   · It is limited per caller and for everyone together, through the shared limiter, which keeps no
//     address; over the limit, junk, or a report with nothing usable: 204 and nothing kept.
//   · Nothing goes into ops_errors, whose counts sound the server's crash alarm.
//   · The Health page's crash list (readRecentCrashes) shows page errors beside the server's, newest
//     first; the nightly clean-up keeps 30 days of them.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest();
const fakeFetch = globalThis.fetch;
let limiter = null;   // what rate_hit_both answers; null: as the pretend database does (allowed)
const rateBodies = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('/rest/v1/rpc/rate_hit_both')) {
    rateBodies.push(String(init.body || ''));
    if (limiter !== null) return new Response(JSON.stringify(limiter), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return fakeFetch(url, init);
};

const PE = await import('../../supabase/functions/presence/routes/page_errors.ts');
const SYS = await import('../../supabase/functions/presence/routes/system.ts');
const RET = await import('../../supabase/functions/presence/ops/retention.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const CORS = { 'Access-Control-Allow-Origin': 'https://app.test' };
const post = (body, headers = {}) => PE.handlePageError(new Request('https://x/functions/v1/presence/page-error', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'x-forwarded-for': '203.0.113.9', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), CORS);
const kept = () => db.tables.ops_page_errors || [];

// ═══ A — what may be kept, worked out with no database ═══
{
  const w = PE.scrubWords('Cannot save pat.lee@bakery.example for site 0f8fad5b-d9cb-469f-a165-70867728950e: call (818) 555-0142, token eyJhbGciOiJIUzI1NiJ9abc123def456ghi789 at https://app.test/crm.html?client=Pat&t=secret#notes');
  ok('A1: an email, an id, a phone number and a link token are taken out', !/pat\.lee|bakery\.example|0f8fad5b|555|818|eyJ|secret|client=Pat/.test(w), w);
  ok('A2: …and say what they were, so the words still read', /\[email\]/.test(w) && /\[id\]/.test(w) && /\[number\]/.test(w) && /\[code\]/.test(w) && w.includes('https://app.test/crm.html'), w);
  const code = PE.scrubWords("TypeError: Cannot read properties of undefined (reading 'renderProjectMilestonesNow') at line 12, item 4");
  ok('A3: the code’s own long names and short numbers stay, so the error can be found', code.includes('renderProjectMilestonesNow') && code.includes('line 12') && code.includes('item 4'), code);
  ok('A4: the words are cut short, on one line', PE.scrubWords('a\nb\tc ' + 'x'.repeat(600)).length === 300 && !/[\n\t]/.test(PE.scrubWords('a\nb')));
  ok('A5: the page is its path alone; a portal’s short name is not kept', PE.cleanPage('/crm.html?client=Pat#notes') === '/crm.html' && PE.cleanPage('/portal/marlow-and-co') === '/portal/…' && PE.cleanPage('/portal') === '/portal');
  ok('A6: anything that isn’t a path is no page', PE.cleanPage('https://evil.example/x') === '' && PE.cleanPage('/a b') === '' && PE.cleanPage('') === '' && PE.cleanPage(null) === '');
  ok('A7: the file on the app’s address by its path, another site’s by host and path, never a query', PE.cleanSource('/v/1a2b3c4d5e6f/shell.js?x=1') === '/v/1a2b3c4d5e6f/shell.js' && PE.cleanSource('https://cdn.example/lib.js?key=abc') === 'cdn.example/lib.js');
  ok('A8: a browser add-on, a blob or data is never kept as a file', PE.cleanSource('chrome-extension://abcdef/inject.js') === '' && PE.cleanSource('blob:https://app.test/1234') === '' && PE.cleanSource('data:text/javascript,1') === '');
  const r = PE.cleanReport({ page: '/today.html', message: 'boom', line: 12.5, col: -3, kind: 'nonsense', browser: 'Safari 18 <script>' });
  ok('A9: a line that isn’t a whole number is none, an unknown kind is an error, the browser is plain words', r && r.line === null && r.col === null && r.kind === 'error' && r.browser === 'Safari 18 script');
  ok('A10: no page or no words: nothing to keep', PE.cleanReport({ page: '/today.html', message: '   ' }) === null && PE.cleanReport({ message: 'boom' }) === null && PE.cleanReport([]) === null && PE.cleanReport('x') === null);
}

// ═══ B — the route ═══
{
  const res = await post({ page: '/crm.html?client=Pat', message: "TypeError: x is undefined for pat@bakery.example", source: '/v/1a2b3c4d5e6f/crm.js?v=3', line: 120, col: 7, kind: 'error', browser: 'Chrome 131' });
  ok('B1: answered 204, with nothing in the answer, and the page’s own address allowed to read it', res.status === 204 && (await res.text()) === '' && res.headers.get('Access-Control-Allow-Origin') === 'https://app.test');
  const row = kept()[0];
  ok('B2: one row kept, scrubbed: the path alone, no email, the file without its query', kept().length === 1 && row.page === '/crm.html' && row.what === 'TypeError: x is undefined for [email]' && row.source === '/v/1a2b3c4d5e6f/crm.js' && row.line === 120 && row.col === 7 && row.browser === 'Chrome 131', JSON.stringify(row));
  ok('B3: with the server’s version, and no person, address or sign-in anywhere in it', typeof row.version === 'string' && !JSON.stringify(row).includes('203.0.113.9') && !('user_id' in row) && !('email' in row));
  ok('B4: nothing goes into the server’s crash list, whose counts sound the alarm', (db.tables.ops_errors || []).length === 0 && db.writes('ops_errors').length === 0);
  ok('B5: the limit is asked once, per caller and for everyone, and the caller’s address is never in what it keeps', rateBodies.length === 1 && rateBodies[0].includes('page_errors:all') && !rateBodies[0].includes('203.0.113.9'), rateBodies[0]);
  const rb = JSON.parse(rateBodies[0]);
  ok('B6: 20 an hour for one caller, 300 for everyone together', rb.p_first_max === PE.PAGE_ERRORS_PER_CALLER_HOUR && rb.p_second_max === PE.PAGE_ERRORS_ALL_HOUR && PE.PAGE_ERRORS_PER_CALLER_HOUR === 20 && PE.PAGE_ERRORS_ALL_HOUR === 300);

  limiter = false;
  const over = await post({ page: '/crm.html', message: 'again' });
  ok('B7: over the limit: still 204, nothing kept', over.status === 204 && kept().length === 1);
  limiter = null;

  const junk = [await post('not json at all'), await post({ page: '/crm.html' }), await post({ page: 'https://evil.example', message: 'x' }), await post({ page: '/crm.html', message: 'x'.repeat(5000) }), await post('{"page":"/a.html","message":"m"}', { 'content-length': '99999' })];
  ok('B8: junk, no words, a page that isn’t a path, a body too big: 204 each, nothing kept', junk.every((r) => r.status === 204) && kept().length === 1);
  const asked = rateBodies.length;
  await post({ message: 'no page' });
  ok('B9: a report with nothing usable doesn’t even ask the limiter', rateBodies.length === asked);

  await post({ page: '/today.html', message: 'Unhandled: load failed', kind: 'rejection' });
  ok('B10: a promise nobody answered is kept as one', kept().some((x) => x.page === '/today.html' && x.kind === 'rejection'));
}

// ═══ C — the Health page's crash list, and the clean-up ═══
{
  db.tables.ops_errors = [{ id: 'e1', kind: 'presence:POST /site', detail: 'Error: boom\n at x', created_at: '2026-12-07T10:00:00.000Z' }];
  db.tables.ops_page_errors = [
    { id: 1, page: '/crm.html', what: 'TypeError: x is undefined', source: '/v/1a2b3c4d5e6f/crm.js', line: 120, kind: 'error', created_at: '2026-12-07T11:00:00.000Z' },
    { id: 2, page: '/today.html', what: 'Load failed', source: null, line: null, kind: 'rejection', created_at: '2026-12-07T09:00:00.000Z' },
  ];
  const list = await SYS.readRecentCrashes(10);
  ok('C1: page errors and the server’s crashes in one list, newest first', JSON.stringify(list.map((x) => x.what)) === JSON.stringify(['Page /crm.html', 'POST /site', 'Page /today.html (a promise)']), JSON.stringify(list));
  ok('C2: a page error says what it said and where', list[0].said === 'TypeError: x is undefined · /v/1a2b3c4d5e6f/crm.js:120' && list[2].said === 'Load failed');
  ok('C3: the list keeps its length', (await SYS.readRecentCrashes(2)).length === 2);
  db.fail.add('ops_page_errors');
  const without = await SYS.readRecentCrashes(10);
  ok('C4: a database without the page errors table still lists the server’s crashes', JSON.stringify(without.map((x) => x.what)) === JSON.stringify(['POST /site']));
  db.fail.delete('ops_page_errors');

  const now = new Date('2026-12-07T12:00:00Z');
  db.tables.ops_page_errors = [
    { id: 3, page: '/a.html', what: 'old', kind: 'error', created_at: '2026-11-01T00:00:00.000Z' },
    { id: 4, page: '/b.html', what: 'new', kind: 'error', created_at: '2026-12-01T00:00:00.000Z' },
  ];
  const out = await RET.runRetentionSweep(now);
  ok('C5: the clean-up keeps 30 days of page errors', out.page_errors === true && JSON.stringify(db.tables.ops_page_errors.map((x) => x.what)) === JSON.stringify(['new']));
}

console.log(`\n════ PAGE ERRORS (builder item 510): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:', failed); Deno.exit(1); }
