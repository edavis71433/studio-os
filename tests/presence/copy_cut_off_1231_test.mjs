// ── A copy that is cut off part way (builder list item 1231) ─────────────────────────────────
// Duplicate site, and a template put on a new site, write in a dozen steps. The list of what was
// copied, which a publish reads, came last: cut off before that, the first client's services,
// questions and address were on the new site and on no list, and a second press found that the new
// site "has its own" and left it so. This drives the real routes against the strict stand-in
// database, and cuts the copy off at every one of its writes in turn, once with that write made
// (its answer never came) and once with it not made:
//   · whatever reached the new site is on the list before a publish;
//   · a press while the first may still be going copies nothing twice;
//   · a press after that goes on where the first stopped, and ends as a copy that was never cut;
//   · a press after a copy that did finish says what is there, not that the site "has its own";
//   · a copy that can't start says that nothing was copied, and only then.
//   deno run --allow-read --allow-env tests/presence/copy_cut_off_1231_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock, PINNED_NOW } from './clock.mjs';
pinClock(PINNED_NOW, { ticking: true });
const db = installFakePostgrest({ unique: { presence_sales_templates: [{ cols: ['site_id', 'kind', 'name'], where: (r) => !r.deleted_at && /^__.*__$/.test(r.name) }] } });
const inner = globalThis.fetch;
// `cut`: the write to stop at, and whether it is made; from then on nothing gets through. `refuse`: writes that are refused, and all else goes on
let writes = 0, cut = null, off = false, refuse = null, downRead = '', lostRead = null;   // lostRead(u): a read that fails this once
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url?.url || url), 'http://stub.local'), method = (init.method || 'GET').toUpperCase();
  const go = () => u.pathname === '/storage/v1/object/copy' ? new Response(JSON.stringify({ Key: JSON.parse(init.body).destinationKey }), { status: 200 })
    : u.pathname.startsWith('/storage/v1/object/') ? new Response('{}', { status: 200 }) : inner(url, init);
  if (off) throw new TypeError('the server is gone');
  if (method === 'GET' && (lostRead ? lostRead(u) : downRead && u.pathname.endsWith(`/${downRead}`))) return new Response('{}', { status: 500 });
  if (method === 'GET' || method === 'HEAD') return go();
  writes++;
  if (cut && writes === cut.at) { if (cut.made) await go(); off = true; throw new TypeError('the server is gone'); }
  const no = refuse && refuse(u, method, String(init.body || ''));
  if (no) { if (no.made) await go(); return new Response('{}', { status: 500 }); }
  return go();
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { addPublishStops } = await import('../../supabase/functions/presence/lib/publish_stops.ts');
const { serializeDraft } = await import('../../supabase/functions/presence/lib/serializer.ts');
const { getTemplate } = await import('../../supabase/functions/presence/lib/render.ts');
const { validateSnapshot } = await import('../../supabase/functions/presence/lib/manifest_validate.ts');
const { RESERVED_NAMES } = await import('../../supabase/functions/presence/lib/reserved_store.ts');
const { addCopiedPage } = await import('../../supabase/functions/presence/lib/copied_record.ts');
const { printPageSections } = await import('../../supabase/functions/presence/lib/site_layout.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };
const eq = (n, got, want) => ok(n, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}\n      not ${JSON.stringify(want)}`);
const quiet = async (fn) => { const [e, w] = [console.error, console.warn]; console.error = console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001', KIT = 'dddddddd-0000-4000-8000-000000000001';
const SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';
const ALL = [SRC, NEW], NAMES = ['Lantern Garage', 'Ridge Garage'];
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'pat@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const at = (i) => new Date(Date.parse('2026-11-01T00:00:00Z') + i * 1000).toISOString();
const photo = (i) => `eeeeeeee-0000-4000-8000-${String(i).padStart(12, '0')}`, SAVED = 'bbbbbbbb-0000-4000-8000-000000000001';
const row = (site_id, i, more) => ({ id: crypto.randomUUID(), site_id, sort_order: i, created_at: at(i), is_visible: true, deleted_at: null, ...more });
const reserved = (site_id, name, value) => ({ id: crypto.randomUUID(), site_id, kind: 'proposal', name, title: '', body: JSON.stringify(value), line_items: [], deleted_at: null, created_at: at(0), updated_at: at(0) });

let TEMPLATE = null;   // the first site saved as a template, once
function seed() {
  writes = 0; cut = null; off = false; refuse = null; downRead = '';
  db.reset({
    presence_agency_clients: ALL.map((s) => ({ agency_id: AG, site_id: s, status: 'active' })),
    clients: ALL.map((s, i) => ({ id: s, name: NAMES[i] })),
    presence_sites: ALL.map((id, i) => ({ id, client_id: id, status: 'draft', edition: 'presence', template_slug: ['atelier', 'harbor'][i], template_version: '1.0.0', last_published_at: null, custom_domain: null, unfinished_sections: null, last_change_at: null })),
    presence_identity: ALL.map((s, i) => ({ site_id: s, business_name: NAMES[i], description: 'A garage.', phone: ['(555) 201-0142', '(555) 201-0177'][i], email: ['hello@lantern.example', 'hello@ridge.example'][i] })),
    presence_settings: [
      { site_id: SRC, industry_key: 'auto', category_order: ['Care'], nav: [{ label: 'Home', href: '/' }, { label: 'Visit', href: '/visit/' }],
        blocks: [{ type: 'richtext', title: 'Find us', body: 'We mend cars.\nCome by 275 E Lantern Ave.' }, { type: 'gallery', title: 'Our work', image_ids: [photo(1), photo(2)] }, { type: 'linked', ref: SAVED }],
        pages: [{ slug: 'visit', title: 'Visit', blocks: [{ type: 'richtext', title: 'Hours', body: 'Open every day.' }] }],
        auto_ack_message: 'Thanks. For a tow, call (555) 201-0142.', enquiry_followup_1_days: 4, enquiry_followup_2_days: 9 },
      { site_id: NEW, industry_key: 'generic', category_order: [] },
    ],
    presence_content_library: [{ id: SAVED, site_id: SRC, name: 'Our promise', kind: 'block', payload: { type: 'richtext', title: 'Our promise', body: 'We ring before we start.', style: { pad: 'l' } }, deleted_at: null, created_at: at(0) }],
    presence_media: [1, 2].map((i) => ({ id: photo(i), site_id: SRC, storage_path: `presence-media/${SRC}/${i}.jpg`, mime: 'image/jpeg', alt_text: `Car ${i}`, bytes: 1000, width: 800, height: 600, focal_x: null, focal_y: null, deleted_at: null, metadata: {} })),
    presence_dev_customizations: [{ site_id: SRC, theme_tokens: { accent: '#225533' }, custom_css: '.hero{color:red}', custom_html: '' }],
    presence_offerings: [row(SRC, 0, { name: 'Oil change', category: 'Care', description: 'Drop in, or write to hello@lantern.example.', price_text: '$60' }), row(SRC, 1, { name: 'Brakes', category: 'Care', description: 'Front and back.', price_text: '$200' })],
    presence_faqs: [row(SRC, 0, { question: 'Do you take walk-ins?', answer: 'Yes, any day.' }), row(SRC, 1, { question: 'Where do I leave the key?', answer: 'In the box at 275 E Lantern Ave.' })],
    presence_brand_profile: [{ site_id: SRC, voice_characteristics: 'Warm and plain', preferred_vocabulary: 'mend, not fix', never_claims: 'the cheapest' }, { site_id: NEW, voice_characteristics: '', preferred_vocabulary: '', never_claims: '' }],
    presence_appointment_types: [{ id: crypto.randomUUID(), site_id: SRC, name: 'Quick look', duration_min: 20, price_cents: 0, description: 'We look it over.', active: true, sort_order: 0, deleted_at: null }],
    presence_booking_settings: [{ site_id: SRC, enabled: true, slot_interval_min: 30, buffer_min: 0, lead_time_hours: 4, max_days_ahead: 30, auto_confirm: true, intro: 'Bring the car with half a tank.' }],
    presence_sales_templates: [
      reserved(SRC, RESERVED_NAMES.todoLists, [{ id: crypto.randomUUID(), name: 'New car in', items: [{ title: 'Ask for the key', days: 0 }], created_at: at(0) }]),
      reserved(SRC, RESERVED_NAMES.projectTemplates, [{ id: crypto.randomUUID(), name: 'Restoration', milestones: [{ title: 'Strip', tasks: [{ title: 'Take the seats out' }] }], created_at: at(0) }]),
      { id: crypto.randomUUID(), site_id: SRC, kind: 'proposal', name: 'Restoration', title: 'Your restoration', body: 'Send the deposit to hello@lantern.example.', line_items: [{ label: 'Paint', qty: 1, unit_cents: 90000 }], deleted_at: null, created_at: at(0), updated_at: at(0) },
    ],
    presence_starter_kits: TEMPLATE ? [structuredClone(TEMPLATE)] : [],
  });
}
async function call(method, route, body) {
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  try {
    const res = await quiet(() => handleAgency(req, route, method, MEMBER, { kind: 'client', userId: 'u-1', email: MEMBER.email }, {}));
    // what the database fills in by itself (0015: is_visible defaults to true)
    for (const r of [...db.tables.presence_offerings, ...db.tables.presence_faqs]) r.is_visible ??= true;
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch (e) { return { status: 0, body: null, threw: String(e?.message || e) }; }
}
const DOORS = {
  'Duplicate site': () => call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: NEW }),
  'a template': () => call('POST', `/agency/kits/${KIT}/apply`, { site_id: NEW, again: true }),
};
const own = (table) => (db.tables[table] || []).filter((r) => r.site_id === NEW && !r.deleted_at);
const record = () => { const r = own('presence_sales_templates').find((x) => x.name === RESERVED_NAMES.copiedFrom); return r ? JSON.parse(r.body) : null; };
async function stopWords() {
  const s = db.tables.presence_sites.find((x) => x.id === NEW), t = getTemplate(s.template_slug, s.template_version);
  const d = await serializeDraft(NEW, t.manifest, { templateSlug: s.template_slug, templateVersion: s.template_version, now: '2026-11-10T00:00:00Z' });
  return (await addPublishStops(NEW, d.snapshot.content, d.mediaManifest, validateSnapshot(d.snapshot, t.manifest))).blockers.find((b) => b.field === 'copied')?.message || '';
}
// What stands on the new site, by its words alone: no ids, no days
const idless = (v) => JSON.parse(JSON.stringify(v).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'id'));
const saved = (name) => { const r = own('presence_sales_templates').find((x) => x.name === name); return r ? idless(JSON.parse(r.body)).map(({ created_at: _c, updated_at: _u, ...l }) => l) : []; };
function standing() {
  const st = own('presence_settings')[0] || {}, dev = own('presence_dev_customizations')[0] || {}, b = own('presence_booking_settings')[0], v = own('presence_brand_profile')[0] || {}, rec = record();
  const media = own('presence_media').map((m) => m.id), used = JSON.stringify([st.blocks, st.pages]);
  return idless({
    services: own('presence_offerings').map((o) => [o.name, o.description, o.price_text]), questions: own('presence_faqs').map((f) => [f.question, f.answer]),
    voice: [v.voice_characteristics, v.preferred_vocabulary, v.never_claims], kind: st.industry_key, order: st.category_order,
    look: db.tables.presence_sites.find((x) => x.id === NEW).template_slug, colors: dev.theme_tokens, css: dev.custom_css,
    pages: [st.blocks, st.pages, st.nav], photos: [media.length, media.filter((id) => used.includes(id)).length], saved: own('presence_content_library').map((l) => [l.name, l.payload]),
    ack: st.auto_ack_message, days: [st.enquiry_followup_1_days, st.enquiry_followup_2_days], types: own('presence_appointment_types').map((t) => t.name), booking: b ? [b.enabled, b.intro] : null,
    todo: saved(RESERVED_NAMES.todoLists), project: saved(RESERVED_NAMES.projectTemplates), proposals: own('presence_sales_templates').filter((x) => !x.name.startsWith('__')).map((x) => [x.name, x.body]),
    record: rec && { from: rec.from, sections: rec.sections.length, media: rec.media.length, services: rec.services, questions: rec.questions, setup: rec.setup, ways: [...(rec.ways || [])].sort(), kept: rec.kept, going: 'going' in rec },
    from: (() => { const r = own('presence_sales_templates').find((x) => x.name === RESERVED_NAMES.fromTemplate); if (!r) return null; const { at: _a, ...j } = JSON.parse(r.body); return j; })(),
  });
}
const timePasses = () => { const r = own('presence_sales_templates').find((x) => x.name === RESERVED_NAMES.copiedFrom), rec = r && JSON.parse(r.body); if (rec?.going) r.body = JSON.stringify({ ...rec, going: '2026-11-01T00:00:00.000Z' }); return !!rec?.going; };

// the first site, saved as a template
seed();
{
  const r = await call('POST', '/agency/kits', { site_id: SRC, name: 'Garage', with_pages: true });
  ok('set-up: the first site is a template too', r.status === 200, JSON.stringify(r));
  TEMPLATE = { ...structuredClone(db.tables.presence_starter_kits[0]), id: KIT };
}

const counted = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : '');
for (const [door, press] of Object.entries(DOORS)) {
  seed();
  const whole = await press(), end = standing(), steps = writes, named = await stopWords();
  ok(`${door}: a copy that isn't cut off brings everything`, whole.status === 200 && end.services.length === 2 && end.questions.length === 2 && end.photos.join() === '2,2' && end.saved.length === 1 && end.look === 'atelier' && end.css === '.hero{color:red}' && end.record && !end.record.going
    && (door !== 'a template' || (end.types.length === 1 && end.todo.length === 1 && end.project.length === 1 && end.proposals.length === 1 && !!end.ack && end.from?.kit_id === 'id')), JSON.stringify([whole, end]));
  ok('…and all of it is on the list before a publish', /2 services/.test(named) && /2 questions/.test(named) && /4 sections/.test(named) && /a phone number, an email or an address in \d places/.test(named), named);

  const silent = [], twice = [], later = [], told = [];
  for (let n = 1; n <= steps; n++) for (const made of [true, false]) {
    const where = `write ${n} ${made ? 'made' : 'not made'}`;
    seed(); cut = { at: n, made };
    const first = await press();
    off = false; cut = null; writes = 0;
    // an answer that says it is whole is one where only the mark at the very end is missing
    if (first.status === 200 && !first.body.data.unfinished) { const s = standing(); if (s.record) s.record.going = false; const miss = Object.keys(end).filter((k) => JSON.stringify(s[k]) !== JSON.stringify(end[k])); if (miss.length) told.push(`${where}: without its ${miss.map((k) => `${k} ${JSON.stringify(s[k])}`).join(', ').slice(0, 300)}`); }
    // whatever is there is named
    const now = standing(), words = await stopWords(), sections = (now.pages[0]?.length || 0) + (now.pages[1] || []).reduce((k, p) => k + p.blocks.length, 0);
    for (const part of [counted(now.services.length, 'service', 'services'), counted(now.questions.length, 'question', 'questions'), counted(sections, 'section', 'sections')]) if (part && !words.includes(part)) silent.push(`${where}: not "${part}" (${words || 'nothing'})`);
    if (JSON.stringify([now.services, now.questions, now.pages, now.ack, now.proposals]).match(/201-0142|hello@lantern|275 E Lantern/) && !words.includes('a phone number, an email or an address in')) silent.push(`${where}: not the way to reach them (${words || 'nothing'})`);
    // a press at once: the first may still be going, so nothing is copied twice
    const before = JSON.stringify(standing()), started = Date.parse(record()?.going || 0) > Date.now(), soon = await press();   // asked before the press: one that does go ends the mark
    if (started && (soon.status !== 409 || soon.body?.error !== 'still_copying' || JSON.stringify(standing()) !== before)) twice.push(`${where}: ${soon.status} ${soon.body?.error}`);
    // and one after that
    if (timePasses()) {
      const again = await press();
      if (again.status !== 200) later.push(`${where}: ${again.status} ${JSON.stringify(again.body)}`);
      else if (JSON.stringify(standing()) !== JSON.stringify(end)) { const s = standing(); later.push(`${where}: ${Object.keys(end).filter((k) => JSON.stringify(s[k]) !== JSON.stringify(end[k])).map((k) => `${k} ${JSON.stringify(s[k])}`).join('; ').slice(0, 400)}`); }
      else if (JSON.stringify(idless(again.body.data)) !== JSON.stringify(idless(whole.body.data))) later.push(`${where}: said ${JSON.stringify(again.body.data)}`);
    } else if (JSON.stringify(standing()) !== JSON.stringify(end)) later.push(`${where}: no second press goes on`);
  }
  ok(`${door}: cut off at any of its ${steps} writes, whatever reached the new site is on the list before a publish`, !silent.length, `${silent.length}:\n      ${silent.slice(0, 6).join('\n      ')}`);
  ok('…a press at once waits, and nothing is copied twice', !twice.length, `${twice.length}:\n      ${twice.slice(0, 6).join('\n      ')}`);
  ok('…a press after that goes on where the first stopped, and ends as one that was never cut, and says so', !later.length, `${later.length}:\n      ${later.slice(0, 6).join('\n      ')}`);
  ok('…and no copy that was cut off is answered as a whole one', !told.length, `${told.length}:\n      ${told.slice(0, 6).join('\n      ')}`);

  // the copy finished, and only its answer was lost
  seed(); await press();
  const again = await press();
  ok(`${door}: pressed again after a copy that did finish, it says what is there, and not that the site has its own`, again.status === 200 && JSON.stringify(idless(again.body.data)) === JSON.stringify(idless(whole.body.data)) && JSON.stringify(standing()) === JSON.stringify(end), JSON.stringify(again));
}

