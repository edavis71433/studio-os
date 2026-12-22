// ── + New site's answers on the new site, the draft beside the questions, the questionnaire (builder items 481 to 484) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/start_site_481_484_test.mjs
// 481: the sheet's answers (three services, the town, what makes them different) land on the site at Create with no
// AI, and GET /agency/designs/:slug/draft draws the site they make, page by page, before Create. The first draft keeps
// their own words and merges its services into theirs. 482: a booking page (Book a visit with what can be booked, an
// hour each, booking left off) and a blog (the draft's post only when ticked). 483: the ready New website
// questionnaire, its answers read back for + New site, and the photos they sent in place of the stand-ins. 484: a
// customer's phone and email go into Business details at Create.
// Part A: the pure words. Part B: the questionnaire. Part C: the first draft's asks and edits. Part D: Create, through
// the real routes against the in-memory database. Part E: a customer's answers and photos. Part F: the draft drawn.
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
const WA = await import('../../supabase/functions/presence/lib/website_answers.ts');
const SQ = await import('../../supabase/functions/presence/lib/starter_questionnaire.ts');
const G = await import('../../supabase/functions/presence/lib/design_gallery.ts');
const IN = await import('../../supabase/functions/presence/lib/intake.ts');
const EN = await import('../../supabase/functions/presence/writer/engine.ts');
const SS = await import('../../supabase/functions/presence/agency/site_start.ts');
const SA = await import('../../supabase/functions/presence/agency/start_answers.ts');
const DP = await import('../../supabase/functions/presence/lib/draft_preview.ts');
const PL = await import('../../supabase/functions/presence/lib/page_layouts.ts');
const ABOUT = { services: ['Leak repair', 'Water heaters', 'Drain cleaning'], town: 'Burbank, CA', different: 'Same-day visits, upfront prices, and we clean up after.' };

// ═══ A. the answers as words and sections, pure ═══
{
  eq('A1: up to three services, no repeats, capped; the town; their words; the ticks; four photo ids at most', NS.cleanStart({ about: { services: [' Leak  repair ', 'leak repair', '', 'Water heaters', 'Drain cleaning', 'Fourth'], town: ' Burbank, CA ', different: 'Same\u0007day' }, make: { booking: true, blog: 'yes' }, photos: ['x', 'A0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'] }),
    { about: { services: ['Leak repair', 'Water heaters', 'Drain cleaning'], town: 'Burbank, CA', different: 'Same day' }, make: { booking: true, blog: false, draft: false }, photos: ['a0000000-0000-4000-8000-000000000001'], facts: { phone: '', email: '', where: '', street: '', city: '', region: '', zip: '', area: '', hours: '' } });   // builder item 809: and the facts Publish needs, none sent
  eq('A2: nothing sent is nothing to put on the site', NS.cleanStart(null), { about: { services: [], town: '', different: '' }, make: { booking: false, blog: false, draft: false }, photos: [], facts: { phone: '', email: '', where: '', street: '', city: '', region: '', zip: '', area: '', hours: '' } });
  eq('A3: a description only from their own words, joined, each as typed', [NS.startDescription(ABOUT), NS.startDescription({ services: ['LED lighting', 'Wiring'], town: '', different: '' }), NS.startDescription({ services: [], town: 'Burbank', different: 'x' })],
    // builder item 772 (review Dec 13, 25 #13): each service as the owner typed it ("botox" read careless)
    ['Leak repair, Water heaters and Drain cleaning in Burbank, CA.', 'LED lighting and Wiring.', '']);
  const LONG = 'We have been fixing pipes in this valley for three generations, we answer the phone ourselves, we show up when we say we will, and we leave every kitchen cleaner than we found it.';
  eq('A4: their words go under the name when they fit its 140, else whole as the opening’s second line, never cut', [NS.ownWordsPlace(ABOUT.different), NS.ownWordsPlace(LONG), NS.ownWordsPlace('  ')],
    [{ tagline: ABOUT.different }, { opening_more: LONG }, {}]);
  ok('A4b: the limits are the tagline’s 140 and the second line’s 300', NS.TAGLINE_MAX === 140 && NS.OPENING_MORE_MAX === 300 && LONG.length > 140 && LONG.length <= 300);
  const layout = PL.listReadyPages().find((p) => p.key === 'book_a_visit').blocks;
  const blocks = NS.bookingPageBlocks(['Leak repair', 'Water heaters']);
  const cards = blocks.find((b) => b.type === 'cards');
  eq('A5: item 482: What you can book names their services, with no length set for them and no line for them to write', cards.cards, [{ heading: 'Leak repair' }, { heading: 'Water heaters' }]);
  ok('A6: the rest of the page is the ready-made one, its ids the editor’s own', blocks.length === layout.length && blocks.map((b) => b.type).join() === layout.map((b) => b.type).join() && cards.id === 'cards_bookable' && !JSON.stringify(blocks).includes('A service'));
  ok('A7: with nothing to book, the ready-made page without that section', NS.bookingPageBlocks([]).map((b) => b.type).join() === layout.map((b) => b.type).filter((t) => t !== 'cards').join());
  const post = NS.welcomePost('Ridge Plumbing', ABOUT);
  ok('A8: item 482: a blog’s first post says only their answers, plainly', post.title === 'Welcome to our new website' && post.body_md === 'Welcome to Ridge Plumbing’s new website.\n\nWe offer Leak repair, Water heaters and Drain cleaning in Burbank, CA.\n\nSame-day visits, upfront prices, and we clean up after.\n\nHave a look around, and get in touch any time.' && post.slug === 'welcome-to-our-new-website', JSON.stringify(post));
  ok('A9: nothing typed, no post; a town alone is enough for one (builder item 739)', NS.welcomePost('Ridge', { services: [], town: '', different: '' }) === null && NS.welcomePost('', ABOUT) === null && /We’re in Burbank\./.test(NS.welcomePost('Ridge', { services: [], town: 'Burbank', different: '' })?.body_md || ''));
}

