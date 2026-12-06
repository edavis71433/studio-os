// ── Builder item 555: health practices ask for a call back, and bookings name no treatment ──
//   deno run --allow-read --allow-env --allow-net tests/presence/health_practice_555_test.mjs
// Decided Nov 30: a health practice's site asks for a call back (a name, a phone and the best
// time to call, "Please don't include medical details"), and its bookings keep no treatment
// name and no note. Part A is the rules (lib/health_practice.ts); part B draws every template
// as a dentist and as the business it was; part C sends the call back form and makes bookings
// through the real routes, on a fake database. The names and numbers are made up.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { withClock } from './clock.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const db = installFakePostgrest();
const fake = globalThis.fetch;
const emails = [];
Deno.env.set('RESEND_KEY', 'test-resend-key');
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/rest/v1/rpc/rate_hit')) return new Response('true', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.startsWith('https://api.resend.com/')) { emails.push(JSON.parse(String(init.body || '{}'))); return new Response('{"id":"e1"}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return fake(url, init);
};

const P = '../../supabase/functions/presence';
const H = await import(`${P}/lib/health_practice.ts`);
const { CALL_BACK_FORM, FORM_PRESETS, validateFormValues, renderForm } = await import(`${P}/lib/forms.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { bookingScript } = await import(`${P}/lib/site_send.ts`);
const { TEMPLATES, fixture, fullFixture } = await import('./full_fixture.mjs');
const { handleFormSubmit } = await import(`${P}/routes/commercial.ts`);
const R = await import(`${P}/routes/booking.ts`);
const { visitorCors } = await import('../../supabase/functions/_shared/cors.ts');

// ═══ A · the rules ═══
{
  ok('a doctor, a dentist, a chiropractor, an optometrist and the medical layout are health practices', ['medical', 'dental', 'chiropractor', 'optometry', 'medical_generic', 'Dental '].every(H.isHealthPractice));
  ok('a vet, a salon, a spa, a gym and an unknown kind are not', !['veterinary', 'salon', 'spa', 'massage', 'gym', 'generic', '', null, undefined, 42].some(H.isHealthPractice));
  ok('a visit is named by its length', H.visitName(30) === '30-minute appointment' && H.visitName(60) === '1-hour appointment' && H.visitName(120) === '2-hour appointment' && H.visitName(90) === '90-minute appointment' && H.visitName(45.2) === '45-minute appointment');
  ok('a length that isn’t one is just an appointment', H.visitName(0) === 'Appointment' && H.visitName('x') === 'Appointment' && H.visitName(-15) === 'Appointment');
  const types = [
    { id: 't1', name: 'Root canal', duration_min: 60, price_cents: 90000, description: 'For a tooth that hurts', sort_order: 0 },
    { id: 't2', name: 'Cleaning', duration_min: 30, price_cents: 12000, description: 'Every six months', sort_order: 1 },
    { id: 't3', name: 'Whitening', duration_min: 60, price_cents: 30000, description: '', sort_order: 2 },
  ];
  const offered = H.bookableTypes(types, true);
  ok('a health practice offers one visit for each length, named by it, in order', offered.map((t) => `${t.id}:${t.name}`).join() === 't1:1-hour appointment,t2:30-minute appointment');
  ok('…with no description and no price, either of which can name a treatment', offered.every((t) => t.description === '' && t.price_cents === null));
  ok('…and its services as stored are untouched', types[0].name === 'Root canal' && types[0].price_cents === 90000);
  ok('any other site’s services come back as they are', H.bookableTypes(types, false) === types);
  const page = `<p>${H.FORM_PRIVACY_LINE}</p><p>Other words</p><p>${H.FORM_PRIVACY_LINE}</p>`;
  ok('a health practice’s pages say “Please don’t include medical details” in place of the usual line, every time', H.withHealthLine(page, true) === `<p>${H.HEALTH_LINE}</p><p>Other words</p><p>${H.HEALTH_LINE}</p>`);
  ok('…and nothing else changes; other sites keep the usual line', H.withHealthLine(page, false) === page);
  const files = { 'index.html': page, 'assets/site.css': `/* ${H.FORM_PRIVACY_LINE} */`, 'img/x.webp': new Uint8Array(3) };
  const out = H.applyHealthLine(files, 'dental');
  ok('applyHealthLine changes only the pages', out['index.html'].includes(H.HEALTH_LINE) && out['assets/site.css'] === files['assets/site.css'] && out['img/x.webp'] === files['img/x.webp']);
  ok('…and gives another site’s files back as they were, the same object', H.applyHealthLine(files, 'plumber') === files);
}

// ═══ A2 · the call back form ═══
{
  ok('the call back form is the fifth starter, after the four there were', FORM_PRESETS.length === 5 && FORM_PRESETS[4].key === 'call_back' && FORM_PRESETS[4].name === 'Request a call back');
  ok('it asks for a name, a phone and the best time to call, and nothing to type a message in', CALL_BACK_FORM.id === 'call_back' && CALL_BACK_FORM.fields.map((f) => `${f.key}:${f.type}:${!!f.required}`).join() === 'name:text:true,phone:phone:true,best_time:radio:false' && !CALL_BACK_FORM.fields.some((f) => f.type === 'textarea'));
  ok('…the times are Morning, Afternoon, Evening and Any time', JSON.stringify(CALL_BACK_FORM.fields[2].choices) === JSON.stringify(['Morning', 'Afternoon', 'Evening', 'Any time']));
  const good = validateFormValues(CALL_BACK_FORM, { name: 'Sam Rivera', phone: '(555) 010-0142', best_time: 'Morning' });
  ok('a name and a phone are enough, and the message says when to call', good.ok && good.sub.phone === '(555) 010-0142' && good.sub.name === 'Sam Rivera' && good.sub.message.includes('Best time to call: Morning'), JSON.stringify(good));
  ok('no phone is refused', !validateFormValues(CALL_BACK_FORM, { name: 'Sam Rivera' }).ok);
  ok('a time that isn’t one of the four is refused', !validateFormValues(CALL_BACK_FORM, { name: 'Sam', phone: '555 0100', best_time: 'My tooth hurts' }).ok);
  ok('words sent in a box the form doesn’t have are never kept', !JSON.stringify(validateFormValues(CALL_BACK_FORM, { name: 'Sam', phone: '555 0100', message: 'a root canal' })).includes('root canal'));
  const html = renderForm(CALL_BACK_FORM, { esc, attr, safeHref, formEndpoint: 'https://db.test/f' });
  ok('drawn as a Form section, it has no box to type in', !html.includes('<textarea') && html.includes('name="best_time"') && html.includes('value="call_back"'));
}

// ═══ B · every template, as a dentist and as itself ═══
const SITE = { baseUrl: 'https://smile.example', siteId: '55500000-0000-4000-8000-000000000001', formEndpoint: 'https://db.test/functions/v1/presence/forms/55500000-0000-4000-8000-000000000001/submit', bookEndpoint: 'https://db.test/functions/v1/presence/book/55500000-0000-4000-8000-000000000001' };
const dentist = (snap) => { snap.content.settings = { ...snap.content.settings, industry: 'dental' }; return snap; };
const pages = (files) => Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string');
for (const slug of TEMPLATES) {
  const own = await renderSnapshot(fullFixture(slug), SITE);
  const dental = await renderSnapshot(dentist(fullFixture(slug)), SITE);
  const contact = dental['contact/index.html'];
  ok(`${slug}: a dentist’s Contact page asks for a call back`, contact.includes('<h2>Request a call back</h2>') && contact.includes('name="form_id" value="call_back"') && contact.includes('name="phone" required') && contact.includes('name="best_time" value="Morning"') && !contact.includes('<h2>Send us a message</h2>'));
  ok(`${slug}: …with no box to type a message in`, !/<textarea[^>]*name="message"/.test(contact));
  const usual = pages(dental).filter(([, v]) => v.includes(H.FORM_PRIVACY_LINE)).map(([k]) => k);
  ok(`${slug}: every form on every page of a dentist’s site says “Please don’t include medical details”`, !usual.length && pages(dental).filter(([, v]) => v.includes(H.HEALTH_LINE)).length >= 2, usual.join());
  ok(`${slug}: …and its own business’s pages are as they were: the message form and the usual line`, own['contact/index.html'].includes('<h2>Send us a message</h2>') && !pages(own).some(([, v]) => v.includes(H.HEALTH_LINE)) && pages(own).some(([, v]) => v.includes(H.FORM_PRIVACY_LINE)));
}
{
  // the estimate card on the welcome photo: a dentist's asks for a call back too
  const snap = dentist(fixture('harbor'));
  snap.content.settings = { ...snap.content.settings, hero_layout: 'photo', cover: { alt: 'Inside', variants: { w400: '/img/c-400.webp', w800: '/img/c-800.webp', w1600: '/img/c-1600.webp' }, width: 1600, height: 1067 } };
  snap.dev_customization = { theme_tokens: { hero_card: 'estimate' }, custom_css: '', custom_html: '' };
  const home = (await renderSnapshot(snap, SITE))['index.html'];
  ok('a dentist’s estimate card asks for a call back: a name and a phone, no box to type in', home.includes('id="hc_h">Request a call back</h2>') && home.includes('name="form_id" value="call_back"') && home.includes('id="hc_phone"') && !home.includes('id="hc_msg"') && home.includes(H.HEALTH_LINE));
  const plumber = fixture('harbor');
  plumber.content.settings = { ...plumber.content.settings, hero_layout: 'photo', cover: snap.content.settings.cover };
  plumber.dev_customization = snap.dev_customization;
  const home2 = (await renderSnapshot(plumber, SITE))['index.html'];
  ok('…a plumber’s still asks for an estimate', home2.includes('id="hc_h">Get an estimate</h2>') && home2.includes('id="hc_msg"'));
}
ok('the booking form leaves its note box out when the page says so', bookingScript().includes('if(!S.cfg.no_note)f.appendChild(nt.w)'));

// ═══ C · the routes, on a fake database ═══
const SID = SITE.siteId;
const EP = SITE.formEndpoint;
const settle = async (n) => { const end = Date.now() + 3000; while (emails.length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); await new Promise((r) => setTimeout(r, 60)); };
{
  db.reset({
    presence_sites: [{ id: SID, client_id: null, custom_domain: 'smile.example' }],
    presence_settings: [{ site_id: SID, industry_key: 'dental', blocks: [], pages: [] }],
    presence_identity: [{ site_id: SID, business_name: 'Example Smiles', email: 'front@smile.example' }],
  });
  emails.length = 0;
  const fd = new FormData();
  for (const [k, v] of Object.entries({ form_id: 'call_back', form_kind: 'contact', source_page: '/contact/', _hp: '', name: 'Sam Rivera', phone: '(555) 010-0142', best_time: 'Evening', message: 'about my root canal' })) fd.append(k, v);
  const r = await handleFormSubmit(new Request(EP, { method: 'POST', body: fd, headers: { accept: 'application/json' } }), SID, visitorCors());
  const body = await r.json();
  ok('the Contact page’s call back form sends, though the site keeps no form of that name', r.status === 200 && body.data?.ok === true && body.data.message === 'Thank you. We’ll call you back soon.', JSON.stringify(body));
  const row = (db.tables.presence_form_submissions || [])[0] || {};
  ok('…it lands in the Inbox with the name, the phone and the time to call', row.name === 'Sam Rivera' && row.phone === '(555) 010-0142' && String(row.message).includes('Best time to call: Evening') && row.fields?.__form === 'call_back');
  ok('…and words sent in a box it doesn’t have are not kept', !JSON.stringify(row).includes('root canal'));
  const fd2 = new FormData();
  for (const [k, v] of Object.entries({ form_id: 'no_such_form', form_kind: 'contact', source_page: '/', _hp: '', name: 'Sam', phone: '555 0100' })) fd2.append(k, v);
  const r2 = await handleFormSubmit(new Request(EP, { method: 'POST', body: fd2, headers: { accept: 'application/json' } }), SID, visitorCors());
  ok('a form name the site doesn’t have is still turned away as before', r2.status === 404);
}
{
  const TYPES = [
    { id: 'a5550000-0000-4000-8000-000000000001', site_id: SID, name: 'Root canal', duration_min: 60, price_cents: 90000, description: 'For a tooth that hurts', active: true, sort_order: 0, deleted_at: null },
    { id: 'a5550000-0000-4000-8000-000000000002', site_id: SID, name: 'Cleaning', duration_min: 30, price_cents: 12000, description: '', active: true, sort_order: 1, deleted_at: null },
    { id: 'a5550000-0000-4000-8000-000000000003', site_id: SID, name: 'Whitening', duration_min: 60, price_cents: 30000, description: '', active: true, sort_order: 2, deleted_at: null },
  ];
  const LA = 'America/Los_Angeles';
  const seed = (industry) => db.reset({
    presence_sites: [{ id: SID, client_id: 'c5550000-0000-4000-8000-000000000001', status: 'ready', custom_domain: 'smile.example' }],
    presence_settings: [{ site_id: SID, industry_key: industry, blocks: [], pages: [] }],
    presence_identity: [{ site_id: SID, business_name: 'Example Smiles', email: 'front@smile.example' }],
    presence_locations: [{ site_id: SID, city: 'Burbank', region: 'CA', timezone: LA, hours: [], holiday_exceptions: [], created_at: '2026-01-01T00:00:00Z' }],
    presence_booking_settings: [{ site_id: SID, enabled: true, intro: '', weekly: [[], [{ start: '09:00', end: '17:00' }], [{ start: '09:00', end: '17:00' }], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 0, max_days_ahead: 60, timezone: LA, auto_confirm: true }],
    presence_appointment_types: TYPES.map((t) => ({ ...t })),
  });
  const types = async () => (await (await R.handleBookingTypes(new Request(`https://db.test/functions/v1/presence/book/${SID}/types`), SID, {})).json()).data;
  const book = (type_id, note) => R.handleBookingCreate(new Request(`https://db.test/functions/v1/presence/book/${SID}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type_id, slot_start: '2026-12-08T10:00', name: 'Sam Rivera', email: 'sam@patient.example', phone: '', note }) }), SID, {});
  await withClock('2026-12-05T18:00:00Z', async () => {
    seed('dental');
    const t = await types();
    ok('a dentist’s booking page offers a visit by its length, one for each, and asks for no note', t.no_note === true && t.types.map((x) => x.name).join() === '1-hour appointment,30-minute appointment' && t.types.every((x) => x.description === '' && !x.price_text), JSON.stringify(t.types));
    emails.length = 0;
    const r = await book(TYPES[0].id, 'My back tooth, the one with the crown');
    const res = await r.json();
    const appt = (db.tables.presence_appointments || [])[0] || {};
    ok('a booking is made', r.status === 200 && res.data?.ok === true, JSON.stringify(res));
    ok('…and keeps no treatment name, no price and no note: the visit by its length', appt.type_name === '1-hour appointment' && appt.note === '' && appt.price_cents === null, JSON.stringify(appt));
    ok('…the page tells the patient the same', String(res.data?.message).includes('1-hour appointment') && !String(res.data?.message).includes('Root canal') && res.data?.service === '1-hour appointment');
    await settle(1);
    ok('…and so does every email it sends', emails.length >= 1 && emails.every((e) => !JSON.stringify(e).includes('Root canal') && !JSON.stringify(e).includes('crown')), JSON.stringify(emails.map((e) => e.subject)));
    const owner = await (await R.handleBookingSettingsGet({ id: SID }, {})).json();
    ok('the Bookings view is told the site is a health practice’s', owner.data.health_practice === true);

    seed('salon');
    const t2 = await types();
    ok('a salon’s booking page is as it was: each service by its own name and price, and a note box', !('no_note' in t2) && t2.types.map((x) => x.name).join() === 'Root canal,Cleaning,Whitening' && t2.types[0].description === 'For a tooth that hurts' && !!t2.types[0].price_text);
    await book(TYPES[1].id, 'Short on the sides');
    const appt2 = (db.tables.presence_appointments || [])[0] || {};
    ok('…and its booking keeps the service and the note', appt2.type_name === 'Cleaning' && appt2.note === 'Short on the sides' && appt2.price_cents === 12000, JSON.stringify(appt2));
    const owner2 = await (await R.handleBookingSettingsGet({ id: SID }, {})).json();
    ok('…and its Bookings view says nothing of health', !('health_practice' in owner2.data));
  });
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ HEALTH PRACTICES (555): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
