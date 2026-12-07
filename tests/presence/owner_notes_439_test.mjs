// ── Builder list item 439: notes meant for the owner never go live ─────────────────────────
//   deno run --allow-read --allow-env tests/presence/owner_notes_439_test.mjs
// Ticked as item 275, but a first draft wrote "Call [your phone number] or email [your email
// address]", About kept "[Your story here]", a Book a visit page went live saying "Say how much
// notice you need.", and the publish check said "Everything needed is in place". Now: text in
// square brackets anywhere on the site refuses the publish, each named by its place with the
// field the publish sheet's Fix opens; the ready-made pages' starter lines are sample words; the
// writer never writes a placeholder and drops a sentence that holds one.
// A. what a note is. B. every place it can be. C. the publish check. D. the writer. E. the
// ready-made pages' starter lines. The editor's half: tests/e2e/owner-notes-439.spec.ts.
import { noteIn, notesIn, noteDeep, ownerNotes, dropNotes } from '../../supabase/functions/presence/lib/owner_notes_check.ts';
import { validateSnapshot } from '../../supabase/functions/presence/lib/manifest_validate.ts';
import { isSampleText, hasSampleWords, sampleWordWarnings } from '../../supabase/functions/presence/lib/sample_words_check.ts';
import { listReadyPages } from '../../supabase/functions/presence/lib/page_layouts.ts';
import { WRITER_SYSTEM_BASE } from '../../supabase/functions/presence/writer/model.ts';
import { sanitizePayload } from '../../supabase/functions/presence/writer/engine.ts';

const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const ROOT = new URL('../../', import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));

// ═══ A. what a note is ═══
{
  ok('A1: words in square brackets are a note', noteIn('Call [your phone number] today.') === '[your phone number]' && noteIn('[Your story here: a few sentences in your own words.]').startsWith('[Your story here'));
  ok('A2: a markdown link and a picture are not notes', noteIn('See [our prices](/prices/) and ![a van](media:abc).') === '' && noteIn('[Read the whole post](https://x.example/p/)') === '');
  ok('A3: brackets with no letter inside are not notes, nor is plain text', noteIn('Footnote [1] and [2].') === '' && noteIn('Open daily') === '' && noteIn(null) === '');
  ok('A4: every note in a text, in order', JSON.stringify(notesIn('Call [phone] or email [email].')) === '["[phone]","[email]"]');
  ok('A5: inside a section, an address is never read as words, its words are', noteDeep({ type: 'cta', text: 'Book now', url: 'https://x.example/[id]' }) === '' && noteDeep({ type: 'cards', cards: [{ heading: 'One', text: 'Add [price]' }] }) === '[price]');
}

// a whole site's content, with a note in every kind of place
const PAGE = { slug: 'book-a-visit', title: 'Book a visit', blocks: [{ type: 'title', title: 'Book a visit' }, { type: 'accordion', title: 'Before you come', items: [{ summary: 'Running late', body: '[Say what happens if someone is late.]' }] }], blocks_src: [0, 2] };
const site = () => ({
  identity: { business_name: 'Copper Line', description: 'Plumbers in Glendale.', phone: '555-0100', email: '', story: '[Your story here: a few sentences in your own words about how you started.]', tagline: 'Plumbing done right' },
  locations: [{ address_line1: '', city: '', region: '', postal_code: '', country: 'US', timezone: 'America/Los_Angeles', hours: [], goes_to_customers: true, temporarily_closed: true, temporarily_closed_note: 'Back on [date]' }],
  settings: { industry: 'plumber', blocks: [{ type: 'richtext', title: 'Welcome', body: 'Clean work.' }, { type: 'image_text', title: 'Our story', body: 'We started in [year].', side: 'left' }], blocks_src: [0, 1],
    pages: [structuredClone(PAGE)], nav: [{ label: 'Home', href: '/' }, { label: '[Services]', href: '/services/' }], announcement: { text: 'Closed [holiday]' } },
  offerings: [{ id: 'o1', name: 'Drain cleaning', category: 'Services', description: 'From [price].' }, { id: 'o2', name: 'Leaks', category: 'Services', description: 'Found and fixed.' }],
  testimonials: [{ id: 't1', quote: 'Great [name of job].', author: 'Sam' }],
  faqs: [{ id: 'f1', question: 'How do I get in touch?', answer: 'Call [your phone number] or email [your email address]. [Optional: add your booking link here.]' }, { id: 'f2', question: 'Where do you work?', answer: 'Across Glendale.' }],
  posts: [{ id: 'p1', title: 'Welcome', slug: 'welcome', body_md: 'Read [our prices](/prices/). We fix [things].', published_at: '2026-11-01T00:00:00Z' }, { id: 'p2', title: 'Spring', slug: 'spring', body_md: 'See [the list](/list/).', published_at: '2026-11-02T00:00:00Z' }],
  redirects: [],
});