// ═══ B. the ready New website questionnaire, and its answers read back (item 483) ═══
{
  const q = SQ.newWebsiteQuestions();
  ok('B1: the survey rules take it, every key once, the draft’s four among them', IN.normalizeQuestions(q).ok && new Set(q.map((x) => x.key)).size === q.length && WA.DRAFT_KEYS.every((k) => q.some((x) => x.key === k)) && SQ.isQuestionnaireTitle(SQ.NEW_WEBSITE_TITLE));
  eq('B2: how it should sound offers the five voices of How you sound, word for word', q.find((x) => x.key === 'sound').choices, G.DRAFT_TONES.map((t) => t.label));
  ok('B3: item 179’s five are still the five migration 0213 gave every project, all inside the new one', SQ.starterQuestions().length === 5 && SQ.starterQuestions().every((x) => q.some((y) => y.key === x.key && y.label === x.label)));
  eq('B4: services however written: lines, a list with commas, bullets and numbers; three at most', [WA.servicesOf('- leak repair\n2. Water heaters\n\n• drain cleaning\nRepipes'), WA.servicesOf('Cuts, color and treatments'), WA.servicesOf('Cuts; cuts; Color')],
    [['Leak repair', 'Water heaters', 'Drain cleaning'], ['Cuts', 'Color', 'Treatments'], ['Cuts', 'Color']]);
  eq('B5: a voice by its label, else none', ['Upbeat and fun', 'upbeat and fun', 'Loud'].map(WA.toneOf), ['upbeat', 'upbeat', '']);
  const surveys = [{ id: 's1', title: 'New website questionnaire', questions: SQ.newWebsiteQuestions() }, { id: 's2', title: 'How did we do?', questions: [{ key: 'services' }] }, { id: 's3', title: 'Project questionnaire', questions: SQ.starterQuestions() }];
  const responses = [
    { survey_id: 's2', answers: { services: 'Not this one' }, submitted_at: '2026-12-11T00:00:00Z' },
    { survey_id: 's3', answers: { what_you_do: 'Plumbing' }, submitted_at: '2026-12-10T00:00:00Z' },
    { survey_id: 's1', answers: { services: 'Leak repair\nWater heaters', area: 'Burbank, CA\nand Glendale', different: 'We clean up after.', sound: 'Calm and professional', what_you_do: 'Plumbing' }, submitted_at: '2026-12-09T00:00:00Z' },
  ];
  const got = WA.pickAnswers(surveys, responses);
  ok('B6: the newest questionnaire that asks the draft’s questions; a feedback survey and the old five never count', got && got.survey.id === 's1' && JSON.stringify(got.answers) === JSON.stringify({ services: ['Leak repair', 'Water heaters'], town: 'Burbank, CA', different: 'We clean up after.', tone: 'professional', what_you_do: 'Plumbing' }), JSON.stringify(got));
  ok('B7: unanswered draft questions offer nothing', WA.pickAnswers(surveys, [{ survey_id: 's1', answers: { what_you_do: 'Plumbing' }, submitted_at: '2026-12-09' }]) === null);
}

