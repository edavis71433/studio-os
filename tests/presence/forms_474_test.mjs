// ── Builder items 474 and 589 (its third part): forms and endings ─────────────────────────────
// The reviews: the Contact form refused a customer who had only a phone, and the estimate card on the
// plumbing opening had one bare "Phone or email" box; the automatic reply promised "one business day"
// on a site that promised "within the hour"; a blog post and the Services page ended with no button;
// and the quote form's "What do you need?" offered four general choices, not the site's services.
//
//   deno run --allow-read --allow-env tests/presence/forms_474_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { endAction } from '../../supabase/functions/presence/lib/template_kit.ts';
import { vocabFor } from '../../supabase/functions/presence/lib/industry_vocab.ts';
import { senderJs } from '../../supabase/functions/presence/lib/site_send.ts';
import { ENQUIRY_ACK_SENTENCE, enquiryAckCopy } from '../../supabase/functions/presence/lib/commercial.ts';
import { FORM_PRESETS, QUOTE_SERVICE_CHOICES, withServiceChoices, hasStarterServiceChoices, validateFormValues, renderForm } from '../../supabase/functions/presence/lib/forms.ts';
import { esc, attr, safeHref } from '../../supabase/functions/presence/lib/markdown.ts';
import { fixture, fullFixture } from './full_fixture.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const SITE = { baseUrl: 'https://example.com', formEndpoint: 'https://example.com/forms/x', bookEndpoint: 'https://example.com/book/x' };
const ROOT = new URL('../../', import.meta.url);
const draw = (snap) => renderSnapshot({ ...snap, created_at: '2026-12-06T12:00:00Z' }, SITE);

// ═══ A. the Contact form and the estimate card take an email or a phone ═══
{
  const contact = String((await draw(fixture('harbor')))['contact/index.html']);
  const form = (/<form method="post"[\s\S]*?<\/form>/.exec(contact) || [''])[0];
  ok('A1: the Contact form needs an email or a phone, not the email', /data-one-of="email phone"/.test(form) && /name="email"/.test(form) && !/name="email"[^>]*required/.test(form) && !/name="phone"[^>]*required/.test(form), form.slice(0, 160));
  ok('A2: …and says so above the two boxes, which point to it; the phone is no longer "(optional)"', form.includes('<p class="f-one" id="f-one">Leave an email or a phone number, so we can reply.</p>') && (form.match(/aria-describedby="f-one"/g) || []).length === 2 && !form.includes('(optional)</span></label>'));
  const js = senderJs(SITE.formEndpoint);
  ok('A3: the page\'s sender stops a form with neither and says what to do, at the first box', /data-one-of/.test(js) && js.includes('Leave an email or a phone number, so we can reply.'));
  let parses = true; try { new Function(js); } catch (e) { parses = String(e); }
  ok('A4: the sender parses, and has nothing a strict page rule would read as an inline handler', parses === true && !/\son[a-z]+\s*=/.test(js), String(parses));
  const home = String((await draw({ ...fixture('harbor'), dev_customization: { theme_tokens: { hero_card: 'estimate' }, custom_css: '', custom_html: '' }, content: { ...fixture('harbor').content, settings: { ...fixture('harbor').content.settings, hero_layout: 'photo' } } }))['index.html']);
  const card = (/<form class="hc-form"[\s\S]*?<\/form>/.exec(home) || [''])[0];
  ok('A5: the estimate card has the Contact form\'s two boxes, an email and a phone, and no "Phone or email" box', /type="email" name="email"/.test(card) && /type="tel" name="phone"/.test(card) && !card.includes('Phone or email') && !card.includes('name="contact"'), card.slice(0, 200));
}

// ═══ B. the automatic reply promises no time ═══
{
  ok('B1: the reply sentence says no time', !/business day|within|hour|today|tomorrow/i.test(ENQUIRY_ACK_SENTENCE), ENQUIRY_ACK_SENTENCE);
  ok('B2: the owner\'s own words still stand in for it', enquiryAckCopy({ name: 'Sam', words: 'We answer within the hour.' }).sentence === 'Hi Sam,\n\nWe answer within the hour.');
  // (Settings shows the same sentence: money_signature_test.mjs pins the two copies together)
}

