// ── Sales item 448: one client's file never goes on a page the others see without a plain yes ──
//   deno run --allow-read --allow-env --allow-net tests/presence/page_files_448_test.mjs
// Settings, Client portal, "Pages for your clients": "Add a file" listed every client's files by name only, and the
// save took any of them. Now the list says whose each file is, for the people who see that page (the Email box's own
// rule, lib/file_owners.ts), and the save refuses a client's file on a page somebody else sees until the person says
// yes to that very file. Drives the real routes on the strict stand-in. Made-up people only.
Deno.env.set('SITE_URL', 'https://app.test');
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222', OTHER_STUDIO = '11111111-1111-4111-8111-222222222222';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', UID = '33333333-3333-4333-8333-333333333333';
const n12 = (n) => String(n).padStart(12, '0');
const site = (n) => `5ee00000-0000-4000-8000-${n12(n)}`, client = (n) => `c0000000-0000-4000-8000-${n12(n)}`, project = (n) => `b0000000-0000-4000-8000-${n12(n)}`;
const HARBOR = 1, JUNIPER = 2, ELM = 3;
const f = (n) => `f1111111-0000-4000-8000-${n12(n)}`;
const F = { price: f(1), plan: f(2), menu: f(3), both: f(4), priv: f(5), trashed: f(6), elsewhere: f(7), guide: f(8), receipt: f(9) };
const PAGE = '77777777-0000-4000-8000-000000000001', PAGE2 = '77777777-0000-4000-8000-000000000002';

const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
// one read that can't be answered, by the start of its address
const inner = globalThis.fetch;
let broken = '';
globalThis.fetch = async (url, init = {}) => (broken && String(url).includes(`/rest/v1/${broken}`) ? new Response('{"message":"upstream"}', { status: 503, headers: { 'Content-Type': 'application/json' } }) : inner(url, init));
const { handleAgency, forgetAgencyReads } = await import('../../supabase/functions/presence/agency/routes.ts');
const { handleClientPortalPages } = await import('../../supabase/functions/presence/routes/client_pages.ts');

