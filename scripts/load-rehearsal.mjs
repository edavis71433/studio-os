// ── A load rehearsal on a scratch database (builder item 793) ──────────────────────────────
// Nobody had run Studio OS with many sites, customers and scheduled jobs together: reads past
// 1,000 rows are covered by tests, load was not. This fills a scratch database, made on the
// machine it runs on, with one studio running 50 client websites and 500 customers with deals,
// invoices, to-dos, enquiries and client messages, then times what the studio's pages ask the
// server for and the 15-minute chores, the way the pages and the scheduler ask.
//
// Run only by scripts/load-rehearsal.sh, which builds the scratch database and the servers, from
// .github/workflows/load-rehearsal.yml, by hand. It refuses any address but this machine's, holds
// no repository secret and never reaches production: the keys are the scratch database's own.
//
//   deno run --allow-net --allow-env --allow-read --allow-write scripts/load-rehearsal.mjs seed
//   deno run --allow-net --allow-env --allow-read --allow-write scripts/load-rehearsal.mjs time
//
// seed: fills the database and writes the made-up owner's sign-in and the ids to LOAD_STATE.
// time: signs that owner in, times each page's reads and the chores, and writes LOAD_OUT.json and
//       LOAD_OUT.md. Settings: SCRATCH_API, SCRATCH_ANON_KEY, SCRATCH_SERVICE_KEY,
//       SCRATCH_SCHEDULER_SECRET, LOAD_SITES (50), LOAD_CUSTOMERS (500), LOAD_REPEATS (5).
// tests/workflows/load_rehearsal_test.mjs drives both against a stand-in on its own machine.
import { runPool, summarize } from './loadtest/harness.mjs';

const TENANT = '00000000-0000-0000-0000-000000000001';   // DDS, tenant #1 (_shared/auth.ts TENANT_ID)
export const DEFAULTS = { sites: 50, customers: 500, repeats: 5 };
export const LIMITS = { sites: [1, 200], customers: [1, 5000], repeats: [1, 20] };
const DAY = 86_400_000;

