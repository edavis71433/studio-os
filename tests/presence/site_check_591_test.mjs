// ── Builder item 591: a new site made only from the product's own parts starts clean ─────────
// The full test of Nov 30: on a site built only from the product's own sections, the site's own
// check (Search > To do, Website health) listed "Hidden parts a keyboard can still reach" on 12 to 15
// pages and "Pages hidden from Google" on 3. Traced: the first read the 600 characters after every
// part marked aria-hidden, so the Menu button's icons put a link "inside" on every page; the second
// counted the thank-you, not-sent and search pages every site keeps out of search on purpose.
// This holds the check to what a keyboard and Google really meet, on every template's full sample
// (one of every section), drawn the way the check draws it and the way a publish does.
//
//   deno run --allow-read --allow-env tests/presence/site_check_591_test.mjs
import { hiddenButReachable, HIDDEN_BY_DESIGN, OPTIMIZATION_PROVIDERS } from '../../supabase/functions/presence/optimization/providers.ts';
import { runProviders } from '../../supabase/functions/presence/evidence/providers.ts';
import { getTemplate, renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { TEMPLATES, fullFixture } from './full_fixture.mjs';

let pass = 0, fail = 0; const failed = [];
const ok = (n, p, note = '') => { if (p) pass++; else { fail++; failed.push(n + (note ? ` — ${note}` : '')); } console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ═══ A. the rule, on its own ═══
const MENU_BTN = '<button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-menu"><svg class="mb-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/></svg><svg class="mb-close" aria-hidden="true"><path d="M6 6l12 12"/></svg><span>Menu</span></button><div class="site-menu"><nav><ul><li><a href="/">Home</a></li></ul></nav></div>';
ok('A1: a link that only sits after a hidden icon is not inside it (the Menu button, on every page)', hiddenButReachable(MENU_BTN) === 0);
ok('A2: a link inside a hidden part counts', hiddenButReachable('<div aria-hidden="true"><p>x</p><a href="/x">Go</a></div>') === 1);
ok('A3: so does a button, a box to type in and a box to pick from', hiddenButReachable('<div aria-hidden="true"><button>Go</button></div><p aria-hidden="true"><input name="q"></p><span aria-hidden="true"><select><option>a</option></select></span>') === 3);
ok('A4: the hidden element may itself be the link', hiddenButReachable('<a href="/x" aria-hidden="true">x</a>') === 1);
ok('A5: one taken out of the keyboard\'s order is not reached: a spam trap, a zoom backdrop, a post\'s picture link',
  hiddenButReachable('<p class="hp" aria-hidden="true"><label for="h">Leave this field empty</label><input id="h" name="_hp" tabindex="-1" autocomplete="off"></p>'
    + '<a class="lb-bg" href="#close" aria-hidden="true" tabindex="-1"></a><a class="post-thumb" href="/updates/x/" tabindex="-1" aria-hidden="true"><img src="/a.webp" alt=""></a>') === 0);
ok('A6: a hidden box that is switched off, or only carries a value, is not reached', hiddenButReachable('<div aria-hidden="true"><button disabled>x</button><input type="hidden" name="k" value="1"></div>') === 0);
ok('A7: anything given a place in the order counts; a part nested in another is read to its own end',
  hiddenButReachable('<div aria-hidden="true"><div><span tabindex="0">x</span></div></div><div aria-hidden="true"><div><p>a</p></div></div><a href="/after">After</a>') === 1);
ok('A8: words that can be typed into count', hiddenButReachable('<div aria-hidden="true"><div contenteditable>x</div></div>') === 1 && hiddenButReachable('<div aria-hidden="true"><div contenteditable="false">x</div></div>') === 0);
ok('A9: a hidden image or a self-closed part holds nothing', hiddenButReachable('<img src="/a.webp" alt="" aria-hidden="true"><a href="/">Home</a><svg aria-hidden="true"/><a href="/b/">B</a>') === 0);
ok('A10: the three pages kept out of search on purpose', [...HIDDEN_BY_DESIGN].sort().join() === '/not-sent/,/search/,/thanks/');

// ═══ B. both rules through the check's own runner ═══
const SITE0 = { id: 's1', custom_domain: 'ex.example', netlify_site_id: 'nf', template_slug: 'harbor', template_version: '1.0.0', edition: 'presence' };
const input = (pages) => ({ site: SITE0, now: '2026-12-06T12:00:00Z', draft: { identity: {}, locations: [], offerings: [], testimonials: [], faqs: [], posts: [], redirects: [] }, live: null, lastLiveAt: null, everPublished: true, fileMap: {}, fileMapFrom: 'live', pages, mediaRows: [], usedMediaIds: [], liveFetch: { attempted: false }, opt: null });
const run = (pages) => runProviders(input(pages), OPTIMIZATION_PROVIDERS.filter((p) => p.name === 'technical_seo' || p.name === 'accessibility_deep')).items;
const NOIDX = (body) => `<html lang="en"><head><title>t</title>\n<meta name="robots" content="noindex"></head><body>${body}</body></html>`;
{
  const items = run([{ path: '/thanks/', html: NOIDX('') }, { path: '/not-sent/', html: NOIDX('') }, { path: '/search/', html: NOIDX('') }, { path: '/old-offers/', html: NOIDX('') }]);
  const hidden = items.filter((i) => i.type === 'seo.noindex').map((i) => i.resource);
  ok('B1: a page the owner hid from Google is still reported, the three kept out on purpose are not', hidden.length === 1 && String(hidden[0]).includes('/old-offers/'), JSON.stringify(hidden));
  const a = run([{ path: '/', html: `<html lang="en"><body>${MENU_BTN}</body></html>` }, { path: '/x/', html: '<html lang="en"><body><div aria-hidden="true"><a href="/y/">y</a></div></body></html>' }]);
  const reach = a.filter((i) => i.type === 'accessibility.aria_hidden_focusable').map((i) => i.resource);
  ok('B2: a page whose hidden part holds a link is reported once; the Menu button alone is not', reach.length === 1 && String(reach[0]).includes('/x/'), JSON.stringify(reach));
}

// ═══ C. every template's full sample starts clean ═══
// The check draws a site with the template alone (evidence/collect.ts); a publish adds the phone bar,
// the pop-up, the forms' sender and the rest (lib/render.ts). Both are read.
const SITE = { baseUrl: 'https://observe.invalid', formEndpoint: 'https://observe.invalid/forms/s1', bookEndpoint: 'https://observe.invalid/book/s1', siteId: 's1' };
for (const slug of TEMPLATES) {
  const fx = fullFixture(slug);
  const t = getTemplate(slug, '1.0.0');
  const plain = await t.render({ ...structuredClone(fx), created_at: '2026-12-06T12:00:00Z' }, t.manifest, { baseUrl: 'https://observe.invalid' });
  const full = await renderSnapshot({ ...structuredClone(fx), created_at: '2026-12-06T12:00:00Z' }, SITE);
  for (const [how, files] of [['as the check draws it', plain], ['as a publish draws it', full]]) {
    const pages = Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string').map(([k, v]) => ({ path: k === 'index.html' ? '/' : '/' + k.replace(/index\.html$/, ''), html: v }));
    const bad = pages.filter((p) => hiddenButReachable(p.html)).map((p) => p.path);
    ok(`C [${slug}] ${how}: no page hides a part a keyboard can reach (${pages.length} pages)`, pages.length > 10 && bad.length === 0, bad.join(' '));
    const items = run(pages);
    const noidx = items.filter((i) => i.type === 'seo.noindex').map((i) => i.resource);
    ok(`C [${slug}] ${how}: no page is reported hidden from Google`, noidx.length === 0, JSON.stringify(noidx));
    ok(`C [${slug}] ${how}: the three pages are still kept out of search`, ['thanks/index.html', 'not-sent/index.html', 'search/index.html'].every((k) => /<meta name="robots" content="noindex">/.test(String(files[k] || ''))));
  }
}

console.log(`\n════ BUILDER ITEM 591, THE SITE CHECK: ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
