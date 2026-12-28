// ── What was copied is on the list before a publish, not only the sections (builder item 1205) ──
// A site started from another one (Duplicate site, a template, a starter kit) came with that
// business's services, questions and set-up words, and only its page sections and photos were on
// the "Still exactly as copied" list. So a first client's phone number in a service could go live
// on a second client's site with nobody told. This drives the real routes against the strict
// stand-in database:
//   · services, questions and set-up words still as they landed are on the list, by name;
//   · every copied phone number, email and address is named first, by the place it is in, and also
//     when the words around it were rewritten or it is written another way;
//   · this business's own details aren't named;
//   · changing one takes it off, "Keep them as they are" clears all of it, and nothing is taken
//     out of the site by itself;
//   · a site copied before this is asked for no more than it was.
//   deno run --allow-read --allow-env tests/presence/copied_words_1205_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
const db = installFakePostgrest();
const inner = globalThis.fetch;
let down = '';   // a table that can't be read just now
let unlisted = false;   // the record of what was copied can't be made just now
globalThis.fetch = async (url, init = {}) => {
  const path = new URL(String(url?.url || url), 'http://stub.local').pathname;
  if (path === '/storage/v1/object/copy') return new Response(JSON.stringify({ Key: JSON.parse(init.body).destinationKey }), { status: 200 });
  if (path.startsWith('/storage/v1/object/')) return new Response('{}', { status: 200 });
  if (down && path.endsWith(`/${down}`)) return new Response('{}', { status: 500 });
  if (unlisted && init.method === 'POST' && String(init.body).includes(JSON.stringify(RESERVED_NAMES.copiedFrom))) return new Response('{}', { status: 500 });
  return inner(url, init);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { addPublishStops } = await import('../../supabase/functions/presence/lib/publish_stops.ts');
const { serializeDraft } = await import('../../supabase/functions/presence/lib/serializer.ts');
const { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');
const { unfinishedSectionsOf } = await import('../../supabase/functions/presence/lib/unfinished.ts');
const { normalizeCopied } = await import('../../supabase/functions/presence/lib/site_layout.ts');
const { addToCopied } = await import('../../supabase/functions/presence/lib/saved_pages.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
const { wayPrints } = await import('../../supabase/functions/presence/lib/copied_words.ts');
const { addCopiedWords } = await import('../../supabase/functions/presence/lib/copied_record.ts');
const { waysIn, withoutOwn } = await import('../../supabase/functions/presence/lib/contact_words.ts');
const { siteLeft } = await import('../../supabase/functions/presence/lib/site_left.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
const SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3', BUSY = 'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5';
const ALL = [SRC, NEW, BUSY];
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'pat@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const at = (i) => new Date(Date.parse('2026-11-01T00:00:00Z') + i * 1000).toISOString();
const row = (site_id, i, more) => ({ id: crypto.randomUUID(), site_id, sort_order: i, created_at: at(i), is_visible: true, deleted_at: null, ...more });
const reserved = (site_id, name, value) => ({ id: crypto.randomUUID(), site_id, kind: 'proposal', name, title: '', body: JSON.stringify(value), line_items: [], deleted_at: null, created_at: at(0), updated_at: at(0) });

function seed({ industry = 'auto' } = {}) {
  db.reset({
    presence_agency_clients: ALL.map((s) => ({ agency_id: AG, site_id: s, status: 'active' })),
    clients: ALL.map((s, i) => ({ id: s, name: ['Lantern Garage', 'Ridge Garage', 'Busy Garage'][i] })),
    presence_sites: ALL.map((id) => ({ id, client_id: id, status: 'draft', edition: 'presence', template_slug: 'harbor', template_version: '1.0.0', last_published_at: null, custom_domain: null, unfinished_sections: null, last_change_at: null })),
    presence_identity: ALL.map((s, i) => ({ site_id: s, business_name: ['Lantern Garage', 'Ridge Garage', 'Busy Garage'][i], description: 'A garage.', phone: ['(555) 201-0142', '(555) 201-0177', ''][i], email: ['hello@lantern.example', 'hello@ridge.example', ''][i], social: {} })),
    presence_locations: [{ site_id: NEW, address_line1: '40 Hill Road', city: 'Ridgetown', region: 'CA', postal_code: '91598', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], created_at: at(0) }],
    presence_settings: [
      { site_id: SRC, industry_key: industry, category_order: [], nav: [{ label: 'Home', href: '/' }, { label: 'Visit', href: '/visit/' }],
        blocks: [
          { type: 'richtext', title: 'About', body: 'Family run since 1998.' },
          { type: 'richtext', title: 'Find us', body: 'We mend cars.\nCome by 275 E Lantern Ave. Parking is free.' },
          { type: 'cta', text: 'Need a tow, day or night?', button: 'Call us', url: 'tel:+15552010142' },
        ],
        pages: [{ slug: 'visit', title: 'Visit', blocks: [{ type: 'richtext', title: 'Hours', body: 'Open every day.' }] }],
        auto_ack_message: 'Thanks. For a tow, call (555) 201-0142.', enquiry_followup_1_message: 'Still need a hand?', enquiry_followup_1_days: 4, enquiry_followup_2_days: 9 },
      { site_id: NEW, industry_key: 'generic', category_order: [] },
      { site_id: BUSY, industry_key: 'generic', category_order: [], blocks: [{ type: 'richtext', title: 'Mine', body: 'Already here.' }], pages: [] },
    ],
    presence_offerings: [row(SRC, 0, { name: 'Oil change', category: 'Care', description: 'Drop in, or write to hello@lantern.example.', price_text: '$60' }), row(SRC, 1, { name: 'Brakes', category: 'Care', description: 'Front and back.', price_text: '$200' })],
    presence_faqs: [row(SRC, 0, { question: 'Do you take walk-ins?', answer: 'Yes, any day.' }), row(SRC, 1, { question: 'Where do I leave the key?', answer: 'In the box at 275 E Lantern Ave.' })],
    presence_brand_profile: [],
    presence_appointment_types: [{ id: crypto.randomUUID(), site_id: SRC, name: 'Quick look', duration_min: 20, price_cents: 0, description: 'We look it over.', active: true, sort_order: 0, deleted_at: null }],
    presence_booking_settings: [{ site_id: SRC, enabled: true, slot_interval_min: 30, buffer_min: 0, lead_time_hours: 4, max_days_ahead: 30, auto_confirm: true, intro: 'Bring the car with half a tank.' }],
    presence_sales_templates: [
      reserved(SRC, RESERVED_NAMES.todoLists, [{ id: crypto.randomUUID(), name: 'New car in', items: [{ title: 'Ask for the key', days: 0 }], created_at: at(0) }]),
      { id: crypto.randomUUID(), site_id: SRC, kind: 'proposal', name: 'Restoration', title: 'Your restoration', body: 'Send the deposit to hello@lantern.example.', line_items: [{ label: 'Paint', qty: 1, unit_cents: 90000 }], deleted_at: null, created_at: at(0), updated_at: at(0) },
    ],
  });
}
async function call(method, route, body) {
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, route, method, MEMBER, { kind: 'client', userId: 'u-1', email: MEMBER.email }, {});
  const j = await res.json().catch(() => null);
  if (res.status !== 200) throw new Error(`${method} ${route}: ${res.status} ${JSON.stringify(j)}`);
  // what the database fills in by itself (0015: is_visible defaults to true)
  for (const r of [...db.tables.presence_offerings, ...db.tables.presence_faqs]) r.is_visible ??= true;
  return j?.data;
}
const siteOf = (id) => db.tables.presence_sites.find((s) => s.id === id);
/** What the publish list says of this site's copied parts: the stop itself, or null. */
async function stop(id) {
  const s = siteOf(id), t = getTemplate(s.template_slug, s.template_version);
  const d = await serializeDraft(id, t.manifest, { templateSlug: s.template_slug, templateVersion: s.template_version, now: '2026-11-10T00:00:00Z' });
  const v = await addPublishStops(id, d.snapshot.content, d.mediaManifest, validateSnapshot(d.snapshot, t.manifest));
  return v.blockers.find((b) => b.field === 'copied') || null;
}
const says = async (id) => (await stop(id))?.message || '';
const own = (table, id = NEW) => (db.tables[table] || []).filter((r) => r.site_id === id && !r.deleted_at);
const HEAD = 'Still exactly as copied from another site: ', TAIL = '. Change them for this business before publishing.';

// ── Duplicate site ──
seed();
await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
{
  const b = await stop(NEW);
  eq('Duplicate site: what reaches the other business comes first, then every section, service and question by name', b?.message,
    HEAD + 'a phone number, an email or an address in 4 places (Home: Find us; Home: Call to action; the service “Oil change”; the question “Where do I leave the key?”), 4 sections (Home: About, Find us, Call to action; Visit: Hours), 2 services (Oil change, Brakes) and 2 questions (Do you take walk-ins?, Where do I leave the key?)' + TAIL);
  eq('…and its button opens the first of those places', b?.at, { page: '', index: 1 });
  ok('…never naming the other business, or its number', !/Lantern|555/.test(b?.message || ''));
  ok('…and nothing was taken out of the new site', own('presence_offerings')[0].description.includes('hello@lantern.example') && own('presence_faqs').length === 2);
}
// a section that draws nothing on this site (a reviews wall with no reviews yet) isn't in the snapshot; the editor still has it
for (const [what, hours, ours, want] of [
  ['the first place with a way to reach them', 'Open every day.', 0, { page: '', index: 2 }],
  ['the first copied section', 'Open every day.', 2, { page: '', index: 1 }],
  ['a place on a page of its own', 'Ring (555) 201-0142 first.', 1, { page: 'visit', index: 1 }],
  ['a copied section on a page of its own', 'Open every day.', 1, { page: 'visit', index: 1 }],
]) {
  seed(); db.tables.presence_settings[0].pages[0].blocks[0].body = hours;
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  const st = own('presence_settings')[0], wall = { type: 'reviews_wall', title: 'Kind words', max: 6 };
  own('presence_offerings').forEach((o) => { o.name = 'Ours'; o.description = ''; }); own('presence_faqs').forEach((f) => { f.answer = 'Ask.'; });
  st.blocks = st.blocks.map((b, i) => (ours && i + 1 >= ours ? { ...b, title: `Ours ${i}`, body: 'Our own.', url: '/' } : b));   // from this one on, rewritten here
  st.blocks = [wall, ...st.blocks]; st.pages = [{ ...st.pages[0], blocks: [wall, ...st.pages[0].blocks] }];
  eq(`the button opens ${what} where the editor keeps it, past one that draws nothing here`, (await stop(NEW))?.at, want);
}
seed();
await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
// a section rewritten but for its address, and a service with a new price and the old email
{
  const st = own('presence_settings')[0];
  st.blocks = [{ type: 'richtext', title: 'About', body: 'New in town.' }, { type: 'richtext', title: 'Our door', body: 'We paint cars.\nYou find us at 275 E. Lantern Avenue, by the park.' }, { type: 'cta', text: 'Need a tow? Call any time.', button: 'Ring us', url: 'tel:+15552010177' }];
  st.pages = [];
  own('presence_offerings')[0].price_text = '$75';
  for (const f of own('presence_faqs')) f.answer = 'Ask at the desk.';
  const b = await stop(NEW);
  eq('a copied address stays named while it is there, whatever was rewritten around it and however it is written', b?.message, HEAD + 'a phone number, an email or an address in 2 places (Home: Our door; the service “Oil change”) and 1 service (Brakes)' + TAIL);
  st.blocks[1].body = 'We paint cars.';
  const c = await stop(NEW);
  eq('with only a service’s left, the button opens that service', [c?.message, c?.at, c?.go], [HEAD + 'a phone number, an email or an address in 1 place (the service “Oil change”) and 1 service (Brakes)' + TAIL, undefined, `offerings.${own('presence_offerings')[0].id}`]);
  const rowOf = siteLeft({ blockers: [c], warnings: [], published: false, customDomain: null, google: null, logo: true, cover: 'photo', offerings: 2, monitor: false }).rows.find((r) => r.key === 'check:0');
  eq('…and so does the one list’s row, which carries where', [rowOf?.field, rowOf?.go], ['copied', c?.go]);
  own('presence_offerings')[0].description = 'Drop in, or write to hello@ridge.example.';
  own('presence_offerings')[1].description = 'All four.';
  eq('everything changed: nothing is held back', await stop(NEW), null);
}
// the same business’s second site: its own number and street aren’t somebody else’s
{
  seed();
  Object.assign(own('presence_identity')[0], { phone: '555.201.0142', email: 'Hello@Lantern.example' });
  Object.assign(own('presence_locations')[0], { address_line1: '275 E. Lantern Avenue', postal_code: '91599' });
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  const m = await says(NEW);
  ok('this business’s own phone, email and address aren’t named', m.startsWith(HEAD + '4 sections (') && !/a phone number/.test(m), m);
}
// words for what they sell
{
  seed({ industry: 'restaurant' });
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  const m = await says(NEW);
  ok('a restaurant’s are menu items, as its editor calls them', /the menu item “Oil change”/.test(m) && /2 menu items \(Oil change, Brakes\)/.test(m), m);
}

// ── a template: its set-up words too ──
let kit;
{
  seed();
  kit = (await call('POST', '/agency/kits', { site_id: SRC, name: 'Garage', with_pages: true })).id;
  await call('POST', `/agency/kits/${kit}/apply`, { site_id: NEW });
  const m = await says(NEW);
  ok('a template’s set-up words are on the list: the replies, booking, to-do lists and proposals', m.includes('set-up words (the reply to a new enquiry, the first follow-up to a quiet enquiry, booking types…)'), m);
  ok('…and the ones with a phone number or an email are named with the first', /\(Home: Find us; Home: Call to action; the service “Oil change”; the question “Where do I leave the key\?”; and 2 more\)/.test(m), m);
  // the site's own from here on, all but the set-up
  const st = own('presence_settings')[0];
  st.blocks = [{ type: 'richtext', title: 'About', body: 'New in town.' }]; st.pages = [];
  db.tables.presence_offerings = db.tables.presence_offerings.filter((r) => r.site_id !== NEW);
  db.tables.presence_faqs = db.tables.presence_faqs.filter((r) => r.site_id !== NEW);
  const b = await stop(NEW);
  eq('with only the set-up left, it is what the list says, and the button opens its page', [b?.message, b?.at, b?.go],
    [HEAD + 'a phone number, an email or an address in 2 places (the reply to a new enquiry; the “Restoration” proposal template) and set-up words (the reply to a new enquiry, the first follow-up to a quiet enquiry, booking types…)' + TAIL, undefined, '/settings.html#automations']);
  // Home's count: right each time it is asked, since a change to the set-up isn't one to the draft
  const count = () => unfinishedSectionsOf(siteOf(NEW));
  const kept = () => siteOf(NEW).unfinished_sections ?? null;
  const before = await count();
  const whileThere = kept();
  down = 'presence_appointment_types';
  const blind = await stop(NEW); await count();
  down = '';
  eq('a set-up that can’t be read holds nothing back, and no count is kept from it', [blind, whileThere, kept()], [null, null, null]);
  st.auto_ack_message = 'Thanks. For a tow, call (555) 201-0177.'; st.enquiry_followup_1_message = '';
  own('presence_appointment_types')[0].description = 'Ten minutes.';
  own('presence_booking_settings')[0].intro = '';
  eq('changed one by one, each goes off the list', await says(NEW), HEAD + 'a phone number, an email or an address in 1 place (the “Restoration” proposal template) and set-up words (the “New car in” to-do list, the “Restoration” proposal template)' + TAIL);
  for (const r of own('presence_sales_templates')) if (r.name === 'Restoration' || r.name === RESERVED_NAMES.todoLists) r.deleted_at = at(9);
  eq('…the last ones taken away: nothing is held back', await stop(NEW), null);
  const after = await count();
  ok('…and Home’s count of what Publish waits for goes down with it, and is kept from then on', before === after + 1 && Number.isInteger(after) && kept() === after, `${before} then ${after}, kept ${kept()}`);
}
// the days and the switches aren't words
{
  seed();
  Object.assign(db.tables.presence_settings[0], { auto_ack_message: '', enquiry_followup_1_message: '', blocks: [{ type: 'richtext', title: 'About', body: 'Family run.' }], pages: [] });
  for (const t of ['presence_offerings', 'presence_faqs', 'presence_appointment_types', 'presence_sales_templates']) db.tables[t] = [];
  db.tables.presence_booking_settings[0].intro = '';
  const plain = (await call('POST', '/agency/kits', { site_id: SRC, name: 'Plain', with_pages: true })).id;
  await call('POST', `/agency/kits/${plain}/apply`, { site_id: NEW });
  eq('a set-up of days and slot lengths only is no set-up words', await says(NEW), HEAD + '1 section (Home: About)' + TAIL);
}

// ── one number, in one place only: each kind of place is read for itself, also once its words are rewritten ──
{
  seed();
  const src = db.tables.presence_settings[0];
  for (const t of ['presence_offerings', 'presence_faqs', 'presence_appointment_types', 'presence_booking_settings', 'presence_sales_templates']) db.tables[t] = [];
  Object.assign(src, { blocks: [{ type: 'richtext', title: 'About', body: 'Family run.' }], pages: [{ ...src.pages[0], title: 'Visit 201-0188', seo_title: 'Visit' }], nav: [{ label: 'Home', href: '/' }, { label: 'Visit, 201-0199', href: '/visit/' }], auto_ack_message: 'For a tow, call (555) 201-0166.', enquiry_followup_1_message: '' });
  const id = (await call('POST', '/agency/kits', { site_id: SRC, name: 'Garage', with_pages: true })).id;
  await call('POST', `/agency/kits/${id}/apply`, { site_id: NEW });
  const st = own('presence_settings')[0];
  st.blocks = []; st.pages[0].blocks = []; st.pages[0].title = 'Come and see us, 201-0188'; st.nav[1].label = 'Ours, 201-0199'; st.auto_ack_message = 'We got it. In a hurry? (555) 201-0166';
  const m = await says(NEW);
  for (const [what, words] of [['a page’s own settings', 'the settings of the Come and see us, 201-0188 page'], ['the menu', 'the menu'], ['the set-up', 'the reply to a new enquiry']]) ok(`a number that stands only in ${what} is named there`, m.includes(words), m);
}

// ── Keep them as they are ──
{
  seed();
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  await call('POST', `/agency/sites/${NEW}/copied`, { keep: true });
  eq('Keep them as they are clears services, questions and those places too', await stop(NEW), null);
}

// ── Send changes, to a site finished long ago ──
{
  seed();
  const form = { type: 'form', id: 'ask', title: 'Ask us', kind: 'quote', confirmation_text: 'Thanks.', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }] };
  const src = db.tables.presence_settings[0]; src.blocks = [form]; src.pages = [];
  const id = (await call('POST', '/agency/kits', { site_id: SRC, name: 'Garage', with_pages: true })).id;
  await call('POST', `/agency/kits/${id}/apply`, { site_id: NEW });
  await call('POST', `/agency/sites/${NEW}/copied`, { keep: true });
  const send = async () => { await call('POST', `/agency/kits/${id}/refresh`, {}); const { sites } = await call('GET', `/agency/kits/${id}/changes`); return call('POST', `/agency/kits/${id}/send`, { changes: sites.flatMap((s) => s.changes.map((c) => ({ site_id: s.site_id, key: c.key, seen: c.seen }))) }); };
  src.blocks = [{ ...form, confirmation_text: 'Thanks, we will write soon.' }]; src.enquiry_followup_1_message = 'Still need us?';
  eq('a change sent on without a way to reach anybody holds nothing back', [(await send()).sent, await stop(NEW)], [2, null]);
  src.blocks = [{ ...form, confirmation_text: 'Thanks. Ring (555) 201-0142.' }];
  eq('a form alone, with a phone number in its thank-you words, is on the list', [(await send()).sent, await says(NEW)], [1, HEAD + 'a phone number, an email or an address in 1 place (Home: Ask us)' + TAIL]);
  src.blocks = [{ ...form, confirmation_text: 'Thanks. In a hurry? Ring (555) 201-0143.' }]; src.auto_ack_message = 'Ring (555) 201-0144.';
  eq('…one with a phone number is on the list, the form and the reply', [(await send()).sent, await says(NEW)], [2, HEAD + 'a phone number, an email or an address in 2 places (Home: Ask us; the reply to a new enquiry) and set-up words (the reply to a new enquiry)' + TAIL]);
  db.tables.presence_sales_templates = db.tables.presence_sales_templates.filter((t) => t.site_id !== NEW || t.name !== RESERVED_NAMES.copiedFrom);
  src.auto_ack_message = 'Ring (555) 201-0145.'; src.enquiry_followup_1_message = 'Are you still looking?';
  unlisted = true; const lost = await send(); unlisted = false;
  eq('…and when the list doesn’t save, the answer says it of the part with a phone number in it, and not of the other', [lost.sent, lost.results.map((r) => [r.key, r.ok, !!r.unlisted]).sort(), await stop(NEW)], [2, [['followups:auto_ack_message', true, true], ['followups:enquiry_followup_1_message', true, false]], null]);
  ok('…and says nothing of the kind when it did save', (src.auto_ack_message = 'Ring (555) 201-0146.') && (await send()).results.every((r) => r.ok && !('unlisted' in r)));
}

