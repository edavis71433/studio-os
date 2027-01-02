// ── A made-up studio whose database, email service and Stripe can fail to answer (the sales list, Dec 2026) ──
// Not a test itself (the sweep runs *_test.mjs only). The real routes and jobs run on the strict in-memory database
// (fake_pgrst.mjs), with the email service and Stripe stood in for as they behave: an email's key is remembered for a day, and
// the same key makes no second pay link. Import it before the code under test.
//   studio({ … })                          the studio, one customer and one deal, from new; it gives back their ids
//   fault({ method, has, body, how, … })   the next request like that goes wrong. how: 'refused' (503, nothing done),
//                                          'never' (it never got there), 'unreached' (the same, in fetch's own words), 'lost' (done, and the answer never came),
//                                          'late' (done, and the answer was a 504)
//   everyWay({ seed, steps, check })       the same run over and over, each time with one other request of the first step going
//                                          wrong in one of those ways, and then the later steps with nothing wrong: what check() says
//   cutOff({ method, has, … }, job)        the server stops at that request: nothing after it happens
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

for (const [k, v] of Object.entries({ RESEND_KEY: 're_test_key', RESEND_API_URL: 'https://resend.test/emails', SITE_URL: 'https://app.example', APPROVAL_SECRET: 'approval-secret-lost', STRIPE_SECRET: 'sk_test_made_up' })) Deno.env.set(k, v);
for (const k of ['AGENCY_SITE_ID', 'OPS_ALERT_EMAIL']) Deno.env.delete(k);
export const db = installFakePostgrest({
  users: { 'jwt-owner': { id: '77777777-0000-4000-8000-000000000001', email: 'owner@studio.example' } },
  unique: {
    presence_deleted_customers: [{ cols: ['studio_site_id', 'client_id'], where: (r) => !r.restored_at && !r.closed_at }],
    presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => String(r.name).startsWith('__') && !r.deleted_at }],   // one row for each of a site's settings (0138)
    presence_plan_notices: [['client_id', 'kind', 'period']], email_outbox: [['id']], presence_deal_events: [['id']], presence_agency_clients: [['site_id']],
    presence_invoices: [['id'], { cols: ['recurring_id', 'recurring_on'], where: (r) => !!r.recurring_id }, { cols: ['mint_key'], where: (r) => !!r.mint_key && r.status !== 'void' && !r.deleted_at }],
  },
});
const RealDate = Date, DAY = 86_400_000;
export const iso = (ms) => new RealDate(ms).toISOString();
const reply = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });

let now = 0, restore = null;
/** Moves the clock, which then stands still. */
export const at = (t) => { if (restore) restore(); now = typeof t === 'number' ? t : RealDate.parse(t); restore = pinClock(now); };
export const clock = () => now;

/** Every email the service took, and every pay link Stripe made: { id, url, cents, on }. */
export const mail = [], links = new Map();
const keys = new Map();
let faults = [], stopAt = null, mailSays = null;
let n = -1, target = -1, kind = '', hit = '', asked = null;   // everyWay's one request that goes wrong

export const fault = (f) => { faults.push({ method: 'GET', how: 'refused', times: 1, ...f }); };
/** Everything answers again. */
export const calm = () => { faults = []; };
/** What the email service answers from now on: null takes everything; { status, message } refuses. */
export const mailAnswers = (x) => { mailSays = x; };
/** What Stripe answers to a question the world has no answer for: (path, params) => body, or nothing. */
let stripeSays = null;
export const stripeAnswers = (f) => { stripeSays = f; };
/** The sign-in service's list of people, for a test that makes or takes back sign-ins: (method, url, body) => { code, body }, or nothing. */
let authSays = null;
export const authAnswers = (f) => { authSays = f; };
export async function cutOff(where, job) {
  const reached = new Promise((hitIt) => { stopAt = { method: 'GET', ...where, hitIt }; });
  await quiet(() => Promise.race([job(), reached]));
  const stopped = stopAt === null; stopAt = null;
  return stopped;
}
const like = (f, method, full, sent) => f.method === method && (f.has instanceof RegExp ? f.has.test(full) : full.includes(f.has)) && (!f.body || (f.body instanceof RegExp ? f.body.test(sent) : sent.includes(f.body)));

