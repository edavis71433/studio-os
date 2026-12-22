// ── Prospects — the lead list (Semrush review, sales item 112): the real routes ──
// Find businesses (Google Places faked), score each with a quick look at their
// website (fetch faked), tick-to-save with dedupe, "→ Deal" once, a first-email
// draft that is only ever WORDS (this surface sends nothing), and the CSV export.
// Real handlers against the shared in-memory PostgREST; all names made up.
//   deno run --allow-read --allow-env --allow-net tests/presence/prospects_routes_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock();   // the call-backs hold calendar dates
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('1'), OWNER = uuid('2'), U = uuid('3');
const db = installFakePostgrest({ users: { 'jwt-owner': { id: U, email: 'owner@example.com' } }, ownSite: { 'jwt-owner': SITE } });

// the outside world: Google Places answers; anything else outside is recorded
const pg = globalThis.fetch;
let placesCalls = [], placesAnswer = null, outside = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'places.googleapis.com') {
    placesCalls.push(JSON.parse(String(init.body || '{}')));
    return new Response(JSON.stringify(placesAnswer || { places: [] }), { status: placesAnswer?.error ? 500 : 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.hostname !== 'db.test') { outside.push(`${(init.method || 'GET').toUpperCase()} ${u.hostname}`); return new Response('{}', { status: 404 }); }
  return pg(url, init);
};
const PX = await import('../../supabase/functions/presence/routes/prospects.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const cors = {};
const site = { id: SITE, client_id: OWNER, status: 'live', edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-owner' } });
const res = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const kept = () => (db.tables.presence_prospects || []).filter((p) => !p.deleted_at);
const world = () => { db.reset({ presence_sites: [{ id: SITE, client_id: OWNER }], presence_identity: [{ site_id: SITE, business_name: 'Davis Digital Studio' }] }); placesCalls = []; outside = []; placesAnswer = null; };

// the quick look is faked per-URL: what each prospect's site looks like
PX.quickDeps.fetchPage = async (url) => {
  if (url.includes('down.example')) return null;
  if (url.includes('plain.example')) return url.startsWith('https:') ? null : { ok: true, status: 200, url: 'http://plain.example/', html: '<html><head><title>Hi</title><meta name="viewport" content="width=device-width"></head></html>' };
  if (url.includes('moved.example')) return { ok: true, status: 200, url: 'https://moved.example/', html: '<html><head><title>Hi</title><meta name="viewport" content="width=device-width"></head></html>' };
  if (url.includes('robotpage.example')) return { ok: true, status: 202, html: '<html><head><meta http-equiv="refresh" content="0"></head></html>' };
  if (url.includes('old-diner.example')) return { ok: true, status: 200, html: '<html><body>Welcome to our diner</body></html>' };
  return { ok: true, status: 200, html: '<html><head><title>Hi</title><meta name="viewport" content="width=device-width"></head></html>' };
};

// ═══ without a key, it says so plainly ═══
{
  world(); Deno.env.delete('PLACES_KEY');
  const r = await res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'plumbers', town: 'Burbank' }), site, owner, cors));
  ok('no key: places_not_configured, a plain sentence, nothing saved', r.status === 200 && r.body.error === 'places_not_configured' && /isn’t switched on/.test(r.body.message) && kept().length === 0);
  ok('no key: Google was never called', placesCalls.length === 0);
}

Deno.env.set('PLACES_KEY', 'places-key-for-tests');

