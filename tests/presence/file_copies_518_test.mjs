// ── Sales item 518: a copy of a client's file is that client's file ──
//   deno run --allow-read --allow-env --allow-net tests/presence/file_copies_518_test.mjs
// The app asks before one client's file is emailed to another, or put on a page the others see (sales items 391 and
// 448, lib/file_owners.ts). A copy is whose its original is: the photo editor's, a duplicate, and the file that took
// another's place, however many steps back. When the original is gone for good, what was written on the copy as it was
// made says whose it was; with nothing written, nobody can tell, and it is asked about like another client's file.
// Drives the real routes on the strict stand-in: the box's list and its send, the page's list and its save, Duplicate,
// Replace, the photo editor's save, and the clean-ups that take a file's record away. Made-up people only.
Deno.env.set('SITE_URL', 'https://app.test');
Deno.env.set('RESEND_KEY', 'test-resend-key');
import { installFakePostgrest } from './fake_pgrst.mjs';

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const STUDIO = '11111111-1111-4111-8111-111111111111', STUDIO_CLIENT = '22222222-2222-4222-8222-222222222222', UID = '33333333-3333-4333-8333-333333333333';
const AG = 'aaaaaaaa-0000-4000-8000-000000000001', MEMBER = 'aaaaaaaa-0000-4000-8000-000000000002', PAGE = '77777777-0000-4000-8000-000000000001';
const n12 = (n) => String(n).padStart(12, '0');
const site = (n) => `5ee00000-0000-4000-8000-${n12(n)}`, client = (n) => `c0000000-0000-4000-8000-${n12(n)}`, project = (n) => `b0000000-0000-4000-8000-${n12(n)}`;
const f = (n) => `f1111111-0000-4000-8000-${n12(n)}`;
const HARBOR = 1, ELM = 2;
const F = { price: f(1), plan: f(2), sent: f(3), receipt: f(4), dup: f(5), dup2: f(6), edited: f(7), editedDup: f(8), dupEdited: f(9), old: f(10), version: f(11), dupReceipt: f(12), two: f(13), priceCopy: f(14), priceOld: f(15), priceNew: f(16),
  round1: f(17), round2: f(18), lostCopy: f(20), lostEdit: f(21), lostVersion: f(22), lostKnown: f(23), early: f(24), earlyCopy: f(25), shouting: f(26), gone: f(99) };

const db = installFakePostgrest({ users: { 'jwt-owner': { id: UID, email: 'owner@studio.test' } }, ownSite: { 'jwt-owner': STUDIO } });
const inner = globalThis.fetch, mails = [];
let broken = null;   // the reads that can't be answered: (address, method) → true
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), method = (init.method || 'GET').toUpperCase(), json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('api.resend.com')) { mails.push(JSON.parse(String(init.body || '{}'))); return json({ id: 'em_1' }); }
  if (u.includes('/storage/v1/')) return json({ Key: 'copied' });
  if (u.includes('/rest/v1/rpc/rate_hit')) return json(true);
  if (u.includes('/rest/v1/rpc/presence_media_usage')) return json([]);
  if (broken && broken(u, method)) return json({ message: 'upstream' }, 503);
  return inner(url, init);
};
const RE = await import('../../supabase/functions/presence/routes/record_email.ts');
const A = await import('../../supabase/functions/presence/routes/assets.ts');
const { reapMedia } = await import('../../supabase/functions/presence/lib/media_gc.ts');
const { deleteFromTrash } = await import('../../supabase/functions/presence/lib/media_trash.ts');
const { handleAgency, forgetAgencyReads } = await import('../../supabase/functions/presence/agency/routes.ts');

const at = (d) => `2026-12-${String(d).padStart(2, '0')}T12:00:00Z`;
const media = (id, title, metadata = {}, over = {}) => ({ id, site_id: STUDIO, storage_path: `presence-media/${STUDIO}/${id}.jpg`, alt_text: title, mime: 'image/jpeg', bytes: 2048, width: 800, height: 600, tags: [], collection: '', brand: false, asset_status: 'approved',
  metadata: { title, ...metadata }, deleted_at: null, trashed_at: null, client_private: false, created_at: at(3), updated_at: at(3), ...over });
