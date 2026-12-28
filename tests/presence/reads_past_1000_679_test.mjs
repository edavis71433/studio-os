// ── Builder item 679: reads that ask for more than 1,000 rows ─────────────────────────────
//   deno run --allow-read --allow-env tests/presence/reads_past_1000_679_test.mjs
//
// Dec 13 review, root cause R4 (reports 22 #6, L06 #3, L13 #13, L02 #18b and more; 00-all-findings.md
// F441, F82): the database hands back 1,000 rows at most to one read and says nothing, so about 50
// reads asking for 2,000, 5,000 or 20,000 rows quietly got the first 1,000: the Health page's visitor
// speed, the Health Center's "fast for visitors" for every site together, Usage's portal questions
// and map scans, the speed scores. Offset pages ordered by a column that ties could also repeat or
// skip rows. This suite holds:
//   1. lib/db.ts readAll, the one way to read such a list: every page, in an order that never ties,
//      a failed page stops the read (never part of a list taken as all), `cut` says the bound was
//      reached; mustCount, a count that failed is never 0;
//   2. the reads in this session's files, driven against the fake database with the real 1,000 cap;
//   3. a rule: no read anywhere asks for more than 1,000 rows. The ones in other sessions' files on
//      Dec 13 are listed in reads_past_1000_allowed.json by file; a file may only go down.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

const NOW = '2026-12-13T18:00:00.000Z';
pinClock(NOW);
const db = installFakePostgrest({ maxRows: 1000 });   // the real database's cap
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const P = '../../supabase/functions/presence';
const DB = await import(`${P}/lib/db.ts`);
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const idOf = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const at = (minsAgo) => new Date(Date.parse(NOW) - minsAgo * 60_000).toISOString();
const reads = () => db.log.filter((l) => l.method === 'GET');

// ═══ 1. readAll and mustCount ═══
if (typeof DB.readAll !== 'function' || typeof DB.mustCount !== 'function' || typeof DB.stableOrder !== 'function') {
  ok('lib/db.ts has one paging helper, readAll, with stableOrder and mustCount', false, 'not there');
} else {
  ok('order: the order asked for, then id, so no two rows tie', DB.stableOrder('ts.desc') === 'ts.desc,id.asc' && DB.stableOrder('created_at.desc,id.desc') === 'created_at.desc,id.desc');
  ok('order: a table with no id names its own tie-break, or none when the order is unique already', DB.stableOrder('day.asc', 'site_id') === 'day.asc,site_id.asc' && DB.stableOrder('month.asc', null) === 'month.asc');
  // 2,345 visits, many sharing a moment: page boundaries fall inside the ties
  const rows = Array.from({ length: 2345 }, (_, i) => ({ id: idOf(i), site_id: uuid('a'), kind: 'leave', ts: at(Math.floor(i / 7)), lcp_ms: 1000 + i }));
  db.reset({ presence_visits: rows });
  db.log.length = 0;
  const all = await DB.readAll(`presence_visits?site_id=eq.${uuid('a')}&select=id,ts,lcp_ms`, { order: 'ts.desc', what: 'visits' });
  ok('every row past 1,000 comes back, each once', all.rows.length === 2345 && new Set(all.rows.map((r) => r.id)).size === 2345 && all.cut === false, `${all.rows.length} rows, ${new Set(all.rows.map((r) => r.id)).size} different`);
  const asked = reads().map((l) => l.url);
  ok('…three pages of at most 1,000, in an order that never ties', asked.length === 3 && asked.every((u) => u.includes('order=ts.desc,id.asc') && /limit=1000&offset=(0|1000|2000)$/.test(u)), JSON.stringify(asked));
  const capped = await DB.readAll(`presence_visits?site_id=eq.${uuid('a')}&select=id`, { order: 'ts.desc', max: 2000 });
  ok('a bound reached says so: cut', capped.rows.length === 2000 && capped.cut === true);
  db.reset({ presence_visits: rows.slice(0, 2000) });
  const exact = await DB.readAll(`presence_visits?site_id=eq.${uuid('a')}&select=id`, { order: 'ts.desc', max: 2000 });
  ok('…and a list exactly the size of the bound is not called cut', exact.rows.length === 2000 && exact.cut === false);
  // a failed second page
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).includes('offset=1000') ? Promise.resolve(new Response(JSON.stringify({ message: 'boom' }), { status: 503 })) : realFetch(url, init));
  let threw = null;
  try { await DB.readAll(`presence_visits?site_id=eq.${uuid('a')}&select=id`, { order: 'ts.desc', what: 'visits' }); } catch (e) { threw = e; }
  globalThis.fetch = realFetch;
  ok('a page that fails stops the read: ReadFailed, never the first 1,000 as if they were all', DB.isReadFailed(threw) && threw.status === 503 && /visits/.test(threw.message));
  let refused = null;
  try { await DB.readAll(`presence_visits?site_id=eq.${uuid('a')}&limit=5000`, { order: 'ts.desc' }); } catch (e) { refused = e; }
  ok('a read that brings its own limit is refused before anything is asked', !!refused && !DB.isReadFailed(refused) && /limit, offset or order/.test(refused.message));
  db.reset({ presence_visits: rows.slice(0, 40) });
  ok('mustCount: the database\'s own count', (await DB.mustCount(`presence_visits?site_id=eq.${uuid('a')}`)) === 40);
  db.fail.add('presence_visits');
  let failedCount = null;
  try { await DB.mustCount(`presence_visits?site_id=eq.${uuid('a')}`, 'visits'); } catch (e) { failedCount = e; }
  db.fail.delete('presence_visits');
  ok('…and a count that failed is ReadFailed, never 0', DB.isReadFailed(failedCount));
}