// ═══ sales item 354: a search's fresh look is kept on the business already saved ═══
{
  const day = '2026-10-01T00:00:00.000Z', nowIso = () => new Date().toISOString().slice(0, 10);
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
  const row = (n, o) => ({ id: id(n), site_id: SITE, business_name: `Saved ${n}`, phone: null, website: null, address: null, industry: 'Plumber', site_health: 'unknown', site_reason: '', score: 50, site_checked_at: day, status: 'Contacted', search_query: 'first search', source: 'Google Maps', notes: 'Spoke to Pat', deal_id: null, deleted_at: null, created_at: day, updated_at: day, ...o });
  const place = (name, websiteUri, phone = '(818) 555-0199') => ({ displayName: { text: name }, websiteUri, nationalPhoneNumber: phone, formattedAddress: '9 New St, Burbank, CA 91501', primaryTypeDisplayName: { text: 'Contractor' } });
  const of = (n) => db.tables.presence_prospects.find((x) => x.id === id(n));
  const search = async () => res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'plumbers', town: 'Burbank' }), site, owner, cors));
  world();
  const OTHER = uuid('9');
  db.tables.presence_prospects = [
    row(1, { website: 'http://www.works.example/', site_health: 'unreachable', score: 85, site_reason: null }),
    row(2, { website: 'https://robotpage.example', site_health: 'decent', score: 30 }),
    row(3, { website: 'https://down.example', site_health: 'dated', score: 65, site_reason: 'phone' }),
    row(4, { business_name: 'Twin Plumbing', website: 'https://first-twin.example', site_health: 'dated', score: 65, site_reason: 'phone' }),
    row(5, { business_name: 'New Site Plumbing', phone: '+1 818-555-0105', site_health: 'no_website', score: 95 }),
    row(6, { website: 'https://works.example', site_health: 'unreachable', score: 85, deleted_at: day }),
    row(7, { website: 'https://works.example', site_health: 'unreachable', score: 85, site_id: OTHER }),
    row(8, { business_name: 'Same Name Plumbing', phone: '(818) 555-0108', site_health: 'no_website', score: 95 }),
    row(9, { website: 'https://old-diner.example', site_health: 'decent', score: 30 }),
  ];
  const before = structuredClone(db.tables.presence_prospects);
  placesAnswer = { places: [place('Works Plumbing', 'https://works.example/?utm_source=google'), place('Robot Plumbing', 'https://robotpage.example/'), place('Down Plumbing', 'https://down.example'), place('Twin Plumbing', 'https://second-twin.example'), place('New Site Plumbing', 'https://new-site.example', '(818) 555-0105'), place('Same Name Plumbing', 'https://elsewhere.example', '(213) 555-0177'), place('Old Diner', 'https://old-diner.example/')] };
  const r = await search();
  ok('354: the saved row takes a fresh look: label, score, reason and the day', of(1).site_health === 'decent' && of(1).score === 30 && of(1).site_reason === '' && String(of(1).site_checked_at).slice(0, 10) === nowIso(), JSON.stringify(of(1)));
  ok('354: …for the worse too, with why', of(9).site_health === 'dated' && of(9).score === 65 && /phone/.test(of(9).site_reason), JSON.stringify(of(9)));
  const typed = ({ site_health, score, site_reason, site_checked_at, updated_at, ...rest }) => JSON.stringify(rest);
  ok('354: …and nothing else on it moves: status, notes, name, phone, address, the search it came from', [1, 9].every((n) => typed(of(n)) === typed(before[n - 1])));
  ok('354: a look that couldn’t check leaves a good one as it was, day and all', JSON.stringify(of(2)) === JSON.stringify(before[1]));
  ok('354: …so does one that wouldn’t open today', JSON.stringify(of(3)) === JSON.stringify(before[2]));
  ok('354: a business of the same name at another website is another website: not touched', JSON.stringify(of(4)) === JSON.stringify(before[3]) && JSON.stringify(of(8)) === JSON.stringify(before[7]));
  ok('354: one saved without a website, same name and phone, has one now: the row takes it with its look', of(5).website === 'https://new-site.example' && of(5).site_health === 'decent' && of(5).notes === 'Spoke to Pat', JSON.stringify(of(5)));
  ok('354: a removed row and another studio’s are left alone', JSON.stringify(of(6)) === JSON.stringify(before[5]) && JSON.stringify(of(7)) === JSON.stringify(before[6]));
  ok('354: the page is told which rows changed, in words', JSON.stringify((r.body.data.updated || []).map((x) => [x.id, x.health_word]).sort()) === JSON.stringify([[id(1), 'Website looks fine'], [id(5), 'Website looks fine'], [id(9), of(9) && r.body.data.finds.find((f) => f.business_name === 'Old Diner').health_word]]), JSON.stringify(r.body.data.updated));
  ok('354: the search itself still adds no business', db.tables.presence_prospects.length === before.length);
  // review 2 of Prospects, 10: Toast, DoorDash and the like give every business a page at one address
  db.tables.presence_prospects = [row(1, { business_name: 'Joe’s Diner', website: 'https://www.toasttab.com/local/order/joes-diner', site_health: 'decent', score: 30 }), row(2, { business_name: 'Old Name Diner', website: 'https://old-diner.example/', site_health: 'decent', score: 30 }), row(3, { business_name: 'Joe’s Grill', website: 'https://joesgrill.example/about', site_health: 'unreachable', score: 85, site_reason: null })];
  const joe = JSON.stringify(of(1));
  placesAnswer = { places: [place('Bob’s Diner', 'https://www.toasttab.com/local/order/bobs-old-diner.example'), place('New Name Diner', 'https://old-diner.example/?utm_source=google'), place('JOE’S GRILL', 'https://joesgrill.example/')] };
  const toast = (await search()).body.data;
  ok('review 2, 10: another business’s page on the same ordering site never changes this one’s look', JSON.stringify(of(1)) === joe, JSON.stringify(of(1)));
  ok('…the same page is the same business, whatever Google calls it now', of(2).site_health === 'dated', JSON.stringify(of(2)));
  ok('…and the same name at the same address is too, on another page', of(3).site_health === 'decent', JSON.stringify(of(3)));
  ok('…Bob isn’t “already saved” because Joe is, and can be saved', toast.finds.find((f) => f.business_name === 'Bob’s Diner').already_saved === false && toast.finds.filter((f) => f.already_saved).length === 2 && (await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: toast.finds }), site, owner, cors))).body.data.saved.map((p) => p.business_name).join() === 'Bob’s Diner', JSON.stringify(toast.finds));
  db.tables.presence_prospects = [row(1, { website: 'https://works.example', site_health: 'unreachable', score: 85 })];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, i = {}) => (i.method === 'PATCH' ? new Response('{}', { status: 500 }) : realFetch(u, i));
  const failed = await search(); globalThis.fetch = realFetch;
  ok('354: a save that fails doesn’t lose the search, and isn’t called updated', failed.status === 200 && failed.body.data.found > 0 && (failed.body.data.updated || []).length === 0 && of(1).site_health === 'unreachable');
  // a label from before the fix heals when the list is opened, with no Google search
  db.tables.presence_prospects = [row(1, { website: 'https://works.example', site_health: 'unreachable', score: 85, site_reason: null, site_checked_at: null })];
  placesCalls = [];
  await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors);
  for (let i = 0; i < 50 && of(1).site_health !== 'decent'; i++) await new Promise((d) => setTimeout(d, 5));
  ok('354: an old “Site not working” is looked at again when the list opens, and no search is paid for', of(1).site_health === 'decent' && !!of(1).site_checked_at && placesCalls.length === 0, JSON.stringify(of(1)));
  // the email draft's look: kept, and the page is given the row
  db.tables.presence_prospects = [row(1, { website: 'https://works.example', site_health: 'unreachable', score: 85 })];
  const d = await res(await PX.handleProspectDraft(req('POST', `/sales/prospects/${id(1)}/draft`, {}), site, owner, id(1), cors));
  ok('354: a draft’s fresh look is kept with its day, and comes back for the list', of(1).site_health === 'decent' && String(of(1).site_checked_at).slice(0, 10) === nowIso() && d.body.data.updated?.[0]?.health_word === 'Website looks fine' && of(1).notes === 'Spoke to Pat', JSON.stringify(d.body.data.updated));
}

// ═══ discover: search, quick-score, sort warmest first ═══
{
  world();
  placesAnswer = { places: [
    { displayName: { text: 'Old Diner' }, websiteUri: 'https://old-diner.example', nationalPhoneNumber: '(818) 555-0101', formattedAddress: '1 Main St, Burbank, CA 91501', primaryTypeDisplayName: { text: 'Diner' } },
    { displayName: { text: 'Fresh Fades Barbershop' }, nationalPhoneNumber: '(818) 555-0102', formattedAddress: '2 Main St, Burbank, CA 91501', primaryTypeDisplayName: { text: 'Barber shop' } },
    { displayName: { text: 'Shiny Dental' }, websiteUri: 'https://shiny-dental.example', formattedAddress: '3 Main St, Burbank, CA 91501' },
    { displayName: { text: 'Broken Site Plumbing' }, websiteUri: 'https://down.example' },
  ] };
  const r = await res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'plumbers', town: 'Burbank' }), site, owner, cors));
  const f = r.body.data.finds;
  ok('discover answers every find with the words the page shows', r.status === 200 && r.body.data.found === 4 && f.every((x) => x.business_name && x.health_word));
  ok('the search Google ran is "<trade> in <town>"', placesCalls[0]?.textQuery === 'plumbers in Burbank');
  ok('no website scores highest, then a dead site, then a dated one, then a decent one',
    f[0].business_name === 'Fresh Fades Barbershop' && f[0].site_health === 'no_website' && f[0].score === 95
    && f[1].business_name === 'Broken Site Plumbing' && f[1].site_health === 'unreachable'
    && f[2].business_name === 'Old Diner' && f[2].site_health === 'dated'
    && f[3].business_name === 'Shiny Dental' && f[3].site_health === 'decent', JSON.stringify(f.map((x) => [x.business_name, x.site_health])));
  ok('discover saves nothing by itself', kept().length === 0);
  const short = await res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'p', town: '' }), site, owner, cors));
  ok('a one-letter search is refused with an example', short.status === 422 && /plumbers/.test(short.body.message));
}