const at = (d) => `2026-12-${String(d).padStart(2, '0')}T12:00:00Z`;
const media = (id, title, day, over = {}) => ({ id, site_id: STUDIO, storage_path: `media/site/${id}.pdf`, alt_text: title, mime: 'application/pdf', bytes: 2048, metadata: { title }, deleted_at: null, client_private: false, created_at: at(day), ...over });
let made = 0;
const file = (p, m) => ({ id: `aaaaaaaa-0000-4000-8000-${n12(100 + ++made)}`, site_id: STUDIO, project_id: project(p), media_id: m, title: '', deleted_at: null, created_at: at(2) });
const CLIENTS = [[HARBOR, 'Harbor Dental'], [JUNIPER, 'Juniper Kitchen'], [ELM, 'Elm Yoga']];
const world = (stored = null) => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }, ...CLIENTS.map(([n]) => ({ id: site(n), client_id: client(n), edition: 'presence', status: 'live' }))],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }, ...CLIENTS.map(([n, name]) => ({ id: client(n), name, email: `hello@client${n}.test`, contact_email: null, status: 'active' }))],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: CLIENTS.map(([n]) => ({ site_id: site(n), agency_id: AG, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: at(1), portal_only: false, studio_own: false })),
  presence_service_links: CLIENTS.map(([n]) => ({ id: `dddddddd-0000-4000-8000-${n12(n)}`, agency_site_id: STUDIO, project_id: project(n), customer_client_id: client(n), customer_site_id: site(n), status: 'active', created_at: at(1) })),
  presence_projects: CLIENTS.map(([n, name]) => ({ id: project(n), site_id: STUDIO, client_id: client(n), deal_id: null, name: `${name} website`, status: 'active', deleted_at: null })),
  presence_media: [
    media(F.price, 'Price list', 3), media(F.plan, 'Floor plan', 9), media(F.both, 'Shared offer', 5), media(F.guide, 'Care guide', 4), media(F.receipt, 'Receipt for the lamps', 2),
    media(F.menu, 'Winter menu', 8, { metadata: { title: 'Winter menu', client_upload: true, upload_customer: client(JUNIPER), upload_project: project(JUNIPER) } }),
    media(F.priv, 'Only for Harbor', 7, { client_private: true }), media(F.trashed, 'Old floor plan', 6, { deleted_at: at(10) }), media(F.elsewhere, 'Another studio’s', 9, { site_id: OTHER_STUDIO }),
  ],
  presence_deliverables: [file(HARBOR, F.plan), file(HARBOR, F.priv), file(HARBOR, F.trashed), file(HARBOR, F.both), file(JUNIPER, F.both), file(HARBOR, F.guide), file(JUNIPER, F.guide), file(ELM, F.guide)],
  presence_customer_costs: [{ id: 'bbbbbbbb-0000-4000-8000-000000000001', site_id: STUDIO, deal_id: null, customer_client_id: client(ELM), label: 'Lamps', amount_cents: 1800, spent_on: '2026-12-01', receipt_media_id: F.receipt, deleted_at: null, created_at: at(1), updated_at: at(1) }],
  presence_deals: [], presence_contacts: [], presence_identity: [], presence_entitlements: [], presence_settings: [], presence_sales_templates: stored ? [{ id: 'eeeeeeee-0000-4000-8000-000000000001', site_id: STUDIO, kind: 'proposal', name: '__portal_pages__', title: '', body: JSON.stringify(stored), created_by: 'owner@studio.test', created_at: at(1), updated_at: at(1), deleted_at: null }] : [],
});
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const owner = { kind: 'staff', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't' };
const agency = async (method, path, body, who = member) => {
  forgetAgencyReads(AG);
  const r = await handleAgency(new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: body ? JSON.stringify(body) : undefined }), path.split('?')[0], method, who, owner, {});
  return { status: r.status, body: await r.json().catch(() => null) };
};
const list = async (who, as) => agency('GET', `/agency/portal/pages?files=1&who=${who}`, null, as);
const item = (id, label = 'A file') => ({ kind: 'file', label, media_id: id });
const save = async (over = {}, id = PAGE) => agency('PUT', `/agency/portal/pages/${id}`, { title: 'Welcome guide', words: 'How we’ll work together', items: [], who: 'all', home: false, ...over });
const stored = () => JSON.parse(db.tables.presence_sales_templates.find((t) => t.name === '__portal_pages__' && !t.deleted_at)?.body || '{"pages":[]}').pages;
const kinds = (r) => (r.body?.data?.files || []).map((x) => x.whose).filter((w, i, all) => w !== all[i - 1]).join();
const byId = (r) => Object.fromEntries((r.body?.data?.files || []).map((x) => [x.id, x]));

