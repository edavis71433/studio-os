// ── Builder item 1229: whose a file is, kept where it got lost ──
//   deno run --allow-read --allow-env --allow-net tests/presence/originals_1229_test.mjs
// A copy of a client's file is that client's (sales item 518, lib/file_owners.ts), so the app asks before it is emailed to
// somebody else or put on a page the others see. Three ways of making or showing a file lost that:
//   · "Remove background" kept no note of the photo it was made from
//   · the photos of a saved page or a template, landing in the studio's own Files, said nothing of where they were from
//   · the Files page, and a proposal's cover photos, showed any copy as the studio's own
// Drives the real routes on the strict stand-in. Made-up people only.
Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.set('VISUAL_MODEL_KEY', 'a-made-up-key');
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, String(note).slice(0, 400)); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222', UID = '33333333-3333-4333-8333-333333333333';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', KIT = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const n12 = (n) => String(n).padStart(12, '0');
const site = (n) => `5ee00000-0000-4000-8000-${n12(n)}`, client = (n) => `c0000000-0000-4000-8000-${n12(n)}`, project = (n) => `b0000000-0000-4000-8000-${n12(n)}`, f = (n) => `f1111111-0000-4000-8000-${n12(n)}`;
const HARBOR = 1, ELM = 2, SECOND = 3;   // SECOND: another website of the studio's own
const F = { price: f(1), plan: f(2), dup: f(3), edited: f(4), sent: f(5), lost: f(6), priceCopy: f(7), secret: f(8), elmSite: f(20), harborSite: f(21), secondSite: f(22), gone: f(99) };

const PNG = new Uint8Array(33); PNG.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(PNG.buffer).setUint32(16, 1536); new DataView(PNG.buffer).setUint32(20, 1024);
const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const inner = globalThis.fetch;
let broken = null;   // the reads that can't be answered: (address, method) → true
globalThis.fetch = Object.assign(async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase(), json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.openai.com/')) return json({ data: [{ b64_json: btoa(String.fromCharCode(...PNG)) }] });
  if (u.includes('/storage/v1/object/sign/')) return json({ signedURL: '/object/sign/presence-media/x?token=t' });
  if (u.includes('/storage/v1/')) return method === 'GET' ? new Response(PNG, { status: 200 }) : json({ Key: 'copied' });
  if (u.includes('/rest/v1/rpc/rate_hit')) return json(true);
  if (u.includes('/rest/v1/rpc/presence_media_usage')) return json([]);
  if (broken && broken(u, method)) return json({ message: 'upstream' }, 503);
  return inner(url, init);
}, { strict: true });
const P = '../../supabase/functions/presence';
const A = await import(`${P}/routes/assets.ts`), V = await import(`${P}/routes/visual.ts`), RE = await import(`${P}/routes/record_email.ts`);
const { handlePageFromSaved } = await import(`${P}/routes/saved_pages.ts`);
const { handleAgency, forgetAgencyReads } = await import(`${P}/agency/routes.ts`);

const at = (d) => `2026-12-${String(d).padStart(2, '0')}T12:00:00Z`;
const media = (id, title, metadata = {}, over = {}) => ({ id, site_id: STUDIO, storage_path: `presence-media/${over.site_id || STUDIO}/${id}.jpg`, alt_text: title, mime: 'image/jpeg', bytes: 2048, width: 800, height: 600, focal_x: null, focal_y: null, tags: [], collection: '', brand: false, content_hash: null, asset_status: 'approved',
  metadata: { title, ...metadata }, deleted_at: null, trashed_at: null, client_private: false, created_at: at(3), updated_at: at(3), ...over });