// ═══ save the ticked ones; the same business never lands twice ═══
{
  const r = await res(await PX.handleProspects(req('POST', '/sales/prospects', { query: 'plumbers in Burbank', prospects: [
    { business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'no_website', score: 95 },
    { business_name: 'Old Diner', website: 'https://old-diner.example', site_health: 'dated', score: 65 },
  ] }), site, owner, cors));
  ok('two ticked finds are saved with the search that found them', r.status === 201 && r.body.data.saved.length === 2 && kept().length === 2 && kept()[0].search_query === 'plumbers in Burbank');
  const again = await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: [
    { business_name: 'FRESH FADES barbershop!' },
    { business_name: 'The Old Diner Co', website: 'https://www.old-diner.example/menu' },
    { business_name: 'Brand New Bakery', site_health: 'nonsense', score: 400 },
  ] }), site, owner, cors));
  ok('the same name and the same website host are skipped; a new one lands', again.body.data.saved.length === 1 && again.body.data.skipped === 2 && kept().length === 3);
  const bakery = kept().find((p) => p.business_name === 'Brand New Bakery');
  ok('nonsense health and score are not stored as sent', bakery.site_health === 'unknown' && bakery.score === 100);   // 400 clamps to the scale's top
  const empty = await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: [] }), site, owner, cors));
  ok('saving nothing says to tick something', empty.status === 422 && /Tick at least one/.test(empty.body.message));
  const list = await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors));
  ok('the list reads back warmest first with plain words', list.status === 200 && list.body.data.length === 3 && list.body.data[0].health_word === 'No website');
}

// ═══ status, notes, and off the list ═══
{
  const id = kept().find((p) => p.business_name === 'Old Diner').id;
  const r = await res(await PX.handleProspect(req('PATCH', `/sales/prospects/${id}`, { status: 'Contacted', notes: 'Called, spoke to the owner.' }), site, owner, id, cors));
  ok('a prospect can be marked Contacted with a note', r.status === 200 && r.body.data.status === 'Contacted' && r.body.data.notes === 'Called, spoke to the owner.');
  const bad = await res(await PX.handleProspect(req('PATCH', `/sales/prospects/${id}`, { status: 'Lost' }), site, owner, id, cors));
  ok('a made-up status is refused', bad.status === 422);
  const gone = await res(await PX.handleProspect(req('DELETE', `/sales/prospects/${id}`), site, owner, id, cors));
  ok('off the list is soft: the row keeps its history, the list forgets it', gone.status === 200 && kept().length === 2 && (db.tables.presence_prospects || []).length === 3);
  const missing = await res(await PX.handleProspect(req('PATCH', `/sales/prospects/${id}`, { status: 'New' }), site, owner, id, cors));
  ok('a removed prospect is not found again', missing.status === 404);
}

// ═══ "→ Deal": once, with the facts along ═══
{
  const p = kept().find((x) => x.business_name === 'Fresh Fades Barbershop');
  const r = await res(await PX.handleProspectConvert(req('POST', `/sales/prospects/${p.id}/convert`), site, owner, p.id, cors));
  const deal = (db.tables.presence_deals || [])[0];
  ok('the deal starts at lead, named for the business, with the facts in its notes', r.status === 201 && deal && deal.stage === 'lead' && deal.title === 'Fresh Fades Barbershop' && /No website/.test(deal.notes) && /\(818\) 555-0102/.test(deal.notes) && deal.source === 'prospecting');
  ok('the prospect remembers its deal and reads In pipeline', kept().find((x) => x.id === p.id).deal_id === deal.id && kept().find((x) => x.id === p.id).status === 'In pipeline');
  const again = await res(await PX.handleProspectConvert(req('POST', `/sales/prospects/${p.id}/convert`), site, owner, p.id, cors));
  ok('a second “→ Deal” returns the same deal, never a twin', again.status === 200 && again.body.already_converted === true && (db.tables.presence_deals || []).length === 1);
  // sales item 119: the deal is WITH someone — the business as a contact, with its phone and address
  const contacts = (db.tables.presence_contacts || []).filter((c) => !c.deleted_at);
  const c = contacts[0];
  ok('item 119: “→ Deal” makes the contact too, and the deal is with them', contacts.length === 1 && deal.contact_id === c.id && r.body.contact && r.body.contact.id === c.id && r.body.contact.reused === false, JSON.stringify({ contacts, deal }));
  ok('item 119: the contact carries the business’s name, phone and address in parts', c.name === 'Fresh Fades Barbershop' && c.phone === '(818) 555-0102' && c.address && c.address.city === 'Burbank' && c.address.state === 'CA' && c.address.zip === '91501' && c.address.street === '2 Main St', JSON.stringify(c));
  ok('item 119: and says where it came from, and that there’s no website', /Found on Prospects by searching “plumbers in Burbank”/.test(c.notes) && /No website found/.test(c.notes) && c.email === '');
  ok('item 119: a second “→ Deal” makes no second contact', (db.tables.presence_contacts || []).length === 1);
}

// ═══ item 119: a contact already holding the phone number is used, not doubled ═══
{
  const before = (db.tables.presence_contacts || []).length;
  db.tables.presence_contacts.push({ id: uuid('9'), site_id: SITE, name: 'Bakery front desk', email: 'desk@bakery.example', phone: '+1 818-555-0177', company: 'Brand New Bakery', notes: '', deleted_at: null });
  const sd = kept().find((x) => x.business_name === 'Brand New Bakery');
  db.tables.presence_prospects.find((x) => x.id === sd.id).phone = '(818) 555-0177';
  const r = await res(await PX.handleProspectConvert(req('POST', `/sales/prospects/${sd.id}/convert`), site, owner, sd.id, cors));
  const deal = (db.tables.presence_deals || []).find((d) => d.title === 'Brand New Bakery');
  ok('item 119: the same number (written another way) links the contact already there', r.status === 201 && deal && deal.contact_id === uuid('9') && r.body.contact.reused === true && (db.tables.presence_contacts || []).length === before + 1, JSON.stringify(r.body));
}