// ═══ C. a post and the Services page end with the site's main action ═══
{
  const v = vocabFor('plumber');
  const base = fixture('harbor').content;
  const withId = (identity, settings = {}) => ({ ...base, identity: { ...base.identity, ...identity }, settings: { ...base.settings, ...settings } });
  const book = endAction(withId({ booking_url: 'https://book.example/copper', booking_label: '' }), v);
  ok('C1: with a booking link, its own words and a Call button beside it', book.includes('href="https://book.example/copper" rel="noopener">Get a quote</a>') && /href="tel:\d+">Call /.test(book), book);
  const page = endAction(withId({ booking_url: '', ordering_url: '' }, { pages: [{ slug: 'book-a-visit', title: 'Book a visit', blocks: [{ type: 'booking', id: 'b1' }] }] }), v);
  ok('C2: with no link but a page that takes bookings, that page, by its own name', page.includes('href="/book-a-visit/">Book a visit</a>'), page);
  const quiet = { ...withId({ booking_url: '', ordering_url: '', phone: '' }, { pages: [] }), locations: base.locations.map((l) => ({ ...l, phone: '' })) };
  const plain = endAction(quiet, v);
  ok('C3: else Contact; with no number to dial, no Call button', plain.includes('href="/contact/">Get in touch</a>') && !plain.includes('tel:'), plain);
  const files = await draw(fullFixture('harbor'));
  const services = String(files['services/index.html'] || ''), post = Object.entries(files).find(([k]) => /^updates\/[^/]+\/index\.html$/.test(k) && !k.includes('/page/') && !k.includes('/category/'))?.[1] || '';
  ok('C4: the Services page ends with it', /<div class="cta-row end-act"[\s\S]*?<\/div><\/section>/.test(services));
  ok('C5: a post ends with it, between the post and "All updates"', /<\/article><div class="cta-row end-act"[\s\S]*?<\/div>\n<p class="post-more">/.test(String(post)));
}

// ═══ D. a quote form offers the site's services ═══
{
  const quote = FORM_PRESETS.find((p) => p.key === 'quote').def;
  ok('D1: the starter keeps its four general choices, named once', JSON.stringify(quote.fields.find((f) => f.key === 'service').choices) === JSON.stringify(QUOTE_SERVICE_CHOICES) && hasStarterServiceChoices(quote));
  const mine = withServiceChoices(quote, ['Drain cleaning', 'Water heaters', 'Drain cleaning', '', 'Something else']);
  ok('D2: they become the site\'s services, each once, with "Something else" last', JSON.stringify(mine.fields.find((f) => f.key === 'service').choices) === JSON.stringify(['Drain cleaning', 'Water heaters', 'Something else']));
  const own = { ...quote, fields: quote.fields.map((f) => (f.key === 'service' ? { ...f, choices: ['Kitchens', 'Bathrooms'] } : f)) };
  ok('D3: choices the owner wrote stand as they are; no services, no change', withServiceChoices(own, ['Drain cleaning']) === own && withServiceChoices(quote, []) === quote);
  const html = renderForm(mine, { esc, attr, safeHref, formEndpoint: SITE.formEndpoint });
  ok('D4: the form draws them', html.includes('<option value="Drain cleaning">Drain cleaning</option>') && !html.includes('General enquiry'));
  // the form route accepts the services and, for a page published before, the four
  const server = withServiceChoices(quote, ['Drain cleaning', ...QUOTE_SERVICE_CHOICES]);
  const send = (service) => validateFormValues(server, { name: 'Dana', email: 'dana@example.com', service, details: 'A leak' }, {}).ok;
  ok('D5: the form route accepts a service, and a choice from a page drawn before; nothing else', send('Drain cleaning') && send('Ongoing work') && send('Something else') && !send('Free money'));
  // drawn on a site: a Form section and its pop-up both offer the services
  const fx = fullFixture('harbor');
  fx.content.settings.blocks = [...(fx.content.settings.blocks || []), { ...quote, id: 'quote' }];
  const out = await draw(fx);
  const homeQ = String(out['index.html']);
  const names = fx.content.offerings.map((o) => o.name);
  ok('D6: on a drawn site, the quote form offers the site\'s own services', names.length > 1 && names.every((n) => homeQ.includes(`<option value="${attr(n)}">`)) && !homeQ.includes('<option value="General enquiry">'), names.join(', '));
}

console.log(`\n════ BUILDER ITEMS 474 AND 589, FORMS AND ENDINGS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