// ═══ C. the first draft: their words kept, a post only with the blog ticked, services merged (items 481, 482) ═══
{
  const ask = F.cleanAsk({ services: ['Leak repair'], town: 'Burbank, CA', different: '  Same-day   visits. ', blog: true });
  ok('C1: their words and the blog tick ride with the ask; without them it is as before', ask.different === 'Same-day visits.' && ask.blog === true && JSON.stringify(F.cleanAsk({ services: ['A'], town: 'B', tone: 'simple' })) === JSON.stringify({ services: ['A'], town: 'B', tone: 'simple' }));
  ok('C2: their words alone are something to write from', !('error' in F.cleanAsk({ different: 'We clean up after.' })));
  const req = F.starterRequest(ask, 'plumber', 'Ridge Plumbing');
  ok('C3: the writer is given their words as a fact, to keep as said', req.starter.goals === 'What makes them different, in their own words: “Same-day visits.”. Based in Burbank, CA.' && /Use their own words for what makes them different, as they said them\./.test(req.instructions) && !/Write no update post/.test(req.instructions));
  ok('C4: with the blog not ticked, the writer is told to write no post', /Write no update post\./.test(F.starterRequest(F.cleanAsk({ services: ['A'] }), 'plumber', 'R').instructions));
  const payload = { identity: { tagline: 'Plumbers who come to you', description: 'x' }, post: { title: 'Welcome', body_md: 'Hi' }, offerings_new: [{ name: 'Leak repair' }] };
  const e1 = F.draftEdits(payload, ask), e2 = F.draftEdits(payload, F.cleanAsk({ services: ['Leak repair'] }));
  ok('C5: the line under the name stays their own words; the post stays with the blog ticked', e1.identity.tagline === 'Same-day visits.' && e1.post && e1.identity.description === 'x' && payload.identity.tagline === 'Plumbers who come to you');
  const long = F.draftEdits(payload, F.cleanAsk({ services: ['Leak repair'], different: 'x'.repeat(141), blog: true }));
  ok('C5b: words longer than the line under the name leave the writer’s line there (theirs sit in the second line from Create)', long === null);
  ok('C6: with the blog unticked the post goes, whatever the writer wrote; nothing to change is no edit', !e2.post && e2.offerings_new.length === 1 && F.draftEdits({ identity: { tagline: 'x' } }, F.cleanAsk({ services: ['A'], blog: true })) === null);
  const cur = { identity: { business_name: 'R', description: '', phone: '', email: '' }, offerings: [{ id: 'o1', name: 'Leak repair', category: 'Services', description: '', price_text: '', sort_order: 1 }], faqs: [], posts: [], testimonials: [], locations: [], redirects: [] };
  const merged = EN.composeMerged(cur, { offerings_new: [{ name: 'leak repair', category: 'Services', description: 'Drips fixed the same day.', price_text: 'from $95' }, { name: 'Water heaters', category: 'Services', description: 'New tanks.' }] }, null);
  ok('C7: a draft’s service named like one already there is that service: its line and price, never a second copy', merged.offerings.length === 2 && merged.offerings[0].id === 'o1' && merged.offerings[0].description === 'Drips fixed the same day.' && merged.offerings[0].price_text === 'from $95' && merged.offerings[1].name === 'Water heaters', JSON.stringify(merged.offerings));
  const kept = EN.composeMerged({ ...cur, offerings: [{ ...cur.offerings[0], description: 'Their own line.' }] }, { offerings_new: [{ name: 'Leak repair', category: 'Services', description: 'AI line.' }] }, null);
  ok('C8: a line the owner already wrote is never replaced', kept.offerings.length === 1 && kept.offerings[0].description === 'Their own line.');
}

