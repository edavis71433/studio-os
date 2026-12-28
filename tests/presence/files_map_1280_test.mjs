// ── Builder 1280 (the full test site, Dec 27 2026): Files knows the map drawn of the address is used ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/files_map_1280_test.mjs
// The picture "Map of 630 W 5th St" was on the published Contact page while Files said "Not on your site", "Not used
// anywhere yet" and counted it among the ones to tidy up. No setting names it, only the server's own note. Files names it
// now, by the rule the pages are drawn with; and it can still be deleted, which is how it is taken off.
// Drives the real routes against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({ url: 'https://db.test' });
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), say = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/')) return say({ signedURL: '/object/sign/x?token=t', signedUrl: '/object/sign/x?token=t' });
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return say([{ files: 2, bytes: 2000 }]);
  return pg(url, init);
};
const A = await import('../../supabase/functions/presence/routes/assets.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ': ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-00000000abcd`;
const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SITE = hex(1, 1), MAP = hex(2, 1), PHOTO = hex(2, 2), LIB = hex(3, 1), ADDRESS = '12 Olive Ave, Burbank, CA 91502';
const site = { id: SITE, client_id: hex(9, 1), status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const file = (id, over = {}) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: 'A photo of the shop', mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: {}, asset_status: 'approved', created_at: day(4), deleted_at: null, trashed_at: null, ...over });
const place = (over = {}) => ({ id: hex(4, 1), site_id: SITE, address_line1: '12 Olive Ave', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', goes_to_customers: false, created_at: day(9), ...over });
const settings = (over = {}) => ({ site_id: SITE, logo_media_id: null, og_media_id: null, cover_media_id: null, icon_media_id: null, blocks: [], pages: [], page_seo: {}, brand_kit: {}, industry_key: 'bakery', post_authors: [], updated_at: day(3), ...over });
const start = (o = {}) => {
  db.reset({
    presence_media: [file(MAP, { alt_text: `Map of ${ADDRESS}`, collection: 'map', metadata: { address: ADDRESS } }), file(PHOTO)],
    presence_settings: [settings(o.settings)], presence_locations: [place(o.place)], presence_content_library: o.library || [],
    presence_sales_templates: o.note === null ? [] : [{ id: hex(7, 1), site_id: SITE, kind: 'proposal', name: '__place_map__', title: '', body: JSON.stringify({ address: ADDRESS, media_id: MAP, lat: 1, lon: 2, drawn_at: day(2) }), created_by: 'system', deleted_at: null, updated_at: day(1), created_at: day(1) }],
    presence_offerings: [], presence_posts: [], presence_deliverables: [], presence_change_events: [], presence_publishes: [], presence_snapshots: [], presence_service_links: [],
    presence_entitlements: [{ client_id: hex(9, 1), product: 'presence', plan: 'presence', status: 'active' }], presence_sites: [{ id: SITE, client_id: hex(9, 1), status: 'live' }],
    presence_customer_costs: [], presence_project_messages: [], presence_support_messages: [], presence_broadcasts: [], presence_broadcast_sends: [], presence_proposals: [], presence_sent_emails: [], presence_deleted_pages: [], presence_projects: [],
  });
  db.fail.clear(); db.failMethod.clear();
};
const body = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const list = async () => (await quiet(async () => body(await A.handleAssetsList(new Request('http://stub.local/assets'), site, {})))).json?.data;
const used = async () => !!(await list())?.assets?.find((a) => a.id === MAP)?.in_use;
const panel = async (id = MAP) => (await quiet(async () => body(await A.handleAssetDetail(site, id, {})))).json?.data || {};
const unused = async () => ((await quiet(async () => body(await A.handleAssetsHealth(site, {})))).json?.data?.findings || []).filter((f) => f.kind === 'unused').map((f) => f.asset_id);
const mapHere = (over = {}) => ({ id: 'b1', type: 'map', title: 'Find us', address: '', image_media_id: '', ...over });

{ // the report's own case: a site with an address, its map drawn, and nothing else about a map anywhere
  start();
  const l = await list(), p = await panel(), left = await unused();
  ok('1280: its card says it is on the site (was: “Not on your site”)', l.assets.find((a) => a.id === MAP).in_use === true && l.assets.find((a) => a.id === PHOTO).in_use === false, JSON.stringify(l.assets.map((a) => [a.id, a.in_use])));
  ok('1280: the line on top no longer counts it, and still counts a photo nothing uses', JSON.stringify(left) === JSON.stringify([PHOTO]), String(left));
  ok('1280: its panel names the place (was: “Not used anywhere yet”)', p.usage?.length === 1 && p.usage[0].label === 'the map of your address, on your Contact page' && p.summary.headline === 'Used as the map of your address, on your Contact page.' && p.asset.in_use === true, JSON.stringify([p.usage, p.summary]));
  ok('1280: …as a place that doesn’t hold a Delete back', p.usage?.[0]?.holds === false && p.usage_complete === true);
  ok('1280: another photo’s panel says nothing of it', (await panel(PHOTO)).usage?.length === 0);
}
{ // it can be deleted, stays deleted, and goes for good
  start();
  const d = await quiet(async () => body(await A.handleAssetDelete(site, owner, MAP, {}))), row = () => db.tables.presence_media.find((m) => m.id === MAP);
  ok('1280: it can still be deleted', d.status === 200 && !!row().trashed_at, JSON.stringify(d));
  const draft = await quiet(() => A.draftUses(site));
  ok('1280: …the daily sweep doesn’t take it for a photo the draft uses, and put it back', draft.complete && !draft.ids.has(MAP));
  const g = await quiet(async () => body(await A.handleAssetDeleteForGood(site, owner, MAP, {})));
  ok('1280: …and Delete for good isn’t refused as “in use again”', g.json?.error !== 'in_use', JSON.stringify(g));
}
{ // where no page shows it, it isn't used
  start({ place: { address_line1: '40 Magnolia Blvd' } }); ok('1280: the address changed since: the old map is on no page', await used() === false);
  start({ place: { goes_to_customers: true } }); ok('1280: a business that goes to its customers shows no map', await used() === false);
  start({ note: null }); ok('1280: no map drawn yet: nothing said', await used() === false);
  const own = { slug: 'find-us', title: 'Find us', serves: 'contact', blocks: [mapHere({ image_media_id: PHOTO })] };
  start({ settings: { pages: [own] } }); ok('1280: the Contact page has a map picture of its own, and no other section shows one', await used() === false);
  start({ settings: { pages: [own], blocks: [mapHere()] } });
  ok('1280: …a Map section elsewhere with no picture of its own does', (await panel()).usage?.[0]?.label === 'the map of your address, in a Map section', JSON.stringify((await panel()).usage));
  start({ settings: { pages: [own], blocks: [{ type: 'linked', ref: LIB }] }, library: [{ id: LIB, site_id: SITE, name: 'Our map', payload: mapHere() }] });
  ok('1280: …and so does a saved section placed on a page', await used() === true);
  start({ settings: { pages: [own], blocks: [mapHere({ address: '9 Elm St, Ojai, CA' })] } }); ok('1280: …one for another address doesn’t', await used() === false);
}
{ // a read that fails never takes the page down, and the panel says it couldn't check everything
  start(); db.fail.add('presence_sales_templates');
  const l = await list(), p = await panel();
  ok('1280: when the note can’t be read the list still answers, and the panel says it couldn’t check every place', l?.assets?.length === 2 && p.usage_complete === false, JSON.stringify([l?.assets?.length, p.usage_complete]));
  start(); db.fail.add('presence_locations');
  const l2 = await list(), p2 = await panel();
  ok('1280: …and the same when only the address can’t be read', l2?.assets?.length === 2 && p2.usage_complete === false, JSON.stringify([l2?.assets?.length, p2.usage_complete]));
}

const bad = results.filter((r) => !r.p);
console.log(`\nfiles_map_1280: ${results.length - bad.length} of ${results.length} passed`);
if (bad.length) { console.log(bad.map((b) => '  FAIL ' + b.n).join('\n')); Deno.exit(1); }
Deno.exit(0);