// ═══ B. every place a note can be ═══
{
  const notes = ownerNotes(site());
  const fields = notes.map((n) => n.field);
  ok('B1: each place with a note is named once, in the order the site reads', JSON.stringify(fields) === JSON.stringify(['identity.story', 'location.closednote', 'offerings.o1', 'faqs.f1', 'testimonials.t1', 'posts.p1', 'blocks.1', 'page:book-a-visit.blocks.2', 'nav', 'announcement']), JSON.stringify(fields));
  const by = (f) => notes.find((n) => n.field === f);
  ok('B2: the story, the question and the service say where, quote the note and say what to do', by('identity.story').message.startsWith('Your story on the About page has a note to fill in: “[Your story here') && by('faqs.f1').message === 'The answer to “How do I get in touch?” has a note to fill in: “[your phone number]”. Write the words visitors should read instead.' && by('offerings.o1').message.startsWith('“Drain cleaning” on your Services page has a note'));
  ok('B3: a section is named by its title and page, with the place the editor keeps it (blocks_src)', by('blocks.1').message.startsWith('“Our story” on your home page') && JSON.stringify(by('page:book-a-visit.blocks.2').at) === '{"page":"book-a-visit","index":2}' && by('page:book-a-visit.blocks.2').message.startsWith('“Before you come” on the Book a visit page'));
  ok('B4: a blog post with only markdown links has no note', !fields.includes('posts.p2'));
  ok('B5: a long note is quoted by its start', by('identity.story').note.length > 64 && /…\]”/.test(by('identity.story').message));
  ok('B6: no message has a long dash or a parenthesis', notes.every((n) => !/—|\(|\)/.test(n.message.replace(/“[^”]*”/g, ''))));
  const clean = site();
  clean.identity.story = 'We started in 2009.'; clean.locations[0].temporarily_closed_note = ''; clean.offerings[0].description = 'From $95.'; clean.testimonials[0].quote = 'Great work.';
  clean.faqs[0].answer = 'Call 555-0100.'; clean.posts[0].body_md = 'Read [our prices](/prices/).'; clean.settings.blocks[1].body = 'We started in 2009.';
  clean.settings.pages[0].blocks[1].items[0].body = 'Call us and we will move your time.'; clean.settings.nav[1].label = 'Services'; clean.settings.announcement.text = 'Closed Thursday';
  ok('B7: a site with no notes has none', ownerNotes(clean).length === 0, JSON.stringify(ownerNotes(clean)));
  ok('B8: at most twenty are named', ownerNotes({ ...site(), faqs: Array.from({ length: 40 }, (_, i) => ({ id: 'q' + i, question: 'Q' + i, answer: '[a]' })) }).length === 20);
}

// ═══ C. the publish check ═══
{
  const manifest = JSON.parse(read('supabase/functions/presence/templates/harbor/1.0.0/manifest.json'));
  const snap = (content) => ({ content, content_contract_version: manifest.content_contract_version, template_slug: 'harbor', template_version: '1.0.0', created_at: '2026-11-22T00:00:00Z' });
  const v = validateSnapshot(snap(site()), manifest);
  const notes = v.blockers.filter((b) => / has a note to fill in: /.test(b.message));
  ok('C1: a note anywhere refuses the publish: ten places, ten blockers, each with its field', !v.ok && notes.length === 10 && notes.every((b) => typeof b.field === 'string' && b.field), JSON.stringify(v.blockers.map((b) => b.field)));
  ok('C2: a section’s blocker carries its place for the Fix button', JSON.stringify(notes.find((b) => b.field === 'page:book-a-visit.blocks.2').at) === '{"page":"book-a-visit","index":2}');
  const draftOnly = site(); draftOnly.faqs = [{ id: 'f1', question: 'How do I get in touch?', answer: 'Call [your phone number] or email [your email address].' }];
  draftOnly.identity.story = ''; draftOnly.locations = []; draftOnly.offerings = []; draftOnly.testimonials = []; draftOnly.posts = []; draftOnly.settings = { industry: 'plumber' };
  const one = validateSnapshot(snap(draftOnly), manifest).blockers.filter((b) => / has a note to fill in: /.test(b.message));
  ok('C3: the review’s own case, a first draft’s answer with brackets, is refused by name', one.length === 1 && one[0].field === 'faqs.f1');
}