// ═══ D. Create, through the real routes: the answers land with no AI (items 481, 482) ═══
const settingsOf = (id) => (db.tables.presence_settings || []).find((r) => r.site_id === id) || {};
// the stand-in model writes these three, so the draft after Create meets the same names
const ABOUT_D = { ...ABOUT, services: ['Drain cleaning', 'Water heaters', 'Leaks'] };
{
  seed();
  const r = await newSite({ business_name: 'Ridge Plumbing', template_slug: 'harbor', industry_key: 'plumber', opening: 'home-photo', about: ABOUT_D, make: { booking: true, blog: true, draft: false } });
  const id = r.body.data?.site_id;
  const st = r.body.data?.start || {};
  ok('D1: the site is made, and says what its answers put on it', r.status === 201 && st.services === 3 && st.area && st.line && st.description && st.booking?.page === true && st.booking?.types === 3 && st.blog === 'post' && st.photos === 0, JSON.stringify(r.body).slice(0, 400));
  eq('D1b: builder item 873: and what this kind of business’s pages call what it offers', [r.body.data?.words?.one, r.body.data?.words?.many, r.body.data?.words?.category], ['service', 'services', 'Services']);
  const ident = live('presence_identity', id)[0] || {};
  ok('D2: their words open the home page, the town is where it works, the description is their own words joined', ident.tagline === ABOUT.different && ident.service_area === 'Burbank, CA' && ident.description === 'Drain cleaning, Water heaters and Leaks in Burbank, CA.', JSON.stringify(ident));
  const loc = live('presence_locations', id)[0] || {};
  ok('D2b: item 584: the town is the City and State boxes too', loc.city === 'Burbank' && loc.region === 'CA', JSON.stringify(loc));
  const offs = live('presence_offerings', id);
  ok('D3: their three services, filed under the trade’s word, each with a stock photo as the draft showed', offs.length === 3 && offs.map((o) => o.name).join() === 'Drain cleaning,Water heaters,Leaks' && offs.every((o) => o.category === 'Services' && o.media_id) && stockSearches === 4, `${JSON.stringify(offs.map((o) => [o.name, o.category, !!o.media_id]))} stock ${stockSearches}`);
  const types = live('presence_appointment_types', id);
  ok('D4: item 482: each made a booking service of an hour, switched off until its length is checked, and online booking is left off', types.length === 3 && types.every((t) => t.duration_min === 60 && t.active === false) && live('presence_booking_settings', id).length === 0);
  const page = (settingsOf(id).pages || []).find((p) => p.slug === 'book-a-visit');
  ok('D5: item 482: the Book a visit page, What you can book naming their services', !!page && page.title === 'Book a visit' && JSON.stringify(page.blocks.find((b) => b.type === 'cards').cards) === JSON.stringify(ABOUT_D.services.map((n) => ({ heading: n }))));
  const posts = live('presence_posts', id);
  ok('D6: item 482: the blog’s first post, from their answers, and no AI was asked for anything', posts.length === 1 && posts[0].status === 'published' && posts[0].title === 'Welcome to our new website' && modelCalls === 0);
  ok('D7: the change list says what came from the questions', db.tables.presence_change_events.filter((e) => e.site_id === id && /new-site questions|Book a visit/.test(e.summary)).length >= 4);
  // review Dec 13 (report 11 #6): with a booking page made and no booking link given, the main button books there
  ok('D7b: the home page’s main button points at the Book a visit page, and the change list says so', ident.booking_url === '/book-a-visit/' && db.tables.presence_change_events.some((e) => e.site_id === id && e.summary === 'Pointed the main button at the Book a visit page'), JSON.stringify(ident.booking_url));
  // the first draft after it: their services get their lines, never a second set; their words stay; a post only with the blog
  const before = stockSearches;
  const d = await draft({ services: ABOUT_D.services, town: 'Burbank, CA', tone: 'friendly', different: ABOUT.different, blog: false }, id);
  const offs2 = live('presence_offerings', id), ident2 = live('presence_identity', id)[0] || {};
  const accepted = db.tables.presence_change_events.filter((e) => e.site_id === id && /^Accepted a drafted proposal/.test(String(e.summary)));
  ok('D8b: the change log names what landed, and no update when the post was taken out', accepted.length === 1 && !/an update/.test(accepted[0].summary) && /business copy/.test(accepted[0].summary), JSON.stringify(accepted.map((e) => e.summary)));
  ok('D8: item 481: the first draft merges its services into theirs, keeps their words under the name, and adds no post unticked', d.status === 200 && offs2.length === 3 && ident2.tagline === ABOUT.different && live('presence_posts', id).length === 1 && stockSearches === before, `${d.status} ${offs2.length} ${ident2.tagline} posts ${live('presence_posts', id).length}`);
}
{
  // builder item 873: a shop's pages say Products, a café's Menu, and Restaurant Classic says Menu whatever the business
  const said = async (body) => { seed(); const w = (await newSite({ business_name: 'Fern Hill', about: ABOUT_D, ...body })).body.data?.words; return [w?.one, w?.many, w?.category]; };
  eq('D8c: the words of a shop, a café, and any business on the restaurant design', [await said({ template_slug: 'meadow', industry_key: 'florist' }), await said({ template_slug: 'meadow', industry_key: 'coffee_shop' }), await said({ template_slug: 'restaurant-classic', industry_key: 'plumber' })],
    [['product', 'products', 'Products'], ['menu item', 'menu items', 'Menu'], ['menu item', 'menu items', 'Menu']]);
}
{
  seed();
  const r = await newSite({ business_name: 'Ridge Plumbing', template_slug: 'harbor', industry_key: 'plumber', about: ABOUT, make: { blog: true, draft: true } });
  const id = r.body.data?.site_id;
  ok('D9: with the first draft ticked too, the post is the draft’s to write, so none is made at Create', r.body.data?.start?.blog === 'draft' && live('presence_posts', id).length === 0 && r.body.data?.start?.booking === null);
  const d = await draft({ services: ABOUT.services, town: 'Burbank, CA', tone: 'friendly', blog: true }, id);
  ok('D10: and the draft with the blog ticked brings its one post', d.status === 200 && live('presence_posts', id).length === 1);
}
{
  // builder item 739, as seen live on Dec 21: the writer sends no post, and words the services its own way
  seed();
  const was = MODEL_OUT.options[0].payload, { post: _none, ...rest } = was;
  MODEL_OUT.options[0].payload = { ...rest, offerings_new: [{ name: 'Drain Cleaning Services', description: 'Clogged drains cleared.' }, { name: 'Water heater repair', description: 'Tanks fixed.' }, { name: 'Emergency plumbing', description: 'Day or night.' }] };
  const r = await newSite({ business_name: 'Ridge Plumbing', template_slug: 'harbor', industry_key: 'plumber', about: ABOUT_D, make: { blog: true, draft: true } });
  const id = r.body.data?.site_id;
  const d = await draft({ services: ABOUT_D.services, town: 'Burbank, CA', tone: 'friendly', blog: true }, id);
  const posts = live('presence_posts', id), offs = live('presence_offerings', id);
  ok('D10b: the writer sent no post: the blog still gets its first one, and the ready sheet hears of it', d.status === 200 && posts.length === 1 && posts[0].status === 'published' && /Ridge Plumbing/.test(posts[0].body_md) && d.body?.data?.posts === 1, JSON.stringify([d.status, posts.map((p) => [p.title, p.status]), d.body?.data]));
  ok('D10c: the services are still the three they typed, two of them with the line written for them', offs.map((o) => o.name).join() === ABOUT_D.services.join() && offs.map((o) => o.description || '').join('|') === 'Clogged drains cleared.|Tanks fixed.|', JSON.stringify(offs.map((o) => [o.name, o.description])));
  MODEL_OUT.options[0].payload = was;
}
{
  seed();
  const r = await newSite({ business_name: 'Plain Co' });
  const LONG_WORDS = 'We have been fixing pipes in this valley for three generations, we answer the phone ourselves, we show up when we say we will, and we leave every kitchen cleaner than we found it.';
  const r2 = await newSite({ business_name: 'Long Words Co', about: { services: [], town: '', different: LONG_WORDS } });
  const i2 = live('presence_identity', r2.body.data.site_id)[0] || {};
  ok('D11b: words longer than the line under the name land whole as the opening’s second line, and the line stays empty', r2.status === 201 && i2.opening_more === LONG_WORDS && !i2.tagline && r2.body.data.start.line === true, JSON.stringify(i2));
  ok('D11: a sheet with nothing typed or ticked puts nothing more on the site', r.status === 201 && JSON.stringify(r.body.data.start) === JSON.stringify({ services: 0, area: false, line: false, description: false, from_record: [], booking: null, blog: null, photos: 0, cover_theirs: false, facts: { contact: [], where: null, hours: null } }) && live('presence_offerings', r.body.data.site_id).length === 0);
}

