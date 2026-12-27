// ── Builder 1010 (Dec 22): Replace moves every place that uses a file, and what went out keeps its own ──────
//   deno run --allow-read --allow-env --allow-net tests/presence/replace_keeps_1010_test.mjs
// Replace said every place showed the new file and moved the website's own uses alone. An email waiting to go out, the
// client portal's cover, a proposal's cover and a cost's receipt stayed on the old file, which opens nowhere once it is put
// away, and so did the files on project and support messages. Eight days later the clean-up deleted the stored file, and a
// receipt was gone for good.
// Now: what is still the studio's to change moves. What went out stays as it went out, and the file it went out with stays
// stored and still opens for as long as something names it.
// Drives the real routes and the real clean-up against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

Deno.env.set('APP_URL', 'https://app.example');
Deno.env.set('RESEND_KEY', 're_test');
const db = installFakePostgrest({ url: 'https://db.test' });
const pg = globalThis.fetch;
let gone = new Set(), storeBusy = false, before = null, refuse = null, absent = null;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)), method = (init.method || 'GET').toUpperCase();
  const say = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/storage/')) {
    if (method === 'DELETE') { if (storeBusy) return say({ message: 'busy' }, 503); gone.add(u.pathname.split('/').pop().replace(/\.\w+$/, '')); return say({}); }
    if (/\/sign\//.test(u.pathname)) return say({ signedURL: `/object/sign/${u.pathname.split('/').pop()}?token=t`, signedUrl: '/object/sign/x?token=t' });
    return say({});
  }
  if (u.pathname === '/rest/v1/rpc/presence_media_usage') return say([{ files: 3, bytes: 3000 }]);
  if (u.hostname === 'api.resend.com') return say({ id: 'mail' });
  if (absent && u.pathname === `/rest/v1/${absent}`) return say({ code: 'PGRST205', message: `Could not find the table 'public.${absent}' in the schema cache` }, 404);
  // a write the database turns down, or something that lands just before one
  if (refuse && refuse(method, u)) return say({ message: 'canceling statement due to statement timeout' }, 503);
  if (before && method === 'PATCH' && u.pathname === `/rest/v1/${before.table}`) { const f = before.run; before = null; f(); }
  return pg(url, init);
};
const P = '../../supabase/functions/presence';
const A = await import(`${P}/routes/assets.ts`);
const { reapMedia } = await import(`${P}/lib/media_gc.ts`);
const { deleteMedia } = await import(`${P}/lib/media.ts`);
const { loadUpdateExtras, handleEmailImage } = await import(`${P}/lib/update_media.ts`);
const { coverUrlOf } = await import(`${P}/routes/studio_brand.ts`);
const { pageForView } = await import(`${P}/routes/proposal_pages.ts`);
const { readPortalSettings } = await import(`${P}/lib/portal_settings.ts`);
const { readPortalPages } = await import(`${P}/lib/portal_pages.ts`);
const { handleClientKitFile } = await import(`${P}/routes/client_kit.ts`);
const { handleEmailFile } = await import(`${P}/lib/record_files.ts`);
const { readWelcome, sendJoinWelcome } = await import(`${P}/lib/join_welcome.ts`);
const { handleWelcomePut } = await import(`${P}/routes/list_welcome.ts`);
const { handleIntakePublic } = await import(`${P}/routes/intake_public.ts`);
const { handleClientTools } = await import(`${P}/agency/client_tools.ts`);
const { linkToken } = await import(`${P}/lib/intake_form.ts`);
const { fileToken } = await import('../../supabase/functions/_shared/email_infra.ts');

const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ': ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };
const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-00000000abcd`;
const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const SITE = hex(1, 1), OLD = hex(2, 1), NEW = hex(2, 2), OTHER = hex(2, 3), NEWER = hex(2, 4);
const site = { id: SITE, client_id: hex(9, 1), status: 'live', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: 'u1', email: 'owner@example.test', jwt: 'jwt-owner', member: { site_id: SITE, role: 'business_owner' } };
const file = (id, over = {}) => ({ id, site_id: SITE, storage_path: `presence-media/${SITE}/${id}.jpg`, alt_text: `Photo ${id.slice(0, 8)}`, mime: 'image/jpeg', bytes: 1000, width: 800, height: 600, tags: [], collection: '', metadata: {}, asset_status: 'approved', client_private: false, trashed_at: null, deleted_at: null, created_at: day(90), checked_at: day(90), trash_looked_at: null, ...over });
const world = (over = {}) => ({
  presence_media: [file(OLD), file(NEW), file(OTHER), file(NEWER)],
  presence_settings: [{ site_id: SITE, logo_media_id: null, og_media_id: null, cover_media_id: null, icon_media_id: null, blocks: [], pages: [], page_seo: {}, brand_kit: {}, industry_key: 'bakery', post_authors: [], updated_at: day(3) }],
  presence_offerings: [], presence_posts: [], presence_deliverables: [], presence_content_library: [], presence_change_events: [], presence_publishes: [], presence_snapshots: [], presence_service_links: [],
  presence_entitlements: [{ client_id: hex(9, 1), product: 'presence', plan: 'presence', status: 'active' }], presence_sites: [{ id: SITE, client_id: hex(9, 1), status: 'live' }],
  presence_customer_costs: [], presence_project_messages: [], presence_support_messages: [], presence_broadcasts: [], presence_broadcast_sends: [], presence_sales_templates: [], presence_proposals: [], presence_sent_emails: [], presence_contracts: [], presence_invoices: [], presence_scheduled_publishes: [], presence_launches: [], ...over });
const start = (over) => { db.reset(world(over)); db.fail.clear(); db.failMethod.clear(); db.refusedOnPurpose = false; gone = new Set(); storeBusy = false; before = null; refuse = null; absent = null; };
const T = (t) => db.tables[t], row = (id) => T('presence_media').find((m) => m.id === id);
const body = async (res) => ({ status: res.status, json: await res.json().catch(() => null) });
const send = (x) => new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify(x) });
const replace = (id = OLD, withId = NEW, websiteSeat = false) => quiet(async () => body(await A.handleAssetReplace(send({ with: withId }), site, owner, id, {}, websiteSeat)));
const undo = (id = NEW, websiteSeat = false) => quiet(async () => body(await A.handleAssetRollback(site, owner, id, {}, websiteSeat)));
const del = (id = OLD) => quiet(async () => body(await A.handleAssetDelete(site, owner, id, {})));
const panel = async (id = OLD, websiteSeat = false) => (await quiet(async () => body(await A.handleAssetDetail(site, id, {}, websiteSeat)))).json?.data || {};
const opens = async (id) => (await quiet(async () => body(await A.handleAssetDownload(site, id, {})))).status === 200;
const clean = (limit = 100) => quiet(() => reapMedia(limit));
const eightDaysOn = async (id = OLD) => { row(id).deleted_at = day(8); return clean(); };
const askAgain = (id = OLD) => { const r = row(id); if (r) r.trash_looked_at = day(2); return clean(); };   // a day after it was kept
const has = (list, words) => (list || []).some((x) => x.includes(words));
// a setting kept as one record under a name of its own
const saved = (name, value, over = {}) => ({ id: hex(7, 1), site_id: SITE, kind: 'proposal', name, title: '', body: JSON.stringify(value), created_by: 'studio', deleted_at: null, updated_at: day(1), created_at: day(1), ...over });
const kept = (name) => JSON.parse(T('presence_sales_templates').find((t) => t.name === name).body);
const email = (over = {}) => ({ id: hex(6, 1), site_id: SITE, status: 'scheduled', subject: 'Holiday hours', body: `Hello!\n\n![Our oven](media:${OLD})\n\nSee you soon.`, audience: 'all', scheduled_at: day(-3), sent_at: null, updated_at: day(1), created_at: day(1), ...over });
const pageOf = (photo) => ({ v: 1, design: 'photo', cover: { eyebrow: '', title: 'A new website', sub: '', photo_id: photo }, sections: [], packages: [], addons: [] });
const proposal = (over = {}) => ({ id: hex(8, 5), site_id: SITE, deal_id: hex(8, 9), title: 'A new website', status: 'draft', version: 1, page: pageOf(OLD), line_items: [], terms: '', subtotal_cents: 0, currency: 'usd', deleted_at: null, sent_at: null, updated_at: day(1), created_at: day(1), ...over });
const pictureIn = async (id) => (await handleEmailImage(id, 'sig', { token: async () => 'sig' })).status === 302;
const picturesFor = async (text) => Object.keys((await loadUpdateExtras(SITE, text, { imageUrl: async (id) => `https://x.test/${id}` })).images);