// ── a starter kit has no pages, and its services come from a site all the same ──
{
  seed();
  const id = (await call('POST', '/agency/kits', { site_id: SRC, name: 'Just the services' })).id;
  await call('POST', `/agency/kits/${id}/apply`, { site_id: BUSY });
  eq('a starter kit’s services and questions are on the list; the site’s own sections aren’t', await says(BUSY),
    HEAD + 'a phone number, an email or an address in 2 places (the service “Oil change”; the question “Where do I leave the key?”), 2 services (Oil change, Brakes) and 2 questions (Do you take walk-ins?, Where do I leave the key?)' + TAIL);
  const card = (await call('GET', '/agency/sites')).find((x) => x.site_id === BUSY);
  eq('…and its card on Sites names the kit', card?.copied, { from: 'your “Just the services” starter kit', kept: false });
}
// the record couldn't be made: nothing would be on the list, so nothing is copied, and the answer says so (builder item 1231;
// before that all of it was copied, and the answer said that the list was missing)
{
  for (const [what, id] of [['a copied site', ''], ['a starter kit', 'Just the services']]) {
    seed();
    const kit = id && (await call('POST', '/agency/kits', { site_id: SRC, name: id })).id;
    unlisted = true;
    const said = await (kit ? call('POST', `/agency/kits/${kit}/apply`, { site_id: NEW }) : call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW })).then(() => 'copied', (e) => String(e.message));
    unlisted = false;
    ok(`${what} whose list couldn’t be kept isn’t copied, and says so`, / 502 /.test(said) && /"error":"copy_not_started"/.test(said) && /"nothing":true/.test(said) && !own('presence_offerings').length && !own('presence_faqs').length, said);
  }
}
// a site with services of its own keeps them, and they aren't on the list
{
  seed();
  db.tables.presence_offerings.push(row(NEW, 0, { name: 'Oil change', category: 'Care', description: 'Drop in, or write to hello@lantern.example.', price_text: '$60' }));
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  const m = await says(NEW);
  ok('a service the site had already isn’t a copied one', own('presence_offerings').length === 1 && !/service/.test(m) && /2 questions/.test(m), m);
}