/** A number from the settings, inside its limits, or the default. */
export function setting(env, name, key) {
  const raw = String(env[name] ?? '').trim();
  if (raw === '') return DEFAULTS[key];
  const n = Number(raw);
  const [lo, hi] = LIMITS[key];
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${name} must be a whole number from ${lo} to ${hi}, not "${raw}"`);
  return n;
}

/** Only this machine: a scratch database is never anywhere else. */
export function scratchOnly(api) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(api || ''))) {
    throw new Error(`refusing ${api || 'no address'}: the load rehearsal only runs against a scratch database on this machine`);
  }
  return String(api);
}

// Ids made from a kind and a number, so the rows can point at each other without reading
// anything back, and every run makes the same ones.
const KIND = { client: 1, site: 2, contact: 3, deal: 4, invoice: 5, request: 6, message: 7, task: 8, form: 9, event: 10, agency: 11, project: 12, link: 13 };
export const idOf = (kind, n) => `10000000-0000-4000-8000-${String(KIND[kind]).padStart(2, '0')}${String(n).padStart(10, '0')}`;

/** The same "random" numbers on every run (mulberry32). */
function numbers(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const iso = (ms) => new Date(ms).toISOString();

/** Every row the rehearsal adds, made up and the same for the same numbers. Dates count back
 *  from `now`. Pure: nothing is written here. */
export function plan({ sites, customers, now }) {
  const r = numbers(793);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const ago = (days) => now - Math.floor(days * DAY);
  const past = (ms) => Math.min(ms, now - 3600_000);   // nothing is dated after the run
  const owner = { email: 'owner@load-rehearsal.test', name: 'Load Rehearsal Studio' };
  const agencyId = idOf('agency', 1);
  const studio = {
    client: { id: idOf('client', 0), name: owner.name, email: owner.email, contact_email: owner.email, tenant_id: TENANT },
    site: { id: idOf('site', 0), client_id: idOf('client', 0), status: 'ready' },
  };
  const businesses = Array.from({ length: sites }, (_, i) => {
    const n = i + 1, email = `client-${n}@load-rehearsal.test`, name = `Client Business ${n}`;
    return {
      client: { id: idOf('client', n), name, email, contact_email: email, tenant_id: TENANT },
      site: { id: idOf('site', n), client_id: idOf('client', n), status: 'ready' },
      identity: { site_id: idOf('site', n), business_name: name },
      link: { site_id: idOf('site', n), agency_id: agencyId, owner_email: email, onboarded_at: iso(ago(30 + r() * 600)) },
    };
  });
  const rows = {
    presence_agencies: [{ id: agencyId, name: owner.name, client_limit: 1000, seat_limit: 50 }],
    clients: [studio.client, ...businesses.map((b) => b.client)],
    presence_entitlements: [studio.client, ...businesses.map((b) => b.client)].map((c) => ({ client_id: c.id, product: 'presence', status: 'active' })),
    presence_sites: [studio.site, ...businesses.map((b) => b.site)],
    presence_identity: [{ site_id: studio.site.id, business_name: owner.name }, ...businesses.map((b) => b.identity)],
    presence_agency_clients: businesses.map((b) => b.link),
    presence_contacts: [], presence_deals: [], presence_deal_events: [], presence_invoices: [],
    presence_deal_tasks: [], presence_form_submissions: [], presence_projects: [], presence_service_links: [],
    presence_support_requests: [], presence_support_messages: [],
  };
  const S0 = studio.site.id;
  // One stage for each deal: most open, a quarter won, a tenth lost.
  const STAGES = ['lead', 'lead', 'lead', 'qualified', 'qualified', 'proposal', 'proposal', 'contract', 'won', 'won', 'won', 'lost'];
  let deals = 0, invoices = 0, number = 1000, tasks = 0;
  const firstDeal = [];   // each client business's won deal, which its project and portal link come from
  for (let i = 1; i <= customers; i += 1) {
    const business = i <= sites ? businesses[i - 1] : null;   // the first ones run the client websites
    const since = 5 + r() * 700;
    rows.presence_contacts.push({
      id: idOf('contact', i), site_id: S0, name: `Customer ${i}`, email: `customer-${i}@load-rehearsal.test`,
      phone: `555-01${String(i % 100).padStart(2, '0')}`, company: business ? business.client.name : `Company ${i}`,
      client_id: business ? business.client.id : null, found_via: pick(['website', 'referral', 'google', '']), created_at: iso(ago(since)),
    });
    const many = business ? 2 : (r() < 0.2 ? 2 : 1);
    for (let k = 0; k < many; k += 1) {
      deals += 1;
      const stage = business && k === 0 ? 'won' : pick(STAGES);
      const value = (15 + Math.floor(r() * 135)) * 10000;   // $1,500 to $15,000
      const opened = ago(Math.max(1, since - r() * 30));
      const won = stage === 'won';
      const dealId = idOf('deal', deals);
      if (business && k === 0) firstDeal[i - 1] = dealId;
      rows.presence_deals.push({
        id: dealId, site_id: S0, contact_id: idOf('contact', i), title: `${pick(['Website', 'Redesign', 'Monthly care', 'Booking site', 'Shop'])} for Customer ${i}`,
        stage, expected_value_cents: value, expected_close: ymd(opened + (20 + r() * 60) * DAY), created_at: iso(opened), updated_at: iso(past(opened + r() * 10 * DAY)),
        converted_client_id: won && business ? business.client.id : null, converted_site_id: won && business ? business.site.id : null,
        converted_at: won && business ? iso(past(opened + 15 * DAY)) : null, next_step: won || stage === 'lost' ? '' : pick(['Call back', 'Send the proposal', 'Check in', '']),
        next_step_at: won || stage === 'lost' ? null : ymd(now + (r() * 20 - 5) * DAY),
      });
      rows.presence_deal_events.push({ id: idOf('event', deals), deal_id: dealId, site_id: S0, kind: 'created', to_stage: stage, actor: 'load rehearsal', actor_kind: 'studio', created_at: iso(opened) });
      if (!won && stage !== 'lost' && r() < 0.5) {
        tasks += 1;
        rows.presence_deal_tasks.push({ id: idOf('task', tasks), site_id: S0, deal_id: dealId, contact_id: idOf('contact', i), title: pick(['Call them', 'Send the proposal', 'Follow up']), due_date: ymd(now + (r() * 14 - 7) * DAY) });
      }
      // A deposit and the rest for each won deal, and a deposit on some agreements.
      const bills = won ? [['deposit', 0.5], ['service', 0.5]] : stage === 'contract' && r() < 0.5 ? [['deposit', 0.5]] : [];
      for (const [purpose, share] of bills) {
        invoices += 1; number += 1;
        const made = past(opened + (purpose === 'deposit' ? 10 : 40) * DAY);
        const fate = r();
        const status = fate < 0.6 && made < now - 20 * DAY ? 'paid' : fate < 0.95 ? 'open' : 'void';
        const sent = status !== 'open' || r() < 0.85;   // some written and not sent yet
        rows.presence_invoices.push({
          id: idOf('invoice', invoices), site_id: S0, deal_id: dealId, customer_client_id: business ? business.client.id : null, customer_site_id: business ? business.site.id : null,
          title: purpose === 'deposit' ? 'Deposit' : 'Website, the rest', amount_cents: Math.round(value * share), purpose, status, number,
          due_date: ymd(made + 14 * DAY), paid_at: status === 'paid' ? iso(past(made + r() * 14 * DAY)) : null, first_sent_at: sent ? iso(made) : null,
          created_by: 'load rehearsal', created_at: iso(made),
        });
      }
    }
    if (r() < 0.4) {
      rows.presence_form_submissions.push({ id: idOf('form', rows.presence_form_submissions.length + 1), site_id: S0, form_kind: 'contact', name: `Customer ${i}`, email: `customer-${i}@load-rehearsal.test`, message: 'I would like a new website.', status: r() < 0.3 ? 'new' : 'read', created_at: iso(ago(r() * 90)) });
    }
  }
  // Each client business has its project with the studio and the link its portal opens through
  // (what the studio's Customers list reads), and writes to the studio from the portal: three
  // requests, each with a reply or two, kept on the studio's own site as the portal keeps them
  // (routes/client_delivery.ts).
  let reqs = 0, msgs = 0;
  businesses.forEach((b, n) => {
    const projectId = idOf('project', n + 1);
    rows.presence_projects.push({ id: projectId, site_id: S0, client_id: b.client.id, deal_id: firstDeal[n] || null, name: `Website for ${b.client.name}`, status: r() < 0.7 ? 'active' : 'complete' });
    rows.presence_service_links.push({ id: idOf('link', n + 1), agency_site_id: S0, project_id: projectId, customer_client_id: b.client.id, customer_site_id: b.site.id, deal_id: firstDeal[n] || null, status: 'active' });
    for (let k = 0; k < 3; k += 1) {
      reqs += 1;
      const opened = ago(r() * 60), open = k === 0;
      rows.presence_support_requests.push({ id: idOf('request', reqs), site_id: S0, project_id: projectId, client_id: b.client.id, subject: pick(['Change our hours', 'New photos', 'A question about the invoice']), body: 'Could you help with this?', status: open ? 'open' : 'resolved', requester: b.client.email, requester_kind: 'client', created_at: iso(opened) });
      for (let m = 0; m < (open ? 1 : 3); m += 1) {
        msgs += 1;
        rows.presence_support_messages.push({ id: idOf('message', msgs), site_id: S0, request_id: idOf('request', reqs), body: m % 2 ? 'Done, have a look.' : 'Thank you!', author: m % 2 ? owner.email : b.client.email, author_kind: m % 2 ? 'studio' : 'client', created_at: iso(past(opened + m * 3600_000)) });
      }
    }
  });
  return { owner, agencyId, studioSite: S0, businesses: businesses.map((b) => ({ clientId: b.client.id, siteId: b.site.id })), rows };
}

/** The order rows go in: each after the rows it points at. */
export const ORDER = ['presence_agencies', 'clients', 'presence_entitlements', 'presence_sites', 'presence_identity', 'presence_agency_clients',
  'presence_contacts', 'presence_deals', 'presence_deal_events', 'presence_deal_tasks', 'presence_invoices', 'presence_form_submissions',
  'presence_projects', 'presence_service_links', 'presence_support_requests', 'presence_support_messages'];

/** What each page asks the server for when it opens, as the page asks it (agency.html, pipeline.html,
 *  invoices.html, crm.html). `today` is the studio's day the pages send. */
export function pageReads({ today, contactId }) {
  const day = `today=${today}&tzo=480`;
  return {
    'Home': ['/agency/me', '/agency/portfolio', `/agency/needs-you?${day}`, '/sales/my-tasks', '/sales/deals?limit=100&with=names', '/studio/customers', '/sales/setup', `/sales/summary?${day}`, `/sales/receivables?${day}`],
    'Needs you': [`/agency/needs-you?${day}&fresh=1`],
    'Pipeline': ['board', '/sales/contacts?limit=100&include_deleted=1', `/sales/receivables?today=${today}`],
    'Invoices': [`/sales/invoices?today=${today}`, `/sales/money-home?today=${today}`],
    "A client's page": [`/crm/record?contact=${contactId}`, `/crm/activity?contact=${contactId}&today=${today}`],
  };
}

/** The chores of the 15-minute chain, in the order routes/system.ts runs them. Pure. */
export function chainOrder(systemTs) {
  return [...String(systemTs).matchAll(/await step\('([a-z_0-9]+)'/g)].map((m) => m[1]);
}

/** What one run of the chain wrote about itself: done or stopped part way, and where. Pure. */
export function readTick(row, order) {
  const progress = row?.result?.progress && typeof row.result.progress === 'object' ? row.result.progress : {};
  const recorded = order.filter((name) => name in progress);
  const failed = Object.entries(progress).filter(([, v]) => v && typeof v === 'object' && (v.ok === false || v.threw)).map(([k]) => k);
  const last = recorded.at(-1) || '';
  const next = order[last ? order.indexOf(last) + 1 : 0] || '';
  return {
    status: String(row?.status || ''), ms: row?.started_at && row?.finished_at ? Date.parse(row.finished_at) - Date.parse(row.started_at) : null,
    recorded: recorded.length, of: order.length, last, next: row?.status === 'running' ? next : '', failed, issues: String(row?.last_error || '').slice(0, 300),
  };
}

// ── Talking to the scratch database and its servers ───────────────────────────────────────

function http(io, base) {
  return async (path, init = {}) => {
    const t0 = io.now();
    let status = 0, body = null, bytes = 0, text = '', headers = null;
    try {
      const r = await io.fetch(`${base}${path}`, init);
      status = r.status; headers = r.headers; text = await r.text(); bytes = text.length;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    } catch (e) { text = String(e?.message || e); }
    return { status, body, bytes, ms: Math.round(io.now() - t0), text, headers };
  };
}

/** Fills the scratch database. Returns what `time` needs. */
export async function seed(env, io) {
  const api = scratchOnly(env.SCRATCH_API);
  const sites = setting(env, 'LOAD_SITES', 'sites'), customers = setting(env, 'LOAD_CUSTOMERS', 'customers');
  const SR = env.SCRATCH_SERVICE_KEY, ANON = env.SCRATCH_ANON_KEY;
  if (!SR || !ANON) throw new Error('need SCRATCH_SERVICE_KEY and SCRATCH_ANON_KEY, the scratch database\'s own keys');
  const svc = { apikey: SR, Authorization: `Bearer ${SR}`, 'Content-Type': 'application/json' };
  const call = http(io, api);
  const p = plan({ sites, customers, now: io.clock() });

  // What production has had from the start (as tests/isolation/scratch_seed.mjs adds it).
  for (const [table, row] of [['tenants', { id: TENANT, name: 'Davis Digital Studio (scratch)', slug: 'dds-scratch' }], ['agencies', { id: TENANT, slug: 'dds-scratch', name: 'Davis Digital Studio (scratch)' }]]) {
    const r = await call(`/rest/v1/${table}?on_conflict=id`, { method: 'POST', headers: { ...svc, Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(row) });
    if (r.status >= 300) throw new Error(`couldn't add the ${table} row (${r.status}): ${r.text.slice(0, 300)}`);
  }
  // The studio's owner: a sign-in on the scratch database, made up for this run.
  const password = `Load-${io.uuid()}`;
  const u = await call('/auth/v1/admin/users', { method: 'POST', headers: svc, body: JSON.stringify({ email: p.owner.email, password, email_confirm: true }) });
  const userId = u.body?.id || u.body?.user?.id;
  if (u.status >= 300 || !userId) throw new Error(`couldn't make the owner's sign-in (${u.status}): ${u.text.slice(0, 300)}`);

  const counts = {}, took = {};
  const t0 = io.now();
  for (const table of ORDER) {
    const list = p.rows[table];
    const started = io.now();
    for (let i = 0; i < list.length; i += 500) {
      const r = await call(`/rest/v1/${table}`, { method: 'POST', headers: { ...svc, Prefer: 'return=minimal' }, body: JSON.stringify(list.slice(i, i + 500)) });
      if (r.status >= 300) throw new Error(`couldn't add the ${table} rows (${r.status}): ${r.text.slice(0, 400)}`);
    }
    counts[table] = list.length; took[table] = Math.round(io.now() - started);
    if (table === 'presence_agencies') {
      const m = await call('/rest/v1/presence_agency_members', { method: 'POST', headers: { ...svc, Prefer: 'return=minimal' }, body: JSON.stringify({ agency_id: p.agencyId, email: p.owner.email, user_id: userId, role: 'owner', status: 'active', display_name: 'Owner' }) });
      if (m.status >= 300) throw new Error(`couldn't make the owner's seat (${m.status}): ${m.text.slice(0, 300)}`);
    }
  }
  const state = {
    owner: { email: p.owner.email, password, userId }, agencyId: p.agencyId, studioSite: p.studioSite, sites, customers,
    contactId: idOf('contact', 1), counts, seedMs: Math.round(io.now() - t0), seedTook: took,
  };
  io.log(`seed: ${sites} client websites and ${customers} customers, with ${counts.presence_deals} deals, ${counts.presence_invoices} invoices, ${counts.presence_deal_tasks} to-dos, ${counts.presence_form_submissions} enquiries and ${counts.presence_support_messages} client messages, in ${(state.seedMs / 1000).toFixed(1)} s`);
  return state;
}