// ═══ 1. what is still the studio's to change moves, and the answer names it ═══
{
  start({ presence_broadcasts: [email(), email({ id: hex(6, 2), status: 'draft', subject: 'Spring menu', scheduled_at: null, body: `![Loaves](media:${OLD.toUpperCase()})\n![Window](media:${OTHER})` })] });
  const was = structuredClone(T('presence_broadcasts')[0]);
  const r = await replace(), [a, b] = T('presence_broadcasts');
  ok('1010: an email waiting to go out has the new photo (was: the old one, so it would have gone out with none)', r.status === 200 && a.body === was.body.replace(OLD, NEW) && JSON.stringify(await picturesFor(a.body)) === JSON.stringify([NEW]), JSON.stringify([r.status, a.body]));
  ok('1010: …it still goes out when it was set to, with the same subject, to the same people', ['status', 'subject', 'audience', 'scheduled_at', 'created_at'].every((k) => a[k] === was[k]));
  ok('1010: …a draft too, and its other photo stays', b.body === `![Loaves](media:${NEW})\n![Window](media:${OTHER})`, b.body);
  ok('1010: …the answer names both and asks for no publish', has(r.json?.data?.affects, 'the email “Holiday hours” (scheduled)') && has(r.json?.data?.affects, 'the email “Spring menu” (draft)') && r.json?.data?.requires_publish === false && !r.json?.data?.keeps?.length, JSON.stringify(r.json?.data));
  await eightDaysOn();
  ok('1010: …and nothing names the old photo, so eight days later it goes', gone.has(OLD) && !row(OLD));
}
{
  start({ presence_sales_templates: [saved('__portal_settings__', { off: ['book'], welcome: 'Hello', look: { cover_media_id: OLD, heading_font: 'inter' } })] });
  const r = await replace(), s = kept('__portal_settings__'), look = (await readPortalSettings(SITE)).look;
  ok('1010: the client portal’s cover is the new photo (was: none)', r.status === 200 && look.cover_media_id === NEW && !!(await coverUrlOf(SITE, look.cover_media_id)) && has(r.json?.data?.affects, 'cover of your client portal'), JSON.stringify([look, r.json?.data]));
  ok('1010: …and the portal’s other choices stay', JSON.stringify(s) === JSON.stringify({ off: ['book'], welcome: 'Hello', look: { cover_media_id: NEW, heading_font: 'inter' } }), JSON.stringify(s));
}
{
  start({ presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, deal_id: hex(8, 9), label: 'Print run', amount_cents: 9900, invoice_id: hex(8, 8), receipt_media_id: OLD, deleted_at: null, updated_at: day(2) }, { id: hex(8, 2), site_id: SITE, deal_id: hex(8, 9), label: 'Taken off', amount_cents: 100, invoice_id: null, receipt_media_id: OLD, deleted_at: day(1), updated_at: day(2) }] });
  const r = await replace(), [c, off] = T('presence_customer_costs');
  ok('1010: a cost’s receipt is the new file, and opens (was: “That file isn’t here”, and gone for good eight days later)', c.receipt_media_id === NEW && await opens(c.receipt_media_id) && has(r.json?.data?.affects, 'the receipt on the cost “Print run”'), JSON.stringify([c.receipt_media_id, r.json?.data]));
  ok('1010: …the cost’s amount and its invoice stay', c.amount_cents === 9900 && c.invoice_id === hex(8, 8));
  ok('1010: …a cost taken off its deal moves too, and isn’t named', off.receipt_media_id === NEW && !has(r.json?.data?.affects, 'Taken off'));
}
{
  start({ presence_proposals: [proposal()] });
  const r = await replace(), p = T('presence_proposals')[0];
  ok('1010: a draft proposal’s cover is the new photo (was: none)', p.page.cover.photo_id === NEW && !!(await pageForView(SITE, p.page))?.cover.photo_url && has(r.json?.data?.affects, 'the cover of the proposal “A new website” (draft)'), JSON.stringify([p.page.cover, r.json?.data]));
  ok('1010: …its title and everything else on the page stay', JSON.stringify({ ...p.page, cover: { ...p.page.cover, photo_id: OLD } }) === JSON.stringify(pageOf(OLD)));
}
{
  const PAGE = hex(4, 7);
  start({ presence_sales_templates: [
    saved('__portal_pages__', { pages: [{ id: PAGE, title: 'Welcome', words: 'Start here', items: [{ kind: 'file', label: 'Price list', media_id: OLD }, { kind: 'file', label: 'Map', media_id: OTHER }], who: 'all', home: false, updated_at: day(1) }], links: [] }),
    saved('__handover_kit__', { v: 1, contact: { name: 'Ana', email: 'ana@example.test', phone: '', hours: '' }, guides: [], videos: [], files: [OTHER, OLD], shown: true, shown_at: day(2), emailed_at: null, updated_at: day(2), updated_by: 'studio' }, { id: hex(7, 2) }),
    saved('__place_map__', { address: '1 Baker Street, London', media_id: OLD, lat: 1, lon: 2, drawn_at: day(9) }, { id: hex(7, 3) }),
    saved('__copied_from__', { from: hex(1, 7), at: day(4), sections: [], media: [OLD], kept: false }, { id: hex(7, 4) }),
  ] });
  const r = await replace(), items = (await readPortalPages(SITE)).pages[0].items, kit = await quiet(async () => body(await handleClientKitFile(site, NEW, {})));
  ok('1010: a file on a portal page is the new one (was: “That file isn’t there any more”)', items[0].media_id === NEW && items[0].label === 'Price list' && items[1].media_id === OTHER && has(r.json?.data?.affects, 'a page in your client portal'), JSON.stringify([items, r.json?.data?.affects]));
  ok('1010: a file in the hand-over kit is the new one, in its place, and opens (was: it dropped out)', JSON.stringify(kept('__handover_kit__').files) === JSON.stringify([OTHER, NEW]) && kit.status === 200 && has(r.json?.data?.affects, 'the hand-over kit'), JSON.stringify([kept('__handover_kit__').files, kit.status]));
  ok('1010: the map drawn of the address is the new picture, and that one is on the website, so it asks for a publish', kept('__place_map__').media_id === NEW && has(r.json?.data?.affects, 'the map') && r.json?.data?.requires_publish === true, JSON.stringify([kept('__place_map__'), r.json?.data]));
  ok('1010: the note of which photos came with a copied site isn’t touched: the new one is the studio’s own', JSON.stringify(kept('__copied_from__').media) === JSON.stringify([OLD]) && !r.json?.data?.keeps?.length);
  await eightDaysOn();
  ok('1010: …and that note doesn’t keep the old file stored', gone.has(OLD) && !row(OLD));
}