// ═══ 2. the reads in this session's files ═══
// the Health Center (review L06 #3): visits for every site together asked for 20,000 and got 1,000
{
  const HS = await import(`${P}/lib/health_sites.ts`);
  const S = (c, over = {}) => ({ id: uuid(c), client_id: uuid(c === 'a' ? '1' : '2'), edition: 'presence', status: 'live', last_published_at: '2026-12-04T17:00:00Z', offline_at: null, custom_domain: null, netlify_site_id: 'n-' + c, uptime_ok: true, uptime_fail_streak: 0, uptime_checked_at: at(5), cert_expires_at: null, cert_pending_since: null, cert_state: null, domain_expires_at: null, domain_statuses: null, domain_serving: null, domain_checks: null, domain_lookup_status: null, ...over });
  // a busy site's 1,500 fast visits are the newest; a quiet site's 30 slow ones are a week old
  const busy = Array.from({ length: 1500 }, (_, i) => ({ id: idOf(i), site_id: uuid('a'), kind: 'leave', path: '/', device: 'mobile', lcp_ms: 1200, ts: at(i) }));
  const quiet = Array.from({ length: 30 }, (_, i) => ({ id: idOf(5000 + i), site_id: uuid('b'), kind: 'leave', path: '/', device: 'mobile', lcp_ms: 6000, ts: at(7 * 24 * 60 + i) }));
  db.reset({
    presence_sites: [S('a'), S('b')],
    presence_agency_clients: [{ site_id: uuid('a'), status: 'active' }, { site_id: uuid('b'), status: 'active' }],
    presence_identity: [{ site_id: uuid('a'), business_name: 'Pine & Pour' }, { site_id: uuid('b'), business_name: 'Cedar Dental' }],
    presence_visits: [...busy, ...quiet],
  });
  const body = await (await HS.handleHealthSites({}, NOW)).json();
  const cedar = (body.data?.rows || []).find((r) => r.name === 'Cedar Dental');
  ok('Health Center: a quiet site\'s visits behind a busy site\'s 1,500 still count: it is slow, not "no visits"', !!cedar && cedar.speed.state === 'attention' && body.data.partial === false, JSON.stringify(cedar?.speed));
}
// the speed scores (review 22 #6): asked for 2,000 runs and got the newest 1,000
{
  const SS = await import(`${P}/ops/speed_scores.ts`);
  const runs = Array.from({ length: 1200 }, (_, i) => ({ id: idOf(i), site_id: uuid('a'), measured_at: at(i), phones: 90, computers: 95, reason: 'weekly' }));
  db.reset({ presence_speed_scores: [...runs, { id: idOf(9000), site_id: uuid('b'), measured_at: at(30 * 24 * 60), phones: 41, computers: 77, reason: 'first' }] });
  const got = typeof SS.latestScores === 'function' ? await SS.latestScores([uuid('a'), uuid('b')]) : new Map();
  ok('speed scores: a site whose last run sits behind another site\'s 1,200 still shows its score', got.get(uuid('b'))?.phones === 41 && got.get(uuid('a'))?.phones === 90, JSON.stringify([...got.entries()]));
}