const OPEN = { link_gen: 0, late_fee_cents: 0, late_fee_waived_at: null, processing_since: null, payment_for: null, send_on_due: false, lines: null, paid_at: null, paid_method: '', deleted_at: null, client_says_paid: null, stripe_url: null, stripe_payment_link_id: null, first_sent_at: null, mint_key: null, recurring_id: null, recurring_on: null, due_date: null, customer_client_id: null };
const HAS_UPDATED = new Set(['presence_invoices', 'presence_recurring_invoices', 'presence_deals', 'presence_contacts', 'presence_contracts', 'presence_proposals', 'presence_estimates']);
const NO_CREATED = new Set(['presence_deleted_customers', 'presence_ops_state', 'presence_first_run', 'presence_agency_clients']);   // tables without a created_at
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(typeof url === 'string' ? url : url.url), method = (init.method || 'GET').toUpperCase(), sent = typeof init.body === 'string' ? init.body : '';
  const full = u.hostname + decodeURIComponent(u.pathname + u.search);
  let how = 'ok';
  if (n >= 0) { if (asked) asked.push(`${method} ${full.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '#').slice(0, 200)}`); if (n === target) { how = kind; hit = `${method} ${full}`.slice(0, 260); } n++; }
  if (stopAt && like(stopAt, method, full, sent)) { const { hitIt, after } = stopAt; stopAt = null; if (after) await answer(u, method, init, sent, url); hitIt(); return new Promise(() => {}); }
  const i = faults.findIndex((f) => like(f, method, full, sent));
  if (i >= 0) { const f = faults[i]; if (f.skip) f.skip--; else { how = f.how; if (--f.times <= 0) faults.splice(i, 1); } }
  if (how === 'never') throw new TypeError('connection refused');
  if (how === 'unreached') throw new TypeError(`error sending request for url (${u.origin}/): client error (Connect): tcp connect error: Connection refused (os error 61)`);
  if (how === 'refused') return reply(503, { message: 'busy' });
  const r = await answer(u, method, init, sent, url);
  if (how === 'lost') throw new TypeError('connection closed before the answer');
  return how === 'late' ? reply(504, { message: 'upstream' }) : r;
};
async function answer(u, method, init, sent, url) {
  if (u.hostname === 'resend.test') {
    if (mailSays) return reply(mailSays.status, { message: mailSays.message || 'no' });
    const key = new Headers(init.headers).get('Idempotency-Key') || '', had = key && keys.get(key), b = JSON.parse(sent);
    if (had && now - had.at < DAY) return had.sent === sent ? reply(200, { id: had.id }) : reply(409, { statusCode: 409, name: 'invalid_idempotent_request', message: 'This key was used on a request with a different payload.' });
    const id = `em_${mail.length + 1}`;
    mail.push({ at: now, to: [].concat(b.to).join(','), subject: String(b.subject), html: String(b.html || ''), text: String(b.text || ''), key, files: (b.attachments || []).map((f) => f.filename) });
    if (key) keys.set(key, { at: now, sent, id });
    return reply(200, { id });
  }
  if (u.hostname === 'api.stripe.com') {
    const p = Object.fromEntries(new URLSearchParams(sent)), path = u.pathname.replace('/v1/', '');
    if (method === 'POST' && path === 'prices') return reply(200, { id: `price_${p.unit_amount}` });
    if (method === 'POST' && path === 'payment_links') {
      const key = new Headers(init.headers).get('Idempotency-Key') || `k${links.size}`;
      if (!links.has(key)) links.set(key, { id: `plink_${links.size + 1}`, url: `https://pay.example/l${links.size + 1}`, cents: Number(String(p['line_items[0][price]']).slice(6)), on: true });
      const l = links.get(key); return reply(200, { id: l.id, url: l.url });
    }
    if (method === 'POST' && path.startsWith('payment_links/')) { for (const l of links.values()) if (l.id === path.split('/')[1]) l.on = p.active !== 'false'; return reply(200, { id: path.split('/')[1] }); }
    return reply(200, stripeSays?.(path, method === 'GET' ? Object.fromEntries(u.searchParams) : p) || { object: 'list', data: [] });
  }
  if (authSays && u.pathname.startsWith('/auth/v1/admin/')) { const r = authSays(method, u, sent ? JSON.parse(sent) : null); if (r) return reply(r.code, r.body); }
  if (u.pathname.startsWith('/rest/v1/rpc/rate_hit')) return reply(200, true);
  if (!/^\/(rest|auth)\/v1\//.test(u.pathname)) return reply(200, {});
  // what the database fills in by itself: the defaults of an invoice, and the day a row was made
  const table = u.pathname.replace('/rest/v1/', '');
  let ask = init;
  if (method === 'POST' && sent && !table.startsWith('rpc/')) {
    const b = JSON.parse(sent), stamp = (r) => ({ ...(table === 'presence_invoices' ? OPEN : {}), ...(NO_CREATED.has(table) ? {} : { created_at: iso(now) }), ...(HAS_UPDATED.has(table) ? { updated_at: iso(now) } : {}), ...r });
    ask = { ...init, body: JSON.stringify(Array.isArray(b) ? b.map(stamp) : stamp(b)) };
  }
  // the stand-in moves a changed row's updated_at on by a clock of its own. Here it is the pinned moment, or for an invoice, which
  // has no such trigger, what the write itself says
  const was = method === 'PATCH' ? new Map((db.tables[table] || []).map((r) => [r, r.updated_at])) : null;
  const r = await pg(url, ask);
  if (was) for (const [row, before] of was) if (row.updated_at !== before) row.updated_at = table === 'presence_invoices' ? JSON.parse(sent).updated_at || before : iso(now);
  return r;
}
export const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const id = (c, k) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${String(k).padStart(12, '0')}`;
let made = 0;
/** The studio, one customer and one deal, from new. `more` puts tables in place of the empty ones, with the ids in hand. */
export function studio(more = () => ({}), t = null) {
  if (t !== null) at(t);
  const k = ++made, x = { SITE: id('a', k), CLIENT: id('b', k), DEAL: id('c', k), PERSON: id('d', k), INV: id('e', k), INV2: id('e', k + 500_000), DOC: id('9', k), REC: id('f', k), WHERE: id('7', k) };
  mail.length = 0; links.clear(); keys.clear(); faults = []; stopAt = null; mailSays = null; stripeSays = null;
  const ago = (d) => iso(now - d * DAY);
  const empty = Object.fromEntries(['presence_agencies', 'presence_agency_clients', 'presence_agency_members', 'presence_appointments', 'presence_approvals', 'presence_contacts', 'presence_contracts', 'presence_customer_agency', 'presence_customer_endings', 'presence_deal_events', 'presence_deal_tasks', 'presence_deals', 'presence_deleted_customers', 'presence_entitlements', 'presence_estimates',
    'presence_expenses', 'presence_form_submissions', 'presence_invoices', 'presence_media', 'presence_money_returns', 'presence_person_events', 'presence_plan_notices', 'presence_project_events', 'presence_project_messages', 'presence_projects', 'presence_proposals', 'presence_publishes', 'presence_recurring_invoices', 'presence_sales_templates', 'presence_service_links', 'presence_support_requests', 'presence_tasks', 'presence_updates', 'email_outbox', 'suppressed_emails'].map((t2) => [t2, []]));
  db.reset({
    ...empty,
    presence_sites: [{ id: x.SITE, client_id: x.CLIENT, status: 'live', edition: 'presence', custom_domain: null }],
    clients: [{ id: x.CLIENT, name: 'Pine Studio', email: 'owner@studio.example', contact_email: null, deleted_at: null }],
    presence_identity: [{ site_id: x.SITE, business_name: 'Pine Studio', email: 'hello@studio.example' }],
    presence_locations: [{ id: x.WHERE, site_id: x.SITE, timezone: 'America/Los_Angeles', address_line1: '1 Pine St', city: 'Burbank', region: 'CA', postal_code: '91502', created_at: ago(300) }],
    presence_settings: [settings(x)],
    presence_contacts: [person(x)], presence_deals: [deal(x)],
    ...more(x),
  });
  return x;
}
export const settings = (x, over = {}) => ({ site_id: x.SITE, invoice_reminders: false, invoice_remind_after_days: 2, invoice_overdue_repeat: false, late_fee_mode: 'off', late_fee_value: 0, late_fee_days: 7, quote_expiry_reminders: false, enquiry_followups: false, enquiry_followup_1_days: 3, enquiry_followup_2_days: 7, ...over });
export const person = (x, over = {}) => ({ id: x.PERSON, site_id: x.SITE, name: 'Jordan Ellis', email: 'jordan@client.example', phone: '', company: '', client_id: null, merged_into: null, deleted_at: null, created_at: iso(now - 90 * DAY), updated_at: iso(now - 90 * DAY), ...over });
export const deal = (x, over = {}) => ({ id: x.DEAL, site_id: x.SITE, title: 'New website', stage: 'won', contact_id: x.PERSON, expected_value_cents: 200000, converted_client_id: null, converted_site_id: null, source: 'manual', source_submission_id: null, retainer: null, deleted_at: null, created_at: iso(now - 60 * DAY), updated_at: iso(now - 60 * DAY), ...over });
export const invoice = (x, over = {}) => ({ id: x.INV, site_id: x.SITE, deal_id: x.DEAL, number: 101, title: 'Second payment', description: 'Second payment', amount_cents: 330000, currency: 'usd', purpose: 'service', status: 'open', ...OPEN, created_by: 'owner@studio.example', created_at: iso(now - 40 * DAY), updated_at: iso(now - 40 * DAY), ...over });
/** The same invoice after it went out: its link, and the day. */
export const sentOn = (day, link = 'https://pay.example/five') => ({ stripe_url: link, stripe_payment_link_id: 'plink_five', first_sent_at: day, updated_at: day });

export const rows = (table) => db.tables[table] || [];
export const inv = (x, which = 'INV') => rows('presence_invoices').find((v) => v.id === x[which]);
export const lines = (period, status = '') => rows('presence_plan_notices').filter((l) => (period instanceof RegExp ? period.test(l.period) : l.period === period) && (!status || l.status === status));
export const events = (k) => rows('presence_deal_events').filter((e) => e.kind === k);
/** The press of somebody signed in as the studio. */
export const me = (x) => ({ kind: 'client', userId: x.WHERE, email: 'owner@studio.example', role: 'client', tenantId: x.CLIENT, jwt: null, requestId: 't' });
export const siteOf = (x) => ({ ...rows('presence_sites').find((s) => s.id === x.SITE) });
export const req = (body, method = 'POST', url = 'https://fn.test/functions/v1/presence/x') => new Request(url, { method, headers: { 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }) });
/** What a press answers. A read that failed is answered 502 at the front door (index.ts); here it is caught the same way. */
export const press = async (fn) => {
  try { const r = await quiet(fn); return { status: r.status, body: await r.json().catch(() => null) }; }
  catch (e) { return e?.name === 'ReadFailed' ? { status: 502, body: { error: 'read_failed', message: e.say || 'We couldn’t load everything we needed just now, so we stopped there. Please try again in a moment.' } } : { status: 500, body: { error: 'threw', message: String(e?.message || e) } }; }
};

/** The first step (or the one `on` names) is run once to count its requests, then again for each of them and each way it can go wrong;
 *  the other steps run with nothing wrong. `check(x, went)` answers '' when all is well, or what is wrong. `went` is false on the run without a
 *  fault. Reads are only tried refused and never answered: for them an answer that is lost is the same. */
export async function everyWay({ seed, steps, check, only = null, ways = ['refused', 'never', 'lost', 'late'], on = 0 }) {
  const play = async (which, how) => {
    n = -1; hit = ''; target = which; kind = how;
    at(steps[0][0]);
    const x = seed();
    for (const [i, [t, f]] of steps.entries()) { at(t); n = i === on ? 0 : -1; await quiet(() => Promise.resolve().then(() => f(x)).catch(() => {})); n = -1; }
    return check(x, which >= 0);
  };
  asked = []; const plain = await play(-1, 'ok'), list = asked; asked = null;
  const bad = plain ? [`with nothing wrong: ${plain}`] : []; let tried = 0;
  for (let i = 0; i < list.length; i++) for (const how of ways) {
    if ((/^GET/.test(list[i]) && (how === 'lost' || how === 'late')) || (only && !only.test(list[i]))) continue;
    tried++;
    const said = await play(i, how);
    if (said) bad.push(`${how}: ${hit.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '#').slice(0, 150)} => ${said}`);
  }
  return { tried, requests: list.length, bad };
}

export function tally() {
  let pass = 0; const failed = [];
  return {
    ok: (name, c, note = '') => { if (c) { pass++; console.log(`PASS  ${name}`); } else { failed.push(name); console.log(`FAIL  ${name} :: ${(typeof note === 'string' ? note : JSON.stringify(note)).slice(0, 1500)}`); } },
    done: () => { if (restore) restore(); console.log(`\n${pass} passed, ${failed.length} failed`); if (failed.length) Deno.exit(1); },
  };
}
