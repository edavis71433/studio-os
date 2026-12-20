// ── The load rehearsal (builder item 793): by hand only, scratch only, and what it fills and times ──
//   deno run --allow-read tests/workflows/load_rehearsal_test.mjs
// .github/workflows/load-rehearsal.yml fills a throwaway database with one studio running 50 client
// websites and 500 customers, then times the studio's pages and the 15-minute chores
// (scripts/load-rehearsal.sh, scripts/load-rehearsal.mjs). Held here: it runs only by hand, holds
// no secret and refuses any address but its own machine's; the made-up data points at itself and
// is the same on every run; what it times is what the pages ask for; and a whole seed and timing
// pass, run against a stand-in database and server in this process, asks what it should.
import { DEFAULTS, setting, scratchOnly, plan, ORDER, idOf, pageReads, seed, time, reportMarkdown } from '../../scripts/load-rehearsal.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p: !!p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? `  (${note})` : ''}`); };

// ── The workflow: by hand only, no secret, production's CLI ───────────────────────────────
const WF = read('.github/workflows/load-rehearsal.yml');
const SH = read('scripts/load-rehearsal.sh');
const on = WF.slice(WF.indexOf('\non:\n'), WF.indexOf('\npermissions:'));
ok('it runs only by hand', /^on:\n {2}workflow_dispatch:/m.test(WF.slice(WF.indexOf('\non:\n') + 1)) && !/^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|workflow_call):/m.test(on));
ok('it is handed no secret and names no production project', !/secrets\./.test(WF) && !/SUPABASE_PROJECT_REF|SUPABASE_ACCESS_TOKEN|qksstlqzbhesadrrofgn/.test(WF + SH));
ok('it may read the code and nothing else', /^permissions:\n {2}contents: read\n(?! {2})/m.test(WF));
ok('the numbers typed into the form arrive as data, never pasted into a script', !/run:.*\$\{\{\s*inputs/.test(WF) && /LOAD_SITES: \$\{\{ inputs\.sites \}\}/.test(WF) && /LOAD_CUSTOMERS: \$\{\{ inputs\.customers \}\}/.test(WF));
ok('it starts the scratch database with the CLI version the release deploys with', WF.match(/SUPABASE_CLI_VERSION: "([^"]+)"/)?.[1] === read('.github/workflows/deploy.yml').match(/SUPABASE_CLI_VERSION: "([^"]+)"/)?.[1]);
ok('…on the Deno the checks use', WF.match(/deno-version: "([^"]+)"/)?.[1] === read('.github/workflows/ci.yml').match(/deno-version: "([^"]+)"/)?.[1]);
ok('it builds the stack the way the walls check does, migrations as production has them', SH.includes('. "$REPO/scripts/scratch-stack.sh"') && /0003_\*\|0004_\*\|0005_\*\) continue/.test(SH) && SH.includes('scratch_ports') && SH.includes('scratch_start'));
ok('its email goes to a stand-in on the machine, and its secrets are made for the run', /RESEND_API_URL=http:\/\/\$GATEWAY:\$MAIL_PORT\/emails/.test(SH) && /SCHEDULER_SECRET="\$\(openssl rand -hex 32\)"/.test(SH));

// ── Only this machine ─────────────────────────────────────────────────────────────────────
for (const bad of ['https://qksstlqzbhesadrrofgn.supabase.co', 'https://wjlpursnwbmlcdwbeowv.supabase.co', 'https://api.supabase.com', 'http://127.0.0.1.example.com', 'http://localhost.evil.test:24321', '']) {
  let refused = false;
  try { scratchOnly(bad); } catch (e) { refused = /refusing/.test(e.message); }
  ok(`refuses ${bad || 'no address'}`, refused);
}
ok('takes the scratch database on this machine', scratchOnly('http://127.0.0.1:24321') === 'http://127.0.0.1:24321' && scratchOnly('http://localhost:24321') === 'http://localhost:24321');
ok('50 sites and 500 customers unless told otherwise', setting({}, 'LOAD_SITES', 'sites') === 50 && setting({ LOAD_CUSTOMERS: '' }, 'LOAD_CUSTOMERS', 'customers') === 500 && DEFAULTS.repeats === 5);
for (const bad of ['0', '201', '1.5', 'fifty', '50; rm -rf /']) {
  let threw = '';
  try { setting({ LOAD_SITES: bad }, 'LOAD_SITES', 'sites'); } catch (e) { threw = e.message; }
  ok(`refuses ${JSON.stringify(bad)} sites, saying what it takes`, threw.includes('LOAD_SITES must be a whole number from 1 to 200'));
}

// ── The made-up studio ────────────────────────────────────────────────────────────────────
const NOW = Date.parse('2026-12-19T18:00:00Z');   // a fixed clock: the plan counts back from it
const P = plan({ sites: 50, customers: 500, now: NOW });
const R = P.rows;
const ids = (t) => new Set(R[t].map((x) => x.id || x.site_id));
ok('one studio and 50 client businesses, each with a website and its business details', R.clients.length === 51 && R.presence_sites.length === 51 && R.presence_identity.length === 51 && R.presence_entitlements.length === 51 && R.presence_agency_clients.length === 50 && R.presence_agencies.length === 1);
ok('500 customers on the studio\'s own site, the first 50 running the client websites', R.presence_contacts.length === 500 && R.presence_contacts.every((c) => c.site_id === P.studioSite) && R.presence_contacts.filter((c) => c.client_id).length === 50);
const stages = new Set(R.presence_deals.map((d) => d.stage));
ok('deals at every stage, at least one a customer', R.presence_deals.length >= 500 && ['lead', 'qualified', 'proposal', 'contract', 'won', 'lost'].every((s) => stages.has(s)), [...stages].join());
const inv = R.presence_invoices;
ok('invoices paid, open, void and written but not sent', inv.length >= 300 && ['paid', 'open', 'void'].every((s) => inv.some((i) => i.status === s)) && inv.some((i) => i.status === 'open' && !i.first_sent_at) && inv.some((i) => i.status === 'open' && i.first_sent_at && i.due_date < '2026-12-19'), `${inv.length}`);
ok('to-dos, enquiries, and three conversations from each client with replies', R.presence_deal_tasks.length > 50 && R.presence_form_submissions.length > 50 && R.presence_support_requests.length === 150 && R.presence_support_messages.length > 150);
const every = (t, col, target) => R[t].every((x) => x[col] === null || x[col] === undefined || ids(target).has(x[col]));
ok('every row points at rows that are there', every('presence_deals', 'contact_id', 'presence_contacts') && every('presence_invoices', 'deal_id', 'presence_deals') && every('presence_deal_events', 'deal_id', 'presence_deals')
  && every('presence_deal_tasks', 'deal_id', 'presence_deals') && every('presence_support_messages', 'request_id', 'presence_support_requests') && every('presence_support_requests', 'site_id', 'presence_sites')
  && every('presence_agency_clients', 'site_id', 'presence_sites') && every('presence_sites', 'client_id', 'clients') && every('presence_invoices', 'customer_site_id', 'presence_sites'));
ok('…and each table comes after the ones it points at', ORDER.indexOf('clients') < ORDER.indexOf('presence_sites') && ORDER.indexOf('presence_contacts') < ORDER.indexOf('presence_deals') && ORDER.indexOf('presence_deals') < ORDER.indexOf('presence_invoices') && ORDER.indexOf('presence_support_requests') < ORDER.indexOf('presence_support_messages') && Object.keys(R).every((t) => ORDER.includes(t)));
ok('the same studio on every run', JSON.stringify(plan({ sites: 50, customers: 500, now: NOW })) === JSON.stringify(P));
const allDates = Object.values(R).flat().flatMap((x) => ['created_at', 'paid_at', 'first_sent_at', 'converted_at'].map((k) => x[k]).filter(Boolean));
ok('nothing is dated after the run', allDates.every((d) => Date.parse(d) <= NOW + 60 * 86400000) && allDates.filter((d) => Date.parse(d) > NOW).length === 0, allDates.filter((d) => Date.parse(d) > NOW).slice(0, 3).join());
ok('every name and address is made up', Object.values(R).flat().every((x) => !x.email || /@load-rehearsal\.test$/.test(x.email)) && /@load-rehearsal\.test$/.test(P.owner.email));
ok('ids are well formed', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(idOf('invoice', 123)) && idOf('deal', 1) !== idOf('contact', 1));

// ── What it times is what the pages ask for ───────────────────────────────────────────────
const READS = pageReads({ today: '2026-12-19', contactId: idOf('contact', 1) });
const PAGE = { 'Home': 'agency.html', 'Needs you': 'agency.html', 'Pipeline': 'pipeline.html', 'Invoices': 'invoices.html', "A client's page": 'crm.html' };
for (const [page, paths] of Object.entries(READS)) {
  const html = read(PAGE[page]);
  const missing = paths.filter((p) => p !== 'board' && !html.includes(`'${p.split('?')[0]}`));
  ok(`${page}: every read is one ${PAGE[page]} makes`, !missing.length, missing.join(', '));
}
ok('Pipeline\'s board reads open deals 100 at a time, as pipeline.html does', /const FETCH_LIMIT=100;/.test(read('pipeline.html')) && /limit:String\(FETCH_LIMIT\),offset:String\(n\*FETCH_LIMIT\),open:'1'/.test(read('pipeline.html')));

// ── A whole pass against a stand-in database and server, in this process ──────────────────
const API = 'http://127.0.0.1:24321';
function standIn() {
  const calls = [], tables = {}, page = (n) => Array.from({ length: n }, (_, i) => ({ id: `d${i}` }));
  let ticks = 0;
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase(), body = typeof init.body === 'string' ? init.body : '';
    calls.push({ url: String(url), method, headers: Object.fromEntries(new Headers(init.headers || {})), body });
    if (u.origin !== API) return new Response('nope', { status: 599 });
    const j = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
    if (u.pathname.startsWith('/rest/v1/presence_scheduled_runs')) return j(200, [{ status: 'done', started_at: '2026-12-19T18:00:00Z', finished_at: '2026-12-19T18:00:20Z', last_error: '', result: { progress: { cycle: { ok: true }, invoice_nudges: { ok: false } } } }, { status: 'done', started_at: '2026-12-19T18:01:00Z', finished_at: '2026-12-19T18:01:04Z', last_error: '', result: { progress: {} } }]);
    if (u.pathname.startsWith('/rest/v1/')) { const t = u.pathname.slice(9); const rows = JSON.parse(body || '[]'); tables[t] = (tables[t] || 0) + (Array.isArray(rows) ? rows.length : 1); return new Response(null, { status: 201 }); }
    if (u.pathname === '/auth/v1/admin/users') return j(200, { id: '20000000-0000-4000-8000-000000000001' });
    if (u.pathname === '/auth/v1/token') return j(200, { access_token: 'scratch.jwt' });
    if (u.pathname === '/functions/v1/presence/system/run') { ticks += 1; return j(200, { data: { cycle: {}, invoice_nudges: {} } }); }
    if (u.pathname === '/functions/v1/presence/sales/deals' && u.searchParams.get('open') === '1') return j(200, { data: page(Number(u.searchParams.get('offset')) >= 300 ? 42 : 100) });
    if (u.pathname.startsWith('/functions/v1/presence/')) return j(200, { data: {} });
    return j(404, {});
  };
  let t = 0;
  return { calls, tables, ticks: () => ticks, io: { fetch, now: () => (t += 7), clock: () => NOW, uuid: () => 'fixed-uuid', log: () => {} } };
}
const ENV = { SCRATCH_API: API, SCRATCH_ANON_KEY: 'scratch-anon', SCRATCH_SERVICE_KEY: 'scratch-service', SCRATCH_SCHEDULER_SECRET: 'scratch-secret', LOAD_SITES: '50', LOAD_CUSTOMERS: '500', LOAD_REPEATS: '3' };
const s = standIn();
const state = await seed(ENV, s.io);
ok('the seed adds every planned row, table by table, in bulk', ORDER.every((t) => s.tables[t] === R[t].length) && state.counts.presence_contacts === 500, JSON.stringify(s.tables));
ok('…the owner\'s seat right after the studio, before anything points at it', s.calls.findIndex((c) => c.url.endsWith('/rest/v1/presence_agency_members')) === s.calls.findIndex((c) => c.url.endsWith('/rest/v1/presence_agencies')) + 1);
ok('…at most 500 rows a request', s.calls.filter((c) => c.url.includes('/rest/v1/presence_')).every((c) => !c.body.startsWith('[') || JSON.parse(c.body).length <= 500));
ok('…with the scratch database\'s own key, and nowhere else', s.calls.every((c) => c.url.startsWith(API)) && s.calls.filter((c) => c.url.includes('/rest/v1/')).every((c) => c.headers.authorization === 'Bearer scratch-service'));
const before = s.calls.length;
const res = await time(ENV, s.io, state);
const timed = s.calls.slice(before);
ok('it signs the made-up owner in, and asks as the pages do: the public key and the sign-in', timed[0].url === `${API}/auth/v1/token?grant_type=password` && timed.filter((c) => c.url.includes('/functions/v1/presence/') && !c.url.endsWith('/system/run')).every((c) => c.headers.authorization === 'Bearer scratch-anon' && c.headers['x-dds-user-jwt'] === 'scratch.jwt'));
ok('each read runs three times on its own and three times with its page', Object.entries(READS).every(([page, paths]) => paths.every((p) => p === 'board' || timed.filter((c) => c.url === `${API}/functions/v1/presence${p}`).length === 6)) && Object.keys(res.pages).length === 5);
ok('the board keeps reading until a page comes back short: 4 calls for 342 open deals', res.pages.Pipeline.reads.board.calls === 4 && res.pages.Pipeline.reads.board.rows === 342);
ok('the chores run twice, through the scheduler\'s own call, the secret in the body and never in the address', s.ticks() === 2 && timed.filter((c) => c.url.endsWith('/system/run')).every((c) => JSON.parse(c.body).secret === 'scratch-secret' && !c.url.includes('secret')));
ok('…and what the chain wrote down is read back, naming a chore that failed', res.ticks.length === 2 && res.ticks[0].ms === 20000 && res.ticks[0].failed.includes('invoice_nudges'));
const md = reportMarkdown(res);
ok('the report says what was filled and how long each page and chore took, in plain words', md.startsWith('### Load rehearsal: 50 client websites and 500 customers') && md.includes('| Home |') && md.includes("| A client's page |") && md.includes('| first run of the day |') && md.includes('Chores that failed in these runs: invoice_nudges.'), md.slice(0, 400));
ok('…with no em-dash or arrow in it', !/[—→]/.test(md));
let refused = '';
try { await seed({ ...ENV, SCRATCH_API: 'https://qksstlqzbhesadrrofgn.supabase.co' }, standIn().io); } catch (e) { refused = e.message; }
ok('a seed pointed at production stops before asking it anything', /^refusing https:\/\/qksstlqzbhesadrrofgn\.supabase\.co/.test(refused));

const failed = results.filter((r) => !r.p);
console.log(`\n════ LOAD REHEARSAL: ${results.length - failed.length}/${results.length} PASSED ════`);
if (failed.length) { for (const f of failed) console.log(' FAIL: ' + f.n); Deno.exit(1); }