// ── the record: what was copied before this, and what joins it later ──
{
  seed();
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW });
  const r = own('presence_sales_templates').find((x) => x.name === RESERVED_NAMES.copiedFrom);
  const full = JSON.parse(r.body);
  r.body = JSON.stringify({ from: full.from, at: full.at, sections: full.sections, media: full.media, kept: false });
  eq('a site copied before this is asked for its sections and photos, as it was', await says(NEW), HEAD + '4 sections (Home: About, Find us, Call to action; Visit: Hours)' + TAIL);
  const later = addToCopied(normalizeCopied(full), 'your “Salon” page', 'now', ['x'], ['m'], ['l']);
  ok('a saved page that lands later joins the record, and what was on it stays', later.services.length === 2 && later.questions.length === 2 && later.ways.includes('l') && later.ways.length > 1 && later.sections.includes('x') && later.from === full.from);
  eq('…and starts it again when it was kept', addToCopied(normalizeCopied({ ...full, kept: true }), 'your “Salon” page', 'now', ['x'], [], ['l']), { from: 'your “Salon” page', at: 'now', sections: ['x'], media: [], kept: false, ways: ['l'] });
  eq('anything malformed in it is left out', [normalizeCopied({ from: 'X', services: 'no', questions: [''], setup: 'a', ways: { a: 1 } }), normalizeCopied({ from: 'X', setup: { 'booking:window': 7, 'followups:auto_ack_message': 'p' } })],
    [{ from: 'X', at: '', sections: [], media: [], kept: false }, { from: 'X', at: '', sections: [], media: [], kept: false, setup: { 'followups:auto_ack_message': 'p' } }]);
}