// ═══ E. a customer's phone, answers and photos (items 483, 484) ═══
const OWN = 'e0e0e0e0-0000-4000-8000-00000000000e', OTHER = 'c4000000-0000-4000-8000-0000000000ff', PROJ = 'b0b0b0b0-0000-4000-8000-00000000000b';
const M1 = 'f1000000-0000-4000-8000-000000000001', M2 = 'f1000000-0000-4000-8000-000000000002', M3 = 'f1000000-0000-4000-8000-000000000003', MX = 'f1000000-0000-4000-8000-0000000000ff';
const upload = (id, client, at, mime = 'image/jpeg') => ({ id, site_id: OWN, storage_path: `presence-media/${OWN}/${id}.jpg`, mime, alt_text: '', bytes: 1000, width: 1600, height: 1000, metadata: { client_upload: true, note: 'Uploaded by the client.', upload_customer: client, upload_project: PROJ }, created_at: at, deleted_at: null });
function seedCustomer() {
  seed();
  db.tables.presence_media.push(upload(M1, CL, '2026-12-10T00:00:00Z'), upload(M2, CL, '2026-12-11T00:00:00Z'), upload(M3, CL, '2026-12-09T00:00:00Z', 'application/pdf'), upload(MX, OTHER, '2026-12-11T00:00:00Z'));
  db.tables.presence_service_links.push({ id: 'l1', agency_site_id: OWN, customer_client_id: CL, project_id: PROJ, customer_site_id: null, status: 'active' });
  db.tables.presence_deliverables.push(...[M1, M2, M3, MX].map((m, i) => ({ id: `d${i}`, site_id: OWN, project_id: PROJ, media_id: m, created_at: `2026-12-1${i}T00:00:00Z`, deleted_at: null })));
  db.tables.presence_surveys.push({ id: 'aaaa0000-0000-4000-8000-0000000000a1', site_id: OWN, project_id: PROJ, title: SQ.NEW_WEBSITE_TITLE, questions: SQ.newWebsiteQuestions(), status: 'active', client_visible: true, deleted_at: null });
  db.tables.presence_survey_responses.push({ id: 'r1', site_id: OWN, survey_id: 'aaaa0000-0000-4000-8000-0000000000a1', project_id: PROJ, respondent: 'u1', status: 'submitted', submitted_at: '2026-12-11T09:00:00Z', deleted_at: null,
    answers: { services: 'Leak repair\nWater heaters\nDrain cleaning', area: 'Burbank, CA', different: 'Same-day visits, upfront prices, and we clean up after.', sound: 'Simple and to the point' } });
}
{
  seedCustomer();
  const res = await SA.handleStartAnswers(CL, OWN, {});
  const a = (await res.json()).data;
  ok('E1: item 483: their questionnaire’s answers, read for the boxes', res.status === 200 && a.found === true && a.survey === 'New website questionnaire' && JSON.stringify(a.services) === JSON.stringify(ABOUT.services) && a.town === 'Burbank, CA' && a.different === ABOUT.different && a.tone === 'simple', JSON.stringify(a));
  ok('E2: their photos only, pictures only, newest first, each with a small picture to show', JSON.stringify(a.photos.map((p) => p.id)) === JSON.stringify([M2, M1]) && a.photos.every((p) => typeof p.thumb_url === 'string' && p.thumb_url));
  const no = await SA.handleStartAnswers(OTHER, OWN, {});
  ok('E3: a customer who isn’t the studio’s is refused', no.status === 404);
  db.tables.presence_survey_responses.length = 0;
  const none = (await (await SA.handleStartAnswers(CL, OWN, {})).json()).data;
  ok('E4: with no answers, their photos alone are offered', none.found === false && none.photos.length === 2);
}
{
  seedCustomer();
  const SITE2 = 'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5';
  db.tables.presence_identity.push({ site_id: SITE2, business_name: 'Ridge Plumbing', description: '', phone: '', email: '', tagline: '', service_area: '' });
  const out = await SS.startSite({ siteId: SITE2, name: 'Ridge Plumbing', industry: 'plumber', ask: SS.cleanStart({ about: ABOUT, photos: [M2, MX, M1] }), principal: PRINCIPAL, clientId: CL, ownSiteId: OWN, record: { phone: '(818) 555-0184', email: 'not-an-email' } });
  const mine = live('presence_media', SITE2), cover = settingsOf(SITE2).cover_media_id, offs = live('presence_offerings', SITE2).sort((x, y) => x.sort_order - y.sort_order);
  ok('E5: item 483: their photos are copied in, another customer’s never: the first opens the home page, the next is on the first service', out.photos === 2 && out.cover_theirs === true && copies.length === 2 && copies.every((c) => !String(c.sourceKey).includes(MX)) && cover === mine[0]?.id && offs[0].media_id === mine[1]?.id, JSON.stringify({ out, copies: copies.length, cover, mine: mine.map((m) => m.id), offs: offs.map((o) => o.media_id) }));
  // builder item 885: the first service had a photo and the others none, so the rows didn't match and the database took none of them
  eq('E5b: two photos and three services: all three are on the site, the ones past the photos without one of theirs', [out.services, offs.map((x) => x.name), offs.slice(1).some((x) => mine.slice(0, 2).some((m) => m.id === x.media_id))], [3, ABOUT.services, false]);
  ok('E6: the copies are this site’s own files, saying where they came from', mine.length >= 2 && mine.slice(0, 2).every((m) => m.site_id === SITE2 && m.metadata?.copied_from === 'their questionnaire answers' && String(m.storage_path).startsWith(`presence-media/${SITE2}/`)));
  eq('E6b: each copy is described by where it goes, never by the upload’s own words', mine.slice(0, 2).map((m) => m.alt_text), ['A photo from Ridge Plumbing', 'Leak repair at Ridge Plumbing']);
  const ident = live('presence_identity', SITE2)[0];
  ok('E7: item 484: their phone from their record is in Business details; an email that isn’t one is left out', ident.phone === '(818) 555-0184' && ident.email === '' && JSON.stringify(out.from_record) === '["phone"]');
}

