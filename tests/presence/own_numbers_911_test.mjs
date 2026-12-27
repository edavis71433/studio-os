// ── A number is the business's own however it's written, and so is every number the app has a box for (builder item 911) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/own_numbers_911_test.mjs
// With "(818) 555-0142 ext 7" in Business details, a site whose every page shows (818) 555-0142 was told, on Home, in
// Do next and in Website health, that it shows two phone numbers, and nothing the owner did could end it: the check
// compared every digit typed, the extension's too. A +1 in front set it off as well, and so did each number the app
// itself has a box for: the emergency line, and a location's own phone. Here a made-up site is published on the
// in-memory database, the real check runs over it from the pages to the notes, and what the owner would read is read.
Deno.env.set('APP_URL', 'https://app.example.test');
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-22T12:00:00Z', { ticking: true });
const db = installFakePostgrest();
const fn = '../../supabase/functions/presence/';
const P = await import(fn + 'routes/publish.ts');
const H = await import(fn + 'routes/health_page.ts');
const { runEvidence } = await import(fn + 'evidence/engine.ts');
const { runJudgment } = await import(fn + 'judgment/engine.ts');
const { runRecommendation } = await import(fn + 'recommendation/engine.ts');
const { runMoments } = await import(fn + 'moments/engine.ts');
const { runBrandReview } = await import(fn + 'guardian/engine.ts');
const { extractKnowledge } = await import(fn + 'optimization/knowledge.ts');

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, String(note).slice(0, 600)); } };

const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), CLIENT = uuid('c'), LIVE = uuid('f');
const owner = { kind: 'client', userId: uuid('3'), email: 'owner@example.com', jwt: 'jwt-owner', requestId: 't' };
const siteRow = { id: SITE, client_id: CLIENT, status: 'live', last_published_at: '2026-12-01T18:00:00Z', template_slug: 'business-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
const PLACE = { site_id: SITE, address_line1: '410 Olive Ave', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: WEEK, holiday_exceptions: [], goes_to_customers: false, second_location: null, created_at: '2026-11-01T00:00:00Z' };
const GLENDALE = { label: 'Glendale', address_line1: '12 Brand Blvd', address_line2: '', city: 'Glendale', region: 'CA', postal_code: '91203', same_hours: true };
const faq = (answer) => ({ id: crypto.randomUUID(), site_id: SITE, question: 'How do I reach you?', answer, is_visible: true, sort_order: 0, deleted_at: null });

/** A made-up site with these business details, as published, and as the day's check then finds it. `after` changes the
 *  draft once the site is live; `docs` are the words of the documents the owner gave it. */
async function checked(over = {}, after = null) {
  db.reset({
    presence_sites: [{ ...siteRow }], presence_entitlements: [{ client_id: CLIENT, product: 'presence', plan: 'presence' }],
    presence_identity: [{ site_id: SITE, business_name: 'Greenway Lawn Co', tagline: 'Lawns cut weekly', description: 'Mowing, edging and hauling for homes in Burbank and Glendale, every week or every other week, by the same two people.', short_description: '', phone: over.phone ?? '(818) 555-0142', emergency_line: over.emergency ?? '', email: 'hello@greenway.example', story: 'We started with one mower.', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ ...PLACE, phone: over.placePhone ?? '', second_location: over.second ? { ...GLENDALE, phone: over.second } : null }],
    presence_offerings: [], presence_testimonials: [], presence_faqs: over.says ? [faq(over.says)] : [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_media: [],
    presence_settings: [{ site_id: SITE, blocks: [], pages: [], nav: [] }],
    presence_snapshots: [], presence_launches: [], presence_publishes: [], presence_change_events: [], presence_evidence_runs: [], presence_evidence: [], presence_judgments: [], presence_recommendations: [], presence_moments: [], presence_health_days: [], presence_connected_data: [],
    presence_knowledge_docs: (over.docs || []).map((text, i) => ({ id: uuid(String(i + 1)), site_id: SITE, filename: 'prices.txt', extracted: extractKnowledge(text), deleted_at: null, created_at: '2026-12-01T00:00:00Z' })),
    presence_brand_profile: [], presence_brand_reports: [], presence_ai_drafts: [],
  });
  await P.handleCheckpointSave(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ name: 'As published' }) }), siteRow, owner, {});
  db.tables.presence_publishes = [{ id: LIVE, site_id: SITE, status: 'live', snapshot_id: db.tables.presence_snapshots.at(-1).id, created_at: '2026-12-01T18:00:00Z' }];
  if (after) after(db.tables);
  const steps = [await runEvidence(siteRow, 'operator'), await runJudgment(siteRow), await runRecommendation(siteRow), await runMoments(siteRow)];
  if (!steps.every((s) => s.ok)) throw new Error('the check did not run: ' + JSON.stringify(steps.map((s) => s.error || 'ok')));
  const found = db.tables.presence_evidence, notes = db.tables.presence_moments.filter((m) => m.status === 'active').map((m) => `${m.headline} ${m.summary}`);
  const health = JSON.stringify((await H.loadHealthMemory(siteRow, new Date().toISOString())).memory || {});
  return {
    pages: [...new Set(found.filter((e) => e.type === 'local_presence.nap_inconsistent').map((e) => e.facts.b))],
    found: (type) => found.filter((e) => e.type === type),
    two: notes.filter((n) => /two phone numbers\.|different phone number/.test(n)),
    disagree: notes.filter((n) => /phone numbers disagree/.test(n)),
    missing: notes.filter((n) => /phone number[^.]* (isn’t|aren’t) on your home page/i.test(n)),
    listed: /Name, address or phone differ between places/.test(health), sameTwice: /Two different phone numbers/.test(health),
    docs: found.filter((e) => e.type === 'knowledge.phone_mismatch').map((e) => e.human),
    notes, health,
  };
}
const quiet = (r) => !r.pages.length && !r.two.length && !r.listed;
const say = (r) => JSON.stringify({ pages: r.pages, notes: r.notes, listed: r.listed });