const PEOPLE = [[HARBOR, 'Harbor Dental'], [ELM, 'Elm Yoga']];
const page = (slug, ids) => ({ slug, title: slug, blocks: [{ type: 'cards', id: 'c', title: 'Our work', cards: ids.map((id) => ({ heading: 'One', text: 'Words', image_id: id })) }] });
const world = () => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: '1.0.0' }, { id: site(SECOND), client_id: client(SECOND), edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: '1.0.0' },
    ...PEOPLE.map(([n]) => ({ id: site(n), client_id: client(n), edition: 'presence', status: 'live', template_slug: 'business-classic', template_version: '1.0.0' }))],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }, { id: client(SECOND), name: 'Bright Studio shop', email: 'shop@studio.test', status: 'active' }, ...PEOPLE.map(([n, name]) => ({ id: client(n), name, email: `hello@client${n}.test`, contact_email: null, status: 'active' }))],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: [HARBOR, ELM, SECOND].map((n) => ({ site_id: site(n), agency_id: AG, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: at(1), portal_only: false, studio_own: n === SECOND })),
  presence_service_links: PEOPLE.map(([n]) => ({ id: `dddddddd-0000-4000-8000-${n12(n)}`, agency_site_id: STUDIO, project_id: project(n), customer_client_id: client(n), customer_site_id: site(n), status: 'active', created_at: at(1) })),
  presence_projects: PEOPLE.map(([n, name]) => ({ id: project(n), site_id: STUDIO, client_id: client(n), deal_id: null, name: `${name} website`, status: 'active', deleted_at: null })),
  presence_media: [
    media(F.price, 'Price list'), media(F.plan, 'Floor plan'), media(F.secret, 'Alarm drawing', {}, { client_private: true }),
    media(F.dup, 'Floor plan (copy)', { copy_of: F.plan }), media(F.edited, 'Floor plan (edited)', { edited_from: F.dup }), media(F.priceCopy, 'Price list (copy)', { copy_of: F.price }),
    media(F.sent, 'Team photo', { client_upload: true, upload_customer: client(HARBOR) }), media(F.lost, 'Old sketch (copy)', { copy_of: F.gone }),
    media(F.elmSite, 'The studio floor', {}, { site_id: site(ELM) }), media(F.harborSite, 'The waiting room', {}, { site_id: site(HARBOR) }), media(F.secondSite, 'Our shop', {}, { site_id: site(SECOND) }),
  ],
  presence_deliverables: [F.plan, F.secret].map((m, i) => ({ id: `aaaaaaaa-0000-4000-8000-${n12(101 + i)}`, site_id: STUDIO, project_id: project(ELM), media_id: m, title: '', deleted_at: null, created_at: at(2) })),
  presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }, { site_id: site(ELM), business_name: 'Elm Yoga' }, { site_id: site(HARBOR), business_name: 'Harbor Dental' }, { site_id: site(SECOND), business_name: 'Bright Studio shop' }],
  presence_settings: [{ site_id: STUDIO, blocks: [], nav: [], industry_key: 'generic', updated_at: at(3), pages: [page('ours', [F.price, F.dup])] },
    ...[[ELM, F.elmSite], [HARBOR, F.harborSite], [SECOND, F.secondSite]].map(([n, id]) => ({ site_id: site(n), blocks: n === SECOND ? [] : page('x', [id]).blocks, nav: [], industry_key: 'generic', updated_at: at(3), pages: n === SECOND ? [page('work', [id])] : [page('work', [id])] }))],
  presence_visual_plans: [], presence_saved_pages: [], presence_starter_kits: [], presence_content_library: [], presence_customer_costs: [], presence_deals: [], presence_contacts: [], presence_entitlements: [], presence_sales_templates: [], presence_dev_customizations: [],
  presence_sent_emails: [], presence_deal_events: [], presence_person_events: [], suppressed_emails: [], presence_change_events: [], presence_offerings: [], presence_faqs: [], presence_brand_profile: [], presence_posts: [], presence_ai_usage: [], presence_plan_notices: [], ops_errors: [],
  presence_project_messages: [], presence_support_messages: [], presence_publishes: [], presence_snapshots: [], presence_locations: [], presence_locks: [],
});
const siteRow = (id) => { const s = db.tables.presence_sites.find((x) => x.id === id); return { custom_domain: null, netlify_site_id: null, last_published_at: null, ...s }; };
const owner = { kind: 'client', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't', member: null, scope: null };
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: body ? JSON.stringify(body) : undefined });
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
/** What the Email box says of each file, writing to one client. */
const box = async (who) => { const r = await quiet(async () => out(await RE.handleRecordEmailInfo(req('GET', `/sales/email?client_id=${client(who)}&files=1`), siteRow(STUDIO), {}))); return Object.fromEntries((r.body?.data?.files || []).map((x) => [x.id, x])); };
const says = (x) => (x ? `${x.whose}${x.customer ? `:${x.customer}` : ''}` : 'not in the list');
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {}, home_site_id: STUDIO };
const agency = async (method, path, body) => { forgetAgencyReads(AG); return quiet(async () => out(await handleAgency(req(method, path, body), path.split('?')[0], method, member, { ...owner, kind: 'staff' }, {}))); };
/** Its record goes for good, as a month in the Trash ends (it was taken off its project first). */
const goes = (id) => { db.tables.presence_deliverables = db.tables.presence_deliverables.filter((d) => d.media_id !== id); db.tables.presence_media = db.tables.presence_media.filter((m) => m.id !== id); };

