// ── Builder item 871: "Erase this person" and "Download what we keep" know the Prospects list ──
//   deno run --allow-read --allow-env --allow-net tests/presence/prospects_privacy_871_test.mjs
// A business owner the studio wrote to first is on that list and nowhere else. The real handlers on
// the in-memory PostgREST: what is surely theirs goes and is in the copy; what may be is named and
// left unless it is ticked; a failed read stops everything; another studio's list is never touched.
// Every name is made up.
Deno.env.set('LINK_SECRET', 'test-link-secret-871');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-21T18:00:00Z');
const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const SITE = id(1), OTHER = id(2), PAT = id(11), DEAL = id(12);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: id(3), email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': SITE } });
const T = (t) => db.tables[t] || [];
const E = await import('../../supabase/functions/presence/routes/erase_person.ts');
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); if (!p) console.log(`FAIL  ${n}${note ? ' : ' + note : ''}`); };

const site = { id: SITE, client_id: id(4), status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: id(3), email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const at = '2026-12-01T10:00:00Z';
const prospect = (n, o = {}) => ({ id: id(n), site_id: SITE, business_name: `Business ${n}`, phone: null, website: null, address: '1 Main St, Burbank, CA 91501', industry: 'Diner', site_health: 'dated', site_reason: 'phone', score: 65, status: 'Contacted', search_query: 'diners in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: at, updated_at: at, deleted_at: null, ...o });
const contact = (o = {}) => ({ id: PAT, site_id: SITE, name: 'Pat Lee', email: 'pat@old-diner.example', phone: '(818) 555-0101', company: 'Old Diner', client_id: null, merged_into: null, deleted_at: null, created_at: at, ...o });
const world = (prospects, more = {}) => ({
  presence_sites: [{ id: SITE, client_id: id(4) }, { id: OTHER, client_id: id(5) }], presence_identity: [{ site_id: SITE, business_name: 'Harbor Studio' }],
  presence_contacts: [contact()], presence_prospects: prospects,
  presence_pitch_packs: prospects.map((p, i) => ({ id: id(200 + i), site_id: p.site_id, prospect_id: p.id, token: `secret-token-${i}-aaaaaaaaaaaaaaaa`, status: 'ready', views: 2, last_viewed_at: at, built_at: at, created_at: at, pieces: { you: { summary: { label: 'Needs work' } }, rivals: [], ai: null } })),
  presence_deal_tasks: prospects.map((p, i) => ({ id: id(300 + i), site_id: p.site_id, prospect_id: p.id, contact_id: null, title: `Call ${p.business_name} back`, due_date: '2026-12-23', status: 'open', deleted_at: null, created_at: at })),
  presence_plan_notices: prospects.map((p, i) => ({ id: id(400 + i), site_id: p.site_id, kind: 'pack_looked', period: `pack:${p.id}`, created_at: at })),
  presence_person_emails: [], presence_form_submissions: [], presence_deleted_rows: [], presence_appointments: [], presence_reviews: [], presence_sent_emails: [], presence_inbound_held: [], presence_broadcast_sends: [],
  presence_support_requests: [], presence_support_messages: [], email_outbox: [], presence_deleted_customers: [], presence_person_events: [], presence_deals: [], presence_invoices: [], presence_deal_events: [], presence_contracts: [],
  presence_sales_ai: [], presence_customer_time: [], presence_testimonials: [], presence_google_reviews: [], presence_erasures: [], presence_projects: [], presence_sign_evidence: [], survey_responses: [], presence_service_links: [], clients: [], ...more,
});
const req = (path, method = 'GET', b) => new Request(`https://x.test${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) });
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const out = async (r) => ({ status: r.status, d: (await r.clone().json().catch(() => ({}))).data, body: await r.clone().json().catch(() => ({})) });
const find = (who, s = site) => quiet(async () => out(await E.handlePeopleFind(req('/people/find', 'POST', who), s, owner, {})));
const erase = (b) => quiet(async () => out(await E.handlePeopleErase(req('/people/erase', 'POST', b), 'POST', site, owner, {})));
async function copy(who) {
  const r = await quiet(() => E.handlePeopleCopy(req('/people/data', 'POST', who), 'POST', site, owner, {}));
  const text = r.ok ? new TextDecoder().decode(new Uint8Array(await r.clone().arrayBuffer())) : '';
  return { status: r.status, text, left: r.headers.get('X-DDS-Maybe-Prospects'), body: r.ok ? null : await r.json() };
}
const names = (d) => (d?.maybe?.prospects || []).map((x) => x.name).sort().join('|');
const listed = () => T('presence_prospects').map((p) => p.business_name).sort().join('|');

// ── what is surely theirs ──
const surely = [
  prospect(21, { business_name: 'Old Diner', phone: '+1 818-555-0101', website: 'https://old-diner.example', notes: 'Spoke to the owner' }),   // name and phone
  prospect(22, { business_name: 'Harbor Fish', notes: 'Write to PAT@old-diner.example, not the shop' }),   // their address in the notes
  prospect(23, { business_name: 'Deal Diner', deal_id: DEAL }),   // became their deal
  prospect(24, { business_name: 'Removed Diner', phone: '(818) 555-0101', notes: 'pat@old-diner.example', deleted_at: at }),   // taken off the list, still kept
  prospect(25, { business_name: 'Nobody Of Theirs', phone: '(213) 555-0177', website: 'https://nobody.example' }),
  prospect(26, { business_name: 'Old Diner', phone: '(818) 555-0101', site_id: OTHER }),
];
const deals = { presence_deals: [{ id: DEAL, site_id: SITE, contact_id: PAT, title: 'Deal Diner', stage: 'lead', expected_value_cents: null, converted_client_id: null, deleted_at: null, created_at: at }] };
db.reset(world(surely, deals));
let f = await find({ contact: PAT });
ok('the look names each business on the Prospects list that goes', ['Old Diner', 'Harbor Fish', 'Deal Diner', 'Removed Diner'].every((n) => f.d.goes.some((g) => g.includes(n) && /Prospects list/.test(g))) && !JSON.stringify(f.d).includes('Nobody'), JSON.stringify(f.d));
ok('…with its notes, pitch pack and call-backs said', f.d.goes.some((g) => /Old Diner/.test(g) && /notes/.test(g) && /pitch pack/.test(g) && /call-back/.test(g)), JSON.stringify(f.d.goes));
let c = await copy({ contact: PAT });
ok('the copy has them: a spreadsheet, the notes, the call-back, and the whole row', c.status === 200 && /prospects\.csv/.test(c.text) && /Spoke to the owner/.test(c.text) && /Call Old Diner back/.test(c.text) && /Harbor Fish/.test(c.text) && /"prospects": \[/.test(c.text));
ok('…nothing of a business that isn’t theirs, and no pack’s key', !/Nobody Of Theirs/.test(c.text) && !/secret-token/.test(c.text));
ok('…and says none were left out', c.left === '0');
let e = await erase({ contact: PAT, confirm: 'pat@old-diner.example' });
ok('erased: their four go, the other business and the other studio’s stay', e.status === 200 && listed() === 'Nobody Of Theirs|Old Diner' && T('presence_prospects').find((p) => p.business_name === 'Old Diner').site_id === OTHER, listed() + JSON.stringify(e.body));
ok('…with their packs, call-backs and the bell’s notices, and nobody else’s', ['presence_pitch_packs', 'presence_deal_tasks', 'presence_plan_notices'].every((t) => T(t).length === 2), ['presence_pitch_packs', 'presence_deal_tasks', 'presence_plan_notices'].map((t) => T(t).length).join());
ok('…counted on the list of erases, in words', T('presence_erasures')[0]?.counts?.prospects === 4 && /4 businesses on your Prospects list/.test((await out(await E.handleErasures(site, owner, {}))).d.erasures[0].what), JSON.stringify(T('presence_erasures')));

// ── what may be theirs: named, ticked by a person or left ──
const perhaps = [
  prospect(31, { business_name: 'Shared Phone Cafe', phone: '818.555.0101' }),
  prospect(32, { business_name: 'old  diner', phone: '(213) 555-0199' }),
  prospect(33, { business_name: 'Site Match', website: 'https://www.old-diner.example/menu' }),
  prospect(34, { business_name: 'Named In Notes', notes: 'Pat Lee runs it' }),
  prospect(35, { business_name: 'Patio Leeward', notes: 'Compatible leeway' }),
];
db.reset(world(perhaps));
f = await find({ contact: PAT });
ok('a shared phone, name or website, or their name in its notes, is offered to tick, never taken', names(f.d) === 'Named In Notes|Shared Phone Cafe|Site Match|old  diner' && !f.d.goes.some((g) => /Prospects list/.test(g)), JSON.stringify(f.d));
ok('…each says why, and what stays is said', f.d.maybe.prospects.every((x) => x.why) && f.d.kept.some((k) => /4 businesses on your Prospects list may be theirs/.test(k)), JSON.stringify(f.d.kept));
c = await copy({ contact: PAT });
ok('…the copy leaves them out and says how many', c.status === 200 && c.left === '4' && !/Shared Phone Cafe|Site Match/.test(c.text));
ok('…with no empty prospects file in it', !/prospects\.csv/.test(c.text));
e = await erase({ contact: PAT, confirm: 'pat@old-diner.example', also: [`p:${id(31)}`, `p:${id(35)}`, `p:${id(33)}`] });
ok('ticked ones go, unticked stay, and one that was never offered can’t be ticked in', e.status === 200 && listed() === 'Named In Notes|Patio Leeward|old  diner', listed());

// ── an address with no record: the business owner who was only ever written to ──
db.reset(world([prospect(41, { business_name: 'Old Diner', website: 'https://old-diner.example', phone: '(818) 555-0141' }), prospect(42, { business_name: 'Mailer', website: 'https://mail.example' })], { presence_contacts: [] }));
f = await find({ email: 'info@old-diner.example' });
ok('found by the website their address is at: not “nothing is kept”', f.status === 200 && f.d.nothing === false && names(f.d) === 'Old Diner' && f.d.goes.length === 0, JSON.stringify(f.d));
c = await copy({ email: 'info@old-diner.example' });
ok('…the copy, with nothing surely theirs, says where to look instead of “nothing is kept”', c.status === 404 && /Prospects list/.test(c.body.message), JSON.stringify(c.body));
e = await erase({ email: 'info@old-diner.example', confirm: 'info@old-diner.example' });
ok('…erasing with nothing ticked erases nothing and asks', e.status === 400 && T('presence_prospects').length === 2 && T('presence_erasures').length === 0 && /[Tt]ick/.test(e.body.message), JSON.stringify(e.body));
const kept = structuredClone(db.tables);
e = await erase({ email: 'info@old-diner.example', confirm: 'info@old-diner.example', also: [`p:${id(41)}`] });
ok('…ticked, it goes', e.status === 200 && listed() === 'Mailer', JSON.stringify(e.body));
f = await find({ email: 'info@old-diner.example' });
ok('…and then nothing is kept', f.d.nothing === true);
ok('an address nobody knows still finds nothing', (await find({ email: 'who@else.example' })).d.nothing === true);
db.reset(world([prospect(43, { business_name: 'Page Only', website: 'https://www.facebook.com/pageonly' }), prospect(44, { business_name: 'Two', website: 'https://example.co.uk' })], { presence_contacts: [] }));
ok('a page on a shared host is nobody’s own website, and neither is a longer or shorter one', (await find({ email: 'x@facebook.com' })).d.nothing === true && (await find({ email: 'x@co.uk' })).d.nothing === true);

// ── Erase again, after a restore ──
const line = { id: id(500), site_id: SITE, erased_at: '2026-12-21T19:00:00Z', erased_by: 'owner@studio.test', counts: {}, marks: (await import('../../supabase/functions/presence/lib/person_copy.ts')).eraseMarks(SITE, ['info@old-diner.example'], '(818) 555-0141') };
{ // the erase above kept the business's phone among its fingerprints
  db.reset(kept); await erase({ email: 'info@old-diner.example', confirm: 'info@old-diner.example', also: [`p:${id(41)}`] });
  const l = T('presence_erasures')[0]; ok('an erase that took a prospect keeps a fingerprint of its phone, and no number', l && l.marks.length === 2 && !JSON.stringify(l).includes('5550141') && !JSON.stringify(l).includes('555-0141'), JSON.stringify(l));
}
db.reset({ ...structuredClone(kept), presence_erasures: [line] });
db.tables.presence_prospects.push(prospect(45, { business_name: 'Came After', phone: '(818) 555-0141', created_at: '2026-12-21T20:00:00Z' }));
let a = await quiet(async () => out(await E.handleEraseAgain(req('/x'), 'GET', site, owner, line.id, {})));
ok('Erase again names the business a restore brought back, to tick, and not one kept since', a.d.found === 1 && /Old Diner/.test(a.d.people[0].who) && a.d.people[0].how === 'phone' && /Prospects list/.test(a.d.people[0].what), JSON.stringify(a.body));
a = await quiet(async () => out(await E.handleEraseAgain(req('/x', 'POST', { confirm: 'erase', people: [a.d.people[0].id] }), 'POST', site, owner, line.id, {})));
ok('…ticked, it goes again', a.status === 200 && listed() === 'Came After|Mailer', listed() + JSON.stringify(a.body));

// ── failures ──
db.reset(world(surely, deals)); db.fail.add('presence_prospects');
ok('a Prospects list that can’t be read stops the look, the copy and the erase', (await find({ contact: PAT })).status === 502 && (await copy({ contact: PAT })).status === 502 && (await erase({ contact: PAT, confirm: 'pat@old-diner.example' })).status === 502);
db.fail.delete('presence_prospects');
ok('…and nothing went', T('presence_contacts').length === 1 && T('presence_prospects').length === surely.length);
const real = globalThis.fetch;
globalThis.fetch = async (u, i = {}) => (i.method === 'DELETE' && String(u).includes('/presence_prospects') ? new Response('{}', { status: 500 }) : real(u, i));
e = await erase({ contact: PAT, confirm: 'pat@old-diner.example' }); globalThis.fetch = real;
ok('a step that fails is named, and the person’s record is still here to try again from', e.status === 502 && /Prospects list/.test(e.body.message) && T('presence_contacts').length === 1, JSON.stringify(e.body));
e = await erase({ contact: PAT, confirm: 'pat@old-diner.example' });
ok('…pressed again, it finishes', e.status === 200 && listed() === 'Nobody Of Theirs|Old Diner' && T('presence_contacts').length === 0, JSON.stringify(e.body));

// ── another business's pitch pack that names theirs ──
db.reset(world([surely[0], prospect(51, { business_name: 'Rival Grill' })]));
db.tables.presence_pitch_packs[1].pieces.rivals = [{ name: 'Old Diner', domain: 'old-diner.example', summary: {} }];
f = await find({ contact: PAT });
ok('a pack made for another business that names theirs stays, and is said', f.d.kept.some((k) => /1 pitch pack/.test(k) && /names? (it|them|theirs)/.test(k)), JSON.stringify(f.d.kept));

const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