// ═══ A. one number, written every way a phone box holds it ═══
{
  const plain = await checked({ says: 'Call (818) 555-0142.' });
  ok('A0: a plain number the whole site shows is not two numbers, and the check did run', quiet(plain) && plain.notes.length > 0 && plain.health.length > 100, say(plain));
  for (const phone of ['(818) 555-0142 ext 7', '(818) 555-0142 ext. 7', '818-555-0142 x7', '818.555.0142 extension 7', '(818) 555-0142 #7', '(818) 555-0142, 7']) {
    const r = await checked({ phone, says: 'Call (818) 555-0142 and ask for Sam.' });
    ok(`A1: “${phone}” is the number (818) 555-0142 with an extension, so nothing says the site shows two`, quiet(r), say(r));
  }
  for (const phone of ['+1 (818) 555-0142', '1-818-555-0142', '+18185550142', '8185550142', '818–555–0142', 'Call or text: (818) 555-0142']) {
    const r = await checked({ phone, says: 'Call (818) 555-0142.' });
    ok(`A2: so is “${phone}”`, quiet(r), say(r));
  }
  const both = await checked({ phone: '(818) 555-0142 or (818) 555-0151', says: 'Text (818) 555-0151.' });
  ok('A3: two numbers typed in the box are both the business’s own', quiet(both), say(both));
}

// ═══ B. the numbers the app has a box for ═══
{
  const line = await checked({ emergency: 'Burst pipe? Call (818) 555-0199, day or night' });
  ok('B1: the emergency line, shown on Home and the Contact page, is the business’s own number', quiet(line), say(line));
  const inWords = await checked({ emergency: '24/7 emergencies: 818.555.0199', says: 'At night, call (818) 555-0199.' });
  ok('B2: …and so it is where the site’s own words give it', quiet(inWords), say(inWords));
  const two = await checked({ second: '(818) 555-0177' });
  ok('B3: a second location’s own phone is the business’s own number', quiet(two), say(two));
  const own = await checked({ placePhone: '(818) 555-0166' });
  ok('B4: so is the first location’s, which the site shows in place of the main one', quiet(own), say(own));
  ok('B5: …and with it on the home page, nothing says the phone is missing there', !own.missing.length && !own.found('aeo.citation_facts_incomplete').some((e) => /phone/.test(e.facts.missing)), say(own));
  const all = await checked({ phone: '(818) 555-0142 ext 7', emergency: 'Urgent? (818) 555-0199', placePhone: '+1 818 555 0166', second: '818-555-0177 x2', says: 'Office (818) 555-0142, shop (818) 555-0166, Glendale (818) 555-0177, nights (818) 555-0199.' });
  ok('B6: with every box filled in, all of them are', quiet(all), say(all));
}