// ═══ 1. Remove background ═══
const cut = async (id) => quiet(async () => out(await A.handleAssetRemoveBackground(siteRow(STUDIO), owner, id, {})));
const approve = async (r) => { const p = r.body?.data?.plan; return (await quiet(async () => out(await V.handleVisualDecide(req('POST', '/x', { decision: 'approve', variation_id: p?.variations?.[0]?.id, alt_text: 'Cut out' }), siteRow(STUDIO), p?.id, owner, {})))).body?.data?.media_id; };
db.reset(world());
{
  const first = await cut(F.plan), theirs = await approve(first), mine = await approve(await cut(F.price)), hidden = await approve(await cut(F.secret));
  ok('the three pictures were made and kept', first.status === 200 && !!row(theirs) && !!row(mine) && !!row(hidden), JSON.stringify(first));
  const by = await box(HARBOR);
  ok('a client’s photo without its background is still that client’s', says(by[theirs]) === 'other:Elm Yoga', says(by[theirs]));
  ok('…and the studio’s own is the studio’s', says(by[mine]) === 'studio', says(by[mine]));
  ok('…and one private to a client makes one private to them, out of every list', row(hidden)?.client_private === true && !by[hidden], JSON.stringify(row(hidden)));
  ok('…while the others aren’t private', row(theirs)?.client_private !== true && row(mine)?.client_private !== true);
  const copied = (await quiet(async () => out(await A.handleAssetDuplicate(siteRow(STUDIO), owner, theirs, {})))).body?.data?.asset?.id;
  goes(F.plan); goes(F.price);
  const later = await box(HARBOR);
  ok('…also once the first photo is gone for good, for each of them', says(later[theirs]) === 'other:Elm Yoga' && says(later[mine]) === 'studio', `${says(later[theirs])} ${says(later[mine])}`);
  goes(theirs);
  ok('…and for a copy of it', says((await box(HARBOR))[copied]) === 'other:Elm Yoga', says((await box(HARBOR))[copied]));
}
db.reset(world());
{
  const waiting = await cut(F.plan);   // made, and looked at a month later
  goes(F.plan);
  const id = await approve(waiting);
  ok('a picture kept long after the first photo went says whose it was', says((await box(HARBOR))[id]) === 'other:Elm Yoga', says((await box(HARBOR))[id]));
}
{
  db.reset(world());
  const r = await quiet(async () => out(await A.handleAssetUpdate(req('PATCH', '/x', { name: 'Plan', metadata: { made_from: F.price, original_owners: { [F.plan]: [] } } }), siteRow(STUDIO), owner, F.dup, {})));
  ok('the notes are the server’s own: a page can’t write them', r.status === 200 && row(F.dup).metadata.title === 'Plan' && !('made_from' in row(F.dup).metadata) && !('original_owners' in row(F.dup).metadata), `${r.status} ${JSON.stringify(row(F.dup)?.metadata)}`);
}