// ═══ F. the draft drawn beside the questions (item 481) ═══
{
  seedCustomer();
  const draw = async (o, own = OWN) => { const r = await SA.handleDraftPreview(o.slug || 'harbor', o, own, {}); return { status: r.status, data: (await r.json()).data }; };
  const home = await draw({ page: 'home', industry: 'plumber', opening: 'home-photo', name: 'Ridge Plumbing', about: ABOUT, make: { booking: true, blog: true } });
  ok('F1: Home is drawn with their name and their own words under it, no script in it', home.status === 200 && home.data.html.includes('Ridge Plumbing') && home.data.html.includes(ABOUT.different) && !/<script/i.test(home.data.html));
  eq('F2: the pages it has, in the kind’s words and the menu’s order', home.data.pages, [{ key: 'home', label: 'Home' }, { key: 'services', label: 'Services' }, { key: 'about', label: 'About' }, { key: 'updates', label: 'Updates' }, { key: 'contact', label: 'Contact' }, { key: 'book', label: 'Book a visit' }]);
  const svc = await draw({ page: 'services', industry: 'plumber', name: 'Ridge Plumbing', about: ABOUT, make: {} });
  ok('F3: Services shows their three, with photos', svc.status === 200 && ABOUT.services.every((s) => svc.data.html.includes(s)) && (svc.data.html.match(/<img /g) || []).length >= 3);
  const book = await draw({ page: 'book', industry: 'plumber', name: 'Ridge Plumbing', about: ABOUT, make: { booking: true } });
  ok('F4: item 482: Book a visit shows what can be booked from their services, not the samples, and no length set for them', book.status === 200 && book.data.html.includes('Leak repair') && !book.data.html.includes('How long it takes, and the price.') && !book.data.html.includes('1 hour') && !book.data.html.includes('Another service'));
  ok('F4b: item 482: its name shows once, not as a second heading under the first (item 471’s onceNamed)', [...book.data.html.matchAll(/<h[12][^>]*>\s*Book a visit\s*</gi)].length === 1);
  ok('F5: a page the draft doesn’t have, or a design that isn’t built in, isn’t drawn', (await draw({ page: 'book', industry: 'plumber', about: ABOUT, make: {} })).status === 404 && (await draw({ slug: 'nope', page: 'home', about: ABOUT })).status === 404);
  const empty = await draw({ page: 'about', industry: 'plumber', name: '', about: { services: [], town: '', different: '' }, make: {} });
  ok('F6: a box still empty shows the editor’s sample words, never another business’s facts', empty.status === 200 && empty.data.html.includes('This is sample text for your story') && !empty.data.html.includes('Copper Line'));
  const theirs = await draw({ page: 'home', industry: 'plumber', opening: 'home-photo', name: 'Ridge', about: ABOUT, make: {}, client_id: CL, photos: [MX, M1] });
  ok('F7: item 483: their own photo opens the drawn home page, by a signed link; another customer’s is never shown', theirs.status === 200 && theirs.data.photos === 1 && theirs.data.html.includes('/storage/v1/signed/'));
}

