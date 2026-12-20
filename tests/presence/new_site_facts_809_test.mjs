// ── + New site asks, once, for what Publish demands (builder item 809) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/new_site_facts_809_test.mjs
// New site never asked for the phone, the address and the hours that Publish then refused without
// (lib/manifest_validate.ts): a new site was stopped at its first publish for three facts the studio
// knew at the start. + New site now asks once: a phone or an email (their record's, filled in), where
// they are (a street address, or the towns they serve when they go to their customers) and the hours
// (Monday to Friday 9 to 5 in one press, by appointment, or open 24 hours), and they land in Business
// details at Create. Part A: the answers made safe, pure. Part B: Create, through the real route, and
// the new site's list of what's left. Part C: a site from a saved template still takes them. Part D:
// their record's phone and email offered to the sheet.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the fixtures hold dates and the route marks its draft with "now": the clock is held still
const restoreClock = pinClock('2026-12-12T12:00:00Z');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 're_test');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const F = await import('../../supabase/functions/presence/agency/first_draft.ts');
const SI = await import('../../supabase/functions/presence/lib/stand_in.ts');
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', ME = '11111111-1111-4111-8111-111111111111';
const SITE = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4', CL = 'c4000000-0000-4000-8000-000000000004';
const TPL_KIT = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
const APP = 'https://app.test';
Deno.env.set('APP_URL', APP);
const picture = (path) => Deno.readFileSync(new URL(`../../${path}`, import.meta.url));
const STOCK_PHOTO = picture('thumbs/stand-ins/home.jpg');
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const MODEL_OUT = { options: [{ label: 'Warm', tone: 'warm and friendly', payload: {
  identity: { tagline: 'Plumbers who come to you', description: 'Copper Line fixes drains, water heaters and leaks in Burbank, CA.' },
  faqs: [{ question: 'Do you come to my home?', answer: 'Yes, across Burbank, CA.' }, { question: 'What do you fix?', answer: 'Drains, water heaters and leaks.' }, { question: 'How do I book?', answer: 'Send a message from the Contact page.' }],
  post: { title: 'Welcome to Copper Line', body_md: 'Our new website is here.' },
  offerings_new: [{ name: 'Drain cleaning' }, { name: 'Water heaters' }, { name: 'Leaks' }],
} }], missing_facts: [], assumptions: [] };