// ═══ 2. a saved page ═══
const save = (siteId, slug, name) => agency('POST', '/agency/pages', { site_id: siteId, slug, name, purpose: 'show' });
const land = async (siteId, savedId, own = siteId === STUDIO) => {
  const had = new Set(db.tables.presence_media.map((m) => m.id));
  const r = await quiet(async () => out(await handlePageFromSaved(req('POST', '/pages/from-saved', { saved_id: savedId, title: `Page ${had.size}` }), siteRow(siteId), { ...owner, scope: own ? null : { site_id: siteId, name: 'x' } }, {})));
  return { r, made: db.tables.presence_media.filter((m) => !had.has(m.id)) };
};
db.reset(world());
{
  const elm = await save(site(ELM), 'work', 'Elm’s work'), ours = await save(STUDIO, 'ours', 'Ours'), shop = await save(site(SECOND), 'work', 'The shop');
  ok('three pages were saved', [elm, ours, shop].every((r) => r.status === 201), JSON.stringify([elm, ours, shop]));
  const list = await agency('GET', '/agency/pages');
  ok('…and the list of them names nobody the photos belong to', list.status === 200 && list.body.data.length === 3 && !JSON.stringify(list.body).includes(client(ELM)), JSON.stringify(list.body));
  const a = await land(STUDIO, elm.body.data.id), b = await land(STUDIO, ours.body.data.id), c = await land(STUDIO, shop.body.data.id);
  ok('…and added to the studio’s own website', a.r.status === 201 && a.made.length === 1 && b.made.length === 2 && c.made.length === 1, JSON.stringify([a.r, b.r, c.r]));
  const by = await box(HARBOR), named = (x, alt) => says(by[x.made.find((m) => m.alt_text === alt)?.id]);
  ok('a photo from a client’s website is that client’s in the studio’s Files', named(a, 'The studio floor') === 'other:Elm Yoga', named(a, 'The studio floor'));
  ok('…a client’s file on the studio’s own page stays that client’s', named(b, 'Floor plan (copy)') === 'other:Elm Yoga', named(b, 'Floor plan (copy)'));
  ok('…and the studio’s own photo is the studio’s', named(b, 'Price list') === 'studio', named(b, 'Price list'));
  ok('…so is one from another website of the studio’s own', named(c, 'Our shop') === 'studio', named(c, 'Our shop'));
  ok('to that client they are theirs', says((await box(ELM))[a.made[0].id]) === 'theirs', says((await box(ELM))[a.made[0].id]));
  ok('the copies still say which page they came with', a.made[0].metadata.copied_from === 'your “Elm’s work” page', JSON.stringify(a.made[0].metadata));

  // the originals and the client's website are gone: what was written as the page was saved still says it
  goes(F.price); goes(F.dup); goes(F.plan); goes(F.elmSite);
  db.tables.presence_sites = db.tables.presence_sites.filter((s) => s.id !== site(ELM));
  const a2 = await land(STUDIO, elm.body.data.id), b2 = await land(STUDIO, ours.body.data.id), later = await box(HARBOR);
  const say = (x, alt) => says(later[x.made.find((m) => m.alt_text === alt)?.id]);
  ok('added again once they are gone, each still says whose it is', say(a2, 'The studio floor') === 'other:Elm Yoga' && say(b2, 'Floor plan (copy)') === 'other:Elm Yoga' && say(b2, 'Price list') === 'studio', [say(a2, 'The studio floor'), say(b2, 'Floor plan (copy)'), say(b2, 'Price list')].join());
}
db.reset(world());
{
  // a page saved before any of this was written down
  const elm = await save(site(ELM), 'work', 'Elm’s work'), ours = await save(STUDIO, 'ours', 'Ours');
  for (const p of db.tables.presence_saved_pages) p.payload.media.forEach((m) => { delete m.owners; });
  const a = await land(STUDIO, elm.body.data.id), b = await land(STUDIO, ours.body.data.id), by = await box(HARBOR);
  const say = (x, alt) => says(by[x.made.find((m) => m.alt_text === alt)?.id]);
  ok('a page saved before now: the website it was saved from says whose', say(a, 'The studio floor') === 'other:Elm Yoga', say(a, 'The studio floor'));
  ok('…and the studio’s own page asks its files', say(b, 'Floor plan (copy)') === 'other:Elm Yoga' && say(b, 'Price list') === 'studio', `${say(b, 'Floor plan (copy)')} ${say(b, 'Price list')}`);
  broken = (u) => /presence_service_links\?agency_site_id=.*customer_site_id=in/.test(u);
  const c = await land(STUDIO, elm.body.data.id);
  broken = null;
  ok('when that can’t be read the page still lands, and nobody is told it is the studio’s own', c.r.status === 201 && says((await box(HARBOR))[c.made[0]?.id]) === 'unknown', `${c.r.status} ${says((await box(HARBOR))[c.made[0]?.id])}`);
}
db.reset(world());
{
  // on another client's website nothing is said of where a photo came from: its owner reads these notes in their own Files
  const elm = await save(site(ELM), 'work', 'Elm’s work'), r = await land(site(HARBOR), elm.body.data.id);
  ok('on another client’s website the copy names no other client, not even by number', r.r.status === 201 && r.made.length === 1 && !JSON.stringify(r.made[0]).includes(client(ELM)) && !('made_from' in r.made[0].metadata) && !('original_owners' in r.made[0].metadata), JSON.stringify(r.made[0]?.metadata));
  const files = await quiet(async () => out(await A.handleAssetsList(req('GET', '/assets'), siteRow(site(HARBOR)), {})));
  ok('…and their Files names nobody', files.status === 200 && files.body.data.assets.length === 2 && files.body.data.assets.every((a) => !a.client_id && !a.client_name && !a.whose_unknown), JSON.stringify(files.body?.data?.assets));
  // a client's own copy of a file of theirs that is gone: there is nobody else it could be, so nothing is asked
  db.tables.presence_media.push(media(f(30), 'Our door (copy)', { copy_of: F.gone }, { site_id: site(HARBOR) }));
  const again = await quiet(async () => out(await A.handleAssetsList(req('GET', '/assets'), siteRow(site(HARBOR)), {})));
  ok('…nor says it can’t tell whose a copy of theirs is', again.body?.data?.assets?.length === 3 && again.body.data.assets.every((a) => !a.client_id && !a.whose_unknown), JSON.stringify(again.body?.data?.assets?.map((a) => [a.name, a.whose_unknown])));
}