// two presses at the same moment, with the database's own rule of one row for each kept setting (0138): one of them waits
for (const [door, press] of Object.entries(DOORS)) {
  seed();
  const two = await Promise.all([press(), press()]), codes = two.map((r) => r.status).sort();
  eq(`${door}: two presses at the same moment, and one of them waits`, [codes, own('presence_offerings').length, own('presence_faqs').length, own('presence_media').length, own('presence_content_library').length], [[200, 409], 2, 2, 2, 1]);
}
// a copy that did finish isn't put back over what the studio did since
seed(); await DOORS['a template']();
{
  const site = () => db.tables.presence_sites.find((x) => x.id === NEW);
  site().template_slug = 'harbor'; own('presence_dev_customizations')[0].custom_css = ''; site().unfinished_sections = 3;
  await DOORS['a template']();
  eq('a finished copy pressed again leaves the look and the CSS that the studio chose since', [standing().look, standing().css || ''], ['harbor', '']);
  eq('…and what Publish waits for is counted again', site().unfinished_sections, null);
}
// another template on a site that a finished copy filled: its pages aren't there, and it doesn't say that they are
db.tables.presence_starter_kits.push({ ...structuredClone(TEMPLATE), id: SAVED, name: 'Another' });
{
  const r = await call('POST', `/agency/kits/${SAVED}/apply`, { site_id: NEW, again: true });
  ok('another template, sent as a second try: the site has its own pages', r.status === 200 && r.body.data.layout?.applied !== true && r.body.data.skipped.some((s) => /this site already has its own/.test(s)), JSON.stringify(r.body));
}