// ═══ 2. what went out stays as it went out, and its file still opens, eight days on too ═══
{
  const MSG = { id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), audience: 'client', body: 'Here it is', author: 'studio', author_kind: 'client', attachment_media_id: OLD, deleted_at: null, created_at: day(9) };
  start({ presence_project_messages: [MSG], presence_support_messages: [{ id: hex(5, 2), site_id: SITE, request_id: hex(4, 2), body: 'Here it is', author: 'studio', author_kind: 'client', attachment_media_id: OLD, deleted_at: null, created_at: day(9) }] });
  const was = JSON.stringify([T('presence_project_messages'), T('presence_support_messages')]);
  const r = await replace();
  ok('1010: a file sent with a project or support message stays the one that was sent, and opens (was: “That file isn’t here”)', r.status === 200 && JSON.stringify([T('presence_project_messages'), T('presence_support_messages')]) === was && await opens(OLD), JSON.stringify([r.status, await opens(OLD)]));
  ok('1010: …the answer says they keep the earlier file, and doesn’t say they moved', has(r.json?.data?.keeps, 'project message') && has(r.json?.data?.keeps, 'support request') && !r.json?.data?.affects?.length, JSON.stringify(r.json?.data));
  ok('1010: …the old file is out of Files all the same', !!row(OLD).deleted_at && row(OLD).metadata.replaced_by === NEW);
  await eightDaysOn();
  ok('1010: …eight days later it is still stored and still opens (was: deleted for good)', !gone.has(OLD) && !!row(OLD) && await opens(OLD));
  T('presence_support_messages').length = 0; T('presence_project_messages')[0].deleted_at = day(1); await askAgain();
  ok('1010: …also while a message is removed but not yet gone', !gone.has(OLD) && !!row(OLD));
  T('presence_project_messages').length = 0; await askAgain();
  ok('1010: …and it goes once no message names it', gone.has(OLD) && !row(OLD));
}
{
  start({ presence_broadcasts: [email({ status: 'sent', sent_at: day(5), scheduled_at: null }), email({ id: hex(6, 2), subject: 'On its way', status: 'sending' }), email({ id: hex(6, 3), subject: 'Half of them', status: 'scheduled' }), email({ id: hex(6, 4), subject: 'Broke partway', status: 'draft', scheduled_at: null }), email({ id: hex(6, 5), subject: 'Not begun', status: 'canceled' })],
    presence_broadcast_sends: [3, 4].map((i) => ({ id: hex(3, i), broadcast_id: hex(6, i), site_id: SITE, email: `p${i}@example.test`, status: 'sent', reason: '', created_at: day(1) })) });
  const was = T('presence_broadcasts').map((b) => b.body);
  const r = await replace(), now = T('presence_broadcasts').map((b) => b.body);
  ok('1010: an email that went out, is going out, or that some people have already keeps its photo for everyone', [0, 1, 2, 3].every((i) => now[i] === was[i]) && now[4] !== was[4], JSON.stringify(now));
  ok('1010: …the answer says which', ['“Holiday hours” (already sent)', '“On its way” (already sent)', '“Half of them” (partly sent)', '“Broke partway” (partly sent)'].every((x) => has(r.json?.data?.keeps, x)) && has(r.json?.data?.affects, '“Not begun”'), JSON.stringify(r.json?.data));
  ok('1010: …the photo still shows in the inbox it went to, in the studio’s own view of it, and for the people still to get it (was: a blank)', await pictureIn(OLD) && JSON.stringify(await picturesFor(was[2])) === JSON.stringify([OLD]));
  await eightDaysOn();
  ok('1010: …eight days on too', !gone.has(OLD) && await pictureIn(OLD));
  row(OLD) ? Object.assign(row(OLD), { metadata: {}, trashed_at: day(1) }) : null;
  ok('1010: a photo its owner put in the Trash still shows nowhere, as before', !(await pictureIn(OLD)) && !(await picturesFor(was[0])).length && !(await opens(OLD)));
}
{
  start({ presence_sent_emails: [{ id: hex(6, 7), site_id: SITE, to_email: 'ana@example.test', subject: 'Your logo files', files: [{ media_id: OTHER, name: 'A', mime: 'image/png', bytes: 1 }, { media_id: OLD, name: 'Logo', mime: 'image/png', bytes: 1 }], sent_at: day(3), created_at: day(3) }] });
  const link = async () => (await handleEmailFile(hex(6, 7), 1, await fileToken(hex(6, 7), 1))).status;
  const r = await replace();
  ok('1010: the link in an email that carried the file still opens it (was: “This file isn’t there any more”)', await link() === 302 && has(r.json?.data?.keeps, 'a file sent with the email “Your logo files”') && T('presence_sent_emails')[0].files[1].media_id === OLD, JSON.stringify([await link(), r.json?.data]));
  await eightDaysOn();
  ok('1010: …eight days on too', !gone.has(OLD) && await link() === 302);
}
{
  start({ presence_proposals: [proposal({ status: 'sent', sent_at: day(4) }), proposal({ id: hex(8, 6), title: 'Phase two', status: 'accepted', sent_at: day(9) }), proposal({ id: hex(8, 7), title: 'Said no', status: 'declined' })],
    presence_contracts: [{ id: hex(8, 3), site_id: SITE, deal_id: hex(8, 9), title: 'Agreement', body: `The work, with ${OLD}`, status: 'signed', signed_at: day(8), deleted_at: null, updated_at: day(8) }, { id: hex(8, 4), site_id: SITE, deal_id: hex(8, 9), title: 'Second', body: `The work, with ${OLD}`, status: 'sent', deleted_at: null, updated_at: day(8) }],
    presence_invoices: [{ id: hex(8, 8), site_id: SITE, deal_id: hex(8, 9), title: 'Deposit', amount_cents: 50000, status: 'sent', deleted_at: null, updated_at: day(8) }],
    presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, deal_id: hex(8, 9), label: 'Print run', amount_cents: 9900, invoice_id: hex(8, 8), receipt_media_id: OLD, deleted_at: null }] });
  const papers = () => JSON.stringify(['presence_proposals', 'presence_contracts', 'presence_invoices'].map(T)), was = papers(), mark = db.log.length;
  const r = await replace(), wrote = db.log.slice(mark).filter((l) => l.method !== 'GET' && /presence_(proposals|contracts|invoices)/.test(l.url));
  const view = (i) => pageForView(SITE, T('presence_proposals')[i].page).then((p) => !!p?.cover.photo_url);
  ok('1010: a sent, accepted or declined proposal, an agreement and an invoice stay letter for letter, and none is written', papers() === was && !wrote.length, JSON.stringify(wrote));
  ok('1010: …the proposal the client opens still has its cover (was: none), and the answer says it keeps it', await view(0) && await view(1) && has(r.json?.data?.keeps, 'the cover of the proposal “A new website” (already sent)'), JSON.stringify([await view(0), r.json?.data]));
  await eightDaysOn();
  ok('1010: …eight days on too', !gone.has(OLD) && await view(0));
}
{
  const secret = 'ab'.repeat(20), now = day(2);
  const form = { v: 1, kind: 'other', questions: [{ id: 'logo', label: 'Your logo', hint: '', kind: 'files' }], secret, status: 'open', business_name: 'Bun House', studio_site_id: null, created_at: now, created_by: 'studio@example.test', updated_at: now, opened_at: now, saved_at: now, answered: 1, total: 1, files: 1, sent_at: null, seen_at: null, notified_at: null, emailed_to: null, emailed_at: null };
  start({ presence_sales_templates: [saved('__intake_form__', form), saved('__intake_answers__', { v: 1, answers: { logo: { files: [{ id: OLD, name: 'logo.jpg', mime: 'image/jpeg', at: now }], at: now } } }, { id: hex(7, 2) })] });
  const theirs = async () => (await quiet(async () => body(await handleIntakePublic(new Request('http://stub.local/x', { headers: { 'x-forwarded-for': '203.0.113.9' } }), linkToken(SITE, secret), '', 'GET', {})))).json?.data?.answers?.logo?.files || [];
  const studios = async () => (await quiet(async () => body(await handleClientTools(new Request('http://stub.local/x'), `/agency/sites/${SITE}/intake/answers`, 'GET', { agency_id: hex(9, 2), member_id: 'm1', email: 'sam@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} }, { kind: 'client', userId: 'u1', email: 'sam@studio.example' }, {}, { ownSite: async () => null, needs: async () => ({ rows: [] }), gather: async () => ({ links: [], clientNames: {} }) })))).json?.data?.answers?.[0]?.files || [];
  db.tables.presence_agency_clients = [{ agency_id: hex(9, 2), site_id: SITE, status: 'active' }];
  const seen1 = await studios(), before1 = await theirs(), r = await replace(), after1 = await theirs();
  ok('1010: what a client sent on the content form stays what they sent, and still shows (was: it dropped off the form)', before1.length === 1 && after1.length === 1 && after1[0].id === OLD && has(r.json?.data?.keeps, 'content form'), JSON.stringify([before1.length, after1, r.json?.data]));
  await eightDaysOn();
  ok('1010: …eight days on too', !gone.has(OLD) && (await theirs()).length === 1);
  const seen2 = await studios();
  ok('1010: …and the studio reading the answers still sees it and can download it', seen1.length === 1 && seen2.length === 1 && seen2[0].id === OLD && !!seen2[0].url, JSON.stringify([seen1, seen2]));
}
{
  const words = { enabled: true, subject: 'Welcome!', body: `Hi {{first_name}}\n\n![Our oven](media:${OLD})`, sent: 12, last_sent_at: day(1), updated_by: 'studio', updated_at: day(5) };
  start({ presence_sales_templates: [saved('__join_welcome__', words)] });
  const r = await replace(), w = await readWelcome(SITE);
  ok('1010: the welcome email has the new photo from now on (was: none)', w.body === words.body.replace(OLD, NEW) && w.sent === 12 && w.enabled && w.subject === 'Welcome!' && has(r.json?.data?.affects, 'the welcome email'), JSON.stringify([w, r.json?.data]));
  ok('1010: …the twelve who have it already still see theirs', await pictureIn(OLD) && has(r.json?.data?.keeps, 'welcome emails already sent'), JSON.stringify(r.json?.data?.keeps));
  await quiet(async () => body(await handleWelcomePut(new Request('http://stub.local/x', { method: 'PUT', body: JSON.stringify({ subject: 'Hello!' }) }), site, owner, {})));
  await eightDaysOn();
  ok('1010: …eight days on too, after its words were changed again', !gone.has(OLD) && await pictureIn(OLD) && (await readWelcome(SITE)).subject === 'Hello!');
  const went = await quiet(() => sendJoinWelcome(SITE, 'pat@example.test')); await askAgain();
  ok('1010: …and after the next one goes out', went === 'sent' && (await readWelcome(SITE)).sent === 13 && !gone.has(OLD) && await pictureIn(OLD), JSON.stringify([went, await readWelcome(SITE)]));
  start({ presence_sales_templates: [saved('__join_welcome__', { ...words, sent: 0, last_sent_at: null })] });
  const r2 = await replace(); await eightDaysOn();
  ok('1010: …and with none sent yet, nothing keeps the old photo', !r2.json?.data?.keeps?.length && gone.has(OLD), JSON.stringify(r2.json?.data));
}
{
  start({ presence_sales_templates: [saved('__something_new__', { picture: OLD })] });
  const r = await replace(); await eightDaysOn();
  ok('1010: a setting nobody told Replace about keeps the file it names stored, rather than losing it', r.status === 200 && !gone.has(OLD) && kept('__something_new__').picture === OLD && r.json?.data?.keeps?.length === 1, JSON.stringify(r.json?.data));
}

// ═══ 3. the clean-up: a read that failed is no answer, and what stays never blocks what is behind it ═══
{
  const tables = ['presence_customer_costs', 'presence_project_messages', 'presence_support_messages', 'presence_broadcasts', 'presence_sales_templates', 'presence_proposals', 'presence_sent_emails', 'presence_settings', 'presence_publishes', 'presence_sites'];
  const lost = [];
  for (const t of tables) { start(); await replace(); db.failMethod.set(t, 'GET'); await eightDaysOn(); if (gone.has(OLD) || !row(OLD)) lost.push(t); }
  ok('1010: when one of those places can’t be read, the file stays (was: nothing was asked)', !lost.length, lost.join(', '));
  start(); await replace(); await eightDaysOn();
  ok('1010: …and with every read answered and nothing naming it, it goes', gone.has(OLD) && !row(OLD));
}
{
  start(); const live = { id: hex(3, 9), site_id: SITE, media_manifest: [{ media_id: OLD }], created_at: day(20) };
  T('presence_snapshots').push(live); T('presence_publishes').push({ id: hex(3, 8), site_id: SITE, status: 'live', snapshot_id: live.id, created_at: day(20) });
  T('presence_settings')[0].logo_media_id = OLD;
  await replace(); await eightDaysOn();
  ok('1010: a photo the live site still shows stays until the next publish, as one in the Trash does, so Back online finds it', !gone.has(OLD) && !!row(OLD));
  live.media_manifest = [{ media_id: NEW }]; await askAgain();
  ok('1010: …and goes once the live site shows the new one', gone.has(OLD));
}
{
  // a version that is still to go out: a publish set for later, and a staged launch
  const waits = { id: hex(3, 7), site_id: SITE, content: {}, media_manifest: [{ media_id: OTHER }, { media_id: OLD }], created_at: day(9) }, gave = [];
  for (const [t, status, stays] of [['presence_scheduled_publishes', 'pending', true], ['presence_launches', 'draft', true], ['presence_launches', 'approved', true], ['presence_launches', 'scheduled', true], ['presence_scheduled_publishes', 'canceled', false], ['presence_launches', 'canceled', false]]) {
    start({ presence_snapshots: [waits], [t]: [{ id: hex(3, 6), site_id: SITE, snapshot_id: waits.id, status, created_at: day(9) }] });
    await replace(); await eightDaysOn();
    if (gone.has(OLD) === stays || !!row(OLD) !== stays) gave.push(`${t} ${status}: ${gone.has(OLD) ? 'gone' : 'kept'}`);
    if (stays) { T(t)[0].status = 'done'; await askAgain(); if (!gone.has(OLD)) gave.push(`${t} ${status}, over: kept`); }
  }
  ok('1010: a photo in a publish set for later or a staged launch stays until that has gone out or is called off (was: gone, and the whole publish failed on its day)', !gave.length, gave.join('; '));
  const lost = [];
  for (const t of ['presence_scheduled_publishes', 'presence_launches']) { start(); await replace(); db.failMethod.set(t, 'GET'); await eightDaysOn(); if (gone.has(OLD)) lost.push(t); }
  ok('1010: …and while those can’t be read, too', !lost.length, lost.join(', '));
}
{
  start(); const many = Array.from({ length: 6 }, (_, i) => hex('a', i + 1)), free = hex('a', 99);
  T('presence_media').push(...many.map((id, i) => file(id, { deleted_at: day(60 - i), metadata: { replaced_by: NEW } })), file(free, { deleted_at: day(9), metadata: { replaced_by: NEW } }));
  T('presence_project_messages').push(...many.map((id, i) => ({ id: hex(5, i + 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: id, body: '', deleted_at: null })));
  const one = await clean(3), two = await clean(3), three = await clean(3);
  ok('1010: files that stay don’t hold up the one behind them', !!many.every((id) => row(id)) && !row(free) && gone.has(free), JSON.stringify([one, two, three]));
  const mark = db.log.length; await clean(3);
  ok('1010: …and one that stays is asked about once a day, not every quarter of an hour', !db.log.slice(mark).some((l) => /attachment_media_id/.test(l.url)), db.log.slice(mark).map((l) => l.url).join('\n'));
  T('presence_project_messages').length = 0; for (const id of many) if (row(id)) row(id).trash_looked_at = day(2);
  await clean(100);
  ok('1010: …and goes the day after nothing names it', many.every((id) => gone.has(id) && !row(id)));
}
{
  start(); T('presence_sites')[0].status = 'deleting'; T('presence_settings')[0].logo_media_id = OLD;
  Object.assign(row(OLD), { deleted_at: day(8), metadata: { replaced_by: NEW } }); await clean();
  ok('1010: a closed account’s files go, whatever its old pages name', gone.has(OLD) && !row(OLD));
  start(); await replace(); storeBusy = true; await eightDaysOn();
  ok('1010: a stored file the store won’t delete keeps its record, as before', !!row(OLD));
  storeBusy = false; await clean();
  ok('1010: …and goes at a later run', gone.has(OLD) && !row(OLD));
}

{
  start({ presence_project_messages: [{ id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: OTHER, body: '', deleted_at: null }] });
  Object.assign(row(OTHER), { deleted_at: day(8), metadata: { rejected: 'not_an_image' } }); const mark = db.log.length; await clean();
  ok('1010: an upload that was refused still goes after eight days, with no question asked', gone.has(OTHER) && !row(OTHER) && !db.log.slice(mark).some((l) => /attachment_media_id/.test(l.url)));
  start(); await replace(); refuse = (m, u) => m === 'DELETE' && u.pathname === '/rest/v1/presence_media';
  await eightDaysOn(); refuse = null; const again = db.log.length; await clean();
  ok('1010: a file the database won’t let go is asked about the next day, so it doesn’t hold up the ones behind it', !!row(OLD) && !!row(OLD).trash_looked_at && !db.log.slice(again).some((l) => l.method === 'DELETE'), JSON.stringify(row(OLD)));
}

// ═══ 4. Undo replace, and a replacement someone approved, take the same road ═══
{
  start({ presence_broadcasts: [email()], presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, label: 'Print run', receipt_media_id: OLD, deleted_at: null }] });
  await replace();
  T('presence_project_messages').push({ id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: NEW, body: 'The new one', deleted_at: null });
  const r = await undo();
  ok('1010: Undo replace brings the earlier file back to the email and the receipt', r.status === 200 && T('presence_broadcasts')[0].body.includes(OLD) && T('presence_customer_costs')[0].receipt_media_id === OLD && has(r.json?.data?.affects, 'Holiday hours') && has(r.json?.data?.affects, 'Print run'), JSON.stringify(r.json?.data));
  ok('1010: …a message sent with the newer file since keeps that one, and it opens', T('presence_project_messages')[0].attachment_media_id === NEW && await opens(NEW) && has(r.json?.data?.keeps, 'project message'), JSON.stringify(r.json?.data));
  await eightDaysOn(NEW);
  ok('1010: …eight days on too', !gone.has(NEW) && await opens(NEW));
}
{
  start(); await replace();
  T('presence_deliverables').push({ id: hex(4, 5), site_id: SITE, project_id: hex(4, 1), media_id: NEW, title: 'Logo', deleted_at: null });
  const r = await undo();
  ok('1010: Undo is refused once the newer file was delivered in a project (was: the client’s download stopped)', r.status === 409 && r.json?.error === 'in_project' && !row(NEW).deleted_at && !!row(OLD)?.deleted_at, JSON.stringify(r));
  db.failMethod.set('presence_deliverables', 'GET');
  const busy = await undo();
  ok('1010: …and when that can’t be checked, nothing changes', busy.status === 502 && !row(NEW).deleted_at && !!row(OLD).deleted_at, JSON.stringify(busy));
}
{
  start({ presence_broadcasts: [email()], presence_project_messages: [{ id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: OLD, body: '', deleted_at: null }] });
  Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } });
  const r = await quiet(async () => body(await A.handleAssetStatus(send({ action: 'approve' }), site, owner, NEW, {})));
  ok('1010: approving a replacement moves the email too, and the message keeps its file', r.status === 200 && T('presence_broadcasts')[0].body.includes(NEW) && has(r.json?.data?.affects, 'Holiday hours') && has(r.json?.data?.keeps, 'project message') && await opens(OLD), JSON.stringify(r));
  // a client's own reviewer may approve one, and sees only what was shared with them
  const says = [];
  for (const refused of [false, true]) {
    start({ presence_broadcasts: [email()], presence_project_messages: [{ id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: OLD, body: '', deleted_at: null }] });
    Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } });
    if (refused) db.failMethod.set('presence_broadcasts', 'PATCH');
    says.push(await quiet(async () => body(await A.handleAssetStatus(send({ decision: 'approve' }), site, { ...owner, userId: 'u7', email: 'reviewer@example.test', member: { site_id: SITE, role: 'client_reviewer' } }, NEW, {}))));
  }
  ok('1010: a client’s reviewer approves one and reads no email or message by name', says.map((x) => x.status).join() === '200,502' && says.every((x) => !/Holiday|project message/.test(JSON.stringify(x.json)) && JSON.stringify(x.json).includes('something outside the website')), JSON.stringify(says));
}
{
  // it waited for its yes, and the file it would replace went to a client on a project meanwhile
  const waiting = () => { start({ presence_broadcasts: [email()], presence_deliverables: [{ id: hex(4, 5), site_id: SITE, project_id: hex(4, 1), media_id: OLD, title: 'Logo', deleted_at: null }] }); Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } }); };
  const yes = () => quiet(async () => body(await A.handleAssetStatus(send({ action: 'approve' }), site, owner, NEW, {})));
  const asItWas = () => !row(OLD).deleted_at && row(NEW).asset_status === 'pending' && row(NEW).metadata.pending_replace === true && T('presence_broadcasts')[0].body.includes(OLD);
  waiting(); const r = await yes();
  ok('1010: a replacement isn’t approved over a file delivered in a project since (was: the client’s download stopped)', r.status === 409 && r.json?.error === 'in_project' && /delivered in a project/.test(r.json?.message) && asItWas(), JSON.stringify([r, row(OLD).deleted_at]));
  waiting(); db.failMethod.set('presence_deliverables', 'GET'); const busy = await yes();
  ok('1010: …and when that can’t be checked, nothing changes', busy.status === 502 && /nothing was changed/.test(busy.json?.message) && asItWas(), JSON.stringify(busy));
  waiting(); T('presence_deliverables')[0].deleted_at = day(1); const off = await yes();
  ok('1010: …one taken off the project since is replaced as ever', off.status === 200 && !!row(OLD).deleted_at && row(NEW).asset_status === 'approved', JSON.stringify(off));
  waiting(); const no = await quiet(async () => body(await A.handleAssetStatus(send({ action: 'reject' }), site, owner, NEW, {})));
  ok('1010: …and it can always be set aside', no.status === 200 && row(NEW).asset_status === 'archived' && !row(OLD).deleted_at, JSON.stringify(no));
}