// ═══ item 119: a contact that won't save starts no deal ═══
{
  const p2 = { id: uuid('a'), site_id: SITE, business_name: 'Quiet Cafe', phone: null, website: null, address: null, industry: null, site_health: 'no_website', score: 95, status: 'New', search_query: null, deleted_at: null, deal_id: null };
  db.tables.presence_prospects.push(p2);
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/presence_contacts') && (init.method || 'GET') === 'POST') return new Response(JSON.stringify({ message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    return real(url, init);
  };
  const dealsBefore = (db.tables.presence_deals || []).length;
  const r = await res(await PX.handleProspectConvert(req('POST', `/sales/prospects/${p2.id}/convert`), site, owner, p2.id, cors));
  globalThis.fetch = real;
  ok('item 119: no contact, no deal — and the page is told plainly', r.status === 502 && /contact didn’t save/.test(r.body.message) && (db.tables.presence_deals || []).length === dealsBefore);
}

// ═══ the draft is words, never a send ═══
{
  const p = kept().find((x) => x.business_name === 'Fresh Fades Barbershop');
  outside = [];
  const r = await res(await PX.handleProspectDraft(req('POST', `/sales/prospects/${p.id}/draft`), site, owner, p.id, cors));
  ok('the draft names the business, the studio, and the gap', r.status === 200 && /Fresh Fades Barbershop/.test(r.body.data.body) && /Davis Digital Studio/.test(r.body.data.body) && /couldn’t find a website/.test(r.body.data.body));
  ok('the draft says it was not sent, and nothing left the building', r.body.data.sent === false && outside.length === 0);
  // item 119: Google's addresses end with the country; the draft's town is the town all the same
  db.tables.presence_prospects.find((x) => x.id === p.id).address = '2 Main St, Burbank, CA 91501, USA';
  const g = await res(await PX.handleProspectDraft(req('POST', `/sales/prospects/${p.id}/draft`), site, owner, p.id, cors));
  ok('item 119: the draft reads Burbank from Google’s address, and claims nothing about where the studio is', /while looking at businesses in Burbank\./.test(g.body.data.body) && !/here in/.test(g.body.data.body), g.body.data.body);
  const src = Deno.readTextFileSync(new URL('../../supabase/functions/presence/routes/prospects.ts', import.meta.url));
  ok('tripwire: the prospects routes import no email sender at all', !/sendEmail|resend|broadcast/i.test(src.replace(/\/\/[^\n]*/g, '')));
}

// ═══ export: one CSV, warmest first ═══
{
  const r = await PX.handleProspectsExport(site, owner, cors);
  const text = await r.text();
  ok('the export is a CSV named prospects.csv', r.status === 200 && /text\/csv/.test(r.headers.get('Content-Type')) && /prospects\.csv/.test(r.headers.get('Content-Disposition')));
  ok('it carries the header and the kept rows, with plain words for their site', /Business,Phone,Website/.test(text) && /Fresh Fades Barbershop/.test(text) && /No website/.test(text) && !/Old Diner/.test(text));
}

// ═══ before APPLY-0148 the page says so, plainly ═══
{
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('presence_prospects')) return new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find the table' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return real(url, init);
  };
  const r = await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors));
  ok('before the database update, the list answers 503 with a plain sentence', r.status === 503 && /one-time database update/.test(r.body.message));
  globalThis.fetch = real;
}

