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

// ── what is surely theirs: its deal is with them, or it carries their own name and one more sign (review 2 of Prospects, 2 and C) ──
const NOTES = 'Prospecting find.\nPhone: (818) 555-0123\nWebsite: https://deal-diner.example\nAddress: 1 Main St, Burbank, CA 91501\nTrade: Diner\nFound by searching: diners in Burbank\nAsked for a menu page';
const surely = [
  prospect(21, { business_name: 'Pat Lee Plumbing', phone: '(818) 555-0101', website: 'https://plumb.example', notes: 'Spoke to the owner' }),   // their own name and their phone
  prospect(23, { business_name: 'Deal Diner', phone: '(818) 555-0123', deal_id: DEAL }),   // became their deal
  prospect(24, { business_name: 'PAT LEE, Handyman', website: 'https://www.old-diner.example', deleted_at: at }),   // their name and their website; taken off the list, still kept
  prospect(25, { business_name: 'Nobody Of Theirs', phone: '(213) 555-0177', website: 'https://nobody.example' }),
  prospect(26, { business_name: 'Pat Lee Plumbing', phone: '(818) 555-0101', site_id: OTHER }),
];
const deals = { presence_deals: [{ id: DEAL, site_id: SITE, contact_id: PAT, title: 'Deal Diner', notes: NOTES, source: 'prospecting', stage: 'lead', expected_value_cents: null, converted_client_id: null, deleted_at: null, created_at: at }] };
// the bell's "Overdue: Call back …" is filed under the to-do, not the prospect (review 2, 9)
const overdue = (w) => { w.presence_plan_notices.push(...w.presence_deal_tasks.map((t, i) => ({ id: id(600 + i), site_id: t.site_id, client_id: id(4), kind: 'deal_task_due', status: 'active', period: `dealtask:${t.id}:2026-12-23`, headline: `Overdue: ${t.title}`, created_at: at }))); return w; };
db.reset(overdue(world(surely, deals)));
let f = await find({ contact: PAT });
ok('the look names each business on the Prospects list that goes', ['Pat Lee Plumbing', 'Deal Diner', 'PAT LEE, Handyman'].every((n) => f.d.goes.some((g) => g.includes(n) && /Prospects list/.test(g))) && !JSON.stringify(f.d).includes('Nobody') && names(f.d) === '', JSON.stringify(f.d));
ok('…with its notes, pitch pack and call-backs said', f.d.goes.some((g) => /Pat Lee Plumbing/.test(g) && /notes/.test(g) && /pitch pack/.test(g) && /call-back/.test(g)), JSON.stringify(f.d.goes));
ok('review 2, 13: the deal that stays loses what Prospects wrote in its notes, and the box says what goes and what it keeps', f.d.goes.some((g) => /phone number, website and address/.test(g) && /1 deal/.test(g)) && f.d.kept.some((k) => /^1 deal stays, without them on it/.test(k) && /keeps its title and what you typed in its notes/.test(k)), JSON.stringify(f.d));
ok('review 2, 9: what stays is said: the checks run for a pack, and an older call-back that was never tied to it', f.d.kept.some((k) => /website and AI checks run for/.test(k)) && f.d.kept.some((k) => /call-back/.test(k) && /To-dos/.test(k)), JSON.stringify(f.d.kept));
ok('…and which business Erase again couldn’t find after a restore: the one with no phone number', f.d.kept.some((k) => /PAT LEE, Handyman/.test(k) && !/Plumbing|Deal Diner/.test(k) && /Erase again/.test(k)), JSON.stringify(f.d.kept));
let c = await copy({ contact: PAT });
ok('the copy has them: a spreadsheet, the notes, the call-back, and the whole row', c.status === 200 && /prospects\.csv/.test(c.text) && /Spoke to the owner/.test(c.text) && /Call Pat Lee Plumbing back/.test(c.text) && /Handyman/.test(c.text) && /"prospects": \[/.test(c.text));
ok('…nothing of a business that isn’t theirs, and no pack’s key', !/Nobody Of Theirs/.test(c.text) && !/secret-token/.test(c.text));
ok('…and says none were left out', c.left === '0');
let e = await erase({ contact: PAT, confirm: 'pat@old-diner.example' });
ok('erased: their three go, the other business and the other studio’s stay', e.status === 200 && listed() === 'Nobody Of Theirs|Pat Lee Plumbing' && T('presence_prospects').find((p) => p.business_name === 'Pat Lee Plumbing').site_id === OTHER, listed() + JSON.stringify(e.body));
ok('…with their packs, call-backs and the bell’s notices, and nobody else’s', ['presence_pitch_packs', 'presence_deal_tasks'].every((t) => T(t).length === 2) && T('presence_plan_notices').length === 4, ['presence_pitch_packs', 'presence_deal_tasks', 'presence_plan_notices'].map((t) => T(t).length).join());
ok('review 2, 9: no “Overdue: Call back” with the business’s name is left in the bell', !/Deal Diner|Handyman/.test(JSON.stringify(T('presence_plan_notices'))), JSON.stringify(T('presence_plan_notices')));
const left = T('presence_deals')[0];
ok('review 2, 13: the deal stays with its title and your words, without the phone, website and address', left.title === 'Deal Diner' && left.notes === 'Prospecting find.\nTrade: Diner\nFound by searching: diners in Burbank\nAsked for a menu page', JSON.stringify(left));
ok('…counted on the list of erases, in words', T('presence_erasures')[0]?.counts?.prospects === 3 && /3 businesses on your Prospects list/.test((await out(await E.handleErasures(site, owner, {}))).d.erasures[0].what), JSON.stringify(T('presence_erasures')));

// ── what may be theirs: named, ticked by a person or left ──
const perhaps = [
  prospect(31, { business_name: 'Shared Phone Cafe', phone: '818.555.0101' }),
  prospect(32, { business_name: 'old  diner', phone: '(213) 555-0199' }),
  prospect(33, { business_name: 'Site Match', website: 'https://www.old-diner.example/menu' }),
  prospect(34, { business_name: 'Named In Notes', notes: 'Pat Lee runs it' }),
  prospect(35, { business_name: 'Patio Leeward', notes: 'Compatible leeway' }),
  // review 2, 2: somebody else's business whose notes have Pat's address, and Pat the waiter's employer, by everything but a deal
  prospect(36, { business_name: 'Harbor Fish', phone: '(213) 555-0170', notes: 'Owner is Kim Ray, cell (213) 555-0170. Referred by pat@old-diner.example.' }),
  prospect(37, { business_name: 'Old Diner', phone: '(818) 555-0101', website: 'https://old-diner.example' }),
];
db.reset(world(perhaps));
f = await find({ contact: PAT });
ok('a shared phone, name or website, or their name in its notes, is offered to tick, never taken', names(f.d) === 'Harbor Fish|Named In Notes|Old Diner|Shared Phone Cafe|Site Match|old  diner' && !f.d.goes.some((g) => /Prospects list/.test(g)), JSON.stringify(f.d));
ok('…each says why, and what stays is said', f.d.maybe.prospects.every((x) => x.why) && f.d.kept.some((k) => /6 businesses on your Prospects list may be theirs/.test(k)), JSON.stringify(f.d.kept));
c = await copy({ contact: PAT });
ok('…the copy leaves them out and says how many', c.status === 200 && c.left === '6' && !/Shared Phone Cafe|Site Match|Harbor Fish|Kim Ray/.test(c.text));
ok('…with no empty prospects file in it', !/prospects\.csv/.test(c.text));
c = await copy({ contact: PAT, also: [`p:${id(33)}`, `p:${id(35)}`] });
ok('review 2, 2: ticked, it goes in the copy with its call-back; one never offered can’t be ticked in', c.status === 200 && c.left === '5' && /prospects\.csv/.test(c.text) && /Site Match/.test(c.text) && /Call Site Match back/.test(c.text) && !/Harbor Fish|Patio/.test(c.text), String(c.left));
e = await erase({ contact: PAT, confirm: 'pat@old-diner.example', also: [`p:${id(31)}`, `p:${id(35)}`, `p:${id(33)}`] });
ok('ticked ones go, unticked stay, and one that was never offered can’t be ticked in', e.status === 200 && listed() === 'Harbor Fish|Named In Notes|Old Diner|Patio Leeward|old  diner', listed());

// a record named after its business (one made by "→ Deal") is no person's name: another Old Diner isn't theirs by it
for (const [what, card] of [['made from Prospects', { name: 'Old Diner', company: '', came_in: 'prospect' }], ['named as its company', { name: 'Old Diner', company: 'old diner' }], ['with a deal of the same name', { name: 'Deal Diner', company: '' }], ['with a first name only', { name: 'Pat', company: '' }]]) {
  db.reset(world([prospect(38, { business_name: 'Old Diner Two' }), prospect(39, { business_name: 'Deal Diner Uptown' }), prospect(40, { business_name: 'Pat Diner' })], { ...deals, presence_contacts: [contact(card)] }));
  f = await find({ contact: PAT });
  ok(`review 2, 2: a record ${what} takes no business by its name`, !f.d.goes.some((g) => /Prospects list, with|, on your Prospects list/.test(g)), JSON.stringify(f.d.goes));
}

// ── the name alone is a tick (review 2, C): Kim Lee of Burbank isn't the Kim Lee Nails of Oakland ──
{
  const shops = [
    prospect(61, { business_name: 'Pat Lee Nails', phone: '(510) 555-0161', website: 'https://nails.example', notes: 'Owner’s cell (510) 555-0162', address: '9 Oak St, Oakland, CA 94601' }),
    prospect(62, { business_name: 'Pat Lee’s Diner', phone: '(510) 555-0163' }), prospect(63, { business_name: 'PAT LEE\'S GRILL' }),
    prospect(64, { business_name: 'Pat Lee’s Bakery', website: 'https://old-diner.example/bakery' }),
    prospect(65, { business_name: 'Pat Lee Tiles', notes: 'Write to pat@old-diner.example' }),
    prospect(66, { business_name: 'Pat Lee Paints', address: '12 Elm St, Burbank, CA 91502, USA' }),
    prospect(67, { business_name: 'Pat Lee Roofs', address: '12 Elm St, Fresno, CA 93650, USA' }),
    prospect(68, { business_name: 'Pat Leeson Cars' }),
  ];
  const w = () => world(structuredClone(shops), { presence_contacts: [contact({ address: { street: '12 Elm St', city: 'Burbank', state: 'CA', zip: '91502' } })] });
  db.reset(w());
  f = await find({ contact: PAT });
  ok('review 2, C: the name alone is offered to tick, with its ’s or without', names(f.d) === 'PAT LEE\'S GRILL|Pat Lee Nails|Pat Lee Roofs|Pat Lee’s Diner', JSON.stringify(f.d));
  ok('…and says so', f.d.maybe.prospects.every((x) => x.why === 'it carries their own name'), JSON.stringify(f.d.maybe));
  ok('…with their website, email or address too, it goes by itself', ['Pat Lee’s Bakery', 'Pat Lee Tiles', 'Pat Lee Paints'].every((n) => f.d.goes.some((g) => g.startsWith(n))) && f.d.goes.filter((g) => /Prospects list/.test(g) && !/notes of/.test(g)).length === 3, JSON.stringify(f.d.goes));
  c = await copy({ contact: PAT });
  ok('…the download leaves the ticks out until they are ticked', c.status === 200 && c.left === '4' && /Pat Lee Tiles/.test(c.text) && !/Nails|555-0162|Grill|GRILL|Roofs/.test(c.text), String(c.left));
  e = await erase({ contact: PAT, confirm: 'pat@old-diner.example', also: [`p:${id(62)}`, `p:${id(68)}`] });
  ok('…and an erase leaves them unless ticked', e.status === 200 && listed() === 'PAT LEE\'S GRILL|Pat Lee Nails|Pat Lee Roofs|Pat Leeson Cars', listed());
  // a record typed as a business, no company filled in
  db.reset(world([prospect(69, { business_name: 'Jolly Lube Glendale', phone: '(818) 555-0169', notes: 'Owner’s cell (818) 555-0170' })], { presence_contacts: [contact({ name: 'Jolly Lube', company: '' })] }));
  f = await find({ contact: PAT }); c = await copy({ contact: PAT });
  ok('…a record typed as a business doesn’t take the ones that start like it, nor download their notes', names(f.d) === 'Jolly Lube Glendale' && c.left === '1' && !/555-0170/.test(c.text), JSON.stringify(f.d));
}

// ── an address with no record: the business owner who was only ever written to ──
db.reset(world([prospect(41, { business_name: 'Old Diner', website: 'https://old-diner.example', phone: '(818) 555-0141' }), prospect(42, { business_name: 'Mailer', website: 'https://mail.example' })], { presence_contacts: [] }));
f = await find({ email: 'info@old-diner.example' });
ok('found by the website their address is at: not “nothing is kept”', f.status === 200 && f.d.nothing === false && names(f.d) === 'Old Diner' && f.d.goes.length === 0, JSON.stringify(f.d));
c = await copy({ email: 'info@old-diner.example' });
ok('…the copy, with nothing surely theirs, asks for the tick instead of saying “nothing is kept”', c.status === 404 && /[Tt]ick/.test(c.body.message) && /Prospects list/.test(c.body.message), JSON.stringify(c.body));
c = await copy({ email: 'info@old-diner.example', also: [`p:${id(41)}`] });
ok('…ticked, there is a copy', c.status === 200 && /prospects\.csv/.test(c.text) && c.left === '0', JSON.stringify(c.body));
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
ok('…pressed again, it finishes', e.status === 200 && listed() === 'Nobody Of Theirs|Pat Lee Plumbing' && T('presence_contacts').length === 0, JSON.stringify(e.body));

// ── another business's pitch pack that names theirs (review 2, 8 and 9) ──
for (const onList of [true, false]) {   // on the Prospects list itself, or only found by Google as a rival nearby
  const w = world([prospect(51, { business_name: 'Rival Grill' }), ...(onList ? [prospect(37, { business_name: 'Old Diner', phone: '(818) 555-0101' })] : [])]);
  w.presence_pitch_packs[0].pieces.rivals = [{ name: 'Old Diner', domain: 'old-diner.example', summary: {} }];
  db.reset(w);
  f = await find({ contact: PAT });
  const it = f.d.maybe.packs || [];
  ok(`${onList ? 'on the list' : 'not on the list'}: a pack for another business that names theirs is offered to tick`, it.length === 1 && it[0].id === id(200) && it[0].for === 'Rival Grill' && it[0].names === 'Old Diner', JSON.stringify(f.d.maybe));
  ok('…and it’s said that a rebuild may bring the name back from Google', f.d.kept.some((k) => /1 pitch pack/.test(k) && /names? (it|them|theirs)/.test(k) && /Google/.test(k) && /back/.test(k)), JSON.stringify(f.d.kept));
  e = await erase({ contact: PAT, confirm: 'pat@old-diner.example' });
  ok('…left alone, it stays', e.status === 200 && T('presence_pitch_packs').length === w.presence_pitch_packs.length);
  db.reset(structuredClone(w));
  e = await erase({ contact: PAT, confirm: 'pat@old-diner.example', also: [`k:${id(200)}`, `k:${id(201)}`] });
  ok('…ticked, that pack goes, and nothing else of the other business does', e.status === 200 && !T('presence_pitch_packs').some((k) => k.id === id(200)) && T('presence_pitch_packs').length === (onList ? 1 : 0) && listed().includes('Rival Grill') && T('presence_deal_tasks').some((t) => /Rival Grill/.test(t.title)), JSON.stringify(e.body));
  ok('…with the bell’s word that they looked at it, and it is counted', !T('presence_plan_notices').some((n) => n.period === `pack:${id(51)}`) && /1 pitch pack/.test((await out(await E.handleErasures(site, owner, {}))).d.erasures[0].what), JSON.stringify(T('presence_erasures')));
}

const passed = results.filter(Boolean).length;
console.log(`${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