// ═══ 5. nothing is half done without a word ═══
{
  start({ presence_broadcasts: [email()] });
  before = { table: 'presence_broadcasts', run: () => Object.assign(T('presence_broadcasts')[0], { status: 'sending', updated_at: day(0) }) };
  const r = await replace();
  ok('1010: an email that starts going out just then keeps its photo, and the answer says so', r.status === 200 && T('presence_broadcasts')[0].body.includes(OLD) && has(r.json?.data?.keeps, '“Holiday hours” (already sent)') && !r.json?.data?.affects?.length, JSON.stringify(r.json?.data));
  start({ presence_broadcasts: [email({ status: 'draft' })] });
  before = { table: 'presence_broadcasts', run: () => Object.assign(T('presence_broadcasts')[0], { body: `New words.\n![Our oven](media:${OLD})`, updated_at: day(0) }) };
  const r2 = await replace();
  ok('1010: words saved in the draft just then are kept, with the new photo', r2.status === 200 && T('presence_broadcasts')[0].body === `New words.\n![Our oven](media:${NEW})`, T('presence_broadcasts')[0].body);
  start({ presence_sales_templates: [saved('__portal_settings__', { welcome: 'Hello', look: { cover_media_id: OLD } })] });
  before = { table: 'presence_sales_templates', run: () => Object.assign(T('presence_sales_templates')[0], { body: JSON.stringify({ welcome: 'New hello', look: { cover_media_id: OLD } }), updated_at: day(0) }) };
  await replace();
  ok('1010: …and so are the portal’s settings', JSON.stringify(kept('__portal_settings__')) === JSON.stringify({ welcome: 'New hello', look: { cover_media_id: NEW } }), JSON.stringify(kept('__portal_settings__')));
}
{
  const seeds = { presence_broadcasts: [email()], presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, label: 'Print run', receipt_media_id: OLD, deleted_at: null }], presence_sales_templates: [saved('__portal_settings__', { look: { cover_media_id: OLD } })], presence_proposals: [proposal()] };
  const bad = [];
  for (const [t, rows] of Object.entries(seeds)) for (const m of ['GET', 'PATCH']) {
    start({ [t]: structuredClone(rows) }); db.failMethod.set(t, m);
    const r = await replace();
    if (r.status !== 502 || r.json?.error !== 'repoint_failed' || row(OLD).deleted_at) bad.push(`${m} ${t}: ${r.status} ${JSON.stringify(r.json)}`);
  }
  ok('1010: when a place can’t be read or changed, the answer says so and both files stay (was: “Replaced”)', !bad.length, bad.join('\n'));
}