// ═══ sales item 255: a first email Eric could send as it is ═══
{
  const DASH = /[-\u2010-\u2015\u2212]/;
  const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const P = uuid('b');
  const real = globalThis.fetch;
  let asks = [], reply = '';
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.anthropic.com/')) { asks.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ content: [{ type: 'text', text: reply }], stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 120 } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    if (u.includes('/rpc/tool_spend_today')) return new Response('0', { status: 200, headers: { 'Content-Type': 'application/json' } });
    return real(url, init);
  };
  const seed = (over = {}, pack = null, setting = null) => db.reset({
    presence_sites: [{ id: SITE, client_id: OWNER }], presence_identity: [{ site_id: SITE, business_name: 'Harbor Web Studio' }],
    presence_prospects: [{ id: P, site_id: SITE, business_name: 'Old Diner', phone: null, website: 'https://old-diner.example', address: '1 Main St, Burbank, CA 91501, USA', industry: 'Diner', site_health: 'dated', site_reason: 'phone', score: 65, status: 'New', deleted_at: null, deal_id: null, ...over }],
    presence_pitch_packs: pack ? [{ id: uuid('c'), site_id: SITE, prospect_id: P, token: TOKEN, status: 'ready', built_at: new Date().toISOString(), ...pack }] : [],
    presence_sales_templates: setting ? [{ id: 'g', site_id: SITE, kind: 'proposal', name: '__sales_goal_ai__', title: '', body: JSON.stringify(setting), deleted_at: null, updated_at: '2026-12-01T00:00:00Z' }] : [],
    presence_sales_ai: [],
  });
  const draft = async () => { const r = await res(await PX.handleProspectDraft(req('POST', `/sales/prospects/${P}/draft`), site, owner, P, cors, 'jwt-owner')); return { ...r, d: r.body?.data || {}, notes: (r.body?.data?.notes || []).join(' ') }; };
  const pieces = (issues, rivals = 2) => ({ pieces: { you: { name: 'Old Diner', domain: 'old-diner.example', summary: { overall: 41, label: 'Needs work', top_issues: issues } }, rivals: [{ name: 'A', summary: { overall: 80 } }, { name: 'B', summary: { overall: 70 } }].slice(0, rivals), ai: null } });
  const FINDS = ['Your phone number can’t be tapped to call', 'No robots.txt file', 'Images slow the first view — on a mobile-friendly page', 'A fourth thing'];

  seed({}, pieces(FINDS));
  let r = await draft();
  ok('255: it opens with a full greeting', r.d.body.startsWith('Hi there,\n\n'), r.d.body);
  ok('255: it names the pack’s own findings, three at most, in plain words', /1\. Your phone number can’t be tapped to call\n2\. Your site has no robots\.txt, the short file Google reads first\n3\. Images slow the first view, on a mobile friendly page\n/.test(r.d.body) && !/fourth/.test(r.d.body), r.d.body);
  ok('255: it carries the preview’s full link', r.d.body.includes(`https://app.davisdigitalstudio.com/pitch.html?t=${TOKEN}`) && /beside two other businesses nearby/.test(r.d.body));
  ok('255: no dash of any kind in the subject or the email', !DASH.test(r.d.subject) && !DASH.test(r.d.body), r.d.subject + r.d.body);
  ok('255: the subject counts what it names, and there is no score', r.d.subject === 'Three things about your website' && !/41|out of 100/.test(r.d.body));
  ok('255: with a pack, nothing says one is missing', r.d.needs_pack === false && !/no pitch pack/.test(r.notes) && r.d.sent === false);
  seed({}, { ...pieces(FINDS), built_at: new Date(Date.now() - 40 * 86400000).toISOString() });
  ok('255: an old pack says to rebuild before sending', /more than 30 days old/.test((await draft()).notes));
  // review of this branch, 6: a pack built today can carry a website check from a month ago
  const aged = (days, built) => { const x = pieces(FINDS); x.pieces.you.summary.checked_at = new Date(Date.now() - days * 86400000).toISOString(); return { ...x, built_at: new Date(Date.now() - built * 86400000).toISOString() }; };
  seed({}, aged(31, 2));
  ok('review 6: the 30 days count from when their website was checked, not when the pack was finished', /more than 30 days old/.test((await draft()).notes));
  seed({}, aged(29, 1));
  ok('…and a check inside them says nothing', !/30 days old/.test((await draft()).notes));
  seed({ business_name: 'Cea-Lo Grill', address: '1 Main St, Winston-Salem, NC 27101, USA' }, pieces(FINDS.slice(0, 1), 0));
  r = await draft();
  ok('255: a name with a dash in it is left out, never misspelled', !DASH.test(r.d.body + r.d.subject) && !/Cea|Winston/.test(r.d.body) && /came across your business\./.test(r.d.body) && !/beside/.test(r.d.body), r.d.body);

  // no pack: it says so, and says only what the quick look saw today
  seed();
  r = await draft();
  ok('255: with no pack it says so and offers one, and the email has no link', r.d.needs_pack === true && /no pitch pack for them yet/.test(r.notes) && !/http|pitch\.html/.test(r.d.body), r.notes);
  ok('255: …and says only what the look found', /isn’t set up for phones/.test(r.d.body) && !/Not secure/.test(r.d.body) && !DASH.test(r.d.body), r.d.body);
  seed({ website: 'https://shiny.example' });
  r = await draft();
  ok('255: a website since fixed is not called broken: the look is made again, and kept', !/stood out|phones/.test(r.d.body) && db.tables.presence_prospects[0].site_health === 'decent', r.d.body);
  seed({ website: null, site_health: 'no_website', site_reason: '' }, { pieces: { you: { why: 'no_site', summary: null }, rivals: [], ai: null } });
  r = await draft();
  ok('255: no website: said as it is, with the pack’s link', /couldn’t find a website for Old Diner/.test(r.d.body) && r.d.body.includes(TOKEN) && !/stood out/.test(r.d.body), r.d.body);
  // the second read, E: a website found after the pack was made
  seed({ website: 'https://shiny.example', site_health: 'decent', site_reason: '' }, { pieces: { you: { why: 'no_site', domain: null, summary: null }, rivals: [{ name: 'A', summary: { overall: 80 } }], ai: null } });
  r = await draft();
  ok('E: a pack made before their website was found is never linked: its page says they have none', /I had a look at your website\./.test(r.d.body) && !/http|pitch\.html|beside/.test(r.d.body), r.d.body);
  ok('…and the studio is told to rebuild it, with no button to make a second', /made before we found their website/.test(r.notes) && /Press Rebuild/.test(r.notes) && r.d.needs_pack === false, r.notes);
  seed({ website: 'https://www.facebook.com/olddiner', site_health: 'no_website', site_reason: '' }, { pieces: { you: { why: 'no_site', domain: null, summary: null }, rivals: [], ai: null } });
  r = await draft();
  ok('…a page on Facebook is no website found since: the pack still says it right, and is linked', r.d.body.includes(TOKEN) && /couldn’t find a website/.test(r.d.body), r.d.body);
  // a robot check today says nothing about the site: the row keeps what was known, the email claims none of it
  const kept = () => { const x = db.tables.presence_prospects[0]; return [x.site_health, x.site_reason, x.score].join('|'); };
  seed({ website: 'https://robotpage.example' });
  r = await draft();
  ok('255: a look that couldn’t tell keeps what was known (pressing Draft turned “Not made for phones” into “Not checked”)', kept() === 'dated|phone|65', kept());
  ok('255: …and the email claims nothing that couldn’t be seen today', r.status === 200 && r.d.body.startsWith('Hi there,') && !/stood out|phones|secure|title|couldn’t find|load/.test(r.d.body), r.d.body);
  seed({ website: 'https://robotpage.example', site_health: 'unreachable', site_reason: null, score: 85 });
  r = await draft();
  ok('255: a site kept as not loading that answers a robot check did answer: “Not checked” from now on', kept() === 'unknown||50' && !/load/.test(r.d.body), kept() + r.d.body);
  // review of this branch, 4: today's failed look never goes over an earlier good one, and the email says nothing of it
  seed({ website: 'https://down.example' });
  r = await draft();
  ok('review 4: a site seen before that won’t open today keeps what was seen, and the email doesn’t say it wouldn’t load', kept() === 'dated|phone|65' && !/load|stood out|phones/.test(r.d.body + r.d.subject), kept() + r.d.body);
  seed({ website: 'https://down.example', site_health: 'unknown', site_reason: '', score: 50 });
  r = await draft();
  ok('…one never seen working, that can’t be opened twice over, is said to not load', kept() === 'unreachable||85' && /wouldn’t load for me/.test(r.d.body), kept() + r.d.body);
  // the pack can't be read: not "no pack"
  seed({}, pieces(FINDS)); db.fail.add('presence_pitch_packs');
  ok('255: a pack that couldn’t be read is never “no pack yet”', (await draft()).status === 502);
  db.fail.delete('presence_pitch_packs');

  // "How I write"
  Deno.env.set('ANTHROPIC_KEY', 'test-key'); Deno.env.set('DAILY_SPEND_CAP_USD', '10');
  seed({}, pieces(FINDS), { ai_on: true, writing: 'Short and warm. Sign off as Sam.' });
  reply = 'Hi there,\n\nHope the week is treating you well — a quick hello from me.\n\n[[WHO]]\n\n[[FOUND]]\n\n[[OFFER]]\n\nTake care,\nSam';
  asks = []; r = await draft();
  ok('255: with “How I write” saved, the words around the facts follow it', asks.length === 1 && asks[0].system.includes('Short and warm. Sign off as Sam.') && /treating you well, a quick hello/.test(r.d.body) && /\nSam$/.test(r.d.body) && /How I write/.test(r.notes), r.d.body);
  ok('255: …and the findings and the link go in word for word, with no dashes', /1\. Your phone number can’t be tapped to call/.test(r.d.body) && r.d.body.includes(TOKEN) && !DASH.test(r.d.body) && !/\[\[/.test(r.d.body));
  ok('review 7: so do who is writing and what is offered: every fact sentence is our own', /I’m writing from Harbor Web Studio\. We build and look after websites for small businesses, and I came across Old Diner while looking at businesses in Burbank\./.test(r.d.body) && /It’s free and yours to keep\. If you’d like a hand with any of it, just reply to this email\./.test(r.d.body), r.d.body);
  ok('255: the press is written down like every other', (db.tables.presence_sales_ai || []).length === 1 && db.tables.presence_sales_ai[0].subject === `prospect:${P}`);
  const say = (x) => reply.replace('Take care,', `${x}\n\nTake care,`);
  const good = reply;
  for (const [what, bad] of [['drops the findings', good.replace('[[FOUND]]', '')], ['drops the offer and its link', good.replace('[[OFFER]]', '')], ['drops who is writing', good.replace('[[WHO]]', '')], ['puts words on a marker’s line', good.replace('[[FOUND]]', 'Sadly: [[FOUND]]')],
    ['makes up a number', say('You lose 40 customers')], ['adds an address', say('See www.other.example')],
    // review of this branch, 7: claims with no digit in them, the reviewer's own words first
    ['says something of their website', say('Your website is slow and most people leave before it opens.')], ['says something of our record', say('We have helped over fifty restaurants.')],
    ['says it another way', say('Folks give up waiting for it to open.')], ['counts in words', say('It takes a dozen seconds.')], ['praises us', say('Our team is award winning and trusted all over town.')], ['promises', say('You will get more calls, guaranteed.')], ['speaks of their customers', say('Your customers deserve better.')], ['praises them', say('Your diner is a gem, loved the photos.')], ['says who we are', say('I run a small studio near you.')]]) {
    seed({}, pieces(FINDS), { ai_on: true, writing: 'Short.' }); reply = bad; r = await draft();
    ok(`255: AI help that ${what} is not used: the plain email stands`, /^Hi there,\n\nI’m writing from Harbor Web Studio/.test(r.d.body) && /All the best,\nHarbor Web Studio$/.test(r.d.body) && /plain version/.test(r.notes), r.d.body);
  }
  asks = []; seed({}, pieces(FINDS), { ai_on: false, writing: 'Short.' }); r = await draft();
  ok('255: AI help off: nothing is asked, and it says why', asks.length === 0 && /AI help is off/.test(r.notes));
  asks = []; seed({}, pieces(FINDS), { ai_on: true, writing: '' }); r = await draft();
  ok('255: nothing saved under “How I write”: nothing asked, nothing said', asks.length === 0 && !/How I write/.test(r.notes));
  globalThis.fetch = real;
}

// ═══ sales item 255: the reason in words, never a number ═══
{
  const look = (u) => PX.quickSiteLook(u);
  ok('255: the look keeps why', (await look('https://old-diner.example')).reason === 'phone,no_title' && (await look('http://plain.example')).reason === 'insecure', JSON.stringify(await look('https://old-diner.example')));
  ok('255: a Google listing at http:// that moves on to https:// is not “Not secure” (every plumber read “Dated site 65”)', (await look('http://moved.example')).health === 'decent');
  ok('255: a robot check that answers “ok” says nothing about the site', (await look('https://robotpage.example')).health === 'unknown');
  world();
  placesAnswer = { places: [{ displayName: { text: 'Old Diner' }, websiteUri: 'https://old-diner.example' }, { displayName: { text: 'Fresh Fades' } }] };
  const f = (await res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'diners', town: 'Burbank' }), site, owner, cors))).body.data.finds;
  ok('255: the search says the reason in words, warmest first', f[0].health_word === 'No website' && f[1].health_word === 'Not made for phones, no page title', JSON.stringify(f));
  await PX.handleProspects(req('POST', '/sales/prospects', { prospects: f }), site, owner, cors);
  let list = (await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors))).body.data;
  ok('255: …and the saved list says the same', list.map((p) => p.health_word).join('|') === 'No website|Not made for phones, no page title', JSON.stringify(list));
  // a row saved before the reason was kept is looked at again
  const old = db.tables.presence_prospects.find((p) => p.business_name === 'Old Diner'); old.site_reason = null;
  list = (await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors))).body.data;
  ok('255: a row from before says it plainly, and is looked at again for next time', list[1].health_word === 'Website needs work' && old.site_reason === 'phone,no_title', JSON.stringify(old));
  // ten that only ever answer a robot check, ahead of one that can be read: each gets one turn, then the next in line
  db.tables.presence_prospects = [...Array(10)].map((_, i) => ({ ...old, id: crypto.randomUUID(), business_name: `Robot ${i}`, website: `https://robotpage.example/${i}`, site_reason: null, score: 65 })).concat({ ...old, id: crypto.randomUUID(), business_name: 'Last Diner', site_reason: null, score: 60 });
  const visit = async () => { await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors); return db.tables.presence_prospects; };
  let all = await visit();
  ok('255: opening the list keeps what was known about a robot-checked site, and doesn’t ask it again', all.slice(0, 10).every((p) => p.site_health === 'dated' && p.score === 65 && p.site_reason === '') && all[10].site_reason === null, JSON.stringify(all.map((p) => [p.site_health, p.site_reason, p.score])));
  all = await visit();
  ok('255: …so the next visit reaches the ones behind them', all[10].site_reason === 'phone,no_title', JSON.stringify(all[10]));
  db.tables.presence_prospects = [old];
  const csv = await (await PX.handleProspectsExport(site, owner, cors)).text();
  ok('255: the download has the words and no score', !/Score|\b65\b|\b95\b/.test(csv) && /Not made for phones/.test(csv), csv);
}