// ═══ 1. the list says whose each file is, for the people who see this page ═══
db.reset(world());
{
  const r = await list('all'), by = byId(r);
  ok('a page every client sees: the studio’s own files first, then its clients’', r.status === 200 && kinds(r) === 'studio,other', `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  ok('the studio’s own file names nobody', by[F.price]?.whose === 'studio' && by[F.price].customer === undefined, JSON.stringify(by[F.price]));
  ok('a file made for a client says whose it is', by[F.plan]?.customer === 'Harbor Dental', JSON.stringify(by[F.plan]));
  ok('…and one a client sent', by[F.menu]?.customer === 'Juniper Kitchen', JSON.stringify(by[F.menu]));
  ok('…and the receipt of a cost paid for one', by[F.receipt]?.customer === 'Elm Yoga', JSON.stringify(by[F.receipt]));
  ok('a file three clients have says so, not one name as if it were theirs alone', by[F.guide]?.customer === 'Harbor Dental' && by[F.guide].others === 2, JSON.stringify(by[F.guide]));
  ok('a private file, one in the Trash and another studio’s are not listed', r.status === 200 && !by[F.priv] && !by[F.trashed] && !by[F.elsewhere] && Object.keys(by).length === 6, Object.keys(by).length);
  ok('each says its size and its name', by[F.price]?.bytes === 2048 && by[F.price].name === 'Price list');
  const pages = (await agency('GET', '/agency/portal/pages')).body?.data;
  ok('the clients are named as the page’s own list of clients names them', pages.clients.some((c) => c.name === by[F.plan]?.customer) && pages.clients.some((c) => c.name === by[F.menu]?.customer), JSON.stringify(pages.clients));
  ok('opening the card reads no files', pages.files === undefined && Array.isArray(pages.pages));
}
{
  const r = await list(site(HARBOR)), by = byId(r);
  ok('a page for one client: that client’s files first, then the studio’s own, then the others’', kinds(r) === 'theirs,studio,other', JSON.stringify(r.body).slice(0, 400));
  ok('…theirs are named too, for who sees the page can still change', by[F.plan]?.whose === 'theirs' && by[F.plan].customer === 'Harbor Dental' && by[F.menu]?.whose === 'other', JSON.stringify([by[F.plan], by[F.menu]]));
  const two = byId(await list(`${site(HARBOR)},${site(JUNIPER)}`));
  ok('a page for two: a file of one of them is the other’s to ask about', two[F.plan]?.whose === 'other' && two[F.plan].customer === 'Harbor Dental' && two[F.menu]?.whose === 'other', JSON.stringify([two[F.plan], two[F.menu]]));
  ok('…and a file both have is theirs', two[F.both]?.whose === 'theirs', JSON.stringify(two[F.both]));
}
{
  const no = await list('all', { ...member, role: 'support' });
  ok('somebody who can’t change the pages isn’t given the list', no.status === 403, JSON.stringify(no.body));
  broken = 'presence_deliverables?';
  const r = await quiet(() => list('all'));
  broken = '';
  ok('when whose they are can’t be read, there is no list with names missing', r.status >= 500 && !r.body?.data, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
}

// ═══ 2. the save refuses a client's file on a page somebody else sees, until the person says yes to it ═══
db.reset(world());
{
  let r = await save({ items: [item(F.price, 'Price list')] });
  ok('the studio’s own file goes on a page for all without a question', r.status === 200 && stored()[0]?.items.length === 1, JSON.stringify(r.body));
  r = await save({ items: [item(F.plan, 'Floor plan')], who: [site(HARBOR)] });
  ok('a client’s own file goes on a page only they see without a question', r.status === 200 && stored()[0]?.items[0].media_id === F.plan, JSON.stringify(r.body));
}
db.reset(world());
{
  let r = await save({ items: [item(F.price), item(F.plan)] });
  ok('a client’s file on a page for all is refused, and nothing is saved', r.status === 409 && r.body?.error === 'other_customer_file' && stored().length === 0, `${r.status} ${JSON.stringify(r.body)}`);
  ok('…naming that file and whose it is, and only that one', r.body?.files?.length === 1 && r.body.files[0].id === F.plan && r.body.files[0].name === 'Floor plan' && r.body.files[0].customer === 'Harbor Dental' && /Floor plan/.test(r.body.message) && /Harbor Dental/.test(r.body.message) && /ot saved/.test(r.body.message), JSON.stringify(r.body));
  r = await save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER)] });
  ok('…refused too when only one more client sees it', r.status === 409 && stored().length === 0, `${r.status}`);
  r = await save({ items: [item(F.plan)], who: [site(JUNIPER)] });
  ok('…and on a page for another client alone', r.status === 409 && stored().length === 0, `${r.status}`);
  r = await save({ items: [item(F.plan), item(F.menu)], other_files_ok: [F.plan] });
  ok('a yes covers the file it was said to, not the next one', r.status === 409 && r.body?.files?.length === 1 && r.body.files[0].id === F.menu && stored().length === 0, JSON.stringify(r.body));
  r = await save({ items: [item(F.plan)], other_files_ok: true });
  ok('a yes to nothing in particular is no yes', r.status === 409 && stored().length === 0, `${r.status}`);
  r = await save({ items: [item(F.plan)], files_ok: [F.plan] });
  ok('…nor is one the page keeps for itself', r.status === 409 && stored().length === 0, `${r.status}`);
  r = await save({ items: [item(F.trashed)] });
  ok('a file in the Trash is asked about as well: it can come back', r.status === 409 && r.body?.files?.[0]?.name === 'Old floor plan', JSON.stringify(r.body));
  r = await save({ items: [item(F.both)], who: [site(HARBOR), site(JUNIPER)] });
  ok('a file all of them have needs no question', r.status === 200, JSON.stringify(r.body));
}

db.reset(world());
{
  // two customers with one address on file, an accountant's say: a page is for a client's website, not for whoever reads that address
  db.tables.clients.find((c) => c.id === client(ELM)).contact_email = `hello@client${HARBOR}.test`;
  const by = byId(await list(site(HARBOR)));
  ok('another client with the same address on file is still another client: their file is named as theirs', by[F.receipt]?.whose === 'other' && by[F.receipt].customer === 'Elm Yoga', JSON.stringify(by[F.receipt]));
  const r = await save({ items: [item(F.receipt)], who: [site(HARBOR)] });
  ok('…and asked about before it goes on the page', r.status === 409 && r.body?.files?.[0]?.customer === 'Elm Yoga' && stored().length === 0, `${r.status} ${JSON.stringify(r.body)}`);
}

// ═══ 3. a yes is kept for that page and the people who saw it then ═══
db.reset(world());
{
  let r = await save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER)], other_files_ok: [F.plan] });
  ok('with the yes it is saved', r.status === 200 && stored()[0]?.items[0].media_id === F.plan, `${r.status} ${JSON.stringify(r.body)}`);
  r = await save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER)], words: 'A word put right' });
  ok('the same page with a word put right isn’t asked about again', r.status === 200 && stored()[0]?.words === 'A word put right', JSON.stringify(r.body));
  r = await save({ items: [item(F.plan), item(F.menu)], who: [site(HARBOR), site(JUNIPER)] });
  ok('…another client’s file added to it is', r.status === 409 && r.body?.files?.length === 1 && r.body.files[0].id === F.menu, JSON.stringify(r.body));
  r = await save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER), site(ELM)] });
  ok('…and so is showing it to one more client', r.status === 409 && r.body?.files?.[0]?.id === F.plan && stored()[0]?.who.length === 2, JSON.stringify(r.body));
  r = await save({ items: [item(F.plan)], who: 'all' });
  ok('…or to all of them', r.status === 409 && stored()[0]?.who !== 'all', `${r.status}`);
  r = await save({ items: [item(F.plan)] , who: 'all' }, PAGE2);
  ok('a yes on one page says nothing about another', r.status === 409 && stored().length === 1, `${r.status}`);
  r = await save({ items: [item(F.plan)], who: [site(HARBOR)] });
  ok('fewer people: no question', r.status === 200 && stored()[0]?.who.length === 1, JSON.stringify(r.body));
  r = await save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER)] });
  ok('…and widened again, it asks again', r.status === 409 && stored()[0]?.who.length === 1, `${r.status}`);
}
// a page kept from before this rule, with a client's file on it for all to see: its next save asks
db.reset(world({ pages: [{ id: PAGE, title: 'Welcome guide', words: 'Hello', items: [item(F.plan)], who: 'all', home: false, updated_at: at(1) }], links: [] }));
{
  let r = await save({ items: [item(F.plan)], words: 'Hello there' });
  ok('a page from before this rule is asked about at its next save', r.status === 409 && stored()[0]?.words === 'Hello', `${r.status} ${JSON.stringify(r.body)}`);
  r = await save({ items: [item(F.plan)], words: 'Hello there', other_files_ok: [F.plan] });
  ok('…and saved with the yes', r.status === 200 && stored()[0]?.words === 'Hello there', JSON.stringify(r.body));
  const mine = (await (await handleClientPortalPages({ id: site(JUNIPER), client_id: client(JUNIPER) }, {})).json()).data;
  ok('what a client is sent of the page is what they were sent before: no word of whose the file is or of the yes', mine.pages.length === 1 && JSON.stringify(Object.keys(mine.pages[0]).sort()) === JSON.stringify(['home', 'id', 'items', 'sub', 'title', 'updated_at', 'words']) && JSON.stringify(Object.keys(mine.pages[0].items[0]).sort()) === JSON.stringify(['kind', 'label', 'media_id']) && !JSON.stringify(mine).includes('Harbor'), JSON.stringify(mine));
}

// ═══ 4. when it can't tell whose a file is, nothing is saved ═══
for (const read of ['presence_deliverables?', 'presence_service_links?', 'presence_customer_costs?', 'presence_projects?', 'presence_media?', 'presence_sites?id=in.(5ee00000', 'presence_sales_templates?']) {
  db.reset(world());
  broken = read;
  const r = await quiet(() => save({ items: [item(F.plan)], who: [site(HARBOR), site(JUNIPER)], other_files_ok: [F.plan] }));
  broken = '';
  ok(`${read.split('?')[0]} can’t be read: nothing is saved, and it says to try again`, r.status === 503 && stored().length === 0 && /nothing was saved/.test(r.body?.message || '') && /ry again/.test(r.body.message), `${r.status} ${JSON.stringify(r.body)}`);
}

console.log(`\n════ SALES 448 (whose file is on a page): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
