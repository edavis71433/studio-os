// ── The writer and the image maker (sixth full review, Dec 13 2026) ──
// L16 #2 and 25 #2: the fact check threw away ordinary drafts: the word "off" anywhere, a price that
//   ends a sentence, what the owner's own instructions asked for, any year, and claims the owner made
//   themselves ("Licensed and insured, established 1998"), on a first draft and on Improve alike.
//   A first draft is one option, so one such sentence set the whole draft aside: now that sentence goes.
// L16 #7: pressing Accept twice on an AI draft added its questions, its post and its services twice.
// L16 #5: every image was briefed "for a restaurant business". L16 #4: the image maker asked its
//   default model for sizes and a format it refuses.
// Real code against the shared in-memory PostgREST, with a stand-in writer; nothing leaves the machine.
//   deno run --allow-read --allow-env --allow-net tests/presence/writer_fixes_dec_13_test.mjs
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-13T12:00:00Z');   // a year near today is no claim: today is held still
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
const SITE = uuid('a'), U = uuid('3'), DRAFT = uuid('9');
const db = installFakePostgrest();
// the table's own default the in-memory one doesn't know
const pg = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).includes('/rest/v1/presence_ai_drafts') && String(init.method || 'GET').toUpperCase() === 'POST') init = { ...init, body: JSON.stringify({ status: 'proposed', ...JSON.parse(String(init.body)) }) };
  return pg(url, init);
};
const G = await import('../../supabase/functions/presence/writer/guard.ts');
const E = await import('../../supabase/functions/presence/writer/engine.ts');
const ED = await import('../../supabase/functions/presence/writer/editor.ts');
const VM = await import('../../supabase/functions/presence/visual/model.ts');
const VR = await import('../../supabase/functions/presence/routes/visual.ts');