// ── parts that can't be saved, though the rest is ──
for (const [what, table, line] of [['the services', 'presence_offerings', /the services \(they didn’t save\)/], ['the pages', 'presence_settings', /pages and sections/]]) {
  seed(); refuse = (u, m, body) => u.pathname.endsWith(`/${table}`) && (table !== 'presence_settings' || /"blocks"/.test(body)) && { made: false };
  const r = await DOORS['Duplicate site']();
  ok(`${what} refused: the answer names them, and says the copy isn't whole`, r.status === 200 && r.body.data.skipped.some((s) => line.test(s)) && r.body.data.unfinished === true, JSON.stringify(r));
  refuse = null;
  const again = await DOORS['Duplicate site']();
  ok('…and a press at once brings them', again.status === 200 && !again.body.data.unfinished && !again.body.data.skipped.length && own('presence_offerings').length === 2 && (own('presence_settings')[0].blocks || []).length === 3 && own('presence_media').length === 2 && own('presence_content_library').length === 1, JSON.stringify([again, own('presence_media').length]));
}
// what lands beside the pages was lost without a word when it alone didn't save
for (const [what, table, of, line, there] of [['the site’s own CSS', 'presence_dev_customizations', /custom_css/, 'the site’s own CSS (it didn’t save)', (s) => s.css === '.hero{color:red}'], ['the look', 'presence_sites', /template_slug/, 'the look (that didn’t save)', (s) => s.look === 'atelier'], ['its template', 'presence_sales_templates', /__from_template__|kit_id/, 'which template it came from (that didn’t save)', (s) => !!s.from]]) {
  seed(); refuse = (u, m, body) => u.pathname.endsWith(`/${table}`) && of.test(body) && { made: false };
  const r = await DOORS['a template'](), missed = !there(standing());
  refuse = null;
  const again = await DOORS['a template']();
  ok(`${what} alone refused: the answer says so, and a press at once brings it`, r.status === 200 && JSON.stringify(r.body.data.skipped) === JSON.stringify([line]) && r.body.data.unfinished === true && missed && again.status === 200 && !again.body.data.skipped.length && there(standing()), JSON.stringify([r.body, again.body]));
}
// builder item 1239's third place: the pages saved, and only the answer was an error. Their photos were taken out again
seed(); refuse = (u, m, body) => u.pathname.endsWith('/presence_settings') && /"blocks"/.test(body) && { made: true };
{
  const r = await DOORS['Duplicate site']();
  ok('the pages saved but answered with an error: their photos and saved sections stay, and the answer counts them', r.status === 200 && r.body.data.pages?.photos === 2 && standing().photos.join() === '2,2' && own('presence_content_library').length === 1 && !r.body.data.unfinished, JSON.stringify([r, standing().photos]));
}
// pages that were refused take what they brought off the list again, so a later press counts only photos that are there
for (const [door, press] of Object.entries(DOORS)) {
  seed(); refuse = (u, m, body) => u.pathname.endsWith('/presence_settings') && /"blocks"/.test(body) && { made: false };
  await press(); refuse = null;
  const left = record();
  ok(`${door}: pages that were refused leave no section and no photo on the list; the services stay on it`, !left.sections.length && !left.media.length && left.services.length === 2 && left.questions.length === 2 && left.ways.length > 0, JSON.stringify(left));
  await press();   // whole, and its answer is lost
  const r = await press(), pages = r.body.data.pages || r.body.data.layout;
  ok('…and after a press that brought them, the next counts the two photos that are there', r.status === 200 && pages.photos === 2 && pages.photos_failed === 0 && record().media.length === 2, JSON.stringify([pages, record().media]));
}
// a saved page put on the site between two presses is on the same list, and isn't the template's pages
seed(); cut = { at: 6, made: true }; await DOORS['a template'](); off = false; cut = null; timePasses();
{
  own('presence_settings')[0].pages = [{ slug: 'story', title: 'Our story', blocks: [{ type: 'richtext', title: 'Our story', body: 'We began in a barn.' }] }];
  const d = await serializeDraft(NEW, getTemplate('harbor', '1.0.0').manifest, { templateSlug: 'harbor', templateVersion: '1.0.0', now: '2026-11-10T00:00:00Z' });
  await addCopiedPage(NEW, 'your “Our story” page', printPageSections(d.snapshot.content, 'story'), [], 'pat@studio.example');
  const r = await DOORS['a template'](), d2 = r.body.data;
  ok('a saved page put there in between: the template’s pages aren’t said to be there, and the look stays', r.status === 200 && d2.layout?.applied !== true && d2.skipped.some((s) => /this site already has its own/.test(s)) && standing().look === 'harbor' && !standing().css, JSON.stringify([d2, standing().look, standing().css]));
}