// ═══ review of this branch, 9: packs that couldn't be read are not "no packs" ═══
{
  world();
  const id = uuid('9');
  db.tables.presence_prospects = [{ id, site_id: SITE, business_name: 'Old Diner', website: null, site_health: 'no_website', site_reason: '', score: 95, status: 'New', deleted_at: null, created_at: '2026-12-01T00:00:00Z' }];
  db.tables.presence_pitch_packs = [{ id: uuid('8'), site_id: SITE, prospect_id: id, token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', status: 'ready', pieces: {}, views: 1, last_viewed_at: null }];
  const list = async () => (await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors))).body;
  let l = await list();
  ok('9: read as ever, nothing is said to be unread', l.packs_unread === false && l.data[0].pack_status === 'ready');
  db.fail.add('presence_pitch_packs'); l = await list(); db.fail.delete('presence_pitch_packs');
  ok('9: a failed read says the packs couldn’t be read, on the list and on the row', l.packs_unread === true && l.data[0].pack_status === 'unread' && l.data[0].pack_url === null, JSON.stringify(l));
}

// ═══ sales item 354: true words about a stranger's website ═══
{
  const was = PX.quickDeps.fetchPage;
  PX.quickDeps.fetchPage = async (url) => url.includes('robot.example') ? { ok: false, status: 403, html: 'Just a moment…' } : url.includes('busy.example') ? { ok: false, status: 429, html: '' } : url.includes('broken.example') ? { ok: false, status: 503, html: '' } : was(url);
  const robot = await PX.quickSiteLook('https://robot.example');
  ok('354: a site behind a robot check (403) is "Not checked", never "Site not working"', robot.health === 'unknown', JSON.stringify(robot));
  ok('354: 429 too', (await PX.quickSiteLook('https://busy.example')).health === 'unknown');
  ok('354: a failed connection, twice, is "not working"', (await PX.quickSiteLook('https://down.example')).health === 'unreachable' && (await PX.quickSiteLook('http://down.example')).health === 'unreachable');
  // review of this branch, 4: one 404, 406 or 503 to a robot says nothing about what a person sees
  for (const status of [404, 406, 410, 500, 503, 0]) {
    PX.quickDeps.fetchPage = async (url) => ({ ok: false, status, html: '<html><head><title>Error</title></head><body>No</body></html>', url });
    const l = await PX.quickSiteLook('https://answered.example');
    ok(`review 4: an answer of ${status || 'nothing in time'} means it couldn’t be checked`, l.health === 'unknown', JSON.stringify(l));
  }
  // review of this branch, 5: a robot check that answers 200 with a title, a front page that only forwards, http and https
  const PAGE = '<html><head><title>Joe the plumber</title><meta name="viewport" content="width=device-width"></head><body><p>Plumbing in town since we were kids.</p><a href="/about">About</a></body></html>';
  const OLD_PAGE = '<html><head><title>Joe the plumber</title></head><body><p>Plumbing in town since we were kids.</p><a href="/about">About</a></body></html>';
  const asked = [];
  const pages = (map) => { asked.length = 0; PX.quickDeps.fetchPage = async (url) => { asked.push(url); const x = map[url]; return x === undefined ? null : typeof x === 'string' ? { ok: true, status: 200, html: x, url } : { ok: true, status: 200, url, ...x }; }; };
  const lk = async (u) => { const l = await PX.quickSiteLook(u); return `${l.health}|${l.reason || ''}`; };
  for (const [what, html] of [['Cloudflare’s', '<html><head><title>Just a moment...</title></head><body><script src="/x.js"></script></body></html>'], ['a host’s', '<html><head><title>One moment, please...</title></head><body><script>setTimeout(function(){location.reload()},5000)</script></body></html>'], ['a “not a robot”', '<html><head><title>Robot Challenge Screen</title></head><body><form><p>Checking your browser before you go on</p></form></body></html>'], ['a nameless one, all script', '<html><head><title>joe.example</title></head><body><script src="/check.js"></script><noscript>Turn on JavaScript</noscript></body></html>']]) {
    pages({ 'https://joe.example/': html });
    ok(`review 5: ${what} robot check that answers 200 with a title couldn’t be checked`, (await lk('https://joe.example/')) === 'unknown|', await lk('https://joe.example/'));
  }
  pages({ 'https://joe.example/': '<html><head><title>Joe</title><meta http-equiv="Refresh" content="0; url=/home/"></head><body></body></html>', 'https://joe.example/home/': PAGE });
  ok('review 5: a front page that only forwards is followed', (await lk('https://joe.example/')) === 'decent|' && asked.includes('https://joe.example/home/'), asked.join());
  pages({ 'https://joe.example/': '<html><head><title>Joe</title></head><body><script>window.location.href = "https://www.joe.example/start";</script></body></html>', 'https://www.joe.example/start': OLD_PAGE });
  ok('review 5: …by script too, and what is said is about the page they land on', (await lk('https://joe.example/')) === 'dated|phone', asked.join());
  pages({ 'https://joe.example/': '<html><head><title>Joe</title><meta http-equiv="refresh" content="0;url=https://joe.example/"></head></html>' });
  ok('review 5: one that forwards to itself couldn’t be checked, and doesn’t go round for ever', (await lk('https://joe.example/')) === 'unknown|' && asked.length <= 6, String(asked.length));
  pages({ 'http://joe.example/': PAGE, 'https://joe.example/': PAGE });
  ok('review 5: listed at http:// and working at https:// is not “Not secure”: https is asked first', (await lk('http://joe.example/')) === 'decent|' && asked[0] === 'https://joe.example/', asked.join());
  pages({ 'http://joe.example/': PAGE });
  ok('review 5: with nothing at https:// it is', (await lk('http://joe.example/')) === 'dated|insecure');
  pages({ 'http://joe.example/': PAGE, 'https://joe.example/': { ok: false, status: 403, html: '' } });
  ok('review 5: an https:// that answers a robot check is there, so it isn’t called “Not secure”', (await lk('http://joe.example/')) === 'decent|', await lk('http://joe.example/'));
  ok('354: a Facebook page is no website of their own (it scored "Decent site", 30)', (await PX.quickSiteLook('https://www.facebook.com/burbankplumbing')).health === 'no_website');
  PX.quickDeps.fetchPage = was;
  world();
  const first = await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: [{ business_name: 'Burbank Plumbing Co', website: 'https://www.facebook.com/burbankplumbing', site_health: 'no_website', score: 95 }] }), site, owner, cors));
  const second = await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: [{ business_name: 'Valley Roofers', website: 'https://facebook.com/valleyroofers/', site_health: 'no_website', score: 95 }, { business_name: 'Burbank Plumbing (again)', website: 'https://m.facebook.com/BurbankPlumbing' }] }), site, owner, cors));
  ok('354: one Facebook-page business saved, another one can be saved too (was "already saved", skipped)', first.status === 201 && second.body.data.saved.length === 1 && second.body.data.saved[0].business_name === 'Valley Roofers', JSON.stringify(second.body));
  ok('354: …while the same page again is still the same business', second.body.data.skipped === 1 && kept().length === 2);
}