let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };
const site = { id: SITE, client_id: 'client-a', status: 'draft', last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const owner = { kind: 'client', userId: U, email: 'owner@example.com', jwt: 'j', requestId: 't' };
const FACTS = {
  business_name: 'Copper Line Plumbing', tagline: '', description: 'Licensed and insured, established 1998. Every job guaranteed for a year.', story: '', service_area: 'Burbank, CA',
  phone: '(818) 555-0142', email: '', hours_text: '', industry: 'plumber',
  offerings: [{ id: 'o1', name: 'Haircut', category: 'Services', price_text: '$45', description: '', visible: true }],
  faq_questions: [], faqs_full: [], posts: [], testimonial_count: 0, voice: { tone_notes: '', preferred_vocabulary: '', never_claim: '' },
};
const guard = (words, extra = '') => G.factGuard({ identity: { description: words } }, FACTS, extra);
const passes = (words, extra = '') => guard(words, extra).ok;

// ═══ 1. the fact check keeps ordinary words, real prices and the owner's own claims ═══
{
  ok('"off" that isn’t an offer: drop off your keys', passes('Drop off your keys at the front desk.'), JSON.stringify(guard('Drop off your keys at the front desk.').violations));
  ok('…we take Mondays off', passes('We take Mondays off to rest.'));
  ok('a price that is on the sheet, ending a sentence', passes('A haircut is $45.'), JSON.stringify(guard('A haircut is $45.').violations));
  ok('…and mid-sentence, as before', passes('A haircut is $45 with a wash.'));
  ok('a year on its own is no claim', passes('Our 2027 spring looks are here.') && passes('See you in 2026-2027.'));
  ok('what the owner asked for is theirs to say: "20% off colour this Friday"', passes('Book now: 20% off colour this Friday.', 'Write a post: 20% off colour this Friday'), JSON.stringify(guard('Book now: 20% off colour this Friday.', 'Write a post: 20% off colour this Friday').violations));
  ok('…and the dates they gave: "closed Dec 24-26"', passes('We are closed Dec 24-26.', 'Holiday hours: closed Dec 24-26'));
  ok('the owner’s own claims, repeated: licensed, insured, established 1998, guaranteed', passes('Licensed and insured, established 1998, and every job is guaranteed.'), JSON.stringify(guard('Licensed and insured, established 1998, and every job is guaranteed.').violations));
  ok('…a year in business they gave, in other words', passes('Serving Burbank since 1998.') && passes('Founded in 1998.'));
  // still refused: what nobody gave
  ok('still refused: a price nobody gave', !passes('A haircut is $99.'));
  ok('still refused: an offer nobody gave', !passes('Get 20% off this week.') && !passes('Ask about our senior discount.'));
  ok('still refused: a year in business nobody gave', !passes('Established 1987.') && !passes('Serving Burbank since 1987.') && !passes('Founded in 1987.'));
  ok('still refused: an award nobody gave', !passes('Award-winning plumbers.'));
  ok('still refused: a phone number nobody gave, even one ending like a year', !passes('Call (818) 555-2015 today.'));
  const shop = { ...FACTS, description: 'Friendly local plumbers.' };
  ok('still refused: licensed, when the owner never said so', !G.factGuard({ identity: { description: 'Licensed and insured plumbers.' } }, shop).ok);
  ok('the never-claim list still wins over the owner’s own words', !G.factGuard({ identity: { description: 'Licensed and insured.' } }, { ...FACTS, voice: { ...FACTS.voice, never_claim: 'licensed' } }).ok);
  // review of PR 698: each of these passed the first fix; main refused them, and so does this
  const as = (fields, words) => G.factGuard({ identity: { description: words } }, { ...shop, ...fields }).ok;
  ok('refused: a claim the never-claim list names', !as({ voice: { ...FACTS.voice, never_claim: 'Never say we are licensed or award-winning' } }, 'Licensed, award-winning plumbers.'));
  ok('refused: "licensed" when the owner said "not licensed"', !as({ description: 'We are not licensed contractors.' }, 'Licensed plumbers.'));
  ok('refused: "licensed" from "Business license 12-34567"', !as({ description: 'Business license 12-34567.' }, 'Licensed plumbers.'));
  ok('refused: "certified" from "Gift certificates available"', !as({ description: 'Gift certificates available.' }, 'Certified arborists on every crew.'));
  ok('refused: "guaranteed" when an answer says "We cannot guarantee"', !as({ faqs_full: [{ id: 'f1', question: 'Same day?', answer: 'We cannot guarantee same-day visits.', visible: true }] }, 'Every job is guaranteed.'));
  ok('refused: "since 2019" from an address of 2019 Main St', !as({ description: 'Find us at 2019 Main St.' }, 'Serving Burbank since 2019.'));
  ok('refused: a year far from today used as a number', !as({}, 'Over 2000 happy customers.'));
  ok('refused: an offer in words', !as({}, 'Take twenty percent off this week.') && !as({}, 'Get ten dollars off your first visit.'));
  // review of PR 698 (coordinator): a "free" offer is an offer
  for (const w of ['Your second visit is free.', 'We offer free estimates.', 'Free consultation for new clients.', 'Book a free first visit.', 'Buy one get one on all trims.', 'A complimentary drink with every cut.', 'Gutter checks at no cost.'])
    ok(`refused: a free offer nobody made: "${w}"`, !as({}, w), JSON.stringify(G.factGuard({ identity: { description: w } }, shop).violations));
  ok('refused: free estimates when the owner said they don’t give them', !as({ description: 'We don’t offer free estimates.' }, 'We give free estimates.'));
  for (const w of ['Feel free to call us any time.', 'Call our toll-free number.', 'Hands-free payment at the desk.', 'Our salon is a fragrance-free space.'])
    ok(`still passes, an everyday "free": "${w}"`, as({}, w), JSON.stringify(G.factGuard({ identity: { description: w } }, shop).violations));
  ok('still passes: an owner who gives free estimates', as({ description: 'Free estimates on every job.' }, 'We give a free estimate on every job.') && as({ description: 'Free estimates on every job.' }, 'Every estimate is free.'));
  ok('refused: "$12." when the sheet has $120', !G.factGuard({ identity: { description: 'A visit is $12.' } }, { ...shop, offerings: [{ id: 'o1', name: 'Visit', category: 'Services', price_text: '$120', description: '', visible: true }] }).ok);
  // Improve on words already live: the words being improved are allowed truth, and so is what the owner asked
  ok('Improve keeps the claims in the words it improves', ED.editGuard({ identity: { description: 'Licensed, insured and here since 1998: every job guaranteed.' } }, shop, { description: 'Licensed and insured, established 1998. Every job guaranteed' }).ok);
  ok('Improve: the owner’s instructions count too', ED.editGuard({ identity: { description: 'This month only: 20% off drain cleaning.' } }, shop, { description: 'Friendly local plumbers.' }, 'mention the 20% off drain cleaning').ok);
}

// ═══ 2. a first draft loses only the sentence it can't check ═══
{
  const shop = { ...FACTS, description: 'Friendly local plumbers.' };
  const draft = {
    identity: { tagline: 'Plumbers who come to you', description: 'We fix drains and leaks across Burbank. Award-winning service since 1987. Call to book a visit.' },
    faqs: [{ question: 'Are you licensed?', answer: 'Yes, licensed and insured.' }, { question: 'Do you come to me?', answer: 'Yes, across Burbank.' }],
    post: { title: 'Welcome', body_md: 'Our new website is here. Book online any time.' },
  };
  ok('as written, it is refused whole', !G.factGuard(draft, shop).ok);
  const kept = G.withoutUncheckable(draft, shop);
  ok('the sentence nobody gave is taken out; the rest is kept word for word', kept.identity?.description === 'We fix drains and leaks across Burbank. Call to book a visit.', JSON.stringify(kept.identity));
  ok('a question whose only answer can’t be checked goes; the others stay', kept.faqs?.length === 1 && kept.faqs[0].question === 'Do you come to me?');
  ok('what is left passes whole, and nothing was added', G.factGuard(kept, shop).ok && JSON.stringify(kept).length < JSON.stringify(draft).length && kept.post?.body_md === draft.post.body_md);
}

// ═══ 3. generateDraft: the owner's instructions are allowed truth; a first draft is kept without the bad sentence ═══
const world = () => db.reset({
  presence_sites: [{ ...site }],
  presence_identity: [{ site_id: SITE, business_name: 'Copper Line Plumbing', tagline: '', description: 'Friendly local plumbers.', story: '', service_area: 'Burbank, CA', phone: '', email: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_locations: [], presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_media: [], presence_content_library: [], presence_dev_customizations: [],
  presence_settings: [{ site_id: SITE, industry_key: 'plumber', category_order: [] }], presence_brand_profile: [],
  presence_snapshots: [], presence_change_events: [], presence_ai_drafts: [],
});
const stub = (options) => async () => ({ ok: true, text: JSON.stringify({ options, missing_facts: [], assumptions: [] }), model: 'stub' });
{
  world();
  const post = await E.generateDraft(site, { kind: 'post', instructions: 'Write a post: 20% off drain cleaning this Friday', tones: ['warm'] }, stub([{ label: 'Warm', tone: 'warm', payload: { post: { title: 'Friday deal', body_md: 'This Friday only: 20% off drain cleaning.' } } }]));
  ok('a post the owner asked for, with their offer in it, is kept', post.ok && post.options === 1, JSON.stringify(post));
  world();
  const starter = await E.generateDraft(site, { kind: 'starter_site', tones: ['warm'], instructions: 'A plumber called Copper Line Plumbing in Burbank, CA.', starter: { services: [{ name: 'Drain cleaning' }], goals: 'Based in Burbank, CA.' } }, stub([{ label: 'Warm', tone: 'warm', payload: {
    identity: { tagline: 'Plumbers who come to you', description: 'We clear drains across Burbank. Award-winning since 1987. Call to book.' },
    offerings_new: [{ name: 'Drain cleaning', description: 'Blocked drains cleared the same day.' }],
  } }]));
  const row = db.tables.presence_ai_drafts.find((d) => d.id && d.kind === 'starter_site');
  const desc = row?.options?.[0]?.payload?.identity?.description;
  ok('a first draft with one sentence nobody gave is kept, without that sentence', starter.ok && desc === 'We clear drains across Burbank. Call to book.', JSON.stringify({ starter, desc }));
}

// ═══ 4. L16 #7: Accept pressed twice adds nothing twice ═══
{
  world();
  const payload = { faqs: [{ question: 'Do you come to me?', answer: 'Yes, across Burbank.' }, { question: 'How do I book?', answer: 'Send a message.' }], post: { title: 'Welcome', body_md: 'Our new website is here.' } };
  db.tables.presence_ai_drafts = [{ id: DRAFT, site_id: SITE, status: 'proposed', kind: 'faqs', prompt_summary: 'Questions', options: [{ label: 'Warm', tone: 'warm', payload }], resolved_at: null }];
  const [a, b] = await Promise.all([E.acceptDraft(site, DRAFT, 0, null, owner), E.acceptDraft(site, DRAFT, 0, null, owner)]);
  const live = (t) => (db.tables[t] || []).filter((r) => r.site_id === SITE && !r.deleted_at);
  ok('two presses at once: one lands, the other is told it is landing', [a.ok, b.ok].filter(Boolean).length === 1 && [a.error, b.error].includes('already_accepting'), JSON.stringify([a, b]));
  ok('…so the questions and the post are in once', live('presence_faqs').length === 2 && live('presence_posts').length <= 1, JSON.stringify({ faqs: live('presence_faqs').length, posts: live('presence_posts').length }));
  ok('…and the draft is marked accepted', db.tables.presence_ai_drafts[0].status === 'accepted');
  const again = await E.acceptDraft(site, DRAFT, 0, null, owner);
  ok('a press after it landed changes nothing', !again.ok && live('presence_faqs').length === 2);
  // an accept that doesn't land lets go, so it can be pressed again
  world();
  db.tables.presence_ai_drafts = [{ id: DRAFT, site_id: SITE, status: 'proposed', kind: 'faqs', prompt_summary: 'Questions', options: [{ label: 'Warm', tone: 'warm', payload }], resolved_at: null }];
  db.failMethod.set('presence_snapshots', 'POST');   // the safety copy can't be kept: nothing is written
  const failed = await E.acceptDraft(site, DRAFT, 0, null, owner);
  db.failMethod.delete('presence_snapshots');
  ok('an accept that didn’t land lets the draft go again', !failed.ok && db.tables.presence_ai_drafts[0].status === 'proposed' && db.tables.presence_ai_drafts[0].resolved_at === null, JSON.stringify({ failed, row: db.tables.presence_ai_drafts[0] }));
  const retry = await E.acceptDraft(site, DRAFT, 0, null, owner);
  ok('…and pressed again, it lands once', retry.ok && live('presence_faqs').length === 2);
  // one claimed by an accept that died long ago is taken again
  world();
  db.tables.presence_ai_drafts = [{ id: DRAFT, site_id: SITE, status: 'proposed', kind: 'faqs', prompt_summary: 'Questions', options: [{ label: 'Warm', tone: 'warm', payload }], resolved_at: new Date(Date.now() - E.ACCEPT_CLAIM_MS - 60000).toISOString() }];
  ok('a claim left by an accept that died is taken again after two minutes', (await E.acceptDraft(site, DRAFT, 0, null, owner)).ok);
}

// ═══ 5. the image maker: the site's own kind, and a request its model takes ═══
{
  world();
  const brand = await VR.loadBrand(site, []);
  ok('L16 #5: a plumber’s image is briefed for home services, not a restaurant', brand.industry === 'home_services', JSON.stringify(brand));
  db.failMethod.set('presence_settings', 'GET');
  const unread = await VR.loadBrand(site, []);
  db.failMethod.delete('presence_settings');
  ok('…a kind that can’t be read is briefed as a local business, never a restaurant', unread.industry === 'local', JSON.stringify(unread));
  const g = VM.generateBody('gpt-image-1', 'A plumber at a sink', 'text', 1600, 900, 3);
  ok('L16 #4: gpt-image-1 is asked for a shape it makes, and no response format', g.size === '1536x1024' && !('response_format' in g) && g.n === 3, JSON.stringify(g));
  ok('…portrait and square kinds too', VM.generateBody('gpt-image-1', 'p', 'n', 1080, 1920, 1).size === '1024x1536' && VM.generateBody('gpt-image-1', 'p', 'n', 1080, 1080, 9).size === '1024x1024' && VM.generateBody('gpt-image-1', 'p', 'n', 1080, 1080, 9).n === 4);
  const other = VM.generateBody('my-model', 'p', 'n', 1600, 900, 2);
  ok('another model is asked as before', other.size === '1600x900' && other.response_format === 'b64_json');
}

// ═══ 6. L16 #6: an approved image whose library save failed can be saved by trying again ═══
{
  const PLAN = uuid('7'), VAR = 'v1';
  const plan = (status) => ({ id: PLAN, site_id: SITE, kind: 'banner', status, brief: 'A plumber at a sink', brand_snapshot: {}, width: 1536, height: 1024, variations: [{ id: VAR, storage_path: `${SITE}/visual/${PLAN}/v1.png`, width: 1536, height: 1024 }], chosen_variation: VAR, alt_text: 'A plumber at a sink', claimed_at: null, media_id: null, created_at: new Date().toISOString(), decided_at: new Date().toISOString() });
  world(); db.tables.presence_visual_plans = [plan('approved')]; db.tables.presence_media = [];
  const decide = async () => { const r = await VR.handleVisualDecide(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ decision: 'approve', variation_id: VAR, alt_text: 'A plumber at a sink' }) }), site, PLAN, owner, {}); return { status: r.status, body: await r.json() }; };
  const again = await decide();
  ok('trying again after the library save failed saves it, instead of "already decided"', again.status === 200 && again.body?.data?.status === 'stored' && db.tables.presence_media.length === 1, JSON.stringify(again));
  const twice = await decide();
  ok('…and once more changes nothing: one picture in the library', twice.status === 200 && db.tables.presence_media.length === 1, JSON.stringify(twice));
}

// ═══ 7. review of PR 698: a library picture records its own size ═══
{
  const { pngSize } = await import('../../supabase/functions/presence/visual/store.ts');
  const head = new Uint8Array(24); head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); new DataView(head.buffer).setUint32(16, 1536); new DataView(head.buffer).setUint32(20, 1024);
  ok('a PNG’s own size is read from its header (1536 by 1024 for a 1600 by 900 banner)', JSON.stringify(pngSize(head)) === JSON.stringify({ width: 1536, height: 1024 }));
  ok('…anything else gives none, and the planned size is kept', pngSize(new Uint8Array([1, 2, 3])) === null);
}

restoreClock();
console.log(`\nwriter_fixes_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
