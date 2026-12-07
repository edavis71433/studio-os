// ── Builder item 475 (its middle part): how a page describes itself ────────────────────────────
// The Nov 29 review: the "Our work" sample page described itself to Google and in shared links as
// "Choose a service and a time. You'll get…", the booking section's own words; a post with no summary
// reused the home page's description; and the accessibility page said "Golden Hour Events’s
// accessibility commitment". (Its first part, a 1200 by 630 share picture cut at the focal point,
// waits: the server has no image tools to cut one; its third, a special date gone by, is item 472's PR.)
//
//   deno run --allow-read --allow-env tests/presence/descriptions_475_test.mjs
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { pageWords, ownWords } from '../../supabase/functions/presence/lib/template_kit.ts';
import { fixture } from './full_fixture.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-06T12:00:00Z');

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const desc = (html) => (/<meta name="description" content="([^"]*)"/.exec(String(html)) || [])[1] || '';

const blocks = [{ type: 'booking', intro: 'Choose a service and a time. You’ll get a confirmation by email.' }, { type: 'newsletter', text: 'Get our news in your inbox every month.' }, { type: 'richtext', body: 'Gardens we planted this year, from small yards to big estates.' }];
ok('A1: a form\'s or widget\'s words are passed over for the page\'s own', pageWords(ownWords(blocks)) === 'Gardens we planted this year, from small yards to big estates.');
ok('A2: a page with nothing of its own says nothing here (its title line stands in)', pageWords(ownWords(blocks.slice(0, 2))) === '');

const fx = fixture('harbor');
fx.content.settings = { ...(fx.content.settings || {}), pages: [{ slug: 'our-work', title: 'Our work', blocks: [{ type: 'booking', id: 'b1', intro: 'Choose a service and a time. You’ll get a confirmation by email.' }, { type: 'richtext', id: 'r1', body: 'Drains cleared, heaters fitted and leaks found across Glendale.' }] }] };
fx.content.posts = [{ id: 'p1', title: 'Five signs', slug: 'five-signs', body_md: 'If your water heater **rumbles**, it may be on its way out. Here is what to watch for.', published_at: '2026-11-20T18:00:00Z' }];
const files = await renderSnapshot({ ...fx, created_at: '2026-12-06T12:00:00Z' }, { baseUrl: 'https://example.com', bookEndpoint: 'https://example.com/book/x' });
ok('B1: the page describes itself in its own words, not the booking section\'s', desc(files['our-work/index.html']) === 'Drains cleared, heaters fitted and leaks found across Glendale.', desc(files['our-work/index.html']));
ok('B2: a post with no summary describes itself with its own first words', desc(files['updates/five-signs/index.html']).startsWith('If your water heater rumbles, it may be on its way out.'), desc(files['updates/five-signs/index.html']));
ok('B3: the accessibility page says "Accessibility at …"', desc(files['accessibility/index.html']) === `Accessibility at ${fx.content.identity.business_name}.`, desc(files['accessibility/index.html']));

console.log(`\n════ BUILDER ITEM 475, DESCRIPTIONS: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
