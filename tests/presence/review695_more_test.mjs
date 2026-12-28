// ── PR 695's review, the should-fix points ────────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/review695_more_test.mjs
// 1. Saving a site as a template (POST /agency/kits with its pages) and updating one from its site
//    (POST /agency/kits/:id/refresh) copied the photos into the studio's template folder first, and
//    only then read the site's set-up, which now stops on a failed read: the copies were left in
//    storage with nothing pointing at them. The set-up is read first now, and a template whose save
//    fails takes its photo copies back out.
// 2. The change list (lib/diff.ts) compares the draft with the live version. Versions published
//    before the focus fix carry a focus of 0,0 on every photo whose focus was never set; the draft
//    carries none, so every such photo read "gets a new photo". A focus of 0,0 is now the same as none.
// 3. The version clean-up answered ok when it couldn't read the list of sites; now it says it failed,
//    so the 15-minute run's record shows it and the chore is tried again.
// Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ service: 'service-key', parts: true });
const pg = globalThis.fetch;
let copies = 0, removed = 0, lost = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.pathname === '/storage/v1/object/copy') { copies++; return new Response(JSON.stringify({ Key: 'copied' }), { status: 200 }); }
  if (u.pathname.startsWith('/storage/v1/object/') && method === 'DELETE') { removed++; return new Response('{}', { status: 200 }); }
  if (u.pathname.startsWith('/storage/')) return new Response('{}', { status: 200 });
  if (lost && u.pathname.endsWith('/presence_starter_kits') && method !== 'GET') {   // the save's answer is lost on the way back
    if (lost.done) await pg(url, init);
    if (lost.status) return new Response('{}', { status: lost.status });
    throw new DOMException('Signal timed out.', 'TimeoutError');
  }
  return pg(url, init);
};
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
// how a route ended: a failed read thrown, or (the studio routes catch every error) answered 502 naming it
const ending = (p) => p.then(async (r) => (r?.status === 502 && /couldn.t read/.test(await r.clone().text()) ? 'ReadFailed' : `answered ${r?.status}`), (e) => (e && e.name) || String(e));

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', ME = '11111111-1111-4111-8111-111111111111';
const S = 'b1000000-0000-4000-8000-000000000001', PHOTO = 'b2000000-0000-4000-8000-000000000002', KIT = 'b3000000-0000-4000-8000-000000000003';
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const PRINCIPAL = { kind: 'client', userId: 'u1', email: 'eric@studio.example' };
const siteWorld = () => ({
  presence_agency_clients: [{ agency_id: AG, site_id: S, status: 'active' }],
  presence_sites: [{ id: S, client_id: 'c1', template_slug: 'atelier', template_version: '1', edition: 'presence', status: 'live' }],
  presence_settings: [{ site_id: S, industry_key: 'bakery', category_order: [], blocks: [{ id: 'pic', type: 'image', image_id: PHOTO }], pages: [], nav: [] }],
  presence_media: [{ id: PHOTO, site_id: S, storage_path: `presence-media/${S}/bread.jpg`, alt_text: 'Bread', mime: 'image/jpeg', deleted_at: null }],
  presence_identity: [{ site_id: S, business_name: 'Maple Bakery' }],
  presence_offerings: [], presence_faqs: [], presence_brand_profile: [], presence_dev_customizations: [], presence_content_library: [],
  presence_appointment_types: [], presence_booking_settings: [], presence_sales_templates: [], presence_reserved_json: [],
  presence_starter_kits: [{ id: KIT, agency_id: AG, name: 'Bakery', created_from_site: S, payload: { layout: { v: 1, media: [], settings: {}, library: [] } } }],
});