// ═══ D. the writer ═══
{
  ok('D1: the writer is no longer told to write placeholders in square brackets', !/write a placeholder in square brackets/.test(WRITER_SYSTEM_BASE) && /never hold placeholders, square brackets or notes to the owner/.test(WRITER_SYSTEM_BASE));
  ok('D2: the review’s answer loses every sentence with a note, so the question goes', dropNotes('Call [your phone number] or email [your email address]. [Optional: add your booking link here.]') === '');
  ok('D3: the sentences with no note stay as written', dropNotes('Call [your phone number]. We reply the same day. Email [email] too.') === 'We reply the same day.' && dropNotes('No notes here. None.') === 'No notes here. None.');
  ok('D4: a full stop inside a note never splits it in two', dropNotes('Hello. [Add your hours. Then your address.] Bye.') === 'Hello. Bye.');
  ok('D5: lines are kept, a markdown link is not a note', dropNotes('Read [our prices](/prices/).\n\nCall [phone].\n\nThanks.') === 'Read [our prices](/prices/).\n\nThanks.');
  const facts = { industry: 'plumber', offerings: [] };
  const p = sanitizePayload({
    identity: { tagline: 'Plumbing done right', story: '[Your story here: a few sentences in your own words about how you started and what you care about in your work.]', description: 'We fix drains in [town]. We come to you.' },
    faqs: [{ question: 'How do I get in touch?', answer: 'Call [your phone number] or email [your email address]. [Optional: add your booking link here.]' }, { question: 'Do you come to me?', answer: 'Yes, across Glendale.' }, { question: '[A question]', answer: 'An answer.' }],
    post: { title: 'Welcome', body_md: 'We are open. Call [phone].' },
  }, 'starter_site', facts);
  ok('D6: a first draft’s bracketed story is left out, a sentence with a note goes, the rest stays', !p.identity.story && p.identity.tagline === 'Plumbing done right' && p.identity.description === 'We come to you.', JSON.stringify(p.identity));
  ok('D7: a question whose answer was only notes is dropped, and one with a bracketed question too', p.faqs.length === 1 && p.faqs[0].question === 'Do you come to me?', JSON.stringify(p.faqs));
  ok('D8: the welcome post keeps its clean sentence', p.post && p.post.body_md === 'We are open.');
  const doc = sanitizePayload({ document: { title: 'Privacy', body: 'We are [business name].' } }, 'policy_doc', facts);
  ok('D9: a document keeps its notes: it is never published', doc.document && doc.document.body === 'We are [business name].');
}

