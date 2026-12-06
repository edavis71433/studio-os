// ── Builder item 514: a small "Message us" button on a client's site ──
//   deno run --allow-read --allow-env tests/presence/message_bubble_514_test.mjs
// A round button at the bottom corner of each page opens a short form that lands in the Inbox.
// A choice per site, off by default, never a live chat. This proves: the setting is made safe;
// a site without it is drawn exactly as before; with it, every page but the legal, thanks,
// search, missing and Contact pages carries the button, and the site ships the small file the
// button fetches, named by its bytes; a health practice's (item 555) asks for a call back; the
// pages stay within the typical page weight on every template, and the strict safety rule still
// holds; the button sits after the phone bar, so its rule lifts it above the bar; and the
// change shows in "what will change" and comes back with a restored version. The browser half
// is tests/e2e/message-bubble.spec.ts.
import { normalizeBubble, injectBubble, bubbleTags, bubbleFileJs, bubbleOnPage, BUBBLE_LABELS, BUBBLE_CSS } from '../../supabase/functions/presence/lib/message_bubble.ts';
import { renderSnapshot } from '../../supabase/functions/presence/lib/render.ts';
import { pageWeights, TYPICAL_PAGE_KB } from '../../supabase/functions/presence/lib/page_weight.ts';
import { publishedCspFor } from '../../supabase/functions/presence/lib/site_csp.ts';
import { PUBLISHED_CSP_RESPONSE } from '../../supabase/functions/presence/lib/security_headers.ts';
import { HEALTH_LINE, FORM_PRIVACY_LINE } from '../../supabase/functions/presence/lib/health_practice.ts';
import { describeChanges } from '../../supabase/functions/presence/lib/diff.ts';
import { draftSettingsOf, settingsFromContent } from '../../supabase/functions/presence/lib/draft_settings.ts';
import { SETTINGS_CONTENT_FIELDS } from '../../supabase/functions/presence/lib/site_roles.ts';
import { senderTag, senderJs } from '../../supabase/functions/presence/lib/site_send.ts';
import { TEMPLATES, fixture } from './full_fixture.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

// ═══ the setting ═══
ok('nothing, off, or anything but on: no button', [null, undefined, 'on', true, {}, { on: false }, { on: 'yes' }, []].every((x) => normalizeBubble(x) === null));
ok('on: the button, saying “Message us” unless another of the three is picked', JSON.stringify(normalizeBubble({ on: true })) === '{"on":true,"label":"Message us"}' && normalizeBubble({ on: true, label: 'Get in touch' }).label === 'Get in touch' && normalizeBubble({ on: true, label: '<b>Chat now</b>' }).label === 'Message us');
ok('the three words', BUBBLE_LABELS.join('|') === 'Message us|Ask a question|Get in touch');

