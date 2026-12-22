// ── One person who has everything: the join of builder 794, 863, 871 and sales 199 ──
//   deno run --allow-read --allow-env --allow-net tests/presence/erase_one_person_all_test.mjs
// Notes on time logged, survey answers and the Prospects list were each added to "Erase this person" and
// "Download what we keep" on a branch of its own, on the same lines. This walks one person who has a record,
// a message, a booking, an email, notes, answers and prospects at once: all of it is named, all of it is in
// the copy, all of it goes and is counted, and nobody else's does. Then each kind alone is never "nothing is
// kept", and a read or a step that fails, for any kind, loses nothing. Every name is made up.
Deno.env.set('LINK_SECRET', 'test-link-secret-join');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z');
const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const SITE = id(1), OTHER = id(2), PAT = id(11), SAM = id(12), DINER = id(21), CAFE = id(22), PROJ = id(31);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: id(3), email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });
const T = (t) => db.tables[t] || [];
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); if (!p) console.log(`FAIL  ${n}${note ? ' : ' + note : ''}`); };
const site = { id: SITE, client_id: id(4), status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id(3), email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const at = '2026-12-01T10:00:00Z', EMAIL = 'pat@old-diner.example', NOT = 'sam@pine-cafe.example';
const time = (n, customer, note) => ({ id: id(n), site_id: SITE, customer_client_id: customer, minutes: 30, day: '2026-12-02', note, made_by: null, created_at: at, updated_at: at });
const answer = (n, client, words) => ({ id: n, client_id: client, client_name: '', client_email: null, message: `Rating: 5/5\n\nWhat worked: ${words}\n\nImprove: \n\nQuote: \n\nTestimonial consent: no`, created_at: '2026-12-10T00:00:00Z' });
const prospect = (n, o) => ({ id: id(n), site_id: SITE, business_name: '', phone: null, website: null, address: '1 Main St', industry: 'Diner', site_health: 'dated', site_reason: 'phone', score: 65, status: 'Contacted', search_query: 'diners', source: 'Google Maps', notes: null, deal_id: null, site_checked_at: at, created_at: at, updated_at: at, deleted_at: null, ...o });
const contact = (cid, name, email, client, phone) => ({ id: cid, site_id: SITE, name, email, phone, company: '', client_id: client, merged_into: null, deleted_at: null, created_at: at });
// each table with Pat's row (`mine`) and somebody else's
const mine = {
  presence_contacts: [contact(PAT, 'Pat Lee', EMAIL, DINER, '(818) 555-0101')],
  presence_form_submissions: [{ id: id(41), site_id: SITE, name: 'Pat Lee', email: EMAIL, phone: '', form_kind: 'contact', status: 'new', fields: {}, message: 'Pat asked about menus', deleted_at: null, created_at: at }],
  presence_appointments: [{ id: id(42), site_id: SITE, customer_email: EMAIL, customer_name: 'Pat Lee', customer_phone: '', status: 'confirmed', starts_at: at, ends_at: at, created_at: at }],
  presence_customer_time: [time(43, DINER, 'Pat menus call')],
  survey_responses: [answer(1, DINER, 'Pat liked the menus')],
  presence_prospects: [prospect(44, { business_name: 'Pat Lee Catering', phone: '(818) 555-0101', notes: `Wrote to ${EMAIL}` })],
  presence_pitch_packs: [{ id: id(45), site_id: SITE, prospect_id: id(44), token: 'secret-token-aaaaaaaaaaaaaaaaaaaa', status: 'ready', views: 1, pieces: {}, built_at: at, created_at: at }],
  presence_deal_tasks: [{ id: id(46), site_id: SITE, prospect_id: id(44), contact_id: null, title: 'Call Pat Lee Catering back', due_date: '2026-12-23', status: 'open', deleted_at: null, created_at: at }],
};
const theirs = {
  presence_contacts: [contact(SAM, 'Sam Roe', NOT, CAFE, '(213) 555-0177')],
  presence_form_submissions: [{ id: id(51), site_id: SITE, name: 'Sam Roe', email: NOT, phone: '', form_kind: 'contact', status: 'new', fields: {}, message: 'Sam asked', deleted_at: null, created_at: at }],
  presence_appointments: [{ id: id(52), site_id: SITE, customer_email: NOT, customer_name: 'Sam Roe', customer_phone: '', status: 'confirmed', starts_at: at, ends_at: at, created_at: at }],
  presence_customer_time: [time(53, CAFE, 'Sam call'), time(58, CAFE, 'Lunch with Mrs. Lee')],   // the second may be about Pat
  survey_responses: [answer(2, CAFE, 'Sam liked it')],
  presence_prospects: [prospect(54, { business_name: 'Pine Cafe', phone: '(213) 555-0177' }), prospect(59, { business_name: 'Shared Phone Bar', phone: '818-555-0101' })],   // the second may be Pat's
  presence_pitch_packs: [{ id: id(55), site_id: SITE, prospect_id: id(54), token: 'other-token-aaaaaaaaaaaaaaaaaaaa', status: 'ready', views: 0, pieces: {}, built_at: at, created_at: at }],
  presence_deal_tasks: [{ id: id(56), site_id: SITE, prospect_id: id(54), contact_id: null, title: 'Call Pine Cafe back', due_date: '2026-12-23', status: 'open', deleted_at: null, created_at: at }],
};
const KINDS = Object.keys(mine);
const EMPTY = ['presence_person_emails', 'presence_deleted_rows', 'presence_reviews', 'presence_sent_emails', 'presence_inbound_held', 'presence_broadcast_sends', 'presence_support_requests', 'presence_support_messages', 'email_outbox',
  'presence_deleted_customers', 'presence_person_events', 'presence_deals', 'presence_invoices', 'presence_deal_events', 'presence_contracts', 'presence_sales_ai', 'presence_testimonials', 'presence_google_reviews', 'presence_erasures', 'presence_sign_evidence', 'presence_plan_notices'];
const world = (kinds = KINDS, others = true) => structuredClone({
  ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  presence_sites: [{ id: SITE, client_id: id(4) }, { id: OTHER, client_id: id(5) }], presence_identity: [{ site_id: SITE, business_name: 'Harbor Studio' }],
  clients: [{ id: DINER, name: 'Old Diner', email: EMAIL }, { id: CAFE, name: 'Pine Cafe', email: NOT }],
  presence_projects: [{ id: PROJ, site_id: SITE, client_id: DINER, name: 'Diner website', created_at: at }, { id: id(32), site_id: SITE, client_id: CAFE, name: 'Cafe website', created_at: at }],
  presence_service_links: [{ id: id(33), agency_site_id: SITE, project_id: PROJ, customer_client_id: DINER, customer_site_id: null, status: 'active', created_at: at }, { id: id(34), agency_site_id: SITE, project_id: id(32), customer_client_id: CAFE, customer_site_id: null, status: 'active', created_at: at }],
  presence_project_events: [],
  // whoever asks is on this studio's team: only its team reads the notes on time logged (sales item 199, second read)
  presence_agencies: [{ id: id(6), status: 'active', home_site_id: SITE, name: 'Harbor Studio' }],
  presence_agency_members: [{ id: id(7), agency_id: id(6), user_id: id(3), role: 'owner', email: 'owner@studio.test', display_name: '', status: 'active', created_at: at }],
  ...Object.fromEntries(KINDS.map((t) => [t, [...(kinds.includes(t) ? mine[t] : []), ...(others ? theirs[t] : [])]])),
});
const req = (path, method = 'GET', b) => new Request(`https://x.test${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) });
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const out = async (r) => { const b = await r.clone().json().catch(() => ({})); return { status: r.status, d: b.data, body: b }; };
const find = (who) => quiet(async () => out(await E.handlePeopleFind(req('/people/find', 'POST', who), site, owner, {})));
const erase = (b) => quiet(async () => out(await E.handlePeopleErase(req('/people/erase', 'POST', b), 'POST', site, owner, {})));
const copy = async (who) => {
  const r = await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', who), 'POST', site, owner, {}));
  return { status: r.status, text: r.ok ? new TextDecoder().decode(new Uint8Array(await r.clone().arrayBuffer())) : '', notes: r.headers.get('X-DDS-Maybe-Notes'), shops: r.headers.get('X-DDS-Maybe-Prospects') };
};
const left = () => Object.fromEntries(KINDS.map((t) => [t, has(t).map((r) => r.id).join()]));
// an erased note leaves the time itself: the row with no words on it is the customer's, not the person's
const has = (t) => T(t).filter((r) => t !== 'presence_customer_time' || r.note);
const whole = (t) => [...mine[t], ...theirs[t]].map((r) => r.id).join();
const others = (t) => theirs[t].map((r) => r.id).join();

// ── all of it at once ──
db.reset(world());
const f = await find({ contact: PAT });
const goes = (f.d?.goes || []).join('\n');
for (const [what, re] of [['their record', /their record here/], ['the message', /1 message/], ['the booking', /1 booking/], ['the note on time', /1 note on time logged/], ['the survey answer', /1 answer to your project survey/], ['the prospect with its pack and call-back', /Pat Lee Catering, on your Prospects list, with your notes on it, its pitch pack and its call-backs/]]) ok(`the look names ${what}`, re.test(goes), goes);
ok('…offers the note and the business that may be theirs, each in its own list', f.d?.maybe?.time?.length === 1 && f.d.maybe.prospects?.length === 1 && f.d.maybe.prospects[0].name === 'Shared Phone Bar', JSON.stringify(f.d?.maybe));
const c = await copy({ contact: PAT });
for (const w of ['Pat asked about menus', 'Pat menus call', 'Pat liked the menus', 'Call Pat Lee Catering back', 'prospects.csv', 'survey-answers.csv', 'bookings.csv']) ok(`the copy holds “${w}”`, c.text.includes(w));
ok('…nothing of anybody else’s, no pack’s key, and it says one of each was left out', !/Sam |sam@pine|Pine Cafe back|secret-token|Shared Phone Bar|Mrs\. Lee/.test(c.text) && c.notes === '1' && c.shops === '1', JSON.stringify([c.notes, c.shops]));
const e = await erase({ contact: PAT, confirm: EMAIL });
for (const t of KINDS) ok(`erased: ${t} keeps everybody else’s and only that`, e.status === 200 && has(t).map((r) => r.id).join() === others(t), JSON.stringify([e.body, left()]));
ok('…and the time itself is still logged, without its note', T('presence_customer_time').length === 3 && T('presence_customer_time').every((r) => r.minutes === 30));
const n = T('presence_erasures')[0]?.counts || {};
ok('…each kind counted', n.record === 1 && n.enquiries === 1 && n.bookings === 1 && n.time_notes === 1 && n.survey_answers === 1 && n.prospects === 1, JSON.stringify(n));
const said = (await out(await E.handleErasures(site, owner, {}))).d?.erasures?.[0]?.what || '';
ok('…and said in words on the list of erases', /1 message/.test(said) && /1 note on time logged/.test(said) && /1 project survey answer/.test(said) && /1 business on your Prospects list/.test(said), said);
ok('afterwards their address finds nothing sure', (await find({ email: EMAIL })).d?.goes?.length === 0);

// ── with both ticks ──
db.reset(world());
await erase({ contact: PAT, confirm: EMAIL, also: [`n:${id(58)}`, `p:${id(59)}`] });
ok('ticked, the note and the business go too, and nothing else does', !has('presence_customer_time').some((r) => r.id === id(58)) && !T('presence_prospects').some((r) => r.id === id(59)) && has('presence_customer_time').length === 1 && T('presence_prospects').length === 1);

// ── each kind alone, with no record: never “nothing is kept” ──
for (const t of ['presence_form_submissions', 'presence_appointments', 'presence_customer_time', 'survey_responses', 'presence_prospects']) {
  const w = world([t], false);
  if (t === 'presence_customer_time') w[t][0].note = `Wrote to ${EMAIL}`;
  db.reset(w);
  // an address alone never makes a business on the Prospects list theirs: it is named, and there once it is ticked
  const tick = t === 'presence_prospects' ? { also: [`p:${id(44)}`] } : {};
  const only = await find({ email: EMAIL }), zip = await copy({ email: EMAIL, ...tick });
  ok(`only ${t}: found, and there is a copy`, only.d?.nothing === false && (tick.also ? only.d.goes.length === 0 && only.d.maybe.prospects.length === 1 : only.d.goes.length > 1) && zip.status === 200, JSON.stringify([only.body, zip.status]));
  const gone = await erase({ email: EMAIL, confirm: EMAIL, ...tick });
  ok(`…and it can be erased`, gone.status === 200 && has(t).length === 0, JSON.stringify(gone.body));
}

// ── failures, kind by kind ──
for (const t of KINDS.filter((x) => x !== 'presence_deal_tasks')) {
  db.reset(world()); db.fail.add(t);
  const r = await erase({ contact: PAT, confirm: EMAIL }); db.fail.delete(t);
  ok(`${t} can’t be read: nothing goes`, r.status >= 500 && KINDS.every((k) => has(k).map((x) => x.id).join() === whole(k)), JSON.stringify([r.status, left()]));
}
const real = globalThis.fetch;
for (const t of ['presence_customer_time', 'survey_responses', 'presence_prospects']) {
  db.reset(world());
  globalThis.fetch = async (u, i = {}) => (i.method !== undefined && ['DELETE', 'PATCH'].includes(i.method) && String(u).includes(`/${t}?`) ? new Response('{}', { status: 500 }) : real(u, i));
  const r = await erase({ contact: PAT, confirm: EMAIL }); globalThis.fetch = real;
  ok(`${t} won’t go: it says so, and their record is still here to try from`, r.status >= 500 && T('presence_contacts').length === 2, JSON.stringify(r.body));
  const again = await erase({ contact: PAT, confirm: EMAIL });
  ok('…pressed again, all of it goes', again.status === 200 && KINDS.every((k) => has(k).length === theirs[k].length), JSON.stringify([again.body, left()]));
}

const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
