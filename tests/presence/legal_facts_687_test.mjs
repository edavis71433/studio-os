// ── Builder 687 (review Dec 13): a site's own privacy page says what it really takes ───────
//   deno run --allow-read --allow-env tests/presence/legal_facts_687_test.mjs
// A form that takes a photo or a résumé, a booking that can ask for an address or a card deposit,
// and reviews shown from Google: the page left each out. Plain facts only; the platform's own
// Privacy, Terms and Workspace Terms wording goes to the lawyer (reports/lawyer-review-2026-11-30).
const L = await import('../../supabase/functions/presence/lib/legal_pages.ts');
const results = [];
const ok = (n, p, note = '') => { results.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const form = (fields) => ({ type: 'form', id: 'f1', title: 'Apply', fields });
const page = (blocks, site = { formEndpoint: 'https://x/forms', bookEndpoint: '' }) => L.privacyBody({ identity: { business_name: 'Pine Bakery' }, settings: { blocks } }, 'December 13, 2026', site);

{
  const withFile = page([form([{ id: 'name', type: 'text', label: 'Name' }, { id: 'cv', type: 'file', label: 'Your résumé' }])]);
  // the PR 705 review, S5: a plain fact only; how files are kept and removed is the lawyer's wording
  ok('1: a form with a file question: the page says files are taken, and promises nothing more', /send us a photo or a file/.test(withFile) && /comes to us with your message/.test(withFile) && !/we’ll delete it/.test(withFile));
  const plain = page([form([{ id: 'name', type: 'text', label: 'Name' }])]);
  ok('2: a form with none: no word about files', !/send us a photo or a file/.test(plain));
  const booking = L.privacyBody({ identity: { business_name: 'Pine Bakery' }, settings: { blocks: [{ type: 'booking', title: 'Book' }] } }, 'December 13, 2026', { formEndpoint: '', bookEndpoint: 'https://x/book' });
  ok('3: booking: the address it may ask for, and a deposit paid through Stripe that this website never sees', /address where the appointment takes place/.test(booking) && /paid by card through Stripe/.test(booking) && /never seen or kept by this website/.test(booking));
  const google = page([{ type: 'reviews_wall', title: 'Reviews', reviews: [], aggregate: { count: 0, average: 0 }, google: true }]);
  ok('4: reviews shown from Google: said, with what Google shares', /shown from our Google listing/.test(google));
  const own = page([{ type: 'reviews_wall', title: 'Reviews', reviews: [{ name: 'A', rating: 5, text: 'Good' }], aggregate: { count: 1, average: 5 } }]);
  ok('5: only the site’s own reviews: no word about Google', !/Google listing/.test(own));
}

const passed = results.filter(Boolean).length;
console.log(`\n════ PRIVACY PAGE FACTS (builder 687): ${passed}/${results.length} ${passed === results.length ? 'PASSED' : 'FAILED'} ════`);
if (passed !== results.length) Deno.exit(1);
