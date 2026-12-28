// ── Round eight (Dec 13 review, L13 #4, L01 #1 and #2): colours, brand kits and starter kits keep the site's own work ──
//   deno run --allow-read --allow-env --allow-net tests/presence/kit_and_dev_reads_test.mjs
// L13 #4: an owner's colour save, and the brand kit's Save and Apply, read the developer's CSS and
// custom HTML and wrote them back. A read that failed was taken as "none", so both were written
// back empty (and Apply dropped every saved colour that wasn't the kit's), and the answer was
// "Saved". L01 #1: applying a starter kit that brings colours to a site with none sent
// custom_css: '' and custom_html: '' with them, so a site's own CSS and banner were wiped.
// L01 #2: the kit's six writes were never checked, and the answer counted what was planned.
// And the same pattern elsewhere in agency/kit_io.ts: a failed read of a site's pages let a
// template's pages be written over them; a failed read of the business name left the old
// business's name in the copied words; a failed read while saving a template made one with no
// services, pages or photos. Each read now has to work, or the step stops and says so.
// Drives routes/dev.ts and agency/kit_io.ts against the pretend PostgREST. Fake names only.
import { installFakePostgrest } from './fake_pgrst.mjs';

const db = installFakePostgrest({});
const results = [];
const ok = (n, p, note = '') => { results.push({ n, p }); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const quiet = async (fn) => { const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };
const ending = (p) => p.then(() => 'resolved', (e) => (e && e.name) || String(e));

const SITE = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const site = { id: SITE, client_id: 'c1', status: 'draft', last_published_at: null, template_slug: 'atelier', template_version: '1', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = () => ({ kind: 'client', userId: 'u1', email: 'owner@example.test', member: { site_id: SITE, role: 'business_owner' } });
const DEV = { site_id: SITE, theme_tokens: { accent: '#225588', radius: '6px' }, custom_css: '.hero{color:red}', custom_html: '<div class="banner">Open late on Fridays</div>' };
const devRow = () => db.tables.presence_dev_customizations.find((r) => r.site_id === SITE);
const keptWork = () => devRow()?.custom_css === DEV.custom_css && devRow()?.custom_html === DEV.custom_html;

const dev = await import('../../supabase/functions/presence/routes/dev.ts');
const kitIo = await import('../../supabase/functions/presence/agency/kit_io.ts');
const req = (method, body) => new Request('http://stub.local/x', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ═══ 1. L13 #4: the colour save and the brand kit ═══════════════════════════════════════════
{
  db.reset({ presence_dev_customizations: [{ ...DEV }], presence_settings: [{ site_id: SITE }], presence_change_events: [] });
  db.failMethod.set('presence_dev_customizations', 'GET');
  const res = await quiet(() => dev.handleDevCustomizationPut(req('PUT', { theme_tokens: { accent: '#aa3300' } }), 'jwt-owner', site, owner(), {}));
  ok('owner\'s colour save, read refused: it says it didn\'t save (was: "Saved")', res.status >= 500, String(res.status));
  ok('owner\'s colour save, read refused: the developer\'s CSS and HTML are kept (was: written back empty)', keptWork(), JSON.stringify(devRow()));
  db.failMethod.delete('presence_dev_customizations');
  const res2 = await quiet(() => dev.handleDevCustomizationPut(req('PUT', { theme_tokens: { accent: '#aa3300' } }), 'jwt-owner', site, owner(), {}));
  ok('owner\'s colour save, read working: the colour lands and the CSS and HTML stay', res2.status === 200 && devRow()?.theme_tokens?.accent === '#aa3300' && keptWork(), `${res2.status} ${JSON.stringify(devRow())}`);
}
{
  db.reset({ presence_dev_customizations: [{ ...DEV }], presence_settings: [{ site_id: SITE }], presence_change_events: [] });
  db.failMethod.set('presence_dev_customizations', 'GET');
  const res = await quiet(() => dev.handleBrandKitPut(req('PUT', { brand_kit: { primary: '#2f5d8a' } }), 'jwt-owner', site, owner(), {}));
  ok('brand kit Save, read refused: it says the brand wasn\'t applied', res.status >= 500, String(res.status));
  ok('brand kit Save, read refused: the developer\'s CSS, HTML and other colours are kept (was: blanked, colours dropped)', keptWork() && devRow()?.theme_tokens?.radius === '6px', JSON.stringify(devRow()));
  db.failMethod.delete('presence_dev_customizations');
  db.tables.presence_settings = [{ site_id: SITE, brand_kit: { primary: '#2f5d8a' } }];
  db.failMethod.set('presence_dev_customizations', 'GET');
  const res2 = await quiet(() => dev.handleBrandKitApply('jwt-owner', site, owner(), {}));
  ok('brand kit Apply, read refused: "nothing was changed", and it wasn\'t', res2.status >= 500 && keptWork() && devRow()?.theme_tokens?.radius === '6px', `${res2.status} ${JSON.stringify(devRow())}`);
  db.failMethod.delete('presence_dev_customizations');
  // builder item 979: and the card's own read. "No kit" took "Apply my brand" off the card without a word
  db.failMethod.set('presence_settings', 'GET');
  const unread = await quiet(() => ending(dev.handleBrandKitGet('jwt-owner', site, owner(), {}).then(async (r) => { throw { name: `${r.status} ${JSON.stringify((await r.json()).data)}` }; })));
  ok('979: brand kit read refused: it isn\'t answered as "no kit" (index.ts answers a refused read 502, try again)', unread === 'ReadFailed', unread);
  db.failMethod.delete('presence_settings');
  const kitOf = async () => (await (await dev.handleBrandKitGet('jwt-owner', site, owner(), {})).json()).data.brand_kit;
  const has = await kitOf(); db.tables.presence_settings = [{ site_id: SITE, brand_kit: null }]; const none = await kitOf(); db.tables.presence_settings = []; const noRow = await kitOf();
  ok('979: read working: the kit, and "none" where there is none', JSON.stringify([has, none, noRow]) === JSON.stringify([{ primary: '#2f5d8a' }, null, null]), JSON.stringify([has, none, noRow]));
  db.tables.presence_settings = [{ site_id: SITE, brand_kit: { primary: '#2f5d8a' } }];
  const res3 = await quiet(() => dev.handleBrandKitApply('jwt-owner', site, owner(), {}));
  ok('brand kit Apply, read working: the kit\'s colours land beside the others, the CSS and HTML stay', res3.status === 200 && devRow()?.theme_tokens?.radius === '6px' && keptWork(), `${res3.status} ${JSON.stringify(devRow())}`);
}

// ═══ 2. L01 #1 and #2: applying a starter kit ════════════════════════════════════════════════
const KIT = {
  version: 1, industry_key: 'bakery', template_slug: 'atelier', category_order: ['Bread'],
  offerings: [{ name: 'Sourdough', category: 'Bread', description: '', price_text: '$8', sort_order: 0 }, { name: 'Rye', category: 'Bread', description: '', price_text: '$7', sort_order: 1 }],
  faqs: [{ question: 'Gluten free?', answer: 'Some days.', sort_order: 0 }],
  voice: { tone_notes: 'Warm', preferred_vocabulary: '', never_claim: '' },
  theme_tokens: { accent: '#123456' }, seo_defaults: { seo_title_pattern: '' },
};
const kitWorld = () => ({
  presence_offerings: [], presence_faqs: [], presence_brand_profile: [], presence_settings: [{ site_id: SITE, industry_key: 'generic', category_order: [] }],
  presence_dev_customizations: [{ site_id: SITE, theme_tokens: {}, custom_css: DEV.custom_css, custom_html: DEV.custom_html }],
  presence_change_events: [], presence_identity: [{ site_id: SITE, business_name: 'Maple Bakery' }],
});
{
  db.reset(kitWorld());
  const out = await quiet(() => kitIo.applyKitTo(KIT, SITE, owner(), 'Applied the kit'));
  ok('kit with colours on a site with its own CSS and banner but no colours: the CSS and banner stay (was: wiped)', keptWork(), JSON.stringify(devRow()));
  ok('…and the kit\'s colours land', devRow()?.theme_tokens?.accent === '#123456' && out.applied.colors === true);
}
{
  db.reset(kitWorld());
  db.failMethod.set('presence_offerings', 'POST');   // the services insert is refused
  const out = await quiet(() => kitIo.applyKitTo(KIT, SITE, owner(), 'Applied the kit'));
  ok('services refused: the answer doesn\'t count them (was: "offerings": 2)', out.applied.offerings === 0, JSON.stringify(out.applied));
  ok('services refused: they are listed as not landed', out.skipped.some((s) => /services|offerings/i.test(s) && /didn.t save/.test(s)), JSON.stringify(out.skipped));
  ok('services refused: the FAQs that did land are counted', out.applied.faqs === 1);
}
{
  db.reset(kitWorld());
  db.tables.presence_offerings = [{ id: 'o1', site_id: SITE, name: 'Their own loaf', deleted_at: null }];
  db.failMethod.set('presence_offerings', 'GET');   // the read that says "this site has services" is refused
  const end = await quiet(() => ending(kitIo.applyKitTo(KIT, SITE, owner(), 'Applied the kit')));
  db.failMethod.delete('presence_offerings');
  ok('a read before the kit refused: the kit stops (was: taken as an empty site and filled)', end === 'ReadFailed', end);
  ok('…and nothing was added to the site', db.tables.presence_offerings.length === 1 && db.tables.presence_faqs.length === 0, `${db.tables.presence_offerings.length} services, ${db.tables.presence_faqs.length} FAQs`);
}

// ═══ 3. the same pattern in the rest of agency/kit_io.ts ═════════════════════════════════════
const LAYOUT = { v: 1, from_name: 'Old Shop', from_label: 'Old Shop', template_slug: null, custom_css: '.x{color:blue}', library: [], media: [],
  settings: { blocks: [{ id: 'b1', type: 'richtext', body: 'Welcome to Old Shop.' }], pages: [{ slug: 'menu', title: 'Menu', blocks: [{ type: 'richtext', body: 'Old Shop menu' }] }], nav: [] } };
{
  db.reset({ ...kitWorld(), presence_settings: [{ site_id: SITE, blocks: [{ id: 'mine', type: 'richtext', body: 'Our own home page' }], pages: [{ slug: 'about', title: 'About', blocks: [] }] }] });
  db.failMethod.set('presence_settings', 'GET');
  const out = await quiet(() => kitIo.applyLayoutTo(LAYOUT, SITE, owner(), { label: 'a template' }));
  db.failMethod.delete('presence_settings');
  const s = db.tables.presence_settings[0];
  ok('template pages, the site\'s own pages unreadable: nothing is written over them (was: the template\'s pages written over the site\'s)', out.applied === false && s.blocks?.[0]?.id === 'mine' && s.pages?.[0]?.slug === 'about', JSON.stringify(s).slice(0, 200));
}
{
  db.reset({ ...kitWorld(), presence_settings: [{ site_id: SITE }] });
  db.failMethod.set('presence_identity', 'GET');
  const out = await quiet(() => kitIo.applyLayoutTo(LAYOUT, SITE, owner(), { label: 'a template' }));
  db.failMethod.delete('presence_identity');
  const words = JSON.stringify(db.tables.presence_settings[0]);
  ok('template pages, the business name unreadable: no page keeps the old business\'s name (was: "Welcome to Old Shop" on the new site)', out.applied === false && !words.includes('Old Shop'), `${out.applied} ${words.slice(0, 200)}`);
}
{
  db.reset({ ...kitWorld(), presence_settings: [{ site_id: SITE }], presence_dev_customizations: [{ site_id: SITE, theme_tokens: {}, custom_css: DEV.custom_css, custom_html: '' }] });
  db.failMethod.set('presence_dev_customizations', 'GET');
  await quiet(() => kitIo.applyLayoutTo(LAYOUT, SITE, owner(), { label: 'a template' }));
  db.failMethod.delete('presence_dev_customizations');
  ok('template pages, the site\'s own CSS unreadable: the template\'s CSS isn\'t written over it (was: replaced)', devRow()?.custom_css === DEV.custom_css, JSON.stringify(devRow()));
}
{
  db.reset({ presence_sites: [{ id: OTHER, template_slug: 'atelier' }], presence_offerings: [{ id: 'o1', site_id: OTHER, name: 'Loaf', category: 'Bread', description: '', price_text: '$5', sort_order: 0, is_visible: true, deleted_at: null }],
    presence_faqs: [], presence_brand_profile: [], presence_settings: [{ site_id: OTHER, industry_key: 'bakery', category_order: [] }], presence_dev_customizations: [], presence_identity: [{ site_id: OTHER, business_name: 'Loaf Co' }] });
  db.failMethod.set('presence_offerings', 'GET');
  ok('saving a site as a template, its services unreadable: it stops (was: a template with no services)', await quiet(() => ending(kitIo.kitFromSite(OTHER))) === 'ReadFailed');
  db.failMethod.delete('presence_offerings');
  db.failMethod.set('presence_settings', 'GET');
  ok('saving a site\'s pages as a template, unreadable: it stops (was: a template with no pages)', await quiet(() => ending(kitIo.layoutFromSite(OTHER, { label: 'x' }))) === 'ReadFailed');
  db.failMethod.delete('presence_settings');
  db.failMethod.set('presence_appointment_types', 'GET');
  ok('saving a site\'s set-up as a template, booking types unreadable: it stops (was: a set-up with no booking types)', await quiet(() => ending(kitIo.setupFromSite(OTHER))) === 'ReadFailed');
  db.failMethod.delete('presence_appointment_types');
  const kit = await quiet(() => kitIo.kitFromSite(OTHER));
  ok('saving a site as a template, every read working: its services come along', kit.offerings.length === 1 && kit.offerings[0].name === 'Loaf', JSON.stringify(kit.offerings));
}

const failed = results.filter((r) => !r.p);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
Deno.exit(failed.length ? 1 : 0);