// ── Home's count of what Publish waits for, made while the list was landing, is made again ──
{
  seed(); siteOf(NEW).unfinished_sections = 0;
  ok('the list lands, and a count made before it goes', await addCopiedWords(NEW, 'your “Garage” template', { services: ['p'] }, 'x') && siteOf(NEW).unfinished_sections === null, String(siteOf(NEW).unfinished_sections));
}

// ── the same number, email or address, however it is written; and what is none ──
{
  const same = (list) => new Set(list.map((l) => waysIn(l).join())).size === 1 && waysIn(list[0]).length === 1;
  ok('one phone number written six ways is one', same(['Call (555) 201-0142.', 'Text 555.201.0142 now', '+1 555 201 0142', '201-0142 is the shop', 'Ring 2010142', 'on 555 201 0142, any day']));
  ok('…one email, one website, one street', same(['Write to Hello@Lantern.example.', 'hello@lantern.example', '(hello@lantern.example)']) && same(['See www.lantern.com', 'https://lantern.com/', 'at lantern.com, or drop in']) && same(['Come to 275 E Lantern Ave.', '275 East Lantern Avenue, by the park', 'we are at 275 Lantern Street']));
  const none = ['Open since 1998', 'From $1,250 for 3 rooms', '24 hours, 7 days', 'Mon to Fri 9:00 to 17:30', 'Over 2,000 cars mended', '100% of 12 jobs', 'Call us any time', 'A 10 minute drive'];
  // a photo's or a form's id often has seven digits in a row; its section would be named for them until it was replaced
  eq('…and the id of a photo, a form or a password is none', wayPrints([{ media_id: 'c5552010-1aaa-4aaa-8aaa-aaaaaaaaaaaa', photos: ['a5552010-1aaa-4bbb-8bbb-5552010142ab', 'c0ffee00-a555-2010-8bbb-aaaaaaaaaaaa'], lock: 'aaaaaaaa-aaaa-4aaa-8aaa-a5552010142a' }]), []);
  // a photo on a page is its files, its size and its description. A video's own picture says whose it is by the video's number
  const film = (alt) => ({ type: 'video', url: 'https://vimeo.com/3105550123', poster: { alt, variants: { w800: '/img/5552010-800.webp' }, video: 'vimeo:3105550123' } });
  eq('…nor the number of a video, which its picture carries', wayPrints(film('A car on the lift')), []);
  eq('…while a phone number in a photo’s description is one', wayPrints(film('Call 555-0199')), wayPrints('555-0199'));
  ok('…and a year, a price, a time or a count is none', none.every((l) => !waysIn(l).length), none.filter((l) => waysIn(l).length).join(' | '));
  const mine = { emails: ['hello@ridge.example'], phones: ['(555) 201-0177'], street: '40 Hill Road', zip: '91598' };
  ok('this business’s own are taken out first, and somebody else’s beside them stays', !waysIn(withoutOwn('Call +1 555-201-0177, write to HELLO@ridge.example or come to 40 Hill Rd, Ridgetown, CA 91598', mine)).length
    && waysIn(withoutOwn('Come to 40 Hill Road or call 555 201 0142', mine)).join() === '2010142');
  // one long line without a space (a pasted code, a very long address) was read again from each of its characters: minutes for
  // these, and about a second now. The limit is far from both, so a busy machine is never the reason
  const from = performance.now(), took = () => performance.now() - from;
  for (const u of ['a', 'a.', 'a-', '7', '+1', 'www.', '(2', '1a', 'aGVsbG8/', '/a/b?c=']) if (took() < 30_000) { const l = u.repeat(40_000 / u.length); waysIn(l); waysIn(withoutOwn(l, mine)); }
  ok('a line of 40,000 characters without a space is read in no time', took() < 30_000, `${Math.round(took())} ms`);
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