// ═══ 1. templates: the set-up is read before any photo is copied ═══
{
  const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
  const save = () => handleAgency(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ site_id: S, name: 'Bakery two', with_pages: true }), headers: { 'Content-Type': 'application/json' } }), '/agency/kits', 'POST', member, PRINCIPAL, {});
  db.reset(siteWorld()); copies = 0;
  db.failMethod.set('presence_appointment_types', 'GET');   // a part of the set-up can't be read
  const end = await quiet(() => ending(save()));
  db.failMethod.delete('presence_appointment_types');
  ok('save as a template, the set-up unreadable: it stops (a failed read)', end === 'ReadFailed', end);
  ok('…before any photo was copied into the template folder (was: copied, then left there for good)', copies === 0, `${copies} copies`);
  db.reset(siteWorld()); copies = 0; removed = 0;
  db.failMethod.set('presence_starter_kits', 'POST');   // the template itself doesn't save
  const r = await quiet(() => save());
  db.failMethod.delete('presence_starter_kits');
  ok('save as a template, the template refused: its photo copies are taken back out', r.status === 502 && copies === 1 && removed === 1, `${r.status} ${copies} copied, ${removed} removed`);
  db.reset(siteWorld()); copies = 0;
  const good = await quiet(() => save());
  ok('save as a template, every read working: it saves, with its photo copied', good.status === 200 && copies === 1, `${good.status} ${copies}`);
}
{
  const { handleKitSend } = await import('../../supabase/functions/presence/agency/kit_send.ts');
  db.reset(siteWorld()); copies = 0;
  db.failMethod.set('presence_appointment_types', 'GET');
  const end = await quiet(() => ending(handleKitSend(new Request('http://stub.local/x', { method: 'POST', body: '{}' }), `/agency/kits/${KIT}/refresh`, 'POST', member, PRINCIPAL, {})));
  db.failMethod.delete('presence_appointment_types');
  ok('update a template from its site, the set-up unreadable: it stops before any photo is copied', end === 'ReadFailed' && copies === 0, `${end}, ${copies} copies`);
}
{
  // whole copies, Dec 27: a save can be made though its answer is an error, or never comes. Its photo
  // copies were deleted then, out of a template that had saved, and it was said not to have saved.
  const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
  const ask = async (method, path, body, how) => { lost = how; const r = await quiet(() => handleAgency(new Request('http://stub.local/x', { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), path, method, member, PRINCIPAL, {})); lost = null; return { status: r.status, body: await r.json() }; };
  const DO = { save: ['POST', '/agency/kits', { site_id: S, name: 'Bakery two', with_pages: true }], update: ['POST', `/agency/kits/${KIT}/refresh`, {}] };
  const said = (r) => (r.status === 200 ? 'saved' : r.body.error);
  for (const [what, [method, path, body]] of Object.entries(DO)) for (const [how, want, gone] of [
    [{ done: true, status: 500 }, 'saved', 0], [{ done: true }, 'saved', 0], [{ done: true, status: 504 }, 'saved', 0],
    [{ done: false, status: 500 }, 'write_failed', 1], [{ done: false }, 'cannot_tell', 0], [{ done: false, status: 504 }, 'cannot_tell', 0],
  ]) {
    db.reset(siteWorld()); copies = 0; removed = 0;
    const r = await ask(method, path, body, how);
    ok(`${what}, ${how.done ? 'made' : 'not made'} and answered ${how.status || 'nothing'}: ${want}, ${gone ? 'its photo copies taken back out' : 'its photo copies left alone'}`, said(r) === want && copies === 1 && removed === gone, `${said(r)}, ${removed} of ${copies} removed`);
    const told = (db.tables.ops_errors || []).map((x) => `${x.kind}: ${x.detail}`);
    ok('…and copies are named on the Health page only when nobody can tell whose they are', want === 'cannot_tell' ? told.length === 1 && /a set of photo copies/.test(told[0]) && told[0].includes(`Of 1 files in templates/${AG}/`) : !told.length, told.join('; ') || 'nothing written');
  }
  for (const [how, n] of [[{ done: true, status: 500 }, 1], [{ done: true }, 1], [null, 0]]) {   // a template that has a photo, removed
    db.reset(siteWorld()); removed = 0; db.tables.presence_starter_kits[0].payload.layout.media = [{ id: PHOTO, storage_path: `presence-media/templates/${AG}/${PHOTO}.jpg` }];
    const r = await ask('DELETE', `/agency/kits/${KIT}`, {}, how), told = (db.tables.ops_errors || []).filter((x) => String(x.detail).includes(KIT)).length;
    ok(`remove, ${how ? `answered ${how.status || 'nothing'}: its photos stay, and that is on the Health page` : 'answered: its photo goes with it, and nothing is written'}`, said(r) === (how ? 'cannot_tell' : 'saved') && removed === (how ? 0 : 1) && told === n, `${said(r)}, ${removed} removed, ${told} written`);
  }
  for (const method of ['PATCH', 'DELETE']) for (const done of [true, false]) {
    db.reset(siteWorld());
    const r = await ask(method, `/agency/kits/${KIT}`, { name: 'Loaves' }, { done, status: 500 });
    ok(`${method === 'PATCH' ? 'rename' : 'remove'}, ${done ? 'made' : 'not made'} and answered 500: never "not one of your kits"`, said(r) === 'cannot_tell', said(r));
  }
}

// ═══ 2. the change list: a focus of 0,0 is the same as none ═══
{
  const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
  const ref = (focal) => ({ alt: 'Bread', variants: { w800: '/img/a-800.webp' }, width: 1200, height: 800, ...(focal ? { focal } : {}) });
  const content = (focal) => ({
    identity: { business_name: 'Maple Bakery' }, locations: [], testimonials: [], faqs: [], posts: [], redirects: [],
    offerings: [{ id: 'o1', name: 'Bread', category: 'Bakes', description: '', price_text: '$5', media: ref(focal), sort_order: 1 }],
    settings: { blocks: [{ type: 'image', title: 'Hi', image: ref(focal) }], cover: ref(focal), logo: null, og_image: null, sections: { hidden: [], order: [] }, category_order: [], pages_noindex: [], page_seo: {} },
  });
  const live = content({ x: 0, y: 0 });   // published before the fix
  const draft = content(null);            // the same draft, read after it
  const said = describeChanges(draft, live);
  ok('change list: a version published before the focus fix and today\'s draft read the same (was: "“Bread” gets a new photo")', said.count === 0, JSON.stringify(said).slice(0, 300));
  const moved = describeChanges(content({ x: 30, y: 70 }), live);
  ok('change list: a focus the owner really set still shows as a change', moved.count > 0, JSON.stringify(moved).slice(0, 200));
}

// ═══ 3. the version clean-up says it failed when it can't read the list of sites ═══
{
  const { reapSnapshots } = await import('../../supabase/functions/presence/lib/snapshot_gc.ts');
  const { sweepIssues } = await import('../../supabase/functions/presence/routes/system.ts');
  db.reset({ presence_sites: [{ id: S }], presence_snapshots: [] });
  db.failMethod.set('presence_sites', 'GET');
  const r = await quiet(() => reapSnapshots(200, Date.parse('2026-12-13T18:00:00Z')));
  db.failMethod.delete('presence_sites');
  ok('version clean-up, the list of sites unreadable: it reports a failure (was: ok, with nothing looked at)', r.ok === false && r.sites_scanned === 0, JSON.stringify(r));
  ok('…which marks the 15-minute run\'s record', sweepIssues({ snapshot_gc: r }).length === 1, JSON.stringify(sweepIssues({ snapshot_gc: r })));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