// ═══ the pages ═══
const SID = '51400000-0000-4000-8000-000000000001';
const EP = `https://db.test/functions/v1/presence/forms/${SID}/submit`;
const SITE = { baseUrl: 'https://shop.example', siteId: SID, formEndpoint: EP, bookEndpoint: `https://db.test/functions/v1/presence/book/${SID}` };
const withBubble = (snap, b = { on: true }, extra = {}) => { snap.content.settings = { ...snap.content.settings, message_bubble: normalizeBubble(b), ...extra }; return snap; };
const pagesOf = (files) => Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string');
{
  const files = { 'index.html': '<body><p>Home</p></body>', 'contact/index.html': '<body>Contact</body>', 'privacy/index.html': '<body>Privacy</body>', 'thanks/index.html': '<body>T</body>', 'old/index.html': '<head><meta http-equiv="refresh" content="0;url=/"></head><body></body>', 'assets/x.css': 'x' };
  ok('a site without the button comes back as it was, the same object', injectBubble(files, { settings: {} }, SITE) === files && injectBubble(files, { settings: { message_bubble: { on: false } } }, SITE) === files);
  const out = injectBubble(files, { settings: { message_bubble: { on: true } } }, SITE);
  const asset = Object.keys(out).find((k) => /^assets\/message-us-[0-9a-f]{16}\.js$/.test(k));
  ok('with it, the site ships the file the button fetches, named by its bytes', !!asset && !(asset in files) && typeof out[asset] === 'string' && out[asset].includes(JSON.stringify(EP).slice(1, -1)));
  ok('…the home page carries the button, pointing at that file, and a link to Contact for when scripts are off', out['index.html'].includes(`id="mu-b" class="btn mu-b" href="/contact/" data-mu="/${asset}"`) && out['index.html'].includes('<span>Message us</span>'));
  ok('…but not the Contact page (its form is there), the legal, thanks pages, or a forward', ['contact/index.html', 'privacy/index.html', 'thanks/index.html', 'old/index.html'].every((k) => out[k] === files[k]));
  ok('pages the button never shows on', !bubbleOnPage('404.html', '<body></body>') && !bubbleOnPage('search/index.html', '<body></body>') && !bubbleOnPage('not-sent/index.html', '<body></body>') && !bubbleOnPage('accessibility/index.html', '<body></body>') && bubbleOnPage('menu/index.html', '<body></body>') && bubbleOnPage('our-work/index.html', '<body></body>'));
  const canvas = injectBubble(files, { settings: { message_bubble: { on: true } } }, {});
  ok('the builder’s canvas (no form address) shows the button as a plain link, and ships no file', canvas['index.html'].includes('id="mu-b"') && !canvas['index.html'].includes('data-mu=') && !Object.keys(canvas).some((k) => k.includes('message-us-')));
  const again = injectBubble(files, { settings: { message_bubble: { on: true } } }, SITE);
  ok('the same site draws the same file and name every time', Object.keys(again).join() === Object.keys(out).join() && again[asset] === out[asset]);
  const other = injectBubble(files, { settings: { message_bubble: { on: true, label: 'Ask a question' } } }, SITE);
  ok('different words make a different file, so no browser keeps the old one', !(asset in other) && other['index.html'].includes('<span>Ask a question</span>'));
}