// ═══ 3. a template, put on the studio's own website when that is on its Sites list too ═══
db.reset(world());
{
  db.tables.presence_agency_clients.push({ ...db.tables.presence_agency_clients[2], site_id: STUDIO });
  Object.assign(db.tables.presence_settings[0], { pages: [], blocks: [] });
  const made = await agency('POST', '/agency/kits', { site_id: site(ELM), name: 'Yoga', with_pages: true });
  ok('the template was saved', made.status === 200, JSON.stringify(made));
  const had = new Set(db.tables.presence_media.map((m) => m.id)), kit = made.body?.data?.id;
  const put = await agency('POST', `/agency/kits/${kit}/apply`, { site_id: STUDIO });
  const landed = db.tables.presence_media.filter((m) => !had.has(m.id)), by = await box(HARBOR);
  ok('its photos are the client’s whose website it was made from', put.status === 200 && landed.length > 0 && landed.every((m) => says(by[m.id]) === 'other:Elm Yoga'), `${put.status} ${landed.map((m) => says(by[m.id])).join()} ${JSON.stringify(put.body).slice(0, 200)}`);
  const again = await agency('POST', `/agency/kits/${kit}/refresh`, {});
  const kept = db.tables.presence_starter_kits[0].payload.layout.media;
  ok('…also after the template was made again from it', again.status === 200 && kept.length > 0 && kept.every((m) => JSON.stringify(m.owners) === JSON.stringify([client(ELM)])), `${again.status} ${JSON.stringify(kept)}`);
  Object.assign(db.tables.presence_settings.find((s) => s.site_id === site(HARBOR)), { pages: [], blocks: [] });
  const before = new Set(db.tables.presence_media.map((m) => m.id));
  const on = await agency('POST', `/agency/kits/${kit}/apply`, { site_id: site(HARBOR) });
  const theirs = db.tables.presence_media.filter((m) => !before.has(m.id));
  ok('on another client’s website it names no other client', on.status === 200 && theirs.length > 0 && !JSON.stringify(theirs).includes(client(ELM)), JSON.stringify(theirs.map((m) => m.metadata)));
}

