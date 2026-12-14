// ── Builder items 471, 580 and 602 (its booking half): the booking form ──────────────────────
// The reviews: for a business that goes to its customers the form never asked the address; email was
// optional though the form said "We confirm by email"; the calendar opened on a month that was over;
// the time step didn't name the day; on a phone the form began at the foot of the first screen (the
// page said "Book a visit" twice); after Confirm booking the page jumped to the section below; and
// every view made two server calls before anyone touched the form.
//
//   deno run --allow-read --allow-env tests/presence/booking_471_test.mjs
import { validateBookingInput } from '../../supabase/functions/presence/lib/booking.ts';
import { bookedMessage } from '../../supabase/functions/presence/routes/booking.ts';
import { bookingScript, BOOKING_JS, BOOKING_PATH, BOOKING_MONTH_JS, BOOKING_MONTH_PATH, withBookingData } from '../../supabase/functions/presence/lib/site_send.ts';
import { publishedCspFor } from '../../supabase/functions/presence/lib/site_csp.ts';
import { fullFixture } from './full_fixture.mjs';
import { onceNamed } from '../../supabase/functions/presence/lib/template_kit.ts';
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { listReadyPages } from '../../supabase/functions/presence/lib/page_layouts.ts';
const READY_PAGES = listReadyPages();
import { fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T12:00:00Z');   // the dates below are read against this day

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const JS = BOOKING_JS;   // the widget's own script, a file of its own (F below)

// ═══ A. where to come ═══
{
  const v = validateBookingInput({ type_id: '7e000000-0000-4000-8000-0000000000a1', slot_start: '2026-12-26T10:00', name: 'Dana', phone: '(818) 555-0100', address: '  12 Elm St, Burbank  ' });
  ok('A1: the booking carries the address typed for the visit, trimmed', v.ok && v.booking.address === '12 Elm St, Burbank');
  ok('A2: …at most 300 letters', validateBookingInput({ type_id: '7e000000-0000-4000-8000-0000000000a1', slot_start: '2026-12-26T10:00', name: 'D', phone: '1', address: 'x'.repeat(500) }).booking.address.length === 300);
  ok('A3: the form asks for it, required, only for a business that goes to its customers', JS.includes("S.cfg.goes_out?field('Address for the visit','address','text',true):null") && JS.includes("Please add the address for the visit."));
  ok('A4: it is sent with the booking', JS.includes("address:ad?ad.i.value:''"));
}

// ═══ B. which one confirms ═══
{
  // builder item 772 (review Dec 13, 11 #15): in the shop's own voice
  ok('B1: the form says an email confirms, or a phone and we call', JS.includes('Leave an email for your confirmation, or just a phone number and we’ll call you to confirm.'));
  const layout = READY_PAGES.find((p) => p.key === 'book_a_visit');
  ok('B2: a new Book a visit page no longer promises an email', JSON.stringify(layout).includes('Pick a service, then a time.') && !JSON.stringify(layout).includes('We confirm by email'));
  ok('B3: the thank-you says where the confirmation goes', bookedMessage('confirmed', 'Leak repair', '2026-12-26T10:00', true, false, { email: 'dana@example.com' }) === 'You’re booked for Leak repair — Saturday, Dec 26 at 10:00 AM. A confirmation is on its way to dana@example.com.');
  ok('B4: …and with only a phone, that no email comes and they call if anything changes', /No email was left, so none will come: note the day and time\. They’ll call \(818\) 555-0100 if anything changes\.$/.test(bookedMessage('confirmed', 'Leak repair', '2026-12-26T10:00', false, false, { phone: '(818) 555-0100' })));
  ok('B5: a request says how they\'ll hear it\'s confirmed', bookedMessage('pending', 'Leak repair', '2026-12-26T10:00', false, false, { phone: '(818) 555-0100' }) === 'Thanks — your Leak repair request for Saturday, Dec 26 at 10:00 AM was received. They’ll call you at (818) 555-0100 to confirm it.');
}

// ═══ C. the day, and the month ═══
{
  ok('C1: the times are headed with the day picked, "Saturday, Dec 26"', JS.includes("'3. Choose a time on '+fday(S.date)") && JS.includes("['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']"));
  ok('C2: so is the summary above Confirm booking', JS.includes("S.type.name+' — '+fday(S.date)+' at '"));
  ok('C3: the month opens where a day is free: the next opening\'s month when this one has none, the next month in this one\'s last week', BOOKING_MONTH_JS.includes('month(S.month||S.cfg.today.slice(0,7),!S.month)') && BOOKING_MONTH_JS.includes('if(first&&nx>ym&&!d.open.length){month(nx);return;}') && BOOKING_MONTH_JS.includes('if(first&&late&&on<=ly'));
  let parses = true; try { new Function(BOOKING_MONTH_JS); new Function(JS.replace(/^<script>|<\/script>$/g, '').replace(/<\\\//g, '</')); } catch (e) { parses = String(e); }
  ok('C4: both scripts parse, and neither carries anything a strict page rule would read as an inline handler', parses === true && !/\son[a-z]+\s*=/.test(BOOKING_MONTH_JS + JS), String(parses));
}

// ═══ D. after Confirm booking ═══
ok('D1: the thank-you takes the keyboard and comes into view where the visitor pressed', JS.includes("d.setAttribute('tabindex','-1');try{d.focus({preventScroll:true});}catch(e){}") && JS.includes("d.scrollIntoView({block:'start'})"));

// ═══ E. two fewer calls a view ═══
{
  const page = '<main><div class="booking-widget" data-book="https://x.test/book/s1"><div class="bk-stage"></div></div></main>';
  const data = { enabled: true, intro: 'Hi </script><b>', timezone: 'America/Los_Angeles', types: [{ id: 't1', name: 'Leak repair' }] };
  const out = withBookingData(page, data);
  ok('E1: a publish writes what the form offers into the widget, as a data block', out.includes('<div class="booking-widget" data-book="https://x.test/book/s1"><script type="application/json" class="bk-data">') && (out.match(/class="bk-data"/g) || []).length === 1);
  ok('E2: …safely: words can\'t close the block', !out.includes('</script><b>') && JSON.parse(/class="bk-data">([\s\S]*?)<\/script>/.exec(out)[1]).intro === 'Hi </script><b>');
  ok('E3: a page without the form, or with nothing to write, is left as it is', withBookingData('<p>x</p>', data) === '<p>x</p>' && withBookingData(page, null) === page);
  ok('E4: with that block the widget asks for nothing until it is touched: the ticket and a fresh copy come on the first touch', JS.includes("['pointerdown','focusin','keydown'].forEach(function(k){W.addEventListener(k,touch,true);})") && /var touch=function\(\)\{[^]*?ticket\(\)\.catch/.test(JS));
  ok('E5: …today is the business\'s own day, from the visitor\'s clock in its time zone', JS.includes("D0.today=new Date().toLocaleDateString('sv',{timeZone:D0.timezone})"));
  ok('E6: without it (the canvas, a draft link) the widget asks at once, as before', JS.includes("else{ticket().catch(function(){});msg('Loading…');"));
}

// ═══ F. the page says its name once ═══
{
  ok('F1: a first section headed with the page\'s own name loses that heading, keeping its line', onceNamed('<section class="block wrap block-titleonly"><h2 data-dds-field="title">Book a visit</h2><p class="title-sub">Pick a time that suits you.</p></section>', 'Book a Visit') === '<section class="block wrap block-titleonly"><p class="title-sub">Pick a time that suits you.</p></section>');
  ok('F2: any other heading stays', onceNamed('<section><h2>Our prices</h2></section>', 'Book a visit') === '<section><h2>Our prices</h2></section>');
  const fx = fixture('harbor');
  const layout = READY_PAGES.find((p) => p.key === 'book_a_visit');
  fx.content.settings = { ...(fx.content.settings || {}), pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks: layout.blocks.map((b, k) => ({ ...b, id: b.id || `b${k}` })) }] };
  const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.com', bookEndpoint: 'https://example.com/book/s1' });
  const html = String(files['book-a-visit/index.html'] || '');
  ok('F3: the drawn Book a visit page says "Book a visit" once, as its heading', (html.match(/>Book a visit</g) || []).filter(Boolean).length >= 1 && !/<h2[^>]*>Book a visit<\/h2>/.test(html) && /<h1>Book a visit<\/h1>/.test(html));
  const old = { ...fx, content: { ...fx.content, settings: { ...fx.content.settings, pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks: [{ type: 'booking', id: 'b1', title: 'Choose a time', intro: 'Pick a service, then a time. We confirm by email.' }] }] } } };
  const oldHtml = String((await renderSnapshot({ ...old, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.com', bookEndpoint: 'https://example.com/book/s1' }))['book-a-visit/index.html'] || '');
  ok('F4: a page made before with the layout\'s old line draws it without the promise', /<p class="bk-intro"[^>]*>Pick a service, then a time\.<\/p>/.test(oldHtml));
}

// ═══ F. the widget's script waits for its section (the page weight) ═══
{
  const loader = bookingScript();
  ok('F1: the page carries only a small loader for the widget, naming its file', loader.length < 2048 && loader.includes(`s.src='${BOOKING_PATH}'`) && !loader.includes('function slots('), `${loader.length} bytes`);
  ok('F2: it loads about a screen ahead, at once for a # or a link to the section, and on any focus or tap in it', loader.includes("rootMargin:'100% 0px'") && loader.includes('if(at(location.hash))load()') && loader.includes("addEventListener('hashchange'") && loader.includes("S.addEventListener('focusin',load,true)") && loader.includes("S.addEventListener('pointerdown',load,true)"));
  ok('F3: until then the widget can take the keyboard itself, and hands it to the first control', loader.includes("W.setAttribute('tabindex','0')") && loader.includes('MutationObserver'));
  ok('F4: the file is named by its contents, so no page ever loads an old copy', /^\/assets\/book-[0-9a-f]{16}\.js$/.test(BOOKING_PATH) && BOOKING_PATH !== BOOKING_MONTH_PATH);
  const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111', formEndpoint: 'https://fn.example/functions/v1/presence/forms/x/submit', bookEndpoint: 'https://fn.example/functions/v1/presence/book/11111111-1111-4111-8111-111111111111' };
  const files = await renderSnapshot(fullFixture('harbor'), SITE);
  const pages = Object.entries(files).filter(([k, v]) => k.endsWith('.html') && String(v).includes('<div class="booking-widget" data-book='));
  ok('F5: a site with a booking form publishes the widget\'s file and its month file, as they are', pages.length > 0 && files[BOOKING_PATH.slice(1)] === BOOKING_JS && files[BOOKING_MONTH_PATH.slice(1)] === BOOKING_MONTH_JS);
  ok('F6: and its pages carry the loader, not the widget\'s script', pages.every(([, v]) => String(v).includes(BOOKING_PATH) && !String(v).includes('function slots(')));
  const csp = await publishedCspFor([files], 'https://fn.example');
  const scriptSrc = (csp.match(/script-src[^;]*/) || [''])[0];
  ok('F7: the content rule lets in the site\'s own files and the loader by its hash, nothing loosened', scriptSrc.startsWith("script-src 'self'") && !scriptSrc.includes('unsafe-inline') && /'sha256-/.test(scriptSrc), scriptSrc.slice(0, 80));
}

console.log(`\n════ BUILDER ITEMS 471, 580, 602: THE BOOKING FORM: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