// ═══ E. the ready-made pages' starter lines ═══
// The lines a ready-made page seeds that an owner may well keep, so they are not sample words.
const KEPT = new Set([
  '1,000+', '1', '10 yrs', '10+', '100%', '500+', '5★', 'A bit about us', 'A call, a message or a booking.',
  'A few favourites', 'A few things we are proud of.', 'A supportive space', 'About my work', 'About paying',
  'About the work', 'About us', 'Ask us about allergies and anything made without.', 'Average rating', 'Basic',
  'Been to see us?', 'Before and after', 'Before you come', 'Book a visit', 'Booking & availability',
  'Bookings & walk-ins', 'By the numbers', 'Can I change or cancel?', 'Capacity & options',
  'Changing or cancelling', 'Choose a time', 'Clear prices, no surprises.', 'Coming up', 'Common questions',
  'Curated selection', 'Customers served', 'Dates for your diary.', 'Dietary options', 'Do I need to book?',
  'Do prices change?', 'Donate', 'Easy to reach', 'Email', 'Everything else', 'Everything',
  'Experienced teachers', 'Experienced team', 'Focused on you', 'For people who want it all',
  'Gentle, personal care', 'Get in touch', 'Getting here', 'Good to know', 'Happy customers',
  'Hours & finding us', 'Hours & location', 'How can I pay?', 'How do I sign up?', 'How it works',
  'How long does it take?', 'How much does it cost?', 'How to get started', 'How to get started.',
  'How we work', 'How we’ll work together', 'How you can help', 'In numbers', 'Insurance & payment', 'Join us',
  'Kind words', 'Large', 'Made easy', 'Mains', 'Medium', 'Meet the team', 'Message', 'Mission-driven',
  'Most popular', 'New patients', 'One for everyone', 'Other ways to reach us', 'Our impact', 'Our menu',
  'Our mission', 'Our people', 'Our services', 'Our shop', 'Our story', 'Our work', 'Overview', 'Packages',
  'People helped', 'Phone', 'Pick a service, then a time. We confirm by email.', 'Pick a service, then a time.', 'Pick a time that suits you.',
  'Place, run by people who care', 'Plans', 'Prices and paying', 'Prices', 'Pricing & schedule', 'Pricing',
  'Private events', 'Programs & classes', 'Questions and answers', 'Quick answers to what people ask most.',
  'Reach out', 'Real expertise', 'Real results', 'Recent jobs', 'Recent work', 'Reviews', 'Running late',
  'See the difference.', 'Send us a message', 'Services & treatments', 'Services', 'Serving the community',
  'Simple pricing', 'Skills & tools', 'Small', 'Something sweet', 'Spread the word', 'Starter',
  'The experience', 'The people you will meet when you come in.', 'The process', 'The results', 'The space',
  'Timing & booking', 'To start', 'Volunteer', 'We agree the plan', 'We do the job', 'We do the work',
  'We get it done', 'We make a plan', 'We take a look', 'We tidy up', 'We usually reply within a day.',
  'Welcome', 'What customers say about us.', 'What makes us special', 'What sets you apart', 'What we believe',
  'What we do, and what it costs.', 'What we do', 'What we offer', 'What we stock', 'What we’re great at',
  'What you can book', 'What you get', 'What’s included', 'What’s on', 'When we are open', 'Where do I park?',
  'Where to find us', 'Who is this for?', 'Why choose us', 'Why learn with us', 'Why shop with us',
  'Years doing this', 'Years experience', 'You get results', 'Your name',
]);
{
  ok('E1: the Book a visit page’s two lines from the review are sample words', isSampleText('Say how much notice you need.') && isSampleText('Say what happens if someone is late.'));
  const SKIP = new Set(['type', 'kind', 'id', 'side', 'variant', 'key', 'max', 'required', 'icon']);
  const seeded = new Set();
  const walk = (v, k = '') => { if (typeof v === 'string') { if (!SKIP.has(k)) seeded.add(v); } else if (Array.isArray(v)) v.forEach((x) => walk(x, k)); else if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) walk(x, kk); };
  for (const p of listReadyPages()) walk(p.blocks);
  const unsorted = [...seeded].filter((l) => !isSampleText(l) && !KEPT.has(l));
  ok('E2: every line a ready-made page seeds is a sample line or one an owner may keep (sort a new one into one list)', unsorted.length === 0, JSON.stringify(unsorted.slice(0, 12)));
  const both = [...KEPT].filter((l) => isSampleText(l));
  ok('E3: no line is on both lists', both.length === 0, JSON.stringify(both));
  ok('E4: a made-up number counts as sample words with its label, never alone', hasSampleWords({ type: 'stats', items: [{ value: '500+', label: 'Happy customers' }] }) && !hasSampleWords({ type: 'stats', items: [{ value: '500+', label: 'Kitchens fitted' }] }) && !hasSampleWords({ type: 'stats', items: [{ value: '12', label: 'Happy customers' }] }));
  const bv = listReadyPages().find((p) => p.key === 'book_a_visit');
  const warns = sampleWordWarnings({ identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [], settings: { pages: [{ slug: bv.slug, title: bv.title, blocks: bv.blocks }] } });
  ok('E5: a new Book a visit page is named for its "Before you come" section, with the place to open', warns.some((w) => w.field === 'page:book-a-visit.blocks.3' && /“Before you come” on the Book a visit page still has sample words\./.test(w.message)), JSON.stringify(warns));
  const every = listReadyPages().filter((p) => sampleWordWarnings({ identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [], settings: { pages: [{ slug: 'x', title: p.name, blocks: p.blocks }] } }).length === 0).map((p) => p.key);
  ok('E6: every ready-made page arrives with something the check names, except the photo-only and reviews pages', every.every((k) => ['reviews'].includes(k)), JSON.stringify(every));
}

// F. the editor's half (the publish sheet draws the list, and each Fix opens its place) is driven in
// the browser: tests/e2e/owner-notes-439.spec.ts

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) Deno.exit(1);