// ═══ 3b. the same template, cut off after its photos landed, and pressed again (builder item 1231) ═══
db.reset(world());
{
  db.tables.presence_agency_clients.push({ ...db.tables.presence_agency_clients[2], site_id: STUDIO });
  Object.assign(db.tables.presence_settings[0], { pages: [], blocks: [] });
  const kit = (await agency('POST', '/agency/kits', { site_id: site(ELM), name: 'Yoga', with_pages: true })).body?.data?.id;
  const had = new Set(db.tables.presence_media.map((m) => m.id)), landed = () => db.tables.presence_media.filter((m) => !had.has(m.id) && !m.deleted_at);
  broken = (u, m) => m !== 'GET' && /\/presence_settings\?/.test(u);
  const cut = await agency('POST', `/agency/kits/${kit}/apply`, { site_id: STUDIO }); broken = null;
  const first = landed().map((m) => m.id).sort(), then = await agency('POST', `/agency/kits/${kit}/apply`, { site_id: STUDIO, again: true }), by = await box(HARBOR);
  const pages = JSON.stringify(db.tables.presence_settings[0]), what = JSON.stringify([cut.status, cut.body, then.status, then.body, landed().map((m) => [m.id, m.metadata])]);
  console.log('      ', first.length, 'photos after the first press,', landed().length, 'after the second');
  ok('a copy pressed again brings each photo once', then.status === 200 && landed().length > 0 && new Set(landed().map((m) => m.metadata.copy_from)).size === landed().length, what);
  ok('…every one the page shows is there', landed().every((m) => pages.includes(m.id)), pages.slice(0, 300));
  ok('…and each is still the client’s it was made from, under one number', landed().every((m) => says(by[m.id]) === 'other:Elm Yoga' && m.metadata.made_from === m.metadata.copy_from), what);
}