const copies = [];
let modelCalls = 0, modelFails = false, modelWait = 0, standIns = 0, stockSearches = 0, standInBroken = false, noMarkTable = false;
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const method = String(init.method || 'GET').toUpperCase();
  if (u === 'https://api.anthropic.com/v1/messages') {
    modelCalls++;
    if (modelWait) await new Promise((r) => setTimeout(r, modelWait));
    if (modelFails) return reply({ error: { message: 'Overloaded' } });
    return reply({ model: 'test-model', content: [{ type: 'text', text: JSON.stringify(MODEL_OUT) }], usage: { input_tokens: 10, output_tokens: 20 } });
  }
  if (u.startsWith(APP + '/thumbs/stand-ins/')) { standIns++; return standInBroken ? new Response('<html>not here</html>', { status: 404 }) : new Response(picture(new URL(u).pathname.slice(1)), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }); }
  if (u.startsWith('https://api.pexels.com/v1/search')) { stockSearches++; return reply({ photos: [{ id: 100 + stockSearches, width: 1600, height: 1000, alt: 'A plumber at work', photographer: 'Sam P', src: { large2x: 'https://images.pexels.com/x.jpg', medium: 'https://images.pexels.com/x-m.jpg', original: 'https://images.pexels.com/x-o.jpg' } }] }); }
  if (u.startsWith('https://api.pexels.com/v1/photos/')) return reply({ id: 1, width: 1600, height: 1000, alt: 'A plumber at work', src: { large2x: 'https://images.pexels.com/x.jpg', original: 'https://images.pexels.com/x-o.jpg' } });
  if (u.startsWith('https://images.pexels.com/')) return new Response(STOCK_PHOTO, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
  if (u.includes('/storage/v1/object/upload/sign/')) return reply({ url: '/object/upload/sign/presence-media/x?token=t' });
  if (u.includes('/storage/v1/object/copy')) { copies.push(JSON.parse(String(init.body))); return reply({ Key: 'copied' }); }
  if (u.includes('/storage/v1/render/image/sign/') || u.includes('/storage/v1/object/sign/')) return reply({ signedURL: '/storage/v1/signed/x?token=t' });
  if (u.includes('/storage/v1/object/upload/')) return reply({ Key: 'ok' });
  if (u.includes('api.netlify.com')) {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const name = body.name || new URL(u).pathname.split('/').pop();
    return new Response(JSON.stringify({ id: 'nf-new', name, default_domain: `${name}.netlify.app`, state: 'ready' }), { status: method === 'POST' ? 201 : 200, headers: { 'Content-Type': 'application/json' } });
  }
  // before migration 0320: the table isn't there, and PostgREST says so
  if (noMarkTable && u.includes('/rest/v1/presence_first_drafts')) return reply({ code: 'PGRST205', message: 'Could not find the table' }, 404);
  // the database's own defaults the in-memory one doesn't know
  if (u.includes('/rest/v1/presence_ai_drafts') && method === 'POST') init = { ...init, body: JSON.stringify({ status: 'proposed', ...JSON.parse(String(init.body)) }) };
  if (new URL(u).pathname === '/rest/v1/presence_sites' && method === 'POST') init = { ...init, body: JSON.stringify({ template_slug: 'atelier', template_version: '1.0.0', ...JSON.parse(String(init.body)) }) };
  return pg(url, init);
};
const EMPTY = ['presence_offerings', 'presence_faqs', 'presence_posts', 'presence_testimonials', 'presence_media', 'presence_redirects', 'presence_dev_customizations', 'presence_reviews', 'presence_content_library', 'presence_ai_drafts', 'presence_change_events', 'presence_ai_usage', 'presence_entitlements', 'presence_brand_profile', 'presence_first_drafts', 'presence_contacts', 'presence_appointment_types', 'presence_booking_settings', 'presence_service_links', 'presence_surveys', 'presence_survey_responses', 'presence_deliverables', 'presence_projects', 'presence_project_events'];
function seed() {
  db.reset({
    presence_agency_members: [{ id: ME, agency_id: AG, email: 'eric@studio.example', role: 'owner', status: 'active' }],
    presence_agency_clients: [{ site_id: SITE, agency_id: AG, status: 'active', tags: [] }],
    presence_sites: [{ id: SITE, client_id: CL, edition: 'presence', status: 'ready', last_published_at: null, custom_domain: null, netlify_site_id: null, template_slug: 'harbor', template_version: '1.0.0', created_at: '2026-11-22T00:00:00Z', updated_at: '2026-11-22T00:00:00Z' }],
    clients: [{ id: CL, name: 'Copper Line', email: null }],
    presence_identity: [{ site_id: SITE, business_name: 'Copper Line', description: '', phone: '555-0100', email: '', tagline: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [],
    presence_settings: [{ site_id: SITE, industry_key: 'plumber', category_order: [] }],
    presence_starter_kits: [{ id: TPL_KIT, agency_id: AG, name: 'My template', payload: { industry_key: 'generic', template_slug: 'harbor', category_order: [], offerings: [], faqs: [], voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' }, theme_tokens: {}, layout: { template_slug: 'harbor', blocks: [], pages: [], nav: [], sections_order: [], sections_hidden: [], hero_layout: 'split', nav_style: '', footer_hours: true, footer_social: true } } }],
    ...Object.fromEntries(EMPTY.map((t) => [t, []])),
  });
  modelCalls = 0; modelFails = false; modelWait = 0; standIns = 0; stockSearches = 0; standInBroken = false; noMarkTable = false;
}
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const PRINCIPAL = { kind: 'client', userId: '99999999-0000-4000-8000-000000000009', email: 'eric@studio.example' };
async function draft(body = { services: ['Drain cleaning', 'Water heaters', 'Leaks'], town: 'Burbank, CA', tone: 'friendly' }, site = SITE) {
  const route = `/agency/sites/${site}/first-draft`;
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, route, 'POST', member, PRINCIPAL, {});
  return { status: res.status, body: await res.json() };
}
async function newSite(body) {
  const req = new Request('http://stub.local/functions/v1/presence/agency/sites', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, '/agency/sites', 'POST', member, PRINCIPAL, {});
  return { status: res.status, body: await res.json() };
}
const live = (t, site = SITE) => (db.tables[t] || []).filter((r) => r.site_id === site && !r.deleted_at);
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
Deno.env.set('ANTHROPIC_KEY', 'test-key');   // a stand-in model answers (the harness's fetch)
Deno.env.set('PEXELS_API_KEY', 'px-key');   // and a stand-in stock library
const NS = await import('../../supabase/functions/presence/lib/new_site_answers.ts');
const SS = await import('../../supabase/functions/presence/agency/site_start.ts');
const SA = await import('../../supabase/functions/presence/agency/start_answers.ts');
const { handleChanges } = await import('../../supabase/functions/presence/routes/room.ts');
const settingsOf = (id) => (db.tables.presence_settings || []).find((r) => r.site_id === id) || {};
const check = async (n, fn) => { let p = false, why = ''; try { p = !!(await fn()); } catch (e) { why = String(e).slice(0, 200); } ok(n, p, why); };
const FACTS = { phone: ' (818) 555-0184 ', email: 'hello@ridge.example', where: 'shop', street: '12 Olive Ave', city: 'Burbank', region: 'CA', zip: '91502', area: 'ignored for a shop', hours: 'typical' };
const leftOf = async (id) => {
  const site = (db.tables.presence_sites || []).find((s) => s.id === id);
  const ch = await (await handleChanges(site, {})).json();
  return { ch: ch.data, k: Object.fromEntries(((ch.data && ch.data.left && ch.data.left.rows) || []).map((r) => [r.key, r])) };
};

// ═══ A. the facts, made safe ═══
await check('A1: the facts as typed, made safe; the towns only for one that goes out, the street only for a shop', () => {
  const a = NS.cleanStart({ facts: FACTS }).facts;
  const g = NS.cleanStart({ facts: { where: 'goes', area: ' Burbank,  Glendale ', street: '12 Olive Ave', hours: 'always' } }).facts;
  return a.phone === '(818) 555-0184' && a.email === 'hello@ridge.example' && a.where === 'shop' && a.street === '12 Olive Ave' && a.zip === '91502' && a.area === '' && a.hours === 'typical'
    && g.where === 'goes' && g.area === 'Burbank, Glendale' && g.street === '' && g.hours === 'always';
});
await check('A2: a bad email, a made-up place or hours word, and nothing sent all say nothing', () => {
  const a = NS.cleanStart({ facts: { email: 'not an email', where: 'moon', hours: 'sometimes' } }).facts;
  return a.email === '' && a.where === '' && a.hours === '' && !NS.factsSaid(a) && !NS.factsSaid(NS.cleanStart({}).facts) && NS.factsSaid(NS.cleanStart({ facts: { phone: '1' } }).facts);
});
await check('A3: each fact no longer than Business details takes it', () => {
  const a = NS.cleanStart({ facts: { phone: '9'.repeat(60), where: 'shop', street: 's'.repeat(300), zip: '1'.repeat(40), region: 'r'.repeat(90) } }).facts;
  return a.phone.length === 32 && a.street.length === 160 && a.zip.length === 16 && a.region.length === 40;
});

// ═══ B. Create, through the real route: the facts land, and Publish no longer waits for them ═══
{
  seed();
  const r = await newSite({ business_name: 'Ridge Plumbing', template_slug: 'harbor', industry_key: 'plumber', about: { services: ['Leak repair'], town: 'Burbank, CA', different: '' }, facts: FACTS });
  const id = r.body.data?.site_id;
  const ident = live('presence_identity', id)[0] || {}, loc = live('presence_locations', id)[0] || {};
  ok('B1: the phone and email typed land in Business details', r.status === 201 && ident.phone === '(818) 555-0184' && ident.email === 'hello@ridge.example', JSON.stringify(ident));
  ok('B2: the street address, town, state and ZIP land on the location', loc.address_line1 === '12 Olive Ave' && loc.city === 'Burbank' && loc.region === 'CA' && loc.postal_code === '91502' && loc.goes_to_customers !== true, JSON.stringify(loc));
  ok('B3: typical hours are Monday to Friday, 9 to 5, the weekend closed', Array.isArray(loc.hours) && loc.hours.length === 7 && loc.hours.filter((d) => !d.closed).length === 5 && loc.hours.find((d) => d.day === 'mon').intervals[0].open === '09:00', JSON.stringify(loc.hours));
  ok('B4: the ready card is told what landed', JSON.stringify(r.body.data?.start?.facts) === JSON.stringify({ contact: ['phone', 'email'], where: 'shop', hours: 'typical' }), JSON.stringify(r.body.data?.start?.facts));
  ok('B5: the change list says it came from the new-site questions', db.tables.presence_change_events.some((e) => e.site_id === id && /their address and their hours from the new-site questions/.test(e.summary))
    && db.tables.presence_change_events.some((e) => e.site_id === id && /their phone and their email/.test(e.summary)), JSON.stringify(db.tables.presence_change_events.filter((e) => e.site_id === id).map((e) => e.summary)));
  const { ch, k } = await leftOf(id);
  ok('B6: the new site’s list: how to reach them, where they are and the hours are done, and Publish isn’t stopped for them', !!k.contact && k.contact.done && k.place.done && k.hours.done
    && !(ch.blocker_list || []).some((b) => /^identity\.(phone|email)$|^location/.test(String(b.field))), JSON.stringify(ch.blocker_list));
}
{
  seed();
  const r = await newSite({ business_name: 'Ridge Mobile', industry_key: 'plumber', about: { services: [], town: 'Burbank, CA', different: '' }, facts: { where: 'goes', area: 'Burbank, Glendale and Pasadena', hours: 'appointment' } });
  const id = r.body.data?.site_id;
  const ident = live('presence_identity', id)[0] || {}, loc = live('presence_locations', id)[0] || {};
  ok('B7: they go to their customers: the towns they serve are where an address would show, over the town the words name', ident.service_area === 'Burbank, Glendale and Pasadena' && loc.goes_to_customers === true, JSON.stringify([ident.service_area, loc.goes_to_customers]));
  ok('B8: by appointment: no week to fill in', loc.hours_mode === 'appointment' && r.body.data?.start?.facts?.hours === 'appointment');
  const { k } = await leftOf(id);
  ok('B9: and Publish has where they are and the hours', k.place.done && k.hours.done && !k.contact.done, JSON.stringify([k.place, k.hours, k.contact].map((x) => x && x.done)));
}
{
  seed();
  const r = await newSite({ business_name: 'Quiet Co', industry_key: 'plumber' });
  const id = r.body.data?.site_id;
  const { k } = await leftOf(id);
  ok('B10: nothing said, nothing set: the list says what is left, with its one-press fixes', r.status === 201 && !k.contact.done && !k.place.done && !k.hours.done && JSON.stringify(k.hours.fix) === '["typical_hours"]' && JSON.stringify(r.body.data?.start?.facts) === JSON.stringify({ contact: [], where: null, hours: null }));
}

// ═══ C. a site from a saved template still takes them: a template never brings business details ═══
{
  seed();
  const r = await newSite({ business_name: 'From My Template', kit_id: TPL_KIT, facts: { phone: '555-0101', where: 'goes', area: 'Burbank', hours: 'always' } });
  const id = r.body.data?.site_id;
  const ident = live('presence_identity', id)[0] || {}, loc = live('presence_locations', id)[0] || {};
  ok('C1: the phone, the towns served and open 24 hours land on a template’s site too', r.status === 201 && ident.phone === '555-0101' && ident.service_area === 'Burbank' && loc.goes_to_customers === true && loc.hours_mode === 'always', JSON.stringify([r.status, ident.phone, ident.service_area, loc.goes_to_customers, loc.hours_mode]));
}

// ═══ D. their record's phone and email, offered to the sheet; what is typed wins ═══
const OWN = 'e0e0e0e0-0000-4000-8000-00000000000e', PROJ = 'b0b0b0b0-0000-4000-8000-00000000000b';
{
  seed();
  db.tables.presence_service_links.push({ id: 'l1', agency_site_id: OWN, customer_client_id: CL, project_id: PROJ, customer_site_id: null, status: 'active' });
  db.tables.presence_contacts.push({ id: 'p1', site_id: OWN, client_id: CL, name: 'Dana Ridge', phone: '(818) 555-0199', email: 'dana@ridge.example', created_at: '2026-12-01T00:00:00Z', deleted_at: null });
  const a = (await (await SA.handleStartAnswers(CL, OWN, {})).json()).data;
  ok('D1: + New site for a customer is offered their phone and email from their record', a && a.contact && a.contact.phone === '(818) 555-0199' && a.contact.email === 'dana@ridge.example', JSON.stringify(a));
  const SITE2 = 'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5';
  db.tables.presence_identity.push({ site_id: SITE2, business_name: 'Ridge', description: '', phone: '', email: '', tagline: '', service_area: '' });
  const out = await SS.startSite({ siteId: SITE2, name: 'Ridge', industry: 'plumber', ask: SS.cleanStart({ facts: { phone: '(818) 555-0000' } }), principal: PRINCIPAL, clientId: CL, ownSiteId: OWN, record: { phone: '(818) 555-0199', email: 'dana@ridge.example' } });
  const ident = live('presence_identity', SITE2)[0] || {};
  ok('D2: the phone typed wins over the record’s; the record fills what wasn’t typed, and says so', ident.phone === '(818) 555-0000' && ident.email === 'dana@ridge.example' && JSON.stringify(out.from_record) === '["email"]' && JSON.stringify(out.facts.contact) === '["phone"]', JSON.stringify([ident.phone, ident.email, out.from_record, out.facts]));
}
{
  // a location read that fails writes nothing over it
  seed();
  const SITE3 = 'd6d6d6d6-d6d6-4d6d-8d6d-d6d6d6d6d6d6';
  db.tables.presence_identity.push({ site_id: SITE3, business_name: 'Ridge', description: '', phone: '', email: '', tagline: '', service_area: '' });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes('/rest/v1/presence_locations') && String(init.method || 'GET').toUpperCase() === 'GET' ? new Response(JSON.stringify({ message: 'down' }), { status: 503 }) : realFetch(url, init));
  const out = await SS.startSite({ siteId: SITE3, name: 'Ridge', industry: 'plumber', ask: SS.cleanStart({ facts: { where: 'shop', street: '1 Main St', hours: 'typical' } }), principal: PRINCIPAL });
  globalThis.fetch = realFetch;
  ok('D3: a location read that fails writes no address and no hours', live('presence_locations', SITE3).length === 0 && out.facts.where === null && out.facts.hours === null);
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