// ═══ sales item 426: businesses whose names are in another alphabet ═══
{
  world();
  const save = async (...names) => (await res(await PX.handleProspects(req('POST', '/sales/prospects', { prospects: names.map((business_name) => ({ business_name })) }), site, owner, cors))).body.data;
  let d = await save('Անի Հացատուն', 'Արարատ Ռեստորան', '서울식당', '한마음약국');
  ok('426: four businesses named in Armenian and Korean: all four are saved, none is "already saved"', d.saved.length === 4 && d.skipped === 0 && kept().length === 4, JSON.stringify(d));
  d = await save('Անի հացատուն', '서울 식당', '부산식당');
  ok('426: …the same ones again are skipped, and a new one is saved', d.skipped === 2 && d.saved.length === 1 && d.saved[0].business_name === '부산식당', JSON.stringify(d));
  d = await save('Café Núñez', 'Cafe Nunez', '★★★', '♥♥♥');
  ok('426: Café Núñez and Cafe Nunez are one business; two names with no letters at all are two', d.saved.length === 3 && d.skipped === 1, JSON.stringify(d));
  placesAnswer = { places: [{ displayName: { text: '서울식당' } }, { displayName: { text: 'Գառնի Սրճարան' } }] };
  const f = (await res(await PX.handleProspectDiscover(req('POST', '/sales/prospects/discover', { trade: 'restaurants', town: 'Glendale' }), site, owner, cors))).body.data;
  const finds = Array.isArray(f) ? f : f.finds || f.prospects || [];
  ok('426: a search marks only the one that is on the list', finds.length === 2 && finds.find((x) => x.business_name === '서울식당').already_saved === true && finds.find((x) => x.business_name === 'Գառնի Սրճարան').already_saved === false, JSON.stringify(f).slice(0, 300));
}