// ═══ G. one New website questionnaire a project, through the real route (item 483) ═══
{
  seed();
  const SI = await import('../../supabase/functions/presence/routes/service_intake.ts');
  const STUDIO_SITE = { id: OWN, client_id: CL, edition: 'presence', status: 'ready' };
  db.tables.presence_projects = [{ id: PROJ, site_id: OWN, name: 'Website build', status: 'active', client_visible: true, deleted_at: null }];
  db.tables.presence_project_events = [];
  const STAFF = { kind: 'staff', userId: '99999999-0000-4000-8000-0000000000aa', email: 'studio@studio.example' };
  const send = async () => { const res = await SI.handleProjectSurveys(new Request('http://stub.local/x', { method: 'POST', body: JSON.stringify({ ready: 'new_website' }), headers: { 'Content-Type': 'application/json' } }), '', STUDIO_SITE, STAFF, PROJ, {}); return { status: res.status, body: await res.json() }; };
  const first = await send();
  ok('G1: + New website questionnaire sends the ready one, and says whether the customer was emailed', first.status === 201 && first.body.data.title === SQ.NEW_WEBSITE_TITLE && first.body.data.questions.length === SQ.newWebsiteQuestions().length && typeof first.body.emailed === 'boolean', JSON.stringify(first.body).slice(0, 200));
  const second = await send();
  ok('G2: a second press sends no second copy and no second email', second.status === 409 && second.body.error === 'already_asked' && db.tables.presence_surveys.filter((s) => s.project_id === PROJ && !s.deleted_at).length === 1);
  db.tables.presence_surveys.forEach((s) => { if (s.project_id === PROJ) s.deleted_at = '2026-12-12T00:00:00Z'; });
  const again = await send();
  ok('G3: one the studio took away can be sent again', again.status === 201);
}

restoreClock();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