// ═══ 4. the Files page, one file's panel, and a proposal's cover photos (they read the same list) ═══
const files = async (q = '') => { const r = await quiet(async () => out(await A.handleAssetsList(req('GET', `/assets${q}`), siteRow(STUDIO), {}))); return { r, by: Object.fromEntries((r.body?.data?.assets || []).map((x) => [x.id, x])) }; };
const panel = async (id) => (await quiet(async () => out(await A.handleAssetDetail(siteRow(STUDIO), id, {})))).body?.data?.asset;
db.reset(world());
{
  const { r, by } = await files(), who = (k) => `${by[F[k]]?.client_id === client(ELM) ? 'Elm' : by[F[k]]?.client_id === client(HARBOR) ? 'Harbor' : by[F[k]]?.client_id || 'nobody'}/${by[F[k]]?.client_name || ''}`;
  ok('the list came', r.status === 200 && Object.keys(by).length === 8, JSON.stringify(r.body).slice(0, 300));
  ok('a file made for a client is theirs, as before', who('plan') === 'Elm/Elm Yoga' && by[F.plan].project_id === project(ELM), who('plan'));
  ok('…a copy of it is theirs too', who('dup') === 'Elm/Elm Yoga', who('dup'));
  ok('…and an edited copy of the copy', who('edited') === 'Elm/Elm Yoga', who('edited'));
  ok('…and it isn’t said to be on a project of theirs', !!by[F.dup] && by[F.dup].project_id === undefined, by[F.dup]?.project_id);
  ok('one a client sent, on no project now, is theirs', who('sent') === 'Harbor/Harbor Dental', who('sent'));
  ok('the studio’s own and its copy stay the studio’s', who('price') === 'nobody/' && who('priceCopy') === 'nobody/' && !by[F.price].whose_unknown && !by[F.priceCopy].whose_unknown);
  ok('a copy whose first file is gone, with nothing written down: nobody can tell, and it says so', who('lost') === 'nobody/' && by[F.lost]?.whose_unknown === true, JSON.stringify(by[F.lost]));
  ok('its own panel says the same, for each of them', (await panel(F.dup))?.client_name === 'Elm Yoga' && (await panel(F.lost))?.whose_unknown === true && !(await panel(F.priceCopy))?.client_id && !(await panel(F.priceCopy))?.whose_unknown, JSON.stringify(await panel(F.dup)));
}
{
  broken = (u) => /presence_deliverables\?/.test(u) && !/media_id=in/.test(u);
  let { r, by } = await files();
  ok('when whose they are can’t be read, the files still show, no copy is named alone, and the list says it couldn’t tell', r.status === 200 && Object.keys(by).length === 8 && Object.values(by).every((a) => !a.client_id) && r.body.data.whose_unread === true, `${r.status} ${JSON.stringify(r.body?.data?.whose_unread)}`);
  ok('…and one file’s panel says it couldn’t tell, for one of the studio’s own too', (await panel(F.price))?.whose_unknown === true);
  // a website with no clients of its own, like a client's: none of its files could be a client's, so it says nothing. With
  // clients, or when that can't be read either, it says so, also the first time the page is opened (files.html, takeWhose)
  const links = db.tables.presence_service_links; db.tables.presence_service_links = [];
  ({ r } = await files());
  ok('…on a website without clients the list says nothing of it, nor does a file’s panel', r.status === 200 && !('whose_unread' in r.body.data) && !(await panel(F.price))?.whose_unknown, JSON.stringify(r.body?.data?.whose_unread));
  db.tables.presence_service_links = links;
  broken = (u) => /presence_deliverables\?/.test(u) && !/media_id=in/.test(u) || /presence_service_links\?/.test(u);
  ({ r } = await files());
  ok('…and when it can’t be read whether there are any, it says so', r.status === 200 && r.body.data.whose_unread === true, JSON.stringify(r.body?.data?.whose_unread));
  broken = (u) => /presence_media\?id=in\./.test(u) || /media_id=in\./.test(u);
  ({ r, by } = await files());
  broken = null;
  ok('when only the copies’ first files can’t be read, a copy is never called the studio’s own', r.status === 200 && by[F.plan]?.client_name === 'Elm Yoga' && by[F.dup]?.whose_unknown === true && !by[F.dup].client_id && !by[F.price].whose_unknown, JSON.stringify([by[F.dup]?.whose_unknown, by[F.price]?.whose_unknown]));
  ({ r } = await files());
  ok('…and a list that could be read says nothing of it', !('whose_unread' in r.body.data));
}
{
  db.reset(world());
  db.tables.presence_media = db.tables.presence_media.filter((m) => !['copy_of', 'edited_from'].some((k) => m.metadata[k]) && !m.metadata.client_upload);
  db.log.length = 0;
  const { r } = await files();
  ok('a library without a copy in it asks nothing more than before', r.status === 200 && !db.log.some((x) => /presence_customer_costs/.test(JSON.stringify(x))), '');
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) Deno.exit(1);