// ═══ 6. where it is used: the file's own panel, and Delete ═══
{
  start({ presence_broadcasts: [email(), email({ id: hex(6, 2), subject: 'Old news', status: 'sent' })], presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, deal_id: hex(8, 9), label: 'Print run', receipt_media_id: OLD, deleted_at: null }], presence_proposals: [proposal({ status: 'sent' })],
    presence_sales_templates: [saved('__portal_settings__', { look: { cover_media_id: OLD } }), saved('__place_map__', { address: 'x', media_id: OTHER }, { id: hex(7, 3) })] });
  const p = await panel(), labels = (p.usage || []).map((u) => u.label);
  ok('1010: the panel names the email, the receipt, the portal and the proposal, each off the website (was: “Not used anywhere yet”)', ['“Holiday hours” (scheduled)', 'the receipt on the cost “Print run”', 'cover of your client portal', 'cover of the proposal “A new website” (already sent)'].every((x) => has(labels, x)) && p.usage.every((u) => u.site === false && u.live === false) && p.usage_complete === true, JSON.stringify(p.usage));
  ok('1010: …says which one went out and keeps its file, and leaves out an email already in people’s inboxes', p.usage.filter((u) => u.sent).length === 1 && !has(labels, 'Old news'));
  ok('1010: …the proposal and the receipt open on their own records', p.usage.find((u) => u.surface === 'proposal')?.at === hex(8, 5) && p.usage.find((u) => u.surface === 'cost')?.at === hex(8, 9), JSON.stringify(p.usage));
  const theirs = await panel(OLD, true), off = (theirs.usage || []).filter((u) => u.site === false);
  ok('1010: a Designer reads that something outside the website uses it, and no email, proposal or cost by name', off.length === 1 && off[0].label === 'something outside the website' && !/Holiday|website”|Print run|portal/.test(JSON.stringify([theirs.usage, theirs.summary])), JSON.stringify([theirs.usage, theirs.summary]));
  T('presence_customer_costs').length = 0;   // Delete knew the receipt already
  const d = await del();
  ok('1010: Delete is refused and says where (was: the photo left the email, the portal and the proposal at once)', d.status === 409 && /Holiday hours/.test(d.json?.message) && /client portal/.test(d.json?.message) && !row(OLD)?.deleted_at, JSON.stringify(d));
  const m = await del(OTHER);
  ok('1010: the drawn map can still be deleted: that is how it is taken off', m.status === 200 && !!row(OTHER).trashed_at, JSON.stringify(m));
  start({ presence_broadcasts: [email({ status: 'sent' })] });
  ok('1010: …and so can a photo only an email already sent shows, as before', (await del()).status === 200);
  db.failMethod.set('presence_proposals', 'GET'); start(); db.failMethod.set('presence_proposals', 'GET');
  const q = await panel(), d2 = await del();
  ok('1010: when a place can’t be read, the panel says the list may be short and Delete waits', q.usage_complete === false && d2.status >= 500 && !row(OLD).deleted_at, JSON.stringify([q.usage_complete, d2]));
  start({ presence_broadcasts: [email({ status: 'sent' })] }); await replace();
  const back = await quiet(() => deleteMedia(SITE, OLD));
  ok('1010: the server’s own clean-ups leave a file an email that went out shows', back.error === 'in_use' && !gone.has(OLD), JSON.stringify(back));
}