// ═══ C. a page that really does show a wrong number is still named ═══
{
  const wrong = await checked({ says: 'Call (818) 555-9999.' });
  ok('C1: a wrong number in an answer is found, and the note says so', wrong.pages.join() === '8185559999' && wrong.two.length === 1 && wrong.listed, say(wrong));
  const near = await checked({ phone: '(818) 555-0142 ext 7', emergency: 'Urgent? (818) 555-0199', placePhone: '(818) 555-0166', second: '(818) 555-0177', says: 'Call (818) 555-0143.' });
  ok('C2: one digit off is found, with an extension, an emergency line and two locations filled in', near.pages.join() === '8185550143' && near.two.length === 1 && near.listed, say(near));
  const extra = await checked({ phone: '(818) 555-0142 ext 5550143', says: 'Call (818) 555-0143.' });
  ok('C3: an extension’s digits never pass for a number', extra.pages.join() === '8185550143', say(extra));
  const home = await checked({ phone: '' });
  ok('C4: a site with no number of its own is told nothing about two', quiet(home), say(home));
}

// ═══ D. a new number that waits to be published ═══
{
  const waits = await checked({}, (t) => { t.presence_identity[0].phone = '(818) 555-0150'; });
  ok('D1: until it is published the live site shows one number, its old one, so nothing says it shows two', quiet(waits), say(waits));
  const left = await checked({ phone: '(818) 555-0150', says: 'Call (818) 555-0142.' });
  ok('D2: once it is live, a page that still gives the old one is named', left.pages.join() === '8185550142' && left.two.length === 1, say(left));
}

// ═══ E. a document the owner gave it, and the two boxes against each other ═══
{
  const doc = await checked({ phone: '(818) 555-0142 ext 7', emergency: 'Urgent? (818) 555-0199', second: '(818) 555-0177', docs: ['Lawn care $40\nCall (818) 555-0142\nNights (818) 555-0199\nGlendale 818-555-0177'] });
  ok('E1: a document with the business’s own numbers agrees with the site', doc.docs.length === 0, JSON.stringify(doc.docs));
  const off = await checked({ phone: '(818) 555-0142 ext 7', docs: ['Lawn care $40\nCall (818) 555-9999'] });
  ok('E2: one with another number is still named, both numbers as people write them', off.docs.join() === 'prices.txt shows (818) 555-9999, but the website says (818) 555-0142 ext 7.', JSON.stringify(off.docs));
  const same = await checked({ phone: '(818) 555-0142 ext 7', placePhone: '+1 818-555-0142' });
  ok('E3: the same number typed two ways in Business details doesn’t disagree with itself', !same.disagree.length && !same.sameTwice && !same.found('business_info.phone_mismatch').length, say(same));
  const differ = await checked({ placePhone: '(818) 555-0166' });
  ok('E4: a location’s number that is another one is still pointed out, once, for what it is', differ.disagree.length === 1 && differ.sameTwice, say(differ));
}

// ═══ F. the brand review reads the same words by the same rule ═══
{
  const review = async (over, before = () => {}) => {
    await checked(over);
    before();
    const r = await runBrandReview(siteRow, { kind: 'site' });
    db.fail.clear();
    const rep = db.tables.presence_brand_reports.at(-1);
    return { ok: r.ok, said: (rep?.findings || []).filter((f) => f.category === 'business_consistency').map((f) => f.finding) };
  };
  const ext = await review({ phone: '(818) 555-0142 ext 7', says: 'Call (818) 555-0142, or +18185550142 from abroad.' });
  ok('F1: the number without its extension, or with its country in front, matches the business number', ext.ok && ext.said.length === 0, JSON.stringify(ext));
  const boxes = await review({ phone: '+1 818 555 0142', emergency: 'Urgent? (818) 555-0199', placePhone: '(818) 555-0166', second: '(818) 555-0177', says: 'Office (818) 555-0142, shop 818-555-0166, Glendale 818.555.0177, nights (818) 555-0199.' });
  ok('F2: the emergency line and each location’s number are the business’s own', boxes.ok && boxes.said.length === 0, JSON.stringify(boxes));
  const wrong = await review({ phone: '(818) 555-0142 ext 7', emergency: 'Urgent? (818) 555-0199', says: 'Nights (818) 555-0199, days (818) 555-9999.' });
  ok('F3: a wrong number is still named, and only that one', wrong.ok && wrong.said.length === 1 && wrong.said[0].includes('(818) 555-9999'), JSON.stringify(wrong));
  const unread = await review({ second: '(818) 555-0177', says: 'Glendale (818) 555-0177.' }, () => db.fail.add('presence_locations'));
  ok('F4: when the locations can’t be read, no number is called wrong on a guess', unread.ok && unread.said.length === 0, JSON.stringify(unread));
}

restoreClock();
console.log(`\n════ BUILDER ITEM 911, THE BUSINESS'S OWN NUMBERS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