// Contacts' worked-out filters (sales item 445): they asked for 5,000 people, deals and calls and got 1,000 of each, so the list,
// Download and Print left people out and called it everyone
{
  const S = await import(`${P}/routes/sales.ts`), SITE = uuid('a'), CUST = uuid('c');
  const many = 1150, who = (i) => ({ id: idOf(i), site_id: SITE, name: 'Person ' + String(i).padStart(4, '0'), email: `p${i}@example.com`, phone: '', company: '', client_id: i === many - 1 ? CUST : null, found_via: '', tags: [], deleted_at: null, created_at: at(9), updated_at: at(9) });
  const job = (i, o = {}) => ({ id: idOf(20000 + i), site_id: SITE, contact_id: idOf(i), converted_client_id: null, title: 'Job', stage: 'lead', deleted_at: null, created_at: at(9), updated_at: at(9), ...o });
  const call = (i) => ({ id: idOf(40000 + i), site_id: SITE, deal_id: idOf(20000 + i), kind: 'note', detail: { activity_kind: 'call', occurred_at: at(60) }, created_at: at(60) });
  const bill = (i) => ({ id: idOf(60000 + i), site_id: SITE, deal_id: idOf(20000 + i), customer_client_id: null, status: 'open', stripe_url: 'https://pay.example/x', amount_cents: 100, processing_since: null, first_sent_at: at(9), link_gen: 1, deleted_at: null });
  const all = Array.from({ length: many }, (_, i) => i);
  const list = async (q) => (await S.handleSalesContacts(new Request(`https://fn.test/functions/v1/presence/sales/contacts?${q}`), { id: SITE, client_id: uuid('b'), status: 'live', edition: 'presence' }, { kind: 'client', userId: uuid('3'), email: 'owner@studio.test', jwt: 'jwt', requestId: 't' }, {})).json();
  const reset = (o) => db.reset({ presence_contacts: all.map(who), presence_deals: [], presence_deal_events: [], presence_person_events: [], presence_invoices: [], ...o });
  reset({}); let r = await list('nodeal=1&sort=name&total=1&limit=100&offset=1100');
  ok('Contacts, no deal yet: all 1,150 people are counted, and the last of them are in it', r.total === many && r.data?.at(-1)?.name === 'Person 1149' && !r.partial, JSON.stringify([r.total, r.data?.length, r.partial]));
  reset({ presence_deals: all.map((i) => job(i)) }); r = await list('nodeal=1&total=1');
  ok('…and nobody whose deal is past the first 1,000 is said to have none', r.total === 0 && !r.partial, JSON.stringify([r.total, r.partial]));
  reset({ presence_deals: all.map((i) => job(i)), presence_deal_events: all.map(call) }); r = await list('quiet=30&total=1');
  ok('…nor said not to have been contacted, when their call is', r.total === 0 && !r.partial, JSON.stringify([r.total, r.partial]));
  reset({ presence_person_events: all.map((i) => ({ id: idOf(80000 + i), site_id: SITE, contact_id: idOf(i), client_id: null, kind: 'call', body: '', occurred_at: at(60), created_at: at(60), deleted_at: null })) }); r = await list('quiet=30&total=1');
  ok('…also when it was logged for the person themself', r.total === 0 && !r.partial, JSON.stringify([r.total, r.partial]));
  db.fail.add('presence_person_events'); r = await list('quiet=30&total=1'); db.fail.clear();
  ok('…and when those can’t be read it says so, never a wrong list', r.error === 'read_failed' && /couldn.t work out that filter/.test(r.message), JSON.stringify(r).slice(0, 200));
  reset({ presence_deals: all.map((i) => job(i)), presence_invoices: all.map(bill) }); r = await list('owes=1&total=1');
  ok('…and everybody who owes you money is in that list', r.total === many && !r.partial, JSON.stringify([r.total, r.partial]));
  // 250 customers who each owe, by an invoice that names the customer alone
  const clients = Array.from({ length: 250 }, (_, i) => `cccccccc-cccc-4ccc-8ccc-${String(i).padStart(12, '0')}`);
  reset({ presence_contacts: clients.map((c, i) => ({ ...who(i), client_id: c })), presence_invoices: clients.map((c, i) => ({ ...bill(i), deal_id: null, customer_client_id: c })) }); r = await list('owes=1&total=1');
  ok('…also past the two hundredth customer', r.total === 250, JSON.stringify([r.total, r.partial]));
}

