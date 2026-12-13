// ── One first draft, with a photo (builder list items 453 and 454) ─────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/first_draft_453_454_test.mjs
// 453: "Try again" on a new site's first draft, after a dropped connection, wrote a second set:
// every service and question twice, and a second AI charge. The site's first draft is now
// marked (presence_first_drafts, migration 0320): sent twice, it is written once.
// 454: a new site arrived with no photo, so the opening picked wasn't the one delivered. Every
// site made in + New site now gets one cover photo of its kind (stock, else the stand-in), every
// kind's first opening shows a photo, and the ready card says what came.
// Everything runs through the real routes (handleAgency) against the in-memory database, with a
// stand-in model, stock library and storage; nothing leaves the machine.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
// the fixtures hold dates and the route marks its draft with "now": the clock is held still
const restoreClock = pinClock('2026-11-30T12:00:00Z');
Deno.env.set('NETLIFY_AUTH_TOKEN', 'netlify-test');
Deno.env.set('RESEND_KEY', 're_test');
const db = installFakePostgrest();
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const F = await import('../../supabase/functions/presence/agency/first_draft.ts');
const KO = await import('../../supabase/functions/presence/lib/kind_openings.ts');
const TO = await import('../../supabase/functions/presence/lib/template_openings.ts');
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

let modelCalls = 0, modelFails = false, modelWait = 0, standIns = 0, stockSearches = 0, standInBroken = false, noMarkTable = false;
let modelQueue = [];   // answers for the next calls, in turn (a string is sent as it is); then MODEL_OUT
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const method = String(init.method || 'GET').toUpperCase();
  if (u === 'https://api.anthropic.com/v1/messages') {
    modelCalls++;
    if (modelWait) await new Promise((r) => setTimeout(r, modelWait));
    if (modelFails) return reply({ error: { message: 'Overloaded' } });
    const out = modelQueue.length ? modelQueue.shift() : MODEL_OUT;
    return reply({ model: 'test-model', content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 20 } });
  }
  if (u.startsWith(APP + '/thumbs/stand-ins/')) { standIns++; return standInBroken ? new Response('<html>not here</html>', { status: 404 }) : new Response(picture(new URL(u).pathname.slice(1)), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }); }
  if (u.startsWith('https://api.pexels.com/v1/search')) { stockSearches++; return reply({ photos: [{ id: 100 + stockSearches, width: 1600, height: 1000, alt: 'A plumber at work', photographer: 'Sam P', src: { large2x: 'https://images.pexels.com/x.jpg', medium: 'https://images.pexels.com/x-m.jpg', original: 'https://images.pexels.com/x-o.jpg' } }] }); }
  if (u.startsWith('https://api.pexels.com/v1/photos/')) return reply({ id: 1, width: 1600, height: 1000, alt: 'A plumber at work', src: { large2x: 'https://images.pexels.com/x.jpg', original: 'https://images.pexels.com/x-o.jpg' } });
  if (u.startsWith('https://images.pexels.com/')) return new Response(STOCK_PHOTO, { status: 200, headers: { 'Content-Type': 'image/jpeg' } });
  if (u.includes('/storage/v1/object/upload/sign/')) return reply({ url: '/object/upload/sign/presence-media/x?token=t' });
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
const EMPTY = ['presence_offerings', 'presence_faqs', 'presence_posts', 'presence_testimonials', 'presence_media', 'presence_redirects', 'presence_dev_customizations', 'presence_reviews', 'presence_content_library', 'presence_ai_drafts', 'presence_change_events', 'presence_ai_usage', 'presence_entitlements', 'presence_brand_profile', 'presence_first_drafts', 'presence_contacts'];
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
  modelCalls = 0; modelFails = false; modelWait = 0; standIns = 0; stockSearches = 0; standInBroken = false; noMarkTable = false; modelQueue = [];
}
const member = { agency_id: AG, member_id: ME, email: 'eric@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const PRINCIPAL = { kind: 'client', userId: '99999999-0000-4000-8000-000000000009', email: 'eric@studio.example' };
// builder item 482: the blog ticked, so the draft brings its welcome post (A3 counts one, never two)
async function draft(body = { services: ['Drain cleaning', 'Water heaters', 'Leaks'], town: 'Burbank, CA', tone: 'friendly', blog: true }, site = SITE) {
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
const mark = (site = SITE) => (db.tables.presence_first_drafts || []).find((r) => r.site_id === site);
Deno.env.set('ANTHROPIC_KEY', 'test-key');

// ═══ A. 453: the same first draft sent twice is written once ═══
{
  seed();
  const first = await draft();
  ok('A1: the first try writes the draft: three services, three questions, and the site is marked written', first.status === 200 && first.body.data.written === true && !first.body.data.already && live('presence_offerings').length === 3 && mark()?.state === 'written', JSON.stringify(first.body).slice(0, 300));
  const photos = live('presence_media').length;
  const second = await draft();
  ok('A2: the same draft sent again answers "already written" with what it holds', second.status === 200 && second.body.data.already === true && second.body.data.services === 3 && second.body.data.questions === 3 && /already written, so nothing was written twice/.test(second.body.data.message), JSON.stringify(second.body));
  ok('A3: nothing twice: three services, three questions, one welcome post, no second photo, one model call', live('presence_offerings').length === 3 && live('presence_faqs').length === 3 && live('presence_posts').length === 1 && live('presence_media').length === photos && modelCalls === 1);
  ok('A4: one accepted draft, so one AI charge', (db.tables.presence_ai_drafts || []).filter((d) => d.status === 'accepted').length === 1);
}
{
  // the connection dropped while the first was being written: Try again comes while it still is
  seed(); modelWait = 300;
  const [a, b] = await Promise.all([draft(), new Promise((r) => setTimeout(r, 40)).then(() => draft())]);
  const statuses = [a.status, b.status].sort().join(',');
  const waiting = [a, b].find((x) => x.status === 409);
  ok('A5: a try while the draft is being written answers "still being written", and only one is written', statuses === '200,409' && waiting?.body.error === 'still_writing' && /still being written/.test(waiting.body.message) && modelCalls === 1 && live('presence_offerings').length === 3, JSON.stringify({ statuses, modelCalls, n: live('presence_offerings').length }));
  const after = await draft();
  ok('A6: and once it landed, Try again says it was already written', after.status === 200 && after.body.data.already === true && modelCalls === 1);
}
{
  // a draft that didn't come through can be tried again
  seed(); modelFails = true;
  const failed = await draft();
  // review Dec 13 (report 11 #2): a first try that doesn't come through is tried once more, quietly, before it says so
  ok('A7: a draft that fails (twice: once quietly) leaves the site free to try again', failed.status === 502 && mark()?.state === 'failed' && live('presence_offerings').length === 0 && modelCalls === 2);
  modelFails = false;
  const again = await draft();
  ok('A8: and Try again then writes it, once', again.status === 200 && again.body.data.written === true && !again.body.data.already && live('presence_offerings').length === 3 && mark()?.state === 'written' && modelCalls === 3);
}
{
  // a worker that died left the mark at writing: after a few minutes the site is free again
  seed();
  db.tables.presence_first_drafts = [{ site_id: SITE, state: 'writing', started_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(), finished_at: null, result: {} }];
  const r = await draft();
  ok('A9: a mark left writing by a try that died is taken again', r.status === 200 && r.body.data.written === true && live('presence_offerings').length === 3 && mark()?.state === 'written');
  db.tables.presence_first_drafts = [{ site_id: SITE, state: 'writing', started_at: new Date().toISOString(), finished_at: null, result: {} }];
  const fresh = await draft();
  ok('A10: one taken a moment ago is left alone', fresh.status === 409 && fresh.body.error === 'still_writing');
}
{
  // a site drafted before the mark existed: its accepted starter draft says so
  seed();
  db.tables.presence_ai_drafts = [{ id: 'dddddddd-0000-4000-8000-000000000001', site_id: SITE, kind: 'starter_site', status: 'accepted', options: [] }];
  const r = await draft();
  ok('A11: a site whose first draft was accepted before the mark answers "already written", and nobody is asked', r.status === 200 && r.body.data.already === true && modelCalls === 0);
}
{
  // before migration 0320 the route writes as before
  seed(); noMarkTable = true;
  const r = await draft();
  ok('A12: without the table yet, a first try still writes the draft', r.status === 200 && r.body.data.written === true && live('presence_offerings').length === 3);
  const again = await draft();
  ok('A13: and the accepted draft still stops a second one', again.status === 200 && again.body.data.already === true && modelCalls === 1);
}
{
  const now = Date.parse('2026-11-30T12:00:00Z');
  ok('A14: what a mark says, pure: none and failed are free; written is written; writing is writing for a few minutes',
    F.markSays(null, now) === 'free' && F.markSays({ state: 'failed', started_at: '2026-11-30T11:59:00Z' }, now) === 'free' && F.markSays({ state: 'written' }, now) === 'written'
    && F.markSays({ state: 'writing', started_at: '2026-11-30T11:59:00Z' }, now) === 'writing' && F.markSays({ state: 'writing', started_at: '2026-11-30T11:50:00Z' }, now) === 'free' && F.WRITING_FOR_MS === 180000);
}

// ═══ C. review Dec 13 (reports 11 #2, #3 and 25 #2): the opening moment ═══
{
  // the writer's first answer can't be read: the quiet second try writes the draft
  seed(); modelQueue = ['Sorry, I can’t answer in JSON just now.'];
  const r = await draft();
  ok('C1: a first answer that can’t be read is tried once more, quietly, and the draft lands', r.status === 200 && r.body.data.written === true && modelCalls === 2 && live('presence_offerings').length === 3, JSON.stringify(r.body).slice(0, 200));
}
{
  // the owner's own words make claims; the writer repeats them, and adds one nobody gave
  seed();
  const own = 'Licensed and insured, established 1998. Every job guaranteed.';
  const out = structuredClone(MODEL_OUT);
  out.options[0].payload.identity.description = 'Copper Line fixes drains, water heaters and leaks in Burbank, CA. Licensed and insured, established 1998. Award-winning service since 1987.';
  modelQueue = [out];
  const r = await draft({ services: ['Drain cleaning', 'Water heaters', 'Leaks'], town: 'Burbank, CA', tone: 'friendly', blog: true, different: own });
  const desc = (db.tables.presence_identity.find((i) => i.site_id === SITE) || {}).description;
  ok('C2: the owner’s own claims stay; the one nobody gave is taken out; the draft lands on the first try', r.status === 200 && modelCalls === 1 && desc === 'Copper Line fixes drains, water heaters and leaks in Burbank, CA. Licensed and insured, established 1998.', JSON.stringify({ status: r.status, modelCalls, desc }));
  ok('C3: the answer says the blog has its post', r.body.data.posts === 1, JSON.stringify(r.body.data));
}
{
  seed();
  const r = await draft({ services: ['Drain cleaning'], town: 'Burbank, CA', tone: 'friendly' });
  ok('C4: with the blog unticked there is no post, and the answer says none', r.status === 200 && r.body.data.posts === 0 && live('presence_posts').length === 0);
  const asked = F.starterRequest({ services: ['Drain cleaning'], town: 'Burbank, CA', tone: 'friendly', blog: true }, 'Plumber', 'Copper Line');
  ok('C5: with the blog ticked the writer is asked for the welcome post in so many words', /Write one short update post welcoming visitors to the new website/.test(asked.instructions) && !/Write no update post/.test(asked.instructions));
  ok('C6: a quiet second try is for anything but a kind the writer doesn’t know', F.quietRetry({ ok: false, error: 'all_options_failed_fact_guard' }) && F.quietRetry({ ok: false, error: 'Overloaded' }) && !F.quietRetry({ ok: false, error: 'unknown_kind' }) && !F.quietRetry({ ok: true }));
}

// ═══ B. 454: every new site opens with a photo ═══
const madeSettings = (id) => (db.tables.presence_settings || []).find((s) => s.site_id === id);
const coverOf = (id) => (db.tables.presence_media || []).find((m) => m.id === madeSettings(id)?.cover_media_id);
{
  seed(); Deno.env.set('PEXELS_API_KEY', 'px-key');
  const r = await newSite({ business_name: 'Ridge Plumbing', template_slug: 'harbor', industry_key: 'plumber', opening: 'home-photo' });
  const id = r.body.data?.site_id;
  ok('B1: with the stock library on, a new site opens with a stock photo of its kind, and the answer says so', r.status === 201 && r.body.data.photo === 'stock' && coverOf(id)?.collection === 'stock' && stockSearches === 1, JSON.stringify(r.body).slice(0, 300));
  ok('B2: the change list says a photo was added to open the home page with', db.tables.presence_change_events.some((e) => e.site_id === id && e.summary === 'Added a photo to open the home page with'));
  // the first draft after it keeps that photo and puts one on each service
  const before = live('presence_media', id).length;
  db.tables.presence_identity.push({ site_id: id, business_name: 'Ridge Plumbing', description: '', phone: '555-0100', email: '' });
  const d = await draft(undefined, id);
  ok('B3: the first draft after it keeps the photo it opens with, and adds one to each service', d.status === 200 && d.body.data.photos === 'stock' && live('presence_media', id).filter((m) => m.collection === 'stock').length === before + 3 && live('presence_offerings', id).every((o) => o.media_id), JSON.stringify({ d: d.body, before, now: live('presence_media', id).length }));
  Deno.env.delete('PEXELS_API_KEY');
}
{
  seed();
  const r = await newSite({ business_name: 'Linden Hair', template_slug: 'atelier', industry_key: 'salon', opening: 'beauty-panel' });
  const id = r.body.data?.site_id;
  ok('B4: with the library off, it opens with the kind’s stand-in picture, marked as one', r.status === 201 && r.body.data.photo === 'stand_in' && coverOf(id)?.alt_text === SI.STAND_IN_ALT && coverOf(id)?.collection === 'stand-in' && standIns === 1);
}
{
  seed(); standInBroken = true;
  const r = await newSite({ business_name: 'Nowhere Photo', industry_key: 'dental' });
  const id = r.body.data?.site_id;
  ok('B5: when no photo comes at all, the site is still made and the answer says none came', r.status === 201 && r.body.data.photo === 'none' && !madeSettings(id)?.cover_media_id);
}
{
  seed();
  const r = await newSite({ business_name: 'From My Template', kit_id: TPL_KIT });
  ok('B6: a saved template brings its own photos: none is fetched', r.status === 201 && r.body.data.photo === null && standIns === 0 && stockSearches === 0);
}
{
  ok('B7: every kind’s first opening shows a photo; home services now opens with words over the photo and an estimate form',
    ['beauty', 'home', 'food'].every((f) => KO.openingsOf(f)[0].layout !== 'type') && KO.openingsOf('home')[0].key === 'home-photo' && KO.openingsOf('home')[0].card === 'estimate' && KO.openingsOf('home').map((o) => o.key).join() === 'home-photo,home-panel,home-type');
  ok('B8: and every design’s own new-site layout shows a photo, Harbor’s too', Object.keys(TO.TEMPLATE_OPENINGS).every((s) => TO.openingStartFor(s)?.hero_layout !== 'type') && TO.openingStartFor('harbor').hero_layout === 'panel');
}
{
  // the opening picked is the one delivered: with its photo, "Words over the photo" draws the photo and the form
  const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
  const { fixture } = await import('./full_fixture.mjs');
  const opened = (cover) => {
    const fx = structuredClone(fixture('harbor'));
    fx.content.settings = { ...(fx.content.settings || {}), industry: 'plumber', hero_layout: 'photo', ...(cover ? { cover } : {}) };
    fx.content.offerings = fx.content.offerings.map(({ media, ...o }) => o); fx.content.posts = fx.content.posts.map(({ hero, ...p }) => p);
    fx.dev_customization = { theme_tokens: { ...TO.kindOpeningStart('home-photo').tokens }, custom_css: '', custom_html: '' };
    return renderSnapshot(fx, { baseUrl: 'https://x.test', formEndpoint: 'https://fn.test/forms/x/submit' }).then((f) => String(f['index.html']));
  };
  const withPhoto = await opened({ alt: 'A plumber at work', variants: { w400: '/img/c-400.webp', w800: '/img/c-800.webp', w1600: '/img/c-1600.webp' }, width: 1600, height: 1000 });
  const without = await opened(null);
  ok('B9: "Words over the photo · Steady navy" with its photo draws the photo and the estimate form on it', withPhoto.includes('/img/c-1600.webp') && /class="[^"]*hero-card/.test(withPhoto), withPhoto.slice(withPhoto.indexOf('<main'), withPhoto.indexOf('<main') + 600));
  ok('B10: without one it can’t, which is why every new site now gets one', !/class="[^"]*hero-card/.test(without));
}

Deno.env.delete('ANTHROPIC_KEY');
restoreClock();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