// ── a copy that can't start ──
for (const [what, set, code] of [['the first site can’t be read', () => { downRead = 'presence_faqs'; }, 'read_failed'], ['the list can’t be made', () => { refuse = (u, m, body) => u.pathname.endsWith('/presence_sales_templates') && body.includes(RESERVED_NAMES.copiedFrom) && { made: false }; }, 'copy_not_started']]) {
  seed(); set();
  const r = await DOORS['Duplicate site']();
  downRead = ''; refuse = null;
  ok(`${what}: nothing is copied, and the answer says that nothing was`, r.status === 502 && r.body?.error === code && r.body.nothing === true && !own('presence_offerings').length && !own('presence_media').length && !(own('presence_settings')[0].blocks || []).length, JSON.stringify([r, own('presence_offerings').length]));
  const then = await DOORS['Duplicate site']();
  ok('…and the next press copies all of it at once', then.status === 200 && own('presence_offerings').length === 2, JSON.stringify(then));
}
// after one that was cut off, "nothing" isn't known any more
seed(); cut = { at: 6, made: true }; await DOORS['Duplicate site'](); off = false; cut = null; timePasses(); downRead = 'presence_faqs';
{
  const r = await DOORS['Duplicate site']();
  downRead = '';
  ok('a second press that can’t read says it couldn’t, and not that nothing was copied', r.status === 502 && r.body?.error === 'read_failed' && r.body.nothing !== true, JSON.stringify(r));
}
// what an earlier press brought is looked at before anything is called the site's own: with that look lost, it is asked for again
{
  const DOOR = DOORS['a template'], pressed = [];
  seed(); refuse = (u, m, body) => u.pathname.endsWith('/presence_sales_templates') && /kit_id/.test(body) && { made: false };
  await DOOR(); refuse = null;
  let seen = 0; lostRead = (u) => u.pathname.endsWith('/presence_appointment_types') && /select=id,name,duration_min/.test(decodeURIComponent(u.search)) && u.search.includes(NEW) && !seen++;
  pressed.push(await DOOR()); lostRead = null; pressed.push(await DOOR());
  ok('a look at the set-up that is lost: the answer says so, never that the site has its own, and the next press ends it', seen === 1 && pressed.every((r) => r.status === 200 && !/of its own|has its own/.test(JSON.stringify(r.body.data.skipped)))
    && pressed[0].body.data.unfinished === true && !pressed[1].body.data.unfinished && !pressed[1].body.data.skipped.length, JSON.stringify([seen, ...pressed.map((r) => r.body.data?.skipped)]));
}
// what the studio wrote on the new site in between stays its own
seed(); cut = { at: 4, made: true }; await DOORS['Duplicate site'](); off = false; cut = null; timePasses();
{
  own('presence_settings')[0].blocks = [{ type: 'richtext', title: 'Ours', body: 'We began again.' }];
  const r = await DOORS['Duplicate site'](), words = await stopWords();
  ok('pages the studio made in between are kept, and aren’t called copied', r.status === 200 && r.body.data.skipped.some((s) => /this site already has its own/.test(s)) && own('presence_settings')[0].blocks[0].title === 'Ours' && !/section/.test(words), JSON.stringify([r, words]));
}
// a kit with no words in it leaves no list behind, and the Sites page says nothing of a copy
seed(); db.tables.presence_starter_kits.push({ id: SAVED, agency_id: AG, name: 'Colors', payload: { version: 1, industry_key: 'generic', template_slug: '', category_order: [], offerings: [], faqs: [], voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' }, theme_tokens: { accent: '#113355' }, seo_defaults: {} } });
{
  const r = await call('POST', `/agency/kits/${SAVED}/apply`, { site_id: NEW });
  ok('a kit of colors alone lands, and leaves nothing on the list', r.status === 200 && r.body.data.applied.colors === true && (await stopWords()) === '', JSON.stringify(r));
  const card = (await call('GET', '/agency/sites')).body.data.find((x) => x.site_id === NEW);
  ok('…nor on its card', !!card && !card.copied, JSON.stringify(card?.copied));
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