const file = (n, p, m) => ({ id: `aaaaaaaa-0000-4000-8000-${n12(100 + n)}`, site_id: STUDIO, project_id: project(p), media_id: m, title: '', deleted_at: null, created_at: at(2) });
const steps = (n) => f(200 + n);   // a copy of a copy of a copy…
const CLIENTS = [[HARBOR, 'Harbor Dental'], [ELM, 'Elm Yoga']];
const world = () => ({
  presence_sites: [{ id: STUDIO, client_id: STUDIO_CLIENT, edition: 'presence', status: 'live' }, ...CLIENTS.map(([n]) => ({ id: site(n), client_id: client(n), edition: 'presence', status: 'live' }))],
  clients: [{ id: STUDIO_CLIENT, name: 'Bright Studio', email: 'owner@studio.test', status: 'active' }, ...CLIENTS.map(([n, name]) => ({ id: client(n), name, email: `hello@client${n}.test`, contact_email: null, status: 'active' }))],
  presence_agencies: [{ id: AG, name: 'Bright Studio', status: 'active', client_limit: 25, seat_limit: 5, plan: 'agency', branding: {}, home_site_id: STUDIO }],
  presence_agency_members: [{ id: MEMBER, agency_id: AG, email: 'owner@studio.test', role: 'owner', status: 'active', user_id: UID }],
  presence_agency_clients: CLIENTS.map(([n]) => ({ site_id: site(n), agency_id: AG, status: 'active', tags: [], owner_email: '', assigned: [], notes: '', onboarded_at: at(1), portal_only: false, studio_own: false })),
  presence_service_links: CLIENTS.map(([n]) => ({ id: `dddddddd-0000-4000-8000-${n12(n)}`, agency_site_id: STUDIO, project_id: project(n), customer_client_id: client(n), customer_site_id: site(n), status: 'active', created_at: at(1) })),
  presence_projects: CLIENTS.map(([n, name]) => ({ id: project(n), site_id: STUDIO, client_id: client(n), deal_id: null, name: `${name} website`, status: 'active', deleted_at: null })),
  presence_media: [
    media(F.price, 'Price list'), media(F.plan, 'Floor plan'), media(F.receipt, 'Receipt for the lamps'),
    media(F.sent, 'Our logins', { client_upload: true, upload_customer: client(ELM), upload_project: project(ELM) }),
    media(F.dup, 'Floor plan (copy)', { copy_of: F.plan }), media(F.dup2, 'Floor plan (copy) (copy)', { copy_of: F.dup }), media(F.shouting, 'Floor plan (loud)', { copy_of: F.plan.toUpperCase() }),
    media(F.edited, 'Floor plan (edited)', { edited_from: F.plan }), media(F.editedDup, 'Floor plan (copy) (edited)', { edited_from: F.dup }),
    media(F.dupEdited, 'Floor plan (edited) (copy)', { edited_from: F.plan, copy_of: F.edited }), media(F.dupReceipt, 'Receipt (copy)', { copy_of: F.receipt }),
    // one a client sent, replaced: the old version is put away, its record still there
    media(F.old, 'Logo', { client_upload: true, upload_customer: client(ELM), replaced_by: F.version }, { deleted_at: at(20) }), media(F.version, 'Logo, redrawn', { replaces: F.old }),
    // made from the studio's own file, then put in the place of a client's
    media(F.two, 'Logo on our paper', { copy_of: F.price, replaces: F.old }),
    media(F.priceCopy, 'Price list (copy)', { copy_of: F.price }), media(F.priceOld, 'Price list 2025', { replaced_by: F.priceNew }, { deleted_at: at(20) }), media(F.priceNew, 'Price list 2027', { replaces: F.priceOld }),
    media(F.round1, 'Round one', { replaces: F.round2 }), media(F.round2, 'Round two', { replaces: F.round1 }),
    // the original's record is gone, and nothing on the copy says whose it was
    media(F.lostCopy, 'Old sketch (copy)', { copy_of: F.gone }), media(F.lostEdit, 'Old sketch (edited)', { edited_from: F.gone }), media(F.lostVersion, 'New sketch', { replaces: F.gone }),
    media(F.lostKnown, 'Our menu (copy)', { copy_of: F.gone, client_upload: true, upload_customer: client(ELM) }),
    // sent by a client before the portal wrote down which one, and on no project now
    media(F.early, 'Team photo', { client_upload: true, note: 'Uploaded by the client.' }), media(F.earlyCopy, 'Team photo (copy)', { client_upload: true, copy_of: F.early }),
    media(steps(0), 'Step 0', { copy_of: F.plan }), ...Array.from({ length: 11 }, (_, i) => media(steps(i + 1), `Step ${i + 1}`, { copy_of: steps(i) }, i < 10 ? { deleted_at: at(20) } : {})),
  ],
  presence_deliverables: [file(1, ELM, F.plan)],
  presence_customer_costs: [{ id: 'bbbbbbbb-0000-4000-8000-000000000001', site_id: STUDIO, deal_id: null, customer_client_id: client(ELM), label: 'Lamps', amount_cents: 1800, spent_on: '2026-12-01', receipt_media_id: F.receipt, deleted_at: null, created_at: at(1), updated_at: at(1) }],
  presence_deals: [], presence_contacts: [], presence_identity: [{ site_id: STUDIO, business_name: 'Bright Studio', email: 'hello@studio.test' }], presence_entitlements: [], presence_settings: [], presence_sales_templates: [],
  presence_sent_emails: [], presence_deal_events: [], presence_person_events: [], suppressed_emails: [], presence_change_events: [], presence_offerings: [], presence_posts: [], presence_content_library: [],
  presence_project_messages: [], presence_support_messages: [], presence_publishes: [], presence_snapshots: [],
});
const studio = { id: STUDIO, client_id: STUDIO_CLIENT, status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: UID, email: 'owner@studio.test', jwt: 'jwt-owner', requestId: 't', member: { site_id: STUDIO, role: 'business_owner' } };
const out = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
const req = (method, path, body) => new Request(`https://fn.test/functions/v1/presence${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-dds-user-jwt': 'jwt-owner' }, body: body ? JSON.stringify(body) : undefined });
const list = async (who) => out(await RE.handleRecordEmailInfo(req('GET', `/sales/email?client_id=${client(who)}&files=1`), studio, {}));
let n = 0;
const send = async (who, files, yes) => quiet(async () => out(await RE.handleRecordEmail(req('POST', '/sales/email', { client_id: client(who), subject: `Your file ${++n}`, body: 'Here it is.', files, ...(yes ? { other_files_ok: yes } : {}) }), studio, owner, {})));
const member = { agency_id: AG, member_id: MEMBER, email: 'owner@studio.test', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const agency = async (method, path, body) => { forgetAgencyReads(AG); return quiet(async () => out(await handleAgency(req(method, path, body), path.split('?')[0], method, member, { ...owner, kind: 'staff' }, {}))); };
const save = (ids, over = {}) => agency('PUT', `/agency/portal/pages/${PAGE}`, { title: 'Welcome guide', words: '', items: ids.map((id) => ({ kind: 'file', label: 'A file', media_id: id })), who: 'all', home: false, ...over });
const byId = (r) => Object.fromEntries((r.body?.data?.files || []).map((x) => [x.id, x]));
const row = (id) => db.tables.presence_media.find((m) => m.id === id);
const COPIES = { dup: 'a duplicate', dup2: 'a duplicate of a duplicate', edited: 'an edited copy', editedDup: 'an edited copy of a duplicate', dupEdited: 'a duplicate of an edited copy', dupReceipt: 'a duplicate of the receipt of a cost paid for them',
  version: 'the new version of a file they sent', two: 'a copy of the studio’s own file that took the place of theirs', shouting: 'a copy whose note is in capitals' };

// ═══ 1. the Email box ═══
db.reset(world());
{
  const r = await list(HARBOR), by = byId(r);
  ok('the list came', r.status === 200 && Object.keys(by).length > 20, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  for (const [k, words] of Object.entries(COPIES)) ok(`${words} says whose it is`, by[F[k]]?.whose === 'other' && by[F[k]].customer === 'Elm Yoga', JSON.stringify(by[F[k]]));
  ok('…however many steps back the original is', by[steps(11)]?.customer === 'Elm Yoga', JSON.stringify(by[steps(11)]));
  for (const k of ['price', 'priceCopy', 'priceNew']) ok(`the studio’s own stays its own: ${k}`, by[F[k]]?.whose === 'studio', JSON.stringify(by[F[k]]));
  ok('two files that each took the other’s place are read once, and are the studio’s', by[F.round1]?.whose === 'studio' && by[F.round2]?.whose === 'studio', JSON.stringify([by[F.round1], by[F.round2]]));
  for (const [k, words] of Object.entries({ lostCopy: 'a duplicate', lostEdit: 'an edited copy', lostVersion: 'a new version', early: 'one a client sent before the portal wrote down which', earlyCopy: 'a copy of that one' })) {
    ok(`nobody can tell whose it is, and it says that, never “your own”: ${words}`, by[F[k]]?.whose === 'unknown' && !by[F[k]].customer, JSON.stringify(by[F[k]]));
  }
  ok('…but one whose own note says who sent it is theirs', by[F.lostKnown]?.customer === 'Elm Yoga', JSON.stringify(by[F.lostKnown]));
  const kinds = (r.body?.data?.files || []).map((x) => x.whose).filter((w, i, all) => w !== all[i - 1]).join();
  ok('the studio’s own first, then the other customers’, then the ones nobody can tell', kinds === 'studio,other,unknown', kinds);
  const elm = byId(await list(ELM));
  ok('to Elm themselves, every copy of theirs is theirs', Object.keys(COPIES).every((k) => elm[F[k]]?.whose === 'theirs') && elm[steps(11)]?.whose === 'theirs', Object.keys(COPIES).map((k) => `${k}:${elm[F[k]]?.whose}`).join());
  ok('…and one nobody can tell is still that', elm[F.lostCopy]?.whose === 'unknown', JSON.stringify(elm[F.lostCopy]));
}
{
  for (const k of Object.keys(COPIES)) { const r = await send(HARBOR, [F[k]]); ok(`not sent to somebody else without a yes: ${COPIES[k]}`, r.status === 409 && r.body?.error === 'other_customer_file' && r.body.files[0].customer === 'Elm Yoga' && !r.body.files[0].unknown && mails.length === 0, `${r.status} ${JSON.stringify(r.body)}`); }
  let r = await send(HARBOR, [F.lostCopy]);
  ok('one nobody can tell isn’t sent without a yes either, and it says so in plain words', r.status === 409 && r.body?.error === 'other_customer_file' && r.body.files[0].id === F.lostCopy && r.body.files[0].unknown === true && /We can’t tell whose “Old sketch \(copy\)” is\./.test(r.body.message) && mails.length === 0, `${r.status} ${JSON.stringify(r.body)}`);
  ok('…and a box opened before this can still name it in its question', typeof r.body?.files?.[0]?.customer === 'string' && r.body.files[0].customer.length > 0, JSON.stringify(r.body?.files));
  r = await send(ELM, [F.lostVersion]);
  ok('…to anybody at all', r.status === 409 && mails.length === 0, `${r.status}`);
  r = await send(HARBOR, [F.dup, F.lostCopy], [F.dup]);
  ok('a yes to the one it knows is no yes to the other', r.status === 409 && r.body.files.length === 1 && r.body.files[0].id === F.lostCopy && mails.length === 0, JSON.stringify(r.body));
  r = await send(HARBOR, [F.dup, F.lostCopy], [F.dup, F.lostCopy]);
  ok('with a yes to both it goes, once', r.status === 200 && mails.length === 1, `${r.status} ${JSON.stringify(r.body)}`);
  r = await send(HARBOR, [F.price, F.priceCopy, F.priceNew]);
  ok('the studio’s own file, its copy and its new version go without a question', r.status === 200 && mails.length === 2, `${r.status} ${JSON.stringify(r.body)}`);
  r = await send(ELM, [F.dup, F.edited, F.version, F.dupReceipt]);
  ok('so do Elm’s copies, to Elm', r.status === 200 && mails.length === 3, `${r.status} ${JSON.stringify(r.body)}`);
  broken = (u) => /presence_media\?id=in\.[^&]*&site_id=eq\.[^&]*&select=id,metadata/.test(u);
  r = await send(HARBOR, [F.version]);
  broken = null;
  ok('when the original can’t be read, nothing goes, and it says to try again', r.status === 503 && mails.length === 3 && /nothing went out/.test(r.body?.message || ''), `${r.status} ${JSON.stringify(r.body)}`);
}

// ═══ 2. a page for the studio's clients ═══
db.reset(world());
{
  const all = byId(await agency('GET', '/agency/portal/pages?files=1&who=all'));
  ok('a page’s list says whose each copy is too', Object.keys(COPIES).every((k) => all[F[k]]?.customer === 'Elm Yoga') && all[F.lostCopy]?.whose === 'unknown' && all[F.priceNew]?.whose === 'studio', JSON.stringify([all[F.dup], all[F.lostCopy], all[F.priceNew]]));
  let r = await save([F.price, F.priceNew, F.dup]);
  ok('a copy of a client’s file on a page for all is asked about, and only that one', r.status === 409 && r.body.files.length === 1 && r.body.files[0].id === F.dup && r.body.files[0].customer === 'Elm Yoga', `${r.status} ${JSON.stringify(r.body)}`);
  r = await save([F.dup], { who: [site(ELM)] });
  ok('…and not on a page only that client sees', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await save([F.lostCopy], { who: [site(ELM)] });
  ok('one nobody can tell is asked about on every page', r.status === 409 && r.body.files[0].unknown === true && /We can’t tell whose “Old sketch \(copy\)” is\./.test(r.body.message), `${r.status} ${JSON.stringify(r.body)}`);
  r = await save([F.lostCopy], { who: [site(ELM)], other_files_ok: [F.lostCopy] });
  ok('…a yes saves it', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await save([F.lostCopy, F.price], { who: [site(ELM)], title: 'Welcome' });
  ok('…and it isn’t asked again for the same people', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
}

// ═══ 3. what a copy keeps, so the answer outlives the original ═══
const duplicate = async (id) => (await quiet(async () => out(await A.handleAssetDuplicate(studio, owner, id, {})))).body?.data?.asset?.id;
const replace = (id, withId, more = {}) => quiet(async () => out(await A.handleAssetReplace(req('POST', '/x', { with: withId, ...more }), studio, owner, id, {})));
const status = (id, action) => quiet(async () => out(await A.handleAssetStatus(req('POST', '/x', { action }), studio, owner, id, {})));
const patch = (id, body) => quiet(async () => out(await A.handleAssetUpdate(req('PATCH', '/x', body), studio, owner, id, {})));
const upload = (id, title) => { db.tables.presence_media.push(media(id, title)); return id; };
/** The original is put away and its days run out: the app's own clean-ups take its record. */
const goes = async (id) => {
  if (!row(id)) return true;   // the same clean-up took it
  db.tables.presence_deliverables = db.tables.presence_deliverables.filter((d) => d.media_id !== id);   // taken off the project first, or it couldn't go
  if (row(id).deleted_at) { row(id).deleted_at = '2026-01-01T00:00:00Z'; await quiet(() => reapMedia(100, { orphans: false })); }
  else { Object.assign(row(id), { deleted_at: at(1), trashed_at: at(1) }); await quiet(() => deleteFromTrash(STUDIO, row(id))); }
  return !row(id);
};
db.reset(world());
{
  const mine = await duplicate(F.price), theirs = await duplicate(F.plan), again = await duplicate(theirs);
  const edit = upload(f(301), 'New picture'), editMine = upload(f(302), 'New price picture');
  await patch(edit, { name: 'Floor plan (edited)', metadata: { edited_from: F.plan, edited_from_name: 'Floor plan', edits: { crop: 1 } } });
  await patch(editMine, { metadata: { edited_from: F.price } });
  const copyOfEdit = await duplicate(edit);
  ok('the photo editor’s own notes are kept as before', row(edit)?.metadata?.edited_from === F.plan && row(edit).metadata.edits?.crop === 1, JSON.stringify(row(edit)?.metadata));
  ok('both originals go for good', (await goes(F.plan)) && (await goes(F.price)));
  let by = byId(await list(HARBOR));
  ok('a duplicate still says whose it was made from, with its original gone', by[theirs]?.customer === 'Elm Yoga', JSON.stringify([by[theirs], row(theirs)?.metadata]));
  ok('…and a duplicate of it', by[again]?.customer === 'Elm Yoga', JSON.stringify(by[again]));
  ok('…and an edited copy, and a duplicate of that', by[edit]?.customer === 'Elm Yoga' && by[copyOfEdit]?.customer === 'Elm Yoga', JSON.stringify([by[edit], by[copyOfEdit], row(copyOfEdit)?.metadata]));
  ok('the studio’s own copies stay its own', by[mine]?.whose === 'studio' && by[editMine]?.whose === 'studio', JSON.stringify([by[mine], by[editMine]]));
  ok('every copy between goes too', (await goes(theirs)) && (await goes(edit)));
  by = byId(await list(HARBOR));
  ok('…and the last ones still say it', by[again]?.customer === 'Elm Yoga' && by[copyOfEdit]?.customer === 'Elm Yoga', JSON.stringify([row(again)?.metadata, row(copyOfEdit)?.metadata]));
  const late = await duplicate(again), lost = await duplicate(F.lostCopy);
  by = byId(await list(HARBOR));
  ok('a copy made after that says it as well, and a copy of one nobody can tell is one nobody can tell', by[late]?.customer === 'Elm Yoga' && by[lost]?.whose === 'unknown', JSON.stringify([by[late], by[lost]]));
}
db.reset(world());
{
  const v1 = upload(f(311), 'Price list 2028'), v2 = upload(f(312), 'Logo, third'), v3 = upload(f(313), 'Price list 2029');
  const a = await replace(F.priceNew, v1), b = await replace(F.version, v2), c = await replace(v1, v3);
  ok('three files are replaced', [a, b, c].every((r) => r.status === 200 && r.body?.data?.ok) && row(v2)?.metadata?.replaces === F.version, JSON.stringify([a, b, c]));
  ok('a week on, every version before them is gone', (await goes(F.old)) && (await goes(F.version)) && (await goes(F.priceNew)) && (await goes(v1)));
  const by = byId(await list(HARBOR));
  ok('the newest version of the studio’s own file is still its own', by[v3]?.whose === 'studio', JSON.stringify([by[v3], row(v3)?.metadata]));
  ok('…and the newest version of Elm’s is still Elm’s', by[v2]?.customer === 'Elm Yoga', JSON.stringify([by[v2], row(v2)?.metadata]));
}
db.reset(world());
{
  const copy = await duplicate(F.receipt), v = upload(f(341), 'Receipt, clearer'), r = await replace(F.receipt, v);
  ok('a receipt is replaced, and its cost shows the new one', r.status === 200 && db.tables.presence_customer_costs[0].receipt_media_id === v && !!row(F.receipt), JSON.stringify(r));
  const by = byId(await list(HARBOR));
  ok('…a copy of the old one is still whose the cost was for, in the week the old one is kept too', by[copy]?.customer === 'Elm Yoga' && by[v]?.customer === 'Elm Yoga', JSON.stringify([by[copy], by[v]]));
}
for (const [action, words] of [['approve', 'approved'], ['reject', 'declined']]) {
  db.reset(world());
  db.tables.presence_entitlements.push({ id: 'cccccccc-0000-4000-8000-000000000001', client_id: STUDIO_CLIENT, product: 'presence', plan: 'agency', status: 'active' });   // on its plan a replacement can wait for a yes
  db.tables.presence_offerings.push({ id: 'cccccccc-0000-4000-8000-000000000002', site_id: STUDIO, name: 'Branding', media_id: F.version, is_visible: true, deleted_at: null });   // …when the site uses the file
  const v = upload(f(331), 'Logo, waiting'), asked = await replace(F.version, v, { submit_for_approval: true }), said = await status(v, action), before = row(F.version);
  db.tables.presence_offerings = [];
  if (!before.deleted_at) before.deleted_at = at(1);   // a declined one leaves it in Files; here it goes too, some day
  ok(`a replacement that waited and was ${words} knows whose it was, with every version before it gone`, asked.body?.data?.pending === true && said.status === 200 && (await goes(F.old)) && (await goes(F.version)) && byId(await list(HARBOR))[v]?.customer === 'Elm Yoga',
    JSON.stringify([asked, said, row(v), byId(await list(HARBOR))[v]]));
}
db.reset(world());
{
  await patch(F.dup, { metadata: { original_owners: { [F.plan]: [] }, copy_of: F.price, edits: { crop: 1 } } });
  await patch(F.lostCopy, { metadata: { original_owners: { [F.gone]: [] }, edits: { crop: 1 } } });
  ok('what a copy keeps is the server’s to write, never the page’s', row(F.dup).metadata.edits?.crop === 1 && !row(F.dup).metadata.original_owners && row(F.dup).metadata.copy_of === F.plan && !row(F.lostCopy).metadata.original_owners, JSON.stringify([row(F.dup).metadata, row(F.lostCopy).metadata]));
  broken = (u, m) => m === 'GET' && u.includes('/rest/v1/presence_customer_costs?') && u.includes('receipt_media_id=in.');
  const made = await duplicate(F.plan), v = upload(f(321), 'Logo, again'), r = await replace(F.version, v);
  broken = null;
  ok('when whose it is can’t be read as the copy is made, the copy is still made', !!made && r.status === 200 && row(v)?.metadata?.replaces === F.version, `${made} ${JSON.stringify(r.body)}`);
  ok('…it is whose its original is while that is there', byId(await list(HARBOR))[made]?.customer === 'Elm Yoga');
  await goes(F.plan); await goes(F.old); await goes(F.version);
  const by = byId(await list(HARBOR));
  ok('…and nobody can tell once that is gone', by[made]?.whose === 'unknown' && by[v]?.whose === 'unknown', JSON.stringify([by[made], by[v]]));
}

// ═══ 4. a yes at an email is remembered, for that file and that customer (sales item 529) ═══
// The same question came at every email with such a file, to the same person too. The yes is kept on the file as the email
// goes. It never says whose the file is: that stays "can't tell", for everybody and on every page.
db.reset(world());
{
  const PAT = 'c1111111-0000-4000-8000-000000000001', KIM = 'c1111111-0000-4000-8000-000000000002', LEE = 'c1111111-0000-4000-8000-000000000003';
  const person = (id, name, clientId) => ({ id, site_id: STUDIO, name, email: `${name.toLowerCase()}@people.test`, company: '', client_id: clientId, deleted_at: null, updated_at: at(1) });
  db.tables.presence_contacts.push(person(PAT, 'Pat', client(HARBOR)), person(KIM, 'Kim', null), person(LEE, 'Lee', null));
  const to = async (contact, files, yes) => quiet(async () => out(await RE.handleRecordEmail(req('POST', '/sales/email', { contact_id: contact, subject: `Your file ${++n}`, body: 'Here it is.', files, ...(yes ? { other_files_ok: yes } : {}) }), studio, owner, {})));
  const asks = (r, id) => r.status === 409 && r.body?.error === 'other_customer_file' && r.body.files.some((x) => x.id === id);
  mails.length = 0;
  let r = await send(HARBOR, [F.lostCopy], [F.lostCopy]);
  ok('529: a file nobody can tell goes to Harbor with a yes', r.status === 200 && mails.length === 1, `${r.status} ${JSON.stringify(r.body)}`);
  r = await send(HARBOR, [F.lostCopy]);
  ok('…and the next email to them with it goes without the same question', r.status === 200 && mails.length === 2, `${r.status} ${JSON.stringify(r.body)}`);
  r = await to(PAT, [F.lostCopy]);
  ok('…also to another person of theirs', r.status === 200 && mails.length === 3, `${r.status} ${JSON.stringify(r.body)}`);
  ok('another customer is asked about as before', asks(await send(ELM, [F.lostCopy]), F.lostCopy) && mails.length === 3);
  ok('…and so is somebody who is no customer yet', asks(await to(KIM, [F.lostCopy]), F.lostCopy) && mails.length === 3);
  ok('…and another file nobody can tell, to Harbor', asks(await send(HARBOR, [F.lostEdit]), F.lostEdit) && mails.length === 3);
  ok('it never becomes the studio’s own, or theirs: the list still says nobody can tell, to both', byId(await list(HARBOR))[F.lostCopy]?.whose === 'unknown' && byId(await list(ELM))[F.lostCopy]?.whose === 'unknown', JSON.stringify(byId(await list(HARBOR))[F.lostCopy]));
  r = await save([F.lostCopy], { who: [site(HARBOR)] });
  ok('…a page asks too, also one only Harbor sees', asks(r, F.lostCopy), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  r = await to(KIM, [F.lostCopy], [F.lostCopy]);
  const again = await to(KIM, [F.lostCopy]), lee = await to(LEE, [F.lostCopy]);
  ok('a yes for a person who is no customer yet holds for that person alone', r.status === 200 && again.status === 200 && asks(lee, F.lostCopy) && mails.length === 5, JSON.stringify([r.status, again.status, lee.status]));
  ok('…and Harbor’s stands beside it', (await send(HARBOR, [F.lostCopy])).status === 200);
  const copy = await duplicate(F.lostCopy);
  ok('a copy of it is another file, and is asked about', asks(await send(HARBOR, [copy]), copy), JSON.stringify(row(copy)?.metadata));
  db.tables.presence_deliverables.push(file(9, ELM, F.lostCopy));
  r = await send(HARBOR, [F.lostCopy]);
  ok('once it is known whose it is, that is asked, whatever was said before', asks(r, F.lostCopy) && r.body.files[0].customer === 'Elm Yoga' && !r.body.files[0].unknown, `${r.status} ${JSON.stringify(r.body)}`);
}
db.reset(world());
{
  const real = globalThis.fetch;
  globalThis.fetch = (url, init = {}) => (String(url).startsWith('https://api.resend.com/') ? Promise.resolve(new Response('{"message":"no"}', { status: 503 })) : real(url, init));
  const r = await send(HARBOR, [F.lostCopy], [F.lostCopy]);
  globalThis.fetch = real;
  ok('529: when the email didn’t go, the yes isn’t kept', r.status === 503 && !('may_go_to' in row(F.lostCopy).metadata), `${r.status} ${JSON.stringify(row(F.lostCopy).metadata)}`);
}
db.reset(world());
{
  mails.length = 0;
  let r = await send(HARBOR, [F.dup], [F.dup]);
  ok('529: a yes to a file that is known to be Elm’s is for that email alone', r.status === 200 && (await send(HARBOR, [F.dup])).status === 409 && mails.length === 1, `${r.status} ${mails.length}`);
  const before = JSON.stringify(row(F.price).metadata);
  await send(HARBOR, [F.price], [F.price]);
  ok('…and nothing is written on a file that needed none', JSON.stringify(row(F.price).metadata) === before, JSON.stringify(row(F.price).metadata));
  await patch(F.lostEdit, { metadata: { may_go_to: [client(HARBOR)], edits: { crop: 1 } } });
  ok('the page can’t write a yes on a file', row(F.lostEdit).metadata.edits?.crop === 1 && (await send(HARBOR, [F.lostEdit])).status === 409, JSON.stringify(row(F.lostEdit).metadata));
  // somebody renames it while the email is on its way: their word stays, and so does the yes
  const real = globalThis.fetch; let first = true;
  globalThis.fetch = (url, init = {}) => { if (first && (init.method || 'GET') === 'PATCH' && String(url).includes('/rest/v1/presence_media?')) { first = false; const m = row(F.lostCopy); m.metadata = { ...m.metadata, title: 'Sketch, first idea' }; m.updated_at = '2026-12-20T00:00:00.000Z'; } return real(url, init); };
  r = await send(HARBOR, [F.lostCopy], [F.lostCopy]);
  globalThis.fetch = real;
  ok('a name given meanwhile is kept, and the yes too', r.status === 200 && !first && row(F.lostCopy).metadata.title === 'Sketch, first idea' && (await send(HARBOR, [F.lostCopy])).status === 200, JSON.stringify(row(F.lostCopy).metadata));
  broken = (u, m) => m === 'PATCH' && u.includes('/rest/v1/presence_media?');
  r = await send(HARBOR, [F.lostVersion], [F.lostVersion]);
  broken = null;
  ok('a yes that couldn’t be kept is only asked again: the email went', r.status === 200 && r.body?.data?.sent === true && (await send(HARBOR, [F.lostVersion])).status === 409, `${r.status} ${JSON.stringify(r.body)}`);
}

console.log(`\n════ SALES 518 (a copy of a client's file): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