// ═══ 3. the rule: no read asks for more than 1,000 rows ═══
{
  const ROOT = new URL('../../supabase/functions/', import.meta.url);
  const allowed = JSON.parse(Deno.readTextFileSync(new URL('reads_past_1000_allowed.json', import.meta.url))).files;
  // a read's limit, written out or as a constant of the same file
  const scanFile = (src) => {
    const consts = new Map([...src.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*([\d_]+)\s*;/g)].map((m) => [m[1], Number(m[2].replace(/_/g, ''))]));
    let n = 0;
    for (const m of src.matchAll(/limit=(?:([\d_]+)|\$\{\s*([A-Z][A-Z0-9_]*)\s*\})/g)) {
      const v = m[1] ? Number(m[1].replace(/_/g, '')) : consts.get(m[2]);
      if (v && v > 1000) n++;
    }
    return n;
  };
  const counts = {};
  const walk = (rel) => {
    for (const e of Deno.readDirSync(new URL(rel, ROOT))) {
      if (e.isDirectory) { if (e.name !== 'node_modules') walk(rel + e.name + '/'); continue; }
      if (!/\.ts$/.test(e.name) || /_test\.ts$/.test(e.name)) continue;
      const n = scanFile(Deno.readTextFileSync(new URL(rel + e.name, ROOT)));
      if (n) counts[rel + e.name] = n;
    }
  };
  walk('');
  const over = Object.entries(counts).filter(([f, n]) => n > (allowed[f] || 0)).map(([f, n]) => `${f}: ${n} (allowed ${allowed[f] || 0})`);
  ok('no read asks for more than 1,000 rows beyond the Dec 13 list, and none at all in a new file', over.length === 0, over.join('; '));
  // PR 702 review S3: a file read fixed must take its number down in the list too, or it could grow back unseen
  const lower = Object.entries(allowed).filter(([f, n]) => (counts[f] || 0) < n).map(([f, n]) => `${f} ${counts[f] || 0} of ${n}`);
  ok('the list only shrinks: a file with fewer reads past 1,000 than listed takes its number down', lower.length === 0, lower.join(', '));
  const MINE = ['presence/routes/health_page.ts', 'presence/lib/health_sites.ts', 'presence/agency/usage.ts', 'presence/ops/speed_scores.ts', 'presence/lib/usage_meters.ts', 'presence/routes/system.ts'];
  const mineOver = MINE.filter((f) => counts[f] || allowed[f]);
  ok('this round\'s own files ask for 1,000 at most, and none is on the list', mineOver.length === 0, mineOver.join(', '));
  const scanned = Object.keys(counts).length + Object.keys(allowed).length;
  ok('the rule finds what it looks for (a 5,000 and a constant above 1,000)', scanFile('svc(`t?limit=5000`)') === 1 && scanFile('const CAP = 2_000;\nsvc(`t?limit=${CAP}`); svc(`t?limit=1000`)') === 1 && scanned > 0);
}

const passed = results.filter((r) => r.p).length;
console.log(`\n════ READS PAST 1,000 (builder item 679): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