// ═══ sales item 255: a call-back opens its prospect, and a new day moves it ═══
{
  const TD = await import('../../supabase/functions/presence/routes/todos.ts');
  const P = uuid('b'), OTHER = uuid('d');
  const prospect = (id, over = {}) => ({ id, site_id: SITE, business_name: 'Old Diner', website: null, site_health: 'no_website', site_reason: '', score: 95, status: 'New', deleted_at: null, deal_id: null, ...over });
  db.reset({ presence_sites: [{ id: SITE, client_id: OWNER }], presence_prospects: [prospect(P), prospect(OTHER, { site_id: uuid('e'), business_name: 'Not Ours' })], presence_deal_tasks: [], presence_deals: [] });
  const add = async (body) => res(await TD.handleSalesTasks(req('POST', '/sales/tasks', body), site, owner, cors));
  const open = () => db.tables.presence_deal_tasks.filter((t) => t.status === 'open' && !t.deleted_at);
  let r = await add({ title: 'Call back Old Diner', due_date: '2027-01-05', prospect_id: P });
  ok('255: the call-back keeps which prospect it is about', r.status === 201 && open().length === 1 && open()[0].prospect_id === P, JSON.stringify(r.body));
  const list = (await res(await TD.handleSalesTasks(req('GET', '/sales/tasks'), site, owner, cors))).body.data.items;
  ok('255: on To-dos (and Home) it opens that prospect, by name', list.length === 1 && list[0].href === `/prospects.html?prospect=${P}` && list[0].context === 'Old Diner' && list[0].for === 'prospect', JSON.stringify(list));
  r = await add({ title: 'Call back Old Diner', due_date: '2027-01-09', prospect_id: P });
  ok('255: a new day moves the same to-do (each change of date added another)', r.status === 200 && r.body.data.moved === true && open().length === 1 && open()[0].due_date === '2027-01-09', JSON.stringify(open()));
  // review 2 of Prospects, 7: words somebody put on the to-do since are theirs
  Object.assign(open()[0], { title: 'Call back Old Diner, ask for Kim, after 3', deal_id: null, assigned_to: uuid('f') });
  const { due_date: _d, updated_at: _u, ...held } = structuredClone(open()[0]);
  r = await add({ title: 'Call back Old Diner', due_date: '2027-01-09', prospect_id: P });
  const { due_date: _d2, updated_at: _u2, ...now2 } = open()[0];
  ok('review 2, 7: a new call-back day moves the day and nothing else', JSON.stringify(now2) === JSON.stringify(held) && r.body.data.title === held.title, JSON.stringify(open()[0]));
  const row = (await res(await PX.handleProspects(req('GET', '/sales/prospects'), site, owner, cors))).body.data[0];
  ok('255: the prospect shows the day it is set for', row.call_back && row.call_back.due === '2027-01-09', JSON.stringify(row));
  open()[0].status = 'done';
  r = await add({ title: 'Call back Old Diner', due_date: '2027-01-12', prospect_id: P });
  ok('255: once ticked, the next call-back is a new to-do', r.status === 201 && open().length === 1 && db.tables.presence_deal_tasks.length === 2);
  r = await add({ title: 'Call back', due_date: '2027-01-12', prospect_id: OTHER });
  ok('255: another studio’s prospect is refused', r.status === 422 && open().length === 1);
  db.failMethod.set('presence_deal_tasks', 'GET');
  r = await add({ title: 'Call back Old Diner', due_date: '2027-01-15', prospect_id: P });
  db.failMethod.delete('presence_deal_tasks');
  ok('255: when the one already there can’t be read, no second one is added beside it', r.status === 502 && open().length === 1);
  db.tables.presence_prospects[0].deleted_at = '2026-12-20T00:00:00Z';
  const gone = (await res(await TD.handleSalesTasks(req('GET', '/sales/tasks'), site, owner, cors))).body.data.items[0];
  ok('255: a prospect taken off the list leaves an ordinary to-do', gone.for === 'me' && gone.href === '/todos.html');
  // before APPLY-0655 there is no prospect_id: it is added as it was
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const all = decodeURIComponent(String(url)) + String(init.body || '');
    if (/prospect_id/.test(all) && /presence_deal_tasks/.test(String(url))) return new Response(JSON.stringify({ code: '42703', message: 'column presence_deal_tasks.prospect_id does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    return real(url, init);
  };
  db.tables.presence_prospects[0].deleted_at = null; db.tables.presence_deal_tasks = [];
  r = await add({ title: 'Call back Old Diner', due_date: '2027-01-05', prospect_id: P });
  const before = await res(await TD.handleSalesTasks(req('GET', '/sales/tasks'), site, owner, cors));
  globalThis.fetch = real;
  ok('255: before the database update the to-do still saves and lists', r.status === 201 && !r.body.data.prospect_id && before.body.data.items.length === 1 && before.body.data.partial === false, JSON.stringify([r.body, before.body]));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