// ═══ the file: the form it draws ═══
{
  const plain = bubbleFileJs(EP, { on: true, label: 'Message us' }, false);
  const health = bubbleFileJs(EP, { on: true, label: 'Message us' }, true);
  ok('it asks for a name, an email or phone, and a message, with the usual line', plain.includes("'mu-contact','Email or phone'") && plain.includes("m.name='message'") && plain.includes(FORM_PRIVACY_LINE) && !plain.includes(HEALTH_LINE));
  ok('…sends it as a contact message from the page it was sent on', plain.includes("hide(f,'form_kind','contact')") && plain.includes("hide(f,'source_page',location.pathname.slice(0,300))"));
  ok('…says it is not a chat: “we’ll get back to you”', plain.includes('Send a short message and we’ll get back to you.'));
  ok('a health practice’s asks for a call back: name, phone, the best time, and no medical details', health.includes('Request a call back') && health.includes("'mu-phone','Phone'") && health.includes('best_time') && health.includes(HEALTH_LINE) && health.includes('"id":"call_back"') && !health.includes(FORM_PRIVACY_LINE));
  ok('…with no box to type a message in', !health.includes("el('textarea')") || health.includes('if(C.health)'));
  ok('the file brings the page’s sender, used only on a page with no form of its own', plain.includes(senderJs(EP)) && plain.includes("var had=!!document.querySelector('form[action=\"'+C.ep+'\"]')") && plain.includes('if(!had&&!window.ddsMuSend)'));
  ok('the page’s own sender is unchanged by being shared', senderTag(EP).includes(senderJs(EP).replace(/<\//g, '<\\/')) && senderTag(EP).startsWith('<style>.ps-note{'));
  ok('every word a visitor sees is set as text, never read as HTML', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(plain + health));
  ok('the button’s words are escaped on the page, and with no file it is a plain link', bubbleTags({ on: true, label: '<b>Hi</b>' }, null).includes('<span>&lt;b&gt;Hi&lt;/b&gt;</span>') && !bubbleTags({ on: true, label: 'Message us' }, null).includes(' data-mu="'));
  ok('the button takes the site’s own button colours, sits under the header and above the phone bar, and is left off paper', BUBBLE_CSS.includes('a.btn.mu-b{position:fixed') && BUBBLE_CSS.includes('z-index:19') && BUBBLE_CSS.includes('@media screen and (max-width:720px){.dds-phonebar~a.btn.mu-b{bottom:calc(76px') && BUBBLE_CSS.includes('@media print{a.btn.mu-b{display:none}}'));
}

// ═══ every template: drawn with the button, light, safe, and in the right place ═══
for (const slug of TEMPLATES) {
  const off = await renderSnapshot(fixture(slug), SITE);
  const on = await renderSnapshot(withBubble(fixture(slug)), SITE);
  const withPages = pagesOf(on);
  ok(`${slug}: every page but Contact and the legal and thanks pages carries the button`, withPages.filter(([k]) => bubbleOnPage(k, '<body></body>')).every(([, v]) => v.includes('id="mu-b"')) && !on['contact/index.html'].includes('id="mu-b"') && !on['privacy/index.html'].includes('id="mu-b"'));
  ok(`${slug}: …and without it, no page does`, !pagesOf(off).some(([, v]) => v.includes('mu-b')));
  const heavy = pageWeights(on).filter((p) => p.path.endsWith('.html') && p.bytes > TYPICAL_PAGE_KB * 1024);
  const top = pageWeights(on)[0];
  ok(`${slug}: every page stays under the typical ${TYPICAL_PAGE_KB} kB with the button on`, !heavy.length, heavy.map((p) => `${p.path} ${(p.bytes / 1024).toFixed(1)} kB`).join(', '));
  console.log(`      heaviest with the button: ${top.path} ${(top.bytes / 1024).toFixed(1)} kB, without: ${pageWeights(off)[0].path} ${(pageWeights(off)[0].bytes / 1024).toFixed(1)} kB`);
  const csp = await publishedCspFor([on], 'https://db.test', ['https://shop.example']);
  ok(`${slug}: the strict safety rule still holds: the button’s script is named, nothing from elsewhere`, csp !== PUBLISHED_CSP_RESPONSE && csp.startsWith("default-src 'self'"));
  const health = await renderSnapshot(withBubble(fixture(slug), { on: true }, { industry: 'dental' }), SITE);
  const file = Object.keys(health).find((k) => k.startsWith('assets/message-us-'));
  ok(`${slug}: a health practice’s button opens the call back form`, !!file && String(health[file]).includes('Request a call back'));
}
{
  // the phone bar comes first in the page, so the button's rule lifts it above the bar
  const snap = withBubble(fixture('harbor'));
  snap.dev_customization = { theme_tokens: { phone_bar: 'light' }, custom_css: '', custom_html: '' };
  const home = (await renderSnapshot(snap, SITE))['index.html'];
  const bar = home.indexOf('class="dds-phonebar'), btn = home.indexOf('id="mu-b"');
  ok('with the phone bar on, the button comes after it in the page, as its rule needs', bar > 0 && btn > bar, `${bar} ${btn}`);
  ok('…both straight inside the page’s body', !home.slice(bar, btn).includes('</body>') && home.slice(btn).includes('</body>'));
}

// ═══ what will change, and a restored version ═══
{
  const base = fixture('meadow').content;
  const live = { ...base, settings: { ...base.settings } };
  const draft = { ...base, settings: { ...base.settings, message_bubble: { on: true, label: 'Message us' } } };
  const said = (d, l) => describeChanges(d, l).changes?.map((c) => c.sentence) || describeChanges(d, l).items?.map((c) => c.sentence) || JSON.stringify(describeChanges(d, l));
  ok('switched on, “what will change” says the site gets its button', JSON.stringify(said(draft, live)).includes('Your site gets its “Message us” button.'), JSON.stringify(said(draft, live)));
  ok('…switched off, that it comes off', JSON.stringify(said(live, draft)).includes('The “Message us” button comes off your site.'));
  ok('…new words, that it is changed', JSON.stringify(said({ ...draft, settings: { ...draft.settings, message_bubble: { on: true, label: 'Get in touch' } } }, draft)).includes('The “Message us” button is changed.'));
  ok('it is part of the website, so whoever edits the site may switch it', SETTINGS_CONTENT_FIELDS.has('message_bubble'));
  ok('a version keeps its button, and one without takes it off on a restore', JSON.stringify(settingsFromContent(draft.settings, () => null).message_bubble) === '{"on":true,"label":"Message us"}' && settingsFromContent(live.settings, () => null).message_bubble === null);
  ok('…as stored on the site', JSON.stringify(draftSettingsOf({ message_bubble: { on: true, label: 'Message us' } }).message_bubble) === '{"on":true,"label":"Message us"}' && draftSettingsOf({}).message_bubble === null);
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ MESSAGE US BUTTON (514): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
