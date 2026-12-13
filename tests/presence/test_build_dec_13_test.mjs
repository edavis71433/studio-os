// ── What the Dec 13 test build found (sixth full review, report 11) ──
// #4: an announcement typed alone was "up to date": Publish stayed unlit and it never went live.
// #6: the home page's main button could only take a full https address, so it couldn't book at the site's own
//     Book a visit page before the site had one; Create now points it there, and a page of the site is taken.
// The page halves (#6's refused box, #8, #9, #10) are in the browser specs.
//   deno run --allow-read --allow-env --allow-net tests/presence/test_build_dec_13_test.mjs
const { describeChanges } = await import('../../supabase/functions/presence/lib/diff.ts');
const { validateIdentity } = await import('../../supabase/functions/presence/lib/validate.ts');
const { renderSnapshot } = await import('../../supabase/functions/presence/lib/render.ts');
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n, note); } };

// ═══ #4: the announcement bar is a change ═══
{
  const base = { identity: { business_name: 'Magnolia Park Barber' }, locations: [], offerings: [], faqs: [], testimonials: [], posts: [], settings: {} };
  const ann = (text) => ({ ...base, settings: { announcement: { text } } });
  const on = describeChanges(ann('Closed Dec 25 and Jan 1. Back Saturday.'), base);
  ok('an announcement typed alone is one change, so Publish lights up', on.count === 1 && on.changes[0].sentence === 'Your site gets its announcement bar.', JSON.stringify(on));
  ok('…changed, and taken off, are changes too', describeChanges(ann('New words'), ann('Old words')).changes[0]?.sentence === 'The announcement bar is changed.' && describeChanges(base, ann('Old')).changes[0]?.sentence === 'The announcement bar comes off your site.');
  ok('…and the same bar on both sides is nothing waiting', describeChanges(ann('Same'), ann('Same')).count === 0);
}

// ═══ #6: the booking link may be a page of this site ═══
{
  const v = (url) => validateIdentity({ booking_url: url });
  ok('a page of this site is taken', v('/book-a-visit/').ok && v('/book-a-visit/').clean.booking_url === '/book-a-visit/' && v('/contact/#form').ok);
  ok('a full https address is taken, as before', v('https://book.example/ridge').ok);
  ok('another site, a script or a plain word is refused, saying what is taken', !v('//evil.example/x').ok && !v('javascript:alert(1)').ok && !v('book-a-visit').ok && /a page of this site starting with \//.test(v('book-a-visit').errors[0]?.message || ''), JSON.stringify(v('book-a-visit').errors));
  ok('the ordering link takes a page too', validateIdentity({ ordering_url: '/order/' }).ok);
  // review of PR 698: a link that saves always shows: kept the way the site draws its links, or refused
  ok('a page written another way is kept as the site draws it', v('/Book-a-visit').clean.booking_url === '/book-a-visit/' && v('/book-a-visit').clean.booking_url === '/book-a-visit/' && v('/contact/#Form').clean.booking_url === '/contact/#form', JSON.stringify([v('/Book-a-visit').clean, v('/contact/#Form').clean]));
  ok('a path the site can’t draw as a button is refused, never "Saved" with no button', !v('/bookings/online/').ok);
  const fx = JSON.parse(Deno.readTextFileSync(new URL('../../supabase/functions/presence/templates/harbor/1.0.0/fixture.json', import.meta.url)));
  fx.content.identity.booking_url = '/book-a-visit/';
  const out = await renderSnapshot(fx, { baseUrl: 'https://ridge.example', brand: { credit: 'Site by a studio' } });
  const home = String(out['index.html']);
  ok('the published home page’s button books at the site’s own page', home.includes('href="/book-a-visit/"'), (home.match(/<a[^>]*class="btn[^"]*"[^>]*>/g) || []).slice(0, 4).join(' '));
  ok('…and Google is never told a bare path for it', !home.includes('"acceptsReservations":"/book-a-visit/"'));
  fx.content.identity.booking_url = '//evil.example/x';
  const bad = String((await renderSnapshot(fx, { baseUrl: 'https://ridge.example', brand: { credit: 'Site by a studio' } }))['index.html']);
  ok('…and never at another site written as a path', !bad.includes('//evil.example'));
}

console.log(`\ntest_build_dec_13_test: ${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