/** Times each page's reads and the chores. Returns the results. */
export async function time(env, io, state) {
  const api = scratchOnly(env.SCRATCH_API);
  const ANON = env.SCRATCH_ANON_KEY, SECRET = env.SCRATCH_SCHEDULER_SECRET;
  if (!ANON || !SECRET) throw new Error('need SCRATCH_ANON_KEY and SCRATCH_SCHEDULER_SECRET');
  const repeats = setting(env, 'LOAD_REPEATS', 'repeats');
  const call = http(io, api);
  const t = await call('/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: state.owner.email, password: state.owner.password }) });
  if (t.status !== 200 || !t.body?.access_token) throw new Error(`the owner couldn't sign in (${t.status}): ${t.text.slice(0, 300)}`);
  const jwt = t.body.access_token;
  const headers = { Authorization: `Bearer ${ANON}`, 'x-dds-user-jwt': jwt, 'Content-Type': 'application/json' };
  const fn = (path, init = {}) => call(`/functions/v1/presence${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const today = ymd(io.clock() - 8 * 3600_000);   // the studio's day, Pacific

  // Pipeline's board reads open deals a hundred at a time until a page comes back short (pipeline.html).
  const board = async () => {
    let ms = 0, bytes = 0, calls = 0, rows = 0, status = 200;
    for (let n = 0; n < 20; n += 1) {
      const r = await fn(`/sales/deals?limit=100&offset=${n * 100}&open=1`);
      ms += r.ms; bytes += r.bytes; calls += 1;
      if (r.status !== 200) { status = r.status; break; }
      const got = Array.isArray(r.body?.data) ? r.body.data.length : Array.isArray(r.body?.data?.deals) ? r.body.data.deals.length : 0;
      rows += got;
      if (got < 100) break;
    }
    return { status, ms, bytes, calls, rows };
  };
  const one = async (path) => {
    if (path === 'board') return board();
    const r = await fn(path);
    return { status: r.status, ms: r.ms, bytes: r.bytes, calls: 1, error: r.status >= 400 ? String(r.body?.error || r.body?.message || r.text).slice(0, 120) : '' };
  };

  // The 15-minute chores first, while the server is fresh: the scheduler's own call (POST /system/run).
  // The first run of a day also does every hourly and daily chore, and here all the sites are new, so
  // all are due at once. The runs go on, as the scheduler's would every 15 minutes, until one checks no
  // site; then every chore is made due again, as at the start of a day, and the first run is tried once
  // more, now with the daily chores alone. Each run's start is kept, to match the server's own lines.
  const svc = { apikey: env.SCRATCH_SERVICE_KEY, Authorization: `Bearer ${env.SCRATCH_SERVICE_KEY}` };
  const order = chainOrder(io.readSystem());
  const chores = [];
  const runChain = async (which) => {
    const startedAt = iso(io.clock());
    const r = await call('/functions/v1/presence/system/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: SECRET }) });
    const data = r.body?.data && typeof r.body.data === 'object' ? r.body.data : {};
    const code = r.headers && typeof r.headers.get === 'function' ? (r.headers.get('sb-error-code') || '') : '';
    const rows = await call('/rest/v1/presence_scheduled_runs?run_type=eq.tick&select=status,started_at,finished_at,last_error,result&order=created_at.desc&limit=1', { headers: svc });
    const tick = Array.isArray(rows.body) && rows.body[0] ? readTick(rows.body[0], order) : null;
    chores.push({
      which, startedAt, status: r.status, ms: r.ms, error: r.status >= 400 ? String(r.body?.error || r.body?.msg || r.body?.message || r.text).slice(0, 160) : '', code,
      sweeps: Object.keys(data).length, ran: Number.isFinite(data.ran) ? data.ran : null, left: Number.isFinite(data.left) ? data.left : null, stopped: typeof data.stopped === 'string' ? data.stopped : '', tick,
    });
  };
  await runChain('first run of the day');
  for (let k = 2; k <= 10; k += 1) {
    const last = chores.at(-1);
    if (last.status === 200 && last.ran === 0) break;
    await runChain(`run ${k}`);
  }
  const stillDue = await call('/rest/v1/presence_sites?status=in.(ready,live)&last_observed_at=is.null&select=id', { headers: svc });
  const reset = await call('/rest/v1/presence_chore_runs?chore=not.is.null', { method: 'PATCH', headers: { ...svc, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ claimed_slot: null, claimed_at: null, finished_slot: null, finished_at: null }) });
  if (reset.status < 300) await runChain('first run of the day, again');
  const ticks = chores.map((c) => c.tick).filter(Boolean);

  const pages = {};
  for (const [page, paths] of Object.entries(pageReads({ today, contactId: state.contactId }))) {
    const reads = {};
    for (const path of paths) {
      const runs = [];
      for (let k = 0; k < repeats; k += 1) runs.push(await one(path));
      const ok = runs.filter((x) => x.status === 200);
      reads[path] = {
        first: runs[0].ms, ...summarize(ok.map((x) => x.ms)), statuses: [...new Set(runs.map((x) => x.status))], calls: runs[0].calls,
        kb: Math.round(runs[0].bytes / 1024), rows: runs[0].rows ?? null, error: runs.find((x) => x.error)?.error || '',
      };
    }
    // The page as a browser opens it: every read at once, timed until the last one answers.
    const opened = [];
    for (let k = 0; k < repeats; k += 1) {
      const t1 = io.now();
      const { results } = await runPool(paths, (p) => one(p), paths.length);
      opened.push({ ms: Math.round(io.now() - t1), ok: results.every((x) => x.ok && x.value.status === 200) });
    }
    pages[page] = { reads, whole: { ...summarize(opened.map((x) => x.ms)), allOk: opened.every((x) => x.ok) } };
  }

  return { at: iso(io.clock()), today, sites: state.sites, customers: state.customers, counts: state.counts, seedMs: state.seedMs, repeats, pages, chores, ticks, stillDue: Array.isArray(stillDue.body) ? stillDue.body.length : null };
}

// ── The report ────────────────────────────────────────────────────────────────────────────
const sec = (ms) => (ms === null || ms === undefined ? 'n/a' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

/** The results as a short page in plain words, with a table for each part. Pure. */
export function reportMarkdown(res) {
  const c = res.counts || {};
  const out = [];
  out.push(`### Load rehearsal: ${res.sites} client websites and ${res.customers} customers`);
  out.push('');
  out.push(`Run ${res.at.slice(0, 16).replace('T', ' at ')} UTC on a scratch database on GitHub's machine, never production. The studio had ${c.presence_contacts ?? 0} customers, ${c.presence_deals ?? 0} deals, ${c.presence_invoices ?? 0} invoices, ${c.presence_deal_tasks ?? 0} to-dos, ${c.presence_form_submissions ?? 0} enquiries and ${c.presence_support_messages ?? 0} client messages, added in ${sec(res.seedMs)}. Each read ran ${res.repeats} times; times are the server's answer as the page gets it, on one machine, with no network between them.`);
  out.push('');
  out.push('| Page | Opened, every read at once | Slowest read | Its usual time | Problems |');
  out.push('|---|---|---|---|---|');
  for (const [page, p] of Object.entries(res.pages)) {
    const reads = Object.entries(p.reads);
    const slow = reads.slice().sort((a, b) => (b[1].p50 || 0) - (a[1].p50 || 0))[0];
    const bad = reads.filter(([, r]) => r.statuses.some((s) => s !== 200)).map(([path, r]) => `${path.split('?')[0]} answered ${r.statuses.join(' and ')}${r.error ? `: ${r.error}` : ''}`);
    out.push(`| ${page} | ${sec(p.whole.p50)}, at worst ${sec(p.whole.max)} | ${slow ? slow[0].split('?')[0] : ''} | ${slow ? sec(slow[1].p50) : ''} | ${bad.length ? bad.join('; ') : 'none'} |`);
  }
  out.push('');
  out.push('| Read | First time | Usual | Worst | Size | Calls |');
  out.push('|---|---|---|---|---|---|');
  for (const [page, p] of Object.entries(res.pages)) {
    for (const [path, r] of Object.entries(p.reads)) out.push(`| ${page}: ${path === 'board' ? 'the board, open deals 100 at a time' : path.split('?')[0]} | ${sec(r.first)} | ${sec(r.p50)} | ${sec(r.max)} | ${r.kb} kB | ${r.calls}${r.rows !== null && r.rows !== undefined ? `, ${r.rows} deals` : ''} |`);
  }
  out.push('');
  out.push('| The 15-minute chores | Started, UTC | Took | Answer | Sites checked | What it wrote about itself |');
  out.push('|---|---|---|---|---|---|');
  for (const ch of res.chores) {
    const t = ch.tick;
    const said = !t ? 'nothing' : t.status === 'running'
      ? `stopped part way: ${t.recorded} of ${t.of} chores recorded, the last ${t.last || 'none'}, the next ${t.next || 'unknown'}`
      : `${t.status}, ${t.recorded} of ${t.of} chores recorded${t.ms !== null ? ` in ${sec(t.ms)}` : ''}`;
    const sites = ch.ran === null ? 'unknown' : `${ch.ran}${ch.stopped ? `, stopped for ${ch.stopped === 'time' ? 'its time' : 'a shutdown'} with ${ch.left} left` : ''}`;
    out.push(`| ${ch.which} | ${String(ch.startedAt || '').slice(11, 23)} | ${sec(ch.ms)} | ${ch.status}${ch.code ? ` ${ch.code}` : ''}${ch.error ? `, ${ch.error}` : ''} | ${sites} | ${said} |`);
  }
  if (res.stillDue !== null && res.stillDue !== undefined) out.push('', res.stillDue === 0 ? 'Every website had its check by the last run.' : `${res.stillDue} websites were still due after the last run.`);
  const failed = [...new Set((res.ticks || []).flatMap((x) => x.failed))];
  const issues = [...new Set((res.ticks || []).map((x) => x.issues).filter(Boolean))];
  out.push('');
  out.push(failed.length ? `Chores that failed in these runs: ${failed.join(', ')}.` : 'No chore failed in these runs.');
  if (issues.length) out.push(`What the runs wrote down: ${issues.join(' | ')}`);
  return out.join('\n');
}

// ── Running it ────────────────────────────────────────────────────────────────────────────
if (import.meta.main) {
  const mode = Deno.args[0];
  const env = Deno.env.toObject();
  const io = {
    fetch: (...a) => fetch(...a), now: () => performance.now(), clock: () => Date.now(), uuid: () => crypto.randomUUID(),
    log: (s) => console.log(s), readSystem: () => Deno.readTextFileSync(new URL('../supabase/functions/presence/routes/system.ts', import.meta.url)),
  };
  const stateFile = env.LOAD_STATE || 'load-state.json', out = env.LOAD_OUT || 'load-rehearsal';
  try {
    if (mode === 'seed') {
      await Deno.writeTextFile(stateFile, JSON.stringify(await seed(env, io)));
    } else if (mode === 'time') {
      const res = await time(env, io, JSON.parse(await Deno.readTextFile(stateFile)));
      const md = reportMarkdown(res);
      await Deno.writeTextFile(`${out}.json`, JSON.stringify(res, null, 2));
      await Deno.writeTextFile(`${out}.md`, md + '\n');
      console.log(md);
    } else {
      console.log('usage: load-rehearsal.mjs seed|time'); Deno.exit(2);
    }
  } catch (e) {
    console.log(`::error title=Load rehearsal::${String(e?.message || e)}`);
    Deno.exit(1);
  }
}
