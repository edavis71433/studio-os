// ── "Your own late save" means this tab's (sixth full review, Dec 13 2026, report 01 finding 7) ──
// After the editor stopped a save at its time limit, it read the newest change to the draft and took
// it for its own when the same PERSON made it. With the editor open on a laptop and a phone, the
// laptop took the phone's change for its late save, and its next save wrote its whole page list
// over it. Each editor tab now names itself (x-dds-tab, a short plain name); presence/index.ts
// stamps it on the request, lib/provenance.ts keeps it with each draft change, and GET
// /changes?who=1 answers "mine" only for that tab's own change. The page sends the name only once
// /changes says the server reads it (tabs: true): a page newer than its server must never send a
// header the server's door refuses. The page's half is tests/e2e/editor-fixes-dec-13.spec.ts.
//   deno run --allow-read --allow-env --allow-net tests/presence/save_tabs_dec_13_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), ME = uuid('3'), OTHER = uuid('4');
const db = installFakePostgrest();
const { writeChangeEvent } = await import('../../supabase/functions/presence/lib/provenance.ts');
const R = await import('../../supabase/functions/presence/routes/room.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const owner = (tab) => ({ kind: 'client', userId: ME, email: 'owner@example.com', jwt: 'j', requestId: 't', ...(tab ? { tab } : {}) });

// ═══ 1. each draft change keeps the tab that made it ═══
{
  db.reset({ presence_change_events: [] });
  await writeChangeEvent({ siteId: SITE, entityType: 'settings', action: 'update', summary: 'Changed the page sections', principal: owner('laptop1'), fields: ['blocks'] });
  await writeChangeEvent({ siteId: SITE, entityType: 'identity', action: 'update', summary: 'Changed the tagline', principal: owner(null) });
  const [a, b] = db.tables.presence_change_events;
  ok('a change made by a named tab keeps its name beside the fields', JSON.stringify(a?.detail) === JSON.stringify({ fields: ['blocks'], tab: 'laptop1' }), JSON.stringify(a?.detail));
  ok('a change from a page that names no tab is kept as before', JSON.stringify(b?.detail) === '{}', JSON.stringify(b?.detail));
}

// ═══ 2. "mine" is this tab's, when the caller names its tab ═══
{
  const ev = (actor, tab, at) => ({ id: crypto.randomUUID(), site_id: SITE, entity_type: 'settings', entity_id: null, action: 'update', summary: 'Changed the page sections', actor_user_id: actor, actor_kind: 'client', provenance: 'human', detail: tab ? { fields: ['blocks'], tab } : { fields: ['blocks'] }, created_at: at });
  const newest = async (events, tab) => { db.reset({ presence_change_events: events }); return R.newestDraftChange(SITE, ME, tab); };
  ok('the laptop’s own late save is its own', (await newest([ev(ME, 'laptop1', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === true);
  ok('the same person’s change on the phone is not the laptop’s', (await newest([ev(ME, 'phone22', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('a change with no tab’s name (an older page, the scheduler) is not this tab’s', (await newest([ev(ME, null, '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('the newest change counts, not an older one of this tab’s', (await newest([ev(ME, 'laptop1', '2026-12-13T09:00:00Z'), ev(ME, 'phone22', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('someone else’s change is never mine, whatever its tab', (await newest([ev(OTHER, 'laptop1', '2026-12-13T10:00:00Z')], 'laptop1'))?.mine === false);
  ok('a page that names no tab is answered as before: the same person', (await newest([ev(ME, 'phone22', '2026-12-13T10:00:00Z')], null))?.mine === true);
}

// ═══ 3. the name passes the door, is taken only when plain, and the changes read answers by it ═══
{
  const { editorTab } = await import('../../supabase/functions/presence/lib/provenance.ts');
  ok('a short plain name is the tab’s; anything else is no name', editorTab('laptop1') === 'laptop1' && editorTab('') === null && editorTab(null) === null && editorTab('Laptop 1') === null && editorTab('x'.repeat(40)) === null && editorTab('a1b2c3;drop') === null);
  const { corsFor } = await import('../../supabase/functions/_shared/cors.ts');
  const allow = String(corsFor(new Request('https://fn.test/x', { headers: { origin: 'https://app.davisdigitalstudio.com' } }))['Access-Control-Allow-Headers'] || '');
  ok('the browser may send the tab’s name', allow.split(/,\s*/).includes('x-dds-tab'), allow);
  // the changes read: says it reads tab names, and answers "mine" for this tab only
  const site = { id: SITE, client_id: 'client-a', status: 'draft', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
  db.reset({
    presence_sites: [{ ...site }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: '', description: '', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_media: [], presence_dev_customizations: [],
    presence_settings: [{ site_id: SITE, blocks: [], pages: [], nav: [] }], presence_publishes: [], presence_snapshots: [],
    presence_change_events: [{ id: crypto.randomUUID(), site_id: SITE, entity_type: 'settings', entity_id: null, action: 'update', summary: 'Changed the page sections', actor_user_id: ME, actor_kind: 'client', provenance: 'human', detail: { fields: ['blocks'], tab: 'phone22' }, created_at: '2026-12-13T10:00:00Z' }],
  });
  const read = async (tab) => (await (await R.handleChanges(site, {}, { principal: owner(tab), who: true })).json()).data || {};
  const laptop = await read('laptop1'), phone = await read('phone22');
  ok('the changes read says the server reads tab names', laptop.tabs === true);
  ok('…and asks by the caller’s tab: the phone’s change is the phone’s, not the laptop’s', laptop.last_change?.mine === false && phone.last_change?.mine === true, JSON.stringify([laptop.last_change, phone.last_change]));
  // the one wiring line the server's entry reads, as written (its door is the whole function)
  const index = Deno.readTextFileSync(new URL('../../supabase/functions/presence/index.ts', import.meta.url));
  ok('the request is stamped with the tab’s name, after the seat is worked out', /\{ const tab = editorTab\(req\.headers\.get\('x-dds-tab'\)\); if \(tab\) principal\.tab = tab; \}/.test(index) && index.indexOf('principal.tab = tab') > index.indexOf('if (seat.scope) principal.scope'));
}

console.log(`\nsave_tabs_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