{
  const seeds = () => ({ presence_broadcasts: [email()], presence_customer_costs: [{ id: hex(8, 1), site_id: SITE, label: 'Print run', receipt_media_id: OLD, deleted_at: null }], presence_project_messages: [{ id: hex(5, 1), site_id: SITE, project_id: hex(4, 1), attachment_media_id: OLD, body: '', deleted_at: null }] });
  const named = /Holiday|Print run|project message/, says = [];
  start(seeds()); const r = await replace(OLD, NEW, true); says.push(r);
  ok('1010: a Designer’s Replace moves the email and the receipt too, and the message keeps its file', r.status === 200 && T('presence_broadcasts')[0].body.includes(NEW) && T('presence_customer_costs')[0].receipt_media_id === NEW && await opens(OLD));
  says.push(await undo(NEW, true));
  start(seeds()); db.failMethod.set('presence_customer_costs', 'PATCH'); says.push(await replace(OLD, NEW, true));
  ok('1010: …and neither answer, Undo’s or one that didn’t finish names any of them', says.map((x) => x.status).join() === '200,200,502' && says.every((x) => !named.test(JSON.stringify(x.json)) && JSON.stringify(x.json).includes('something outside the website')), JSON.stringify(says));
}

// ═══ 7. what was taken off the site and can still come back for 30 days (builder item 921, and pages since item 154) ═══
// A post, a service or a page that is put back names the photo it had. Replace looked at what is on the site now, so that
// photo was put away under them and deleted for good eight days later, and each came back with a gap where it was.
{
  const { handleItemRestore, handleDeletedPageRestore } = await import(`${P}/routes/deleted_pages.ts`);
  const { svc } = await import(`${P}/lib/db.ts`);
  const POST = hex('b', 1), WORDS = hex('b', 2), LONG = hex('b', 3), SERVICE = hex('c', 1), PAGE = hex('d', 1), LONGPAGE = hex('d', 2);
  const said = (id) => `We baked.\n\n![Our oven](media:${id})\n\n![The window](media:${OTHER})`;
  const post = (id, n, over = {}) => ({ id, site_id: SITE, title: `Opening day ${n}`, slug: `opening-day-${n}`, body_md: 'We baked.', excerpt: '', hero_media_id: null, status: 'draft', published_at: null, noindex: false, tags: [], deleted_at: day(2), updated_at: day(2), created_at: day(40), ...over });
  const pageOn = (id) => ({ slug: 'our-oven', title: 'Our oven', hideNav: true, blocks: [{ id: 'b1', type: 'gallery', title: 'The oven', items: [{ media_id: id, caption: 'Hot' }, { media_id: OTHER, caption: '' }] }] });
  const kinds = {
    presence_posts: () => [post(POST, 1, { hero_media_id: OLD, body_md: said(OLD.toUpperCase()) }), post(WORDS, 2, { hero_media_id: OTHER, body_md: said(OLD) })],
    presence_offerings: () => [{ id: SERVICE, site_id: SITE, name: 'Rye loaf', category: '', description: 'Dark', price_text: '$6', media_id: OLD, is_visible: false, sort_order: 0, deleted_at: day(1), updated_at: day(1) }],
    presence_deleted_pages: () => [{ id: PAGE, site_id: SITE, slug: 'our-oven', title: 'Our oven', page: pageOn(OLD), deleted_at: day(3) }],
  };
  const removed = () => Object.fromEntries(Object.entries(kinds).map(([t, rows]) => [t, rows()]));
  const of = (t, id) => T(t).find((x) => x.id === id);
  const shows = () => [of('presence_posts', POST).hero_media_id, of('presence_posts', POST).body_md, of('presence_posts', WORDS).hero_media_id, of('presence_posts', WORDS).body_md, of('presence_offerings', SERVICE).media_id, of('presence_deleted_pages', PAGE).page];
  const withPhoto = (id) => [id, said(id), OTHER, said(id), id, pageOn(id)];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const press = (x) => quiet(async () => body(await x()));

  start({ ...removed(), presence_posts: [...kinds.presence_posts(), post(LONG, 3, { hero_media_id: OLD, deleted_at: day(31) })] });
  T('presence_deleted_pages').push({ id: LONGPAGE, site_id: SITE, slug: 'older', title: 'Older', page: pageOn(OLD), deleted_at: day(31) });
  const r = await replace();
  ok('1010 and 921: what was removed has the new photo too: a post’s cover and words, a service, a deleted page (was: the old one, so each came back with a gap)', r.status === 200 && same(shows(), withPhoto(NEW)), JSON.stringify([r, shows()]));
  ok('1010 and 921: …each is still removed, and the answer names none of them and asks for no publish', !!of('presence_posts', POST).deleted_at && !!of('presence_offerings', SERVICE).deleted_at && !r.json?.data?.affects?.length && !r.json?.data?.keeps?.length && r.json?.data?.requires_publish === false, JSON.stringify(r.json?.data));
  await eightDaysOn();
  ok('1010 and 921: …the old photo goes after its eight days: one removed over 30 days ago can’t come back, and keeps nothing', gone.has(OLD) && !row(OLD));
  const back = [await press(() => handleItemRestore(send({}), svc, site, owner, 'posts', POST, {})), await press(() => handleItemRestore(send({}), svc, site, owner, 'offerings', SERVICE, {})), await press(() => handleDeletedPageRestore(send({}), svc, site, owner, PAGE, {}))];
  const photos = [back[0].json?.data?.hero_media_id, back[1].json?.data?.media_id, back[2].json?.data?.pages?.[0]?.blocks?.[0]?.items?.[0]?.media_id];
  ok('1010 and 921: …put back, each shows a photo that is there', back.every((x) => x.status === 200) && photos.every((x) => x === NEW) && await opens(NEW), JSON.stringify([back, photos]));

  start(removed()); await replace(); const u = await undo();
  ok('1010 and 921: Undo replace gives them the earlier photo again', u.status === 200 && same(shows(), withPhoto(OLD)) && !row(OLD).deleted_at && !u.json?.data?.affects?.length, JSON.stringify([u, shows()]));

  start(removed()); Object.assign(row(NEW), { asset_status: 'pending', metadata: { replaces: OLD, pending_replace: true } });
  const yes = await quiet(async () => body(await A.handleAssetStatus(send({ action: 'approve' }), site, owner, NEW, {})));
  ok('1010 and 921: so does approving a replacement', yes.status === 200 && same(shows(), withPhoto(NEW)), JSON.stringify([yes, shows()]));

  start(removed()); const p = await panel(), d = await del();
  ok('1010 and 921: the file’s own panel names none of them, and Delete still moves it to the Trash', !p.usage?.length && p.usage_complete === true && d.status === 200 && !!row(OLD).trashed_at, JSON.stringify([p.usage, d]));
  const again = await press(() => handleItemRestore(send({}), svc, site, owner, 'posts', POST, {}));
  ok('1010 and 921: …and a post put back brings that one out of the Trash with it, as before', again.status === 200 && again.json?.data?.hero_media_id === OLD && !row(OLD).trashed_at && !row(OLD).deleted_at, JSON.stringify(again));

  // the clean-up asks them as well: one that names the old photo all the same keeps it stored while it can come back
  const lost = [], stuck = [];
  for (const [what, table, one] of [
    ['a post’s cover', 'presence_posts', post(POST, 1, { hero_media_id: OLD })], ['a post’s words', 'presence_posts', post(WORDS, 2, { body_md: said(OLD) })],
    ['a service', 'presence_offerings', kinds.presence_offerings()[0]], ['a page', 'presence_deleted_pages', kinds.presence_deleted_pages()[0]],
  ]) {
    start(); await replace(); (db.tables[table] ||= []).push(structuredClone(one)); await eightDaysOn();
    if (gone.has(OLD) || !row(OLD)) lost.push(what);
    of(table, one.id).deleted_at = day(31); await askAgain();
    if (!gone.has(OLD) || row(OLD)) stuck.push(what);
  }
  ok('1010 and 921: the clean-up keeps a photo that something removed still names (was: deleted for good)', !lost.length, lost.join(', '));
  ok('1010 and 921: …until it can’t come back any more', !stuck.length, stuck.join(', '));

  const bad = [];
  for (const t of Object.keys(kinds)) for (const m of ['GET', 'PATCH']) {
    start({ [t]: kinds[t]() }); db.failMethod.set(t, m);
    const x = await replace();   // a read of the posts or services that fails stops it earlier, where the draft's own uses are asked
    if (x.status !== 502 || !['repoint_failed', 'usage_unknown'].includes(x.json?.error) || row(OLD).deleted_at) bad.push(`${m} ${t}: ${x.status} ${JSON.stringify(x.json)}`);
  }
  ok('1010 and 921: when one of them can’t be read or changed, the answer says so and both files stay', !bad.length, bad.join('\n'));
  start({ presence_deleted_pages: [{ ...kinds.presence_deleted_pages()[0], page: { slug: 'notes', title: 'Notes', blocks: [{ id: 'b1', type: 'text', text: `Use media:${OLD} here` }] } }] });
  const inWords = await replace(); await eightDaysOn();
  ok('1010 and 921: a page that names it where Replace doesn’t reach keeps the file, and Replace goes through', inWords.status === 200 && !gone.has(OLD) && !!row(OLD), JSON.stringify(inWords));
  start({ presence_posts: kinds.presence_posts(), presence_offerings: kinds.presence_offerings() }); absent = 'presence_deleted_pages';
  const early = await replace();
  ok('1010 and 921: a database that keeps no deleted pages yet stops nothing', early.status === 200 && of('presence_offerings', SERVICE).media_id === NEW, JSON.stringify(early));
}

const bad = results.filter((r) => !r.p);
console.log(`\nreplace_keeps_1010: ${results.length - bad.length} of ${results.length} passed`);
if (bad.length) { console.log(bad.map((b) => '  FAIL ' + b.n).join('\n')); Deno.exit(1); }
Deno.exit(0);
