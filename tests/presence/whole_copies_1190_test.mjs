// ── A copy of a site is a whole one (builder list item 1190) ─────────────────────────────────
// Save as a template, Update from, a site made from a template, and Duplicate site all make the
// copy in one place (agency/kit_io.ts, lib/kits.ts). It kept the first 12 of the 35 settings a
// look may have, 60 of 200 services and 30 of 60 questions, looked for the business's voice in a
// table nobody writes to, and left photos past the 80th behind; none of it was said. This drives
// the real routes against the strict stand-in database:
//   · a site with every look setting, every service, every question and a voice comes back whole,
//     by each of the four ways; what the app doesn't know, or wouldn't save, stays out;
//   · a template saved before this lands what it holds, and Update from makes it whole;
//   · photos: the first 80 as the pages use them, and the answer says how many stayed behind.
//   deno run --allow-read --allow-env tests/presence/whole_copies_1190_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { EVERY_LOOK_SETTING } from './look_settings.mjs';
const db = installFakePostgrest();
// file storage: a copy is made, but for the ones named here
const inner = globalThis.fetch;
let copies = [], refuses = new Set();
globalThis.fetch = async (url, init = {}) => {
  const path = new URL(String(url?.url || url), 'http://stub.local').pathname;
  if (path === '/storage/v1/object/copy') {
    const b = JSON.parse(init.body); copies.push(b);
    return new Response(JSON.stringify(refuses.has(b.sourceKey) ? { error: 'not_found' } : { Key: b.destinationKey }), { status: refuses.has(b.sourceKey) ? 404 : 200 });
  }
  if (path.startsWith('/storage/v1/object/')) return new Response('{}', { status: 200 });
  return inner(url, init);
};
const { handleAgency } = await import('../../supabase/functions/presence/agency/routes.ts');
const { ALLOWED_TOKENS } = await import('../../supabase/functions/presence/lib/devmode.ts');
const { LIST_LIMITS } = await import('../../supabase/functions/presence/lib/site_limits.ts');
const { voiceForCopy, VOICE_LEFT } = await import('../../supabase/functions/presence/lib/kits.ts');
const { MAX_LAYOUT_MEDIA, firstPhotos } = await import('../../supabase/functions/presence/lib/site_layout.ts');

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${!p && note ? ' — ' + note : ''}`); };

const AG = 'aaaaaaaa-0000-4000-8000-000000000001';
const SRC = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1', DUP = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
const NEW = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3', LATER = 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4', BUSY = 'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5';
const ALL = [SRC, DUP, NEW, LATER, BUSY];
const MEMBER = { agency_id: AG, member_id: '11111111-1111-4111-8111-111111111111', email: 'pat@studio.example', role: 'owner', agency_name: 'Bright Studio', seat_limit: 5, client_limit: 25, plan: 'agency', branding: {} };
const photo = (i) => `eeeeeeee-0000-4000-8000-${String(i).padStart(12, '0')}`;
const VOICE = { voice_characteristics: 'Warm and friendly', preferred_vocabulary: 'mend, not fix', never_claims: 'the cheapest' };
const at = (i) => new Date(Date.parse('2026-11-01T00:00:00Z') + i * 1000).toISOString();

function seed({ photos = 3, tokens = EVERY_LOOK_SETTING } = {}) {
  copies = []; refuses = new Set();
  db.reset({
    presence_agency_clients: ALL.map((s) => ({ agency_id: AG, site_id: s, status: 'active' })),
    clients: ALL.map((s) => ({ id: s, name: 'x' })),
    presence_sites: ALL.map((id) => ({ id, client_id: id, status: 'draft', edition: 'presence', template_slug: 'harbor', template_version: '1.0.0', last_published_at: null })),
    presence_identity: ALL.map((s, i) => ({ site_id: s, business_name: ['Lantern & Vale', 'Second Lamp', 'Third Lamp', 'Fourth Lamp', 'Busy Lamp'][i] })),
    presence_settings: [
      // the last page's photos are read first: the order they come in says nothing
      { site_id: SRC, industry_key: 'florist', category_order: Array.from({ length: 90 }, (_, i) => `Kind ${i}`),
        blocks: [{ type: 'gallery', title: 'Our work', items: Array.from({ length: Math.min(photos, 60) }, (_, i) => ({ media_id: photo(i) })) }],
        pages: [{ slug: 'more', title: 'More', blocks: [{ type: 'gallery', title: 'More of it', items: Array.from({ length: Math.max(0, photos - 60) }, (_, i) => ({ media_id: photo(60 + i) })) }] }], nav: [] },
      ...ALL.slice(1).map((s) => ({ site_id: s, industry_key: 'generic', category_order: [] })),
    ],
    presence_media: Array.from({ length: photos }, (_, i) => ({ id: photo(i), site_id: SRC, storage_path: `presence-media/${SRC}/${i}.jpg`, mime: 'image/jpeg', alt_text: `Lamp ${i}`, bytes: 1000, width: 800, height: 600, deleted_at: null })).reverse(),
    presence_dev_customizations: [{ site_id: SRC, theme_tokens: tokens, custom_css: '', custom_html: '' }, { site_id: BUSY, theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '' }],
    presence_offerings: Array.from({ length: LIST_LIMITS.offerings }, (_, i) => ({ id: crypto.randomUUID(), site_id: SRC, name: `Service ${i}`, category: `Kind ${i % 90}`, description: 'd', price_text: '$1', sort_order: 0, created_at: at(i), is_visible: true, deleted_at: null })),
    presence_faqs: Array.from({ length: LIST_LIMITS.faqs }, (_, i) => ({ id: crypto.randomUUID(), site_id: SRC, question: `Question ${i}?`, answer: 'Yes.', sort_order: i, created_at: at(i), is_visible: true, deleted_at: null })),
    // a new site has a profile of its own from the start, empty (commerce/provision.ts)
    presence_brand_profile: [{ site_id: SRC, ...VOICE, mission: 'Light for everybody' }, ...[DUP, NEW, LATER].map((s) => ({ site_id: s, voice_characteristics: '', preferred_vocabulary: '', never_claims: '' })), { site_id: BUSY, voice_characteristics: 'Calm and professional', preferred_vocabulary: '', never_claims: '' }],
  });
}
async function call(method, route, body) {
  const req = new Request('http://stub.local/functions/v1/presence' + route, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } });
  const res = await handleAgency(req, route, method, MEMBER, { kind: 'client', userId: 'u-1', email: MEMBER.email }, {});
  return { status: res.status, data: (await res.json().catch(() => null))?.data };
}
const one = (table, site) => (db.tables[table] || []).find((r) => r.site_id === site) || {};
const many = (table, site) => (db.tables[table] || []).filter((r) => r.site_id === site && !r.deleted_at).sort((a, b) => a.sort_order - b.sort_order);
const lookOf = (site) => one('presence_dev_customizations', site).theme_tokens || {};
const missing = (look) => ALLOWED_TOKENS.filter((k) => look[k] !== EVERY_LOOK_SETTING[k]);
/** What a site made from SRC should have, and doesn't, in words. */
function lacks(site) {
  const out = [], look = missing(lookOf(site)), off = many('presence_offerings', site), faq = many('presence_faqs', site), v = one('presence_brand_profile', site), st = one('presence_settings', site);
  if (look.length) out.push('look settings ' + look.join(' '));
  if (Object.keys(lookOf(site)).length !== ALLOWED_TOKENS.length) out.push('a setting nobody asked for');
  if (off.length !== LIST_LIMITS.offerings || off.some((o, i) => o.name !== `Service ${i}` || o.sort_order !== i)) out.push(`services (${off.length})`);
  if (faq.length !== LIST_LIMITS.faqs || faq.some((f, i) => f.question !== `Question ${i}?`)) out.push(`questions (${faq.length})`);
  if (v.voice_characteristics !== VOICE.voice_characteristics || v.preferred_vocabulary !== VOICE.preferred_vocabulary || v.never_claims !== VOICE.never_claims) out.push('the voice');
  if (v.mission) out.push('the mission is the old business’s own, and came along');
  if ((st.category_order || []).length !== 90) out.push(`the order of the kinds (${(st.category_order || []).length})`);
  return out;
}

// ── Duplicate site ──
{
  seed();
  const r = await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: DUP });
  ok('Duplicate site: the look, every service and question, their order and the voice come along whole', r.status === 200 && !lacks(DUP).length, lacks(DUP).join('; '));
  ok('…and the answer counts them', r.data.applied.offerings === LIST_LIMITS.offerings && r.data.applied.faqs === LIST_LIMITS.faqs && r.data.applied.voice === true && r.data.applied.colors === true && r.data.skipped.length === 0, JSON.stringify(r.data));
  ok('…with nothing said about photos when all came', JSON.stringify(r.data.pages) === JSON.stringify({ pages: 1, sections: 2, menu: 0, photos: 3, photos_failed: 0 }), JSON.stringify(r.data.pages));
  ok('…and nothing written on the site it came from', !db.log.some((c) => c.method !== 'GET' && (c.url.includes(SRC) || JSON.stringify(c.body || '').includes(`"site_id":"${SRC}"`))));
}

// ── a template, and a site made from it ──
{
  seed();
  const saved = await call('POST', '/agency/kits', { site_id: SRC, name: 'Everything', with_pages: true });
  const kept = () => db.tables.presence_starter_kits.find((k) => k.id === saved.data.id).payload;
  ok('Save as a template: it keeps the whole look', saved.status === 200 && !missing(kept().theme_tokens).length, missing(kept().theme_tokens).join(' '));
  const made = await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: NEW });
  ok('a site made from it is whole', made.status === 200 && !lacks(NEW).length, lacks(NEW).join('; '));
  // a template as main kept it until now: 12 settings, 60 services, no voice. It opens in the list and can be used
  const p = kept();
  p.theme_tokens = Object.fromEntries(Object.entries(EVERY_LOOK_SETTING).slice(0, 12)); p.theme_tokens.bg = 'expression(1)'; p.offerings = p.offerings.slice(0, 60); p.voice = { tone_notes: '', preferred_vocabulary: '', never_claim: '' };
  const early = await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: LATER });
  ok('a template saved earlier still lands what it holds, and a value the app wouldn’t save stays out', early.status === 200 && Object.keys(lookOf(LATER)).length === 11 && !('bg' in lookOf(LATER)) && many('presence_offerings', LATER).length === 60 && early.data.applied.voice === false && early.data.skipped.length === 0 && one('presence_brand_profile', LATER).voice_characteristics === '', JSON.stringify(early.data));
  delete p.voice; delete p.from_name;
  const listed = await call('GET', '/agency/kits');
  ok('…and so does one with no voice in it at all, and the list shows it', listed.status === 200 && listed.data[0].name === 'Everything' && listed.data[0].brings.voice === false && (await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: BUSY })).status === 200 && one('presence_brand_profile', BUSY).voice_characteristics === 'Calm and professional');
  const up = await call('POST', `/agency/kits/${saved.data.id}/refresh`);
  ok('Update from makes that template whole', up.status === 200 && !missing(kept().theme_tokens).length && kept().offerings.length === LIST_LIMITS.offerings && kept().faqs.length === LIST_LIMITS.faqs && kept().voice.tone_notes === VOICE.voice_characteristics, missing(kept().theme_tokens).join(' '));
}

// ── what the app doesn't know, and a site with a look and a voice of its own ──
{
  seed({ tokens: { ...EVERY_LOOK_SETTING, motion: 'spin', made_up: '#123456' } });
  await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: DUP });
  ok('a setting the app doesn’t know, or a value it wouldn’t save, stays out; the other 34 come along', JSON.stringify(missing(lookOf(DUP))) === '["motion"]' && !('motion' in lookOf(DUP)) && !('made_up' in lookOf(DUP)));
  const r = await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: BUSY });
  ok('a site with its own look and voice keeps both, and the answer says so', JSON.stringify(lookOf(BUSY)) === '{"accent":"#111111"}' && one('presence_brand_profile', BUSY).voice_characteristics === 'Calm and professional' && r.data.applied.colors === false && r.data.applied.voice === false
    && JSON.stringify(r.data.skipped) === JSON.stringify(['the voice (this site has its own)', 'the colors, fonts and buttons (this site has its own)']), JSON.stringify(r.data.skipped));
}

// ── the voice is written freely, about one business: its name becomes the new one's, and a way to reach it stays home ──
{
  const own = { phones: ['(555) 201-0142', ''], street: '275 E Lantern Ave', zip: '91599' };
  const kept = (line) => voiceForCopy({ tone_notes: line, preferred_vocabulary: '', never_claim: '' }, own).voice.tone_notes;
  const reach = ['Call (555) 201-0142', 'Call 555.201.0142 any time', 'Ring 2010142', 'Say "call us at 555 201 0142"', 'Text 1-818-555-0199', 'Ring +44 20 7946 0958', 'Write to hello@lantern.example', 'Send them to lanternvale.com', 'See https://lantern.example/book', 'We are at 275 E Lantern Ave.', 'Come by 275 Lantern', '12 Main Street is ours', 'P.O. Box 12', 'Mail to 12 Oak St. Suite 4', '275 E. Lantern is the door', 'Find us in 91599', 'Burbank, CA 91502'];
  ok('a line with a phone number, an email, a web address or an address is not copied, however it is written', reach.every((x) => kept(x) === ''), reach.filter((x) => kept(x)).join(' | '));
  const stays = ['Warm and friendly', 'Open since 1998, and proud of it', 'We mend, not fix', 'Say 24/7, never 24 hours a day', 'Prices from $250', '100% wool, 3 sizes', 'Short sentences. 12 words at most.', 'Never say no. 1 in town'];
  ok('…and every other line is, as it was written', stays.every((x) => kept(x) === x), stays.filter((x) => kept(x) !== x).join(' | '));
  ok('a sentence goes on its own; the others in its line stay', kept('Warm and brief. Call (555) 201-0142. Never pushy.\nNo slang') === 'Warm and brief. Never pushy.\nNo slang');

  const about = () => {
    seed();
    Object.assign(one('presence_identity', SRC), { phone: '020 7946 0142', email: 'hello@lantern.example' });
    db.tables.presence_locations = [{ site_id: SRC, address_line1: '275 E Lantern Ave', postal_code: '91599', phone: '020 7946 0177' }];
    Object.assign(one('presence_brand_profile', SRC), { voice_characteristics: 'Lantern & Vale is warm. Call 555-201-0142 for more. Lantern & Vale’s jokes are dry.', preferred_vocabulary: 'mend, not fix\nVisit 275 Lantern\nRing 020 7946 0142\nor 020 7946 0177\nThe lamp shop of 91599',   // the last three are found by its own details only
      never_claims: 'Never say Lantern & Vale is the cheapest' });
    Object.assign(one('presence_settings', SRC), { auto_ack_enquiries: true, auto_ack_message: 'Thanks for writing to Lantern & Vale.', category_order: ['Lantern & Vale specials', 'Repairs'] });
    Object.assign(db.tables.presence_offerings[0], { name: 'Lantern & Vale tune-up', description: 'Done by Lantern & Vale, not by Lantern & Valence.' });
    Object.assign(db.tables.presence_faqs[0], { question: 'Is Lantern & Vale insured?', answer: 'Yes, Lantern & Vale is.' });
  };
  const voiceOf = (site) => { const v = one('presence_brand_profile', site); return [v.voice_characteristics, v.preferred_vocabulary, v.never_claims].join(' / '); };
  const wants = (name) => `${name} is warm. ${name}’s jokes are dry. / mend, not fix / Never say ${name} is the cheapest`;
  const words = (site) => { const o = many('presence_offerings', site)[0] || {}, f = many('presence_faqs', site)[0] || {}; return [o.name, o.description, f.question, f.answer, one('presence_settings', site).category_order[0]].join(' / '); };
  const named = (name) => `${name} tune-up / Done by ${name}, not by Lantern & Valence. / Is ${name} insured? / Yes, ${name} is. / ${name} specials`;
  about();
  const d = await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: DUP });
  ok('Duplicate site: the voice says the new name, and no way to reach the old business', voiceOf(DUP) === wants('Second Lamp') && d.data.applied.voice === true, voiceOf(DUP));
  ok('…the answer says a line of it stayed behind', JSON.stringify(d.data.skipped) === JSON.stringify([VOICE_LEFT]), JSON.stringify(d.data.skipped));
  ok('…and its services, questions and headings say the new name too', words(DUP) === named('Second Lamp'), words(DUP));
  about();
  const saved = await call('POST', '/agency/kits', { site_id: SRC, name: 'Everything', with_pages: true });
  const payload = () => db.tables.presence_starter_kits.find((k) => k.id === saved.data.id).payload;
  ok('Save as a template says it too, and keeps no such line', JSON.stringify(saved.data.skipped) === JSON.stringify([VOICE_LEFT]) && !/201-0142|275 Lantern|7946|91599/.test(JSON.stringify(payload().voice)));
  const made = await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: NEW });
  ok('a site made from it says its own name, in the voice, the services, the questions and the headings', voiceOf(NEW) === wants('Third Lamp') && words(NEW) === named('Third Lamp') && made.data.skipped.includes(VOICE_LEFT), voiceOf(NEW) + ' | ' + words(NEW));
  // a template kept by an earlier version, with such a line in it, and its business's name only on its pages
  payload().voice.tone_notes = 'Dry humor. Write to hello@lantern.example.'; delete payload().voice_left; delete payload().from_name;
  const early = await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: LATER });
  ok('an earlier template’s voice goes by the same rule, and its words say the new name too', one('presence_brand_profile', LATER).voice_characteristics === 'Dry humor.' && words(LATER) === named('Fourth Lamp') && early.data.skipped.includes(VOICE_LEFT), voiceOf(LATER) + ' | ' + words(LATER));

  // Update from and Send changes: never the voice or the look of a site already made
  Object.assign(one('presence_brand_profile', NEW), { voice_characteristics: 'Third Lamp in its own words' });
  one('presence_dev_customizations', NEW).theme_tokens = { accent: '#123123' };
  one('presence_brand_profile', SRC).voice_characteristics = 'Upbeat and fun'; one('presence_dev_customizations', SRC).theme_tokens = { ...EVERY_LOOK_SETTING, accent: '#999999' };
  one('presence_settings', SRC).auto_ack_message = 'We read every note.';
  const theirs = () => JSON.stringify([db.tables.presence_brand_profile.filter((r) => r.site_id !== SRC), db.tables.presence_dev_customizations.filter((r) => r.site_id !== SRC)]);
  const before = theirs();
  const up = await call('POST', `/agency/kits/${saved.data.id}/refresh`);
  ok('Update from takes the site’s voice and look as they are now', up.status === 200 && payload().voice.tone_notes === 'Upbeat and fun' && payload().theme_tokens.accent === '#999999');
  const changes = await call('GET', `/agency/kits/${saved.data.id}/changes`);
  const all = changes.data.sites.flatMap((s) => (s.changes || []).map((c) => ({ ...c, site_id: s.site_id })));
  const sent = await call('POST', `/agency/kits/${saved.data.id}/send`, { changes: all });
  ok('…and neither it nor Send changes touches the voice or the look of a site made from it', sent.status === 200 && sent.data.sent > 0 && before === theirs(), JSON.stringify([changes.data, sent.status, sent.data]).slice(0, 500));
  ok('…nor offers to', all.every((c) => /^(form|booking|followups|todo|project|proposal):/.test(c.key)), JSON.stringify(all).slice(0, 200));
}

// ── photos past the 80th, and one the storage won't copy ──
{
  const ids = ['a', 'b', 'c'];
  ok('the first photos are the first ones on the pages, whatever order they are read in', JSON.stringify(firstPhotos(ids, [{ id: 'C' }, { id: 'a' }, { id: 'b' }])) === JSON.stringify({ media: [{ id: 'a' }, { id: 'b' }, { id: 'C' }], over: 0 }));
  seed({ photos: MAX_LAYOUT_MEDIA + 12 });
  const d = await call('POST', `/agency/sites/${SRC}/duplicate`, { site_id: DUP });
  const first = copies.map((c) => Number(/(\d+)\.jpg$/.exec(c.sourceKey)[1])).sort((a, b) => a - b);
  ok('Duplicate site takes the first 80 as the pages use them', first.length === MAX_LAYOUT_MEDIA && first.every((n, i) => n === i), first.join(' '));
  ok('…and says that 12 stayed behind', d.data.pages.photos === MAX_LAYOUT_MEDIA && d.data.pages.photos_over === 12 && d.data.pages.photos_failed === 0, JSON.stringify(d.data.pages));
  seed({ photos: MAX_LAYOUT_MEDIA + 12 });
  refuses.add(`${SRC}/3.jpg`);
  const saved = await call('POST', '/agency/kits', { site_id: SRC, name: 'Everything', with_pages: true });
  ok('Save as a template says both: past the 80th, and one that wouldn’t copy', JSON.stringify(saved.data.summary) === JSON.stringify({ pages: 1, sections: 2, photos: MAX_LAYOUT_MEDIA - 1, photos_over: 12, photos_failed: 1 }), JSON.stringify(saved.data.summary));
  const made = await call('POST', `/agency/kits/${saved.data.id}/apply`, { site_id: NEW });
  ok('…and so does a site made from it', made.data.layout.photos === MAX_LAYOUT_MEDIA - 1 && made.data.layout.photos_over === 12 && made.data.layout.photos_failed === 1, JSON.stringify(made.data.layout));
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
if (passed !== results.length) { console.error('FAILURES'); Deno.exit(1); }
