// ── Footer and privacy words (builder item 529) ──────────────────────────────────────────────────
//   deno run --allow-read --allow-env --allow-net tests/presence/footer_privacy_529_test.mjs
// Nowhere on every page was there room for a contractor's licence number, a law office's disclaimer or
// a link to a Terms page; the copyright line had no year; the privacy page was fixed text a business
// could neither add to nor swap for its own page. Now (migration 0645) a site has one line of its own
// at the foot of every page, up to three links beside Privacy and Accessibility, the year, its own words
// under the written privacy text, and its own privacy page elsewhere in that text's place.
//   A  the addresses a link may have, and the sentences that say why one can't be saved
//   B  the save: plain sentences, each naming the link; who may save them; before APPLY-0645
//   C  the drawing: escaped, the year in the business's time zone, only links the site can use
//   D  the owner's own privacy page elsewhere: the footer opens it, /privacy/ forwards there
//   E  the publish check names a bad link; a link to a page the site doesn't have is said and left out
//   F  the snapshot, a restore, and what Publish says changes
// Drawn with the real renderer from the Harbor fixture. Every business and address here is made up.
import { pinClock } from './clock.mjs';
import { installFakePostgrest } from './fake_pgrst.mjs';
const restoreClock = pinClock('2026-12-20T12:00:00Z');
const db = installFakePostgrest({ unique: { presence_settings: [['site_id']] } });   // before the first import of the code under test

const P = '../../supabase/functions/presence';
const W = await import(`${P}/lib/footer_words.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { addPublishStops } = await import(`${P}/lib/publish_stops.ts`);
const { ownFooterWords } = await import(`${P}/lib/serializer.ts`);
const { settingsFromContent, draftSettingsOf } = await import(`${P}/lib/draft_settings.ts`);
const { describeChanges } = await import(`${P}/lib/diff.ts`);
const { contentWriteNeeds, SETTINGS_CONTENT_FIELDS } = await import(`${P}/lib/site_roles.ts`);
const { memberWriteGate } = await import(`${P}/routes/workspace.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { svc } = await import(`${P}/lib/db.ts`);

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const fx = JSON.parse(Deno.readTextFileSync(new URL(`${P}/templates/harbor/1.0.0/fixture.json`, import.meta.url)));
const snap = (edit = (c) => c, at = '2026-12-20T12:00:00Z') => ({ content: edit(structuredClone(fx.content)), content_contract_version: fx.content_contract_version, template_slug: 'harbor', template_version: '1.0.0', created_at: at, dev_customization: null });
const draw = (edit, at) => renderSnapshot(snap(edit, at), { baseUrl: 'https://copper.example', formEndpoint: 'https://fn.example/functions/v1/presence/forms/submit' });
const withWords = (footer = {}, privacy = null) => (c) => { c.settings = { ...(c.settings || {}), footer: { hours: true, social: true, ...footer }, ...(privacy ? { privacy } : {}) }; return c; };
const footOf = (html) => { const s = String(html); const a = s.indexOf('<footer class="site">'); return s.slice(a, s.indexOf('</footer>', a)); };
const css = (files) => String(Object.entries(files).find(([k]) => k.startsWith('assets/site-') && k.endsWith('.css'))?.[1] || '');

// ═══ A: the addresses a link may have ═══
{
  ok('A1: a page of the site is kept, and one typed without its last slash or in capitals gets the site\'s own form',
    W.linkHref('/') === '/' && W.linkHref('/terms/') === '/terms/' && W.linkHref(' /terms ') === '/terms/' && W.linkHref('/Our-Terms') === '/our-terms/' && W.linkHref('/about/#team') === '/about/#team' && W.linkHref('/about#team') === '/about/#team' && W.linkHref('/a/b') === '/a/b/');
  ok('A2: an https address is kept as typed',
    W.linkHref('https://law.example/terms?x=1#top') === 'https://law.example/terms?x=1#top' && W.linkHref('HTTPS://law.example/') === 'https://law.example/');
  const refused = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'http://insecure.example', '//evil.example', 'mailto:a@b.example', 'tel:+15550100', 'about-us', 'https://law.example/a b', 'https://law.example/"onmouseover="x', 'https://user:pw@law.example/', 'https://localhost/', 'https://10.0.0.1/', '/terms.html', '/../etc', 'https://' + 'a'.repeat(500) + '.example'];
  ok('A3: anything else is no address: javascript:, data:, http:, //, an email, a phone, a loose word, spaces or quotes, a sign-in part, a bare host or number, a file, too long',
    refused.every((v) => W.linkHref(v) === ''), refused.filter((v) => W.linkHref(v) !== '').join(' | '));
  ok('A4: a link with no words, or no address, or an address the site can\'t use, is refused with a sentence naming it',
    W.footerLinkProblem({ label: '', href: '/terms/' }) === 'Give each footer link its words, like “Terms”.'
    && W.footerLinkProblem({ label: 'Terms', href: '' }) === 'The link “Terms” needs an address: one of your pages, or one that starts with https://.'
    && W.footerLinkProblem({ label: 'Terms', href: 'javascript:alert(1)' }) === 'The link “Terms” can’t go to “javascript:alert(1)”. Use one of your pages, or an address that starts with https://.'
    && W.footerLinkProblem({ label: 'x'.repeat(41), href: '/' }).includes('Keep them to 40 characters')
    && W.footerLinkProblem({ label: 'Terms', href: '/terms/' }) === null);
  const four = [1, 2, 3, 4].map((n) => ({ label: `L${n}`, href: '/' }));
  ok('A5: three links at most; none is null; each kept as the site writes it',
    W.cleanFooterLinks(four).problem === 'Your footer holds 3 links at most. Take one out, then save again.'
    && same(W.cleanFooterLinks(null), { links: null, problem: null }) && same(W.cleanFooterLinks([]), { links: null, problem: null })
    && same(W.cleanFooterLinks([{ label: '  Our   terms ', href: '/Terms' }]).links, [{ label: 'Our terms', href: '/terms/' }]));
  ok('A6: the own privacy page elsewhere is https only; one of the site\'s pages is picked from the list instead',
    same(W.cleanPrivacyUrl('https://law.example/privacy'), { url: 'https://law.example/privacy', problem: null }) && same(W.cleanPrivacyUrl(''), { url: '', problem: null })
    && W.cleanPrivacyUrl('/our-privacy/').problem === 'To use one of your own pages, pick it from the list of your pages.'
    && W.cleanPrivacyUrl('http://law.example/privacy').problem.startsWith('Your own privacy page’s address has to start with https://'));
  ok('A7: one line is one line; own words keep their paragraphs and lose control characters',
    W.oneLine(' CSLB\n#1012345\t ok ') === 'CSLB #1012345 ok' && W.ownParagraphs('One\r\n\r\n\r\n\r\nTwo  words\u0007\nthree ') === 'One\n\nTwo words \nthree'.replace(' \n', '\n'));
}

// ═══ B: the save ═══
const SITE = '52952952-9529-4529-8529-529529529529';
const OWNER = { kind: 'client', userId: 'u1', email: 'owner@copper.example', role: 'owner', jwt: 'jwt', tenantId: null, requestId: 't' };
db.tables.presence_settings = [{ site_id: SITE, footer_line: '', footer_links: null, privacy_words: '', privacy_url: '' }];
const put = async (body) => { const r = await handleSettings(new Request('https://fn.test/settings', { method: 'PUT', body: JSON.stringify(body) }), svc, { id: SITE }, OWNER, {}); return { status: r.status, body: await r.json().catch(() => null) }; };
const row = () => db.tables.presence_settings.find((r) => r.site_id === SITE) || {};
{
  const bad = await put({ footer_links: [{ label: 'Terms', href: 'javascript:alert(1)' }] });
  ok('B1: a link the site can\'t use isn\'t saved, and the answer names it in plain words',
    bad.status === 422 && bad.body?.message === 'The link “Terms” can’t go to “javascript:alert(1)”. Use one of your pages, or an address that starts with https://.' && row().footer_links === null, JSON.stringify(bad));
  const data = await put({ footer_links: [{ label: 'Terms', href: 'data:text/html,x' }, { label: 'Warranty', href: 'https://warranty.example/terms' }] });
  ok('B2: …data: too, and nothing of that save is kept', data.status === 422 && row().footer_links === null);
  const good = await put({ footer_line: '  Licensed and insured.\nCSLB #1012345 ', footer_links: [{ label: 'Terms', href: '/Terms' }, { label: 'Warranty', href: 'https://warranty.example/terms' }], privacy_words: 'We follow California law.\r\n\r\n\r\nAsk us anything.' });
  ok('B3: good ones are saved as the site keeps them: the line on one line, a page\'s address in its own form, paragraphs kept',
    good.status === 200 && row().footer_line === 'Licensed and insured. CSLB #1012345' && same(row().footer_links, [{ label: 'Terms', href: '/terms/' }, { label: 'Warranty', href: 'https://warranty.example/terms' }]) && row().privacy_words === 'We follow California law.\n\nAsk us anything.', JSON.stringify(good));
  const long = await put({ footer_line: 'x'.repeat(141) });
  ok('B4: a line longer than one line holds is refused with its length', long.status === 422 && long.body?.message === 'Your footer line is 141 characters. Keep it to 140, about one line.' && row().footer_line === 'Licensed and insured. CSLB #1012345', JSON.stringify(long));
  const words = await put({ privacy_words: 'y'.repeat(4001) });
  ok('B5: own words past 4,000 characters are refused the same way', words.status === 422 && words.body?.message === 'Your own words for the privacy page are 4,001 characters. Keep them to 4,000.');
  const http = await put({ privacy_url: 'http://law.example/privacy' });
  ok('B6: an own privacy page that isn\'t https is refused', http.status === 422 && row().privacy_url === '' && http.body?.message.startsWith('Your own privacy page’s address has to start with https://'));
  const url = await put({ privacy_url: 'https://law.example/privacy' });
  ok('B7: an https one is saved; an empty one clears it', url.status === 200 && row().privacy_url === 'https://law.example/privacy' && (await put({ privacy_url: '' })).status === 200 && row().privacy_url === '');
  const none = await put({ footer_links: [] });
  ok('B8: no links is none', none.status === 200 && row().footer_links === null);
  const self = await handleSettings(new Request('https://fn.test/settings', { method: 'PUT', body: JSON.stringify({ privacy_url: 'https://www.copper.example/privacy/' }) }), svc, { id: SITE, custom_domain: 'copper.example' }, OWNER, {});
  const selfBody = await self.json().catch(() => null);
  ok('B8b: an own page "elsewhere" on this very website is refused: it is one of its own pages, picked from the list',
    self.status === 422 && selfBody?.message === 'That address is on this website. To use one of your own pages, pick it from the list of your pages.' && row().privacy_url === '', JSON.stringify(selfBody));

  // who: the same as the business details (PUT /identity needs edit); a Reviewer can't
  ok('B9: the four are the website\'s content, so a save of them needs edit, as Business details does',
    ['footer_line', 'footer_links', 'privacy_words', 'privacy_url'].every((f) => SETTINGS_CONTENT_FIELDS.has(f)) && contentWriteNeeds('/settings', 'PUT', ['footer_line', 'footer_links', 'privacy_words', 'privacy_url']) === 'edit' && contentWriteNeeds('/identity', 'PUT') === 'edit');
  const gate = async (role) => memberWriteGate(new Request('https://fn.test/settings', { method: 'PUT', body: JSON.stringify({ footer_line: 'x', privacy_url: '' }) }), '/settings', 'PUT', { role, site_id: SITE, can_publish: false }, {});
  const seats = { business_owner: await gate('business_owner'), business_staff: await gate('business_staff'), designer: await gate('designer'), client_reviewer: await gate('client_reviewer') };
  ok('B10: a co-owner, staff and a Designer may change them, as they may the business details; a Reviewer may not',
    seats.business_owner === null && seats.business_staff === null && seats.designer === null && seats.client_reviewer?.status === 403);

  // before APPLY-0645 the settings read steps down past the four columns, as before every pack
  const before = async (path) => (/footer_line|privacy_url/.test(path) ? { ok: false, status: 400, json: { code: '42703' } } : { ok: true, status: 200, json: [{ site_id: SITE, footer_hours: true }] });
  const r = await handleSettings(new Request('https://fn.test/settings'), before, { id: SITE }, OWNER, {});
  const d = r.status === 200 ? (await r.json()).data || {} : {};
  ok('B11: before APPLY-0645 the settings still read, without the columns (the card stays hidden)', r.status === 200 && !('footer_line' in d) && d.footer_hours === true);
}

// ═══ C: the drawing ═══
const LINKS = [{ label: 'Terms', href: '/about/' }, { label: 'Warranty', href: 'https://warranty.example/terms' }, { label: 'Gone', href: '/terms/' }];
{
  const files = await draw(withWords({ line: 'Licensed & insured. <b>CSLB</b> #1012345', links: LINKS }, { words: 'We follow California law.\n\nCall us & ask <anything>.\nWe answer.' }));
  const home = footOf(files['index.html']);
  ok('C1: every page\'s footer has the owner\'s line, escaped, above the copyright line',
    ['index.html', 'contact/index.html', 'privacy/index.html', '404.html'].every((f) => footOf(files[f]).includes('<p class="foot-line">Licensed &amp; insured. &lt;b&gt;CSLB&lt;/b&gt; #1012345</p>')) && home.indexOf('foot-line') < home.indexOf('<div class="credit">'));
  ok('C2: the copyright line has the year, in a mark of its own that the site\'s script keeps current (builder item 838)',
    home.includes('<span>© <span class="credit-year">2026</span> Copper Line Plumbing</span>'), home.slice(home.indexOf('<div class="credit">'), home.indexOf('<div class="credit">') + 200));
  ok('C3: the owner\'s links follow Privacy and Accessibility; another website\'s opens without handing it this page',
    home.includes('<a href="/privacy/">Privacy</a> · <a href="/accessibility/">Accessibility</a> · <a href="/about/">Terms</a> · <a href="https://warranty.example/terms" rel="noopener">Warranty</a></span>'), home.slice(home.indexOf('<div class="credit">')));
  ok('C4: a link to a page the site doesn\'t have is left out', !home.includes('Gone') && !home.includes('/terms/'));
  const priv = String(files['privacy/index.html']);
  const at = priv.indexOf('<h2>Your choices</h2>');
  ok('C5: the privacy page ends with the owner\'s own words, under everything it says, escaped, as paragraphs',
    at > 0 && priv.indexOf('<h2>Our own words</h2>\n<p>We follow California law.</p>\n<p>Call us &amp; ask &lt;anything&gt;.<br>We answer.</p>') > at, priv.slice(at, at + 500));
  ok('C6: the line\'s rule rides on a site that has one', css(files).includes('footer.site .foot-line{'));
  const hostile = await draw(withWords({ line: '"><script>alert(1)</script>', links: [{ label: '<img src=x onerror=alert(1)>', href: 'javascript:alert(1)' }, { label: 'x" onclick="alert(1)', href: '/about/' }] }, { words: '<script>alert(1)</script>', url: 'javascript:alert(1)' }));
  const all = Object.entries(hostile).filter(([k]) => k.endsWith('.html')).map(([, v]) => String(v)).join('\n');
  ok('C7: nothing the owner types becomes markup or a script, anywhere on the site',
    !all.includes('<script>alert(1)') && !all.includes('javascript:') && !all.includes('<img src=x') && !/onclick="alert/.test(all) && all.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && all.includes('x&quot; onclick=&quot;alert(1)'));
  const plain = await draw();
  const p0 = footOf(plain['index.html']);
  ok('C8: a site without them draws its footer as before, with the year, and no rule for a line',
    p0.includes('<div class="credit"><span>© <span class="credit-year">2026</span> Copper Line Plumbing</span><span><a href="/privacy/">Privacy</a> · <a href="/accessibility/">Accessibility</a></span>') && !p0.includes('foot-line') && !css(plain).includes('.foot-line') && !String(plain['privacy/index.html']).includes('Our own words'));
  const ny = await draw(undefined, '2027-01-01T05:00:00Z');
  ok('C9: the year is the publish\'s, in the business\'s own time zone (still Dec 31 in Los Angeles)', footOf(ny['index.html']).includes('© <span class="credit-year">2026</span> Copper Line Plumbing') && W.publishYear('2027-01-01T05:00:00Z', 'Asia/Tokyo') === '2027' && W.publishYear('2027-01-01T05:00:00Z', 'Not/AZone') === '2027' && W.publishYear('soon') === '');
}

// ═══ D: the owner's own privacy page elsewhere ═══
{
  const files = await draw(withWords({}, { url: 'https://law.example/privacy', words: 'Not used while their own page is.' }));
  const home = footOf(files['index.html']);
  ok('D1: the footer\'s Privacy link opens the owner\'s page', home.includes('<a href="https://law.example/privacy" rel="noopener">Privacy</a> · <a href="/accessibility/">Accessibility</a>'));
  ok('D2: the written page isn\'t published, and isn\'t in the sitemap', !('privacy/index.html' in files) && !String(files['sitemap.xml']).includes('/privacy/') && String(files['sitemap.xml']).includes('/accessibility/'));
  ok('D3: /privacy/ forwards there, first, so an old link or the cookie notice\'s still finds a privacy page', String(files['_redirects']).split('\n')[0] === '/privacy/  https://law.example/privacy  301!', JSON.stringify(files['_redirects']));
  const stand = await draw((c) => { withWords({}, { url: 'https://law.example/privacy' })(c); c.settings.pages = [{ slug: 'our-privacy', title: 'Our privacy', serves: 'privacy', blocks: [{ type: 'richtext', title: 'Privacy', body: 'Ours.' }], blocks_src: [0] }]; return c; });
  ok('D4: with a page of the site also standing in, the page elsewhere wins: nothing is drawn at /privacy/, and the page keeps its own address', !('privacy/index.html' in stand) && 'our-privacy/index.html' in stand);
  const site = await draw((c) => { c.settings.pages = [{ slug: 'our-privacy', title: 'Our privacy', serves: 'privacy', blocks: [{ type: 'richtext', title: 'Privacy', body: 'Ours, word for word.' }], blocks_src: [0] }]; return c; });
  ok('D5: one of the site\'s own pages in its place still shows at /privacy/ (item 623), where the footer\'s link goes', String(site['privacy/index.html']).includes('Ours, word for word.') && footOf(site['index.html']).includes('<a href="/privacy/">Privacy</a>'));
  const bad = await draw(withWords({}, { url: 'javascript:alert(1)' }));
  ok('D6: an own page that isn\'t https is never linked: the written page stays', 'privacy/index.html' in bad && footOf(bad['index.html']).includes('<a href="/privacy/">Privacy</a>') && !String(bad['_redirects']).includes('javascript'));
  const loop = await draw(withWords({}, { url: 'https://www.copper.example/privacy/' }));
  ok('D7: an own page "elsewhere" on the site itself never forwards /privacy/ to itself: the written page stays',
    'privacy/index.html' in loop && !String(loop['_redirects']).includes('/privacy/  https') && footOf(loop['index.html']).includes('<a href="/privacy/">Privacy</a>'));
  const part = await draw(withWords({}, { url: 'https://law.example/notices#privacy' }));
  // (review of PR 725) the address is a replacement text's words, so $& and $$ must not be read as its patterns
  const odd = 'https://example.com/privacy?x=$&y=$$z';
  const dollar = await draw(withWords({}, { url: odd }));
  ok('D9: a $ in the owner\'s own page is drawn exactly as escaped, on every page and in the forward',
    ['index.html', 'contact/index.html', '404.html'].every((f) => footOf(dollar[f]).includes('<a href="https://example.com/privacy?x=$&amp;y=$$z" rel="noopener">Privacy</a> · <a href="/accessibility/">Accessibility</a>')) && String(dollar['_redirects']).split('\n')[0] === `/privacy/  ${odd}  301!`,
    footOf(dollar['index.html']).slice(-260));
  ok('D8: the forward leaves out a #part; the footer\'s link keeps it', String(part['_redirects']).split('\n')[0] === '/privacy/  https://law.example/notices  301!' && footOf(part['index.html']).includes('<a href="https://law.example/notices#privacy" rel="noopener">Privacy</a>'));
}

// ═══ E: the publish check (Publish, its sheet, the content map and Health share it: lib/publish_stops.ts) ═══
{
  const check = (edit) => addPublishStops('52952952-9529-4529-8529-5295295295e0', snap(edit).content, [], { ok: true, blockers: [], warnings: [] });
  const okSite = await check(withWords({ line: 'CSLB #1012345', links: [{ label: 'Terms', href: '/about/' }, { label: 'Warranty', href: 'https://warranty.example/terms' }] }, { words: 'Ours too.' }));
  ok('E1: good words and links pass', !okSite.blockers.some((b) => b.field.startsWith('settings.footer_links') || b.field === 'settings.privacy_url') && !okSite.warnings.some((w) => w.field.startsWith('settings.footer_links')));
  const bad = await check(withWords({ links: [{ label: 'Terms', href: 'javascript:alert(1)' }] }));
  ok('E2: a link the site can\'t use stops the publish, and the check names it',
    bad.ok === false && bad.blockers.some((b) => b.field === 'settings.footer_links.0' && b.message === 'The link “Terms” can’t go to “javascript:alert(1)”. Use one of your pages, or an address that starts with https://. Change it in Business details, under Footer and privacy.'), JSON.stringify(bad.blockers));
  const gone = await check(withWords({ links: [{ label: 'Terms', href: '/terms/' }] }));
  ok('E3: a link to a page the site doesn\'t have doesn\'t stop it: the check names it and says it\'s left out',
    !gone.blockers.some((b) => b.field.startsWith('settings.footer_links')) && gone.warnings.some((w) => w.field === 'settings.footer_links.0' && w.message === 'The footer link “Terms” goes to /terms/, which isn’t a page on your site, so it’s left out of your footer. Change it in Business details, under Footer and privacy.'), JSON.stringify(gone.warnings));
  const page = await check((c) => { withWords({ links: [{ label: 'Terms', href: '/terms/#returns' }] })(c); c.settings.pages = [{ slug: 'terms', title: 'Terms', blocks: [{ type: 'richtext', title: 'Terms', body: 'Our terms.' }] }]; return c; });
  ok('E4: …and once the site has that page, the link is fine (a part of it too)', !page.warnings.some((w) => w.field.startsWith('settings.footer_links')));
  const away = await check(withWords({}, { url: 'http://law.example/privacy' }));
  ok('E5: an own privacy page that isn\'t https stops the publish, named', away.blockers.some((b) => b.field === 'settings.privacy_url' && b.message.startsWith('Your own privacy page is set to “http://law.example/privacy”')));
  // (review of PR 725) an own page's address that is this website now (a business sets example.com/privacy from its
  // old website, then that domain moves here): the drawing keeps the written page, and the check says so
  const HERE = ['copper.example', 'presence-529529529529.netlify.app'];
  const at = (edit, hosts = HERE) => addPublishStops('52952952-9529-4529-8529-5295295295e0', snap(edit).content, [], { ok: true, blockers: [], warnings: [] }, hosts);
  const NOTE = 'Your own privacy page’s address is on this website now, so your site shows the privacy page we write. Pick one of your pages in Business details, under Footer and privacy.';
  const here = await at(withWords({ links: [{ label: 'Privacy too', href: '/privacy/' }] }, { url: 'https://www.copper.example/privacy/' }));
  ok('E8: an own page on this website\'s own address is a note, not a stop, and /privacy/ is still a page a link can go to',
    here.ok === true && here.warnings.some((w) => w.field === 'settings.privacy_url' && w.message === NOTE) && !here.warnings.some((w) => w.field.startsWith('settings.footer_links')), JSON.stringify(here.warnings));
  const elsewhere = await at(withWords({}, { url: 'https://law.example/privacy' }));
  const netlify = await at(withWords({}, { url: 'https://presence-529529529529.netlify.app/privacy/' }));
  const own = await at((c) => { withWords({}, { url: 'https://copper.example/privacy/' })(c); c.settings.pages = [{ slug: 'our-privacy', title: 'Our privacy', serves: 'privacy', blocks: [] }]; return c; });
  ok('E9: the same check says nothing of an own page on another website; it does of the site\'s Netlify name; and nothing when one of the site\'s pages already stands in',
    !elsewhere.warnings.length && netlify.warnings.some((w) => w.message === NOTE) && !own.warnings.some((w) => w.message === NOTE), JSON.stringify([elsewhere.warnings, netlify.warnings, own.warnings]));
  const paths = W.sitePaths({ settings: { pages: [{ slug: 'team' }, { slug: 'secret', access: 'private' }, { slug: 'about-more', serves: 'about' }] }, faqs: [], posts: [{ slug: 'spring' }], redirects: [{ from_path: '/old-terms' }] }, '/services/');
  ok('E6: the pages a link may go to are the ones the site draws, and its forwards',
    ['/', '/about/', '/contact/', '/privacy/', '/accessibility/', '/services/', '/team/', '/updates/', '/updates/spring/', '/old-terms/'].every((p) => paths.has(p)) && !paths.has('/secret/') && !paths.has('/about-more/') && !paths.has('/faq/'));
  const none = await check(withWords({ line: 'CSLB #1012345' }, { words: 'Ours too.' }));
  ok('E7: a site with no links and no page of its own elsewhere has nothing to check', none.ok === true && none.blockers.length === 0 && none.warnings.length === 0);
}

// ═══ F: the snapshot, a restore, and what Publish says ═══
{
  ok('F1: the snapshot carries what was saved, only what is set (a site without them is unchanged)', same(ownFooterWords({ footer_line: '', footer_links: null, privacy_words: '', privacy_url: '' }), { footer: {}, privacy: {} })
    && same(ownFooterWords({ footer_line: ' CSLB ', footer_links: [{ label: 'Terms', href: '/terms/' }, 'junk', { label: 'A', href: '/' }, { label: 'B', href: '/' }, { label: 'C', href: '/' }], privacy_words: 'Ours.', privacy_url: 'https://law.example/privacy' }),
      { footer: { line: 'CSLB', links: [{ label: 'Terms', href: '/terms/' }, { label: 'A', href: '/' }, { label: 'B', href: '/' }] }, privacy: { privacy: { words: 'Ours.', url: 'https://law.example/privacy' } } }));
  const content = withWords({ line: 'CSLB #1012345', links: [{ label: 'Terms', href: '/about/' }] }, { words: 'Ours too.', url: 'https://law.example/privacy' })(structuredClone(fx.content));
  const back = settingsFromContent(content.settings, () => null);
  ok('F2: a version restored brings them back, and one without them clears them',
    back.footer_line === 'CSLB #1012345' && same(back.footer_links, [{ label: 'Terms', href: '/about/' }]) && back.privacy_words === 'Ours too.' && back.privacy_url === 'https://law.example/privacy'
    && (() => { const z = settingsFromContent({ ...fx.content.settings }, () => null); return z.footer_line === '' && z.footer_links === null && z.privacy_words === '' && z.privacy_url === ''; })());
  const d = draftSettingsOf(null);
  ok('F3: a site that never set them keeps their column defaults in a version', d.footer_line === '' && d.footer_links === null && d.privacy_words === '' && d.privacy_url === '');
  const said = (draft, live) => describeChanges({ ...fx.content, settings: { ...fx.content.settings, ...draft } }, { ...fx.content, settings: { ...fx.content.settings, ...live } }).changes.map((c) => c.sentence);
  const on = said({ footer: { hours: true, social: true, line: 'CSLB', links: [{ label: 'Terms', href: '/about/' }] }, privacy: { words: 'Ours.', url: 'https://law.example/privacy' } }, { footer: { hours: true, social: true } });
  ok('F4: Publish says what changes, in plain words',
    on.includes('Your footer’s own line changes.') && on.includes('Your footer’s own links change.') && on.includes('Privacy opens your own page; ours isn’t published.') && on.includes('Your own words on the privacy page change.'), on.join(' | '));
  const off = said({ footer: { hours: true, social: true } }, { footer: { hours: true, social: true, line: 'CSLB', links: [{ label: 'Terms', href: '/about/' }] }, privacy: { words: 'Ours.', url: 'https://law.example/privacy' } });
  ok('F5: …and when they come off', off.includes('Your footer’s own line is taken off.') && off.includes('Your footer’s own links are taken off.') && off.includes('Privacy opens the page we write for you again.') && off.includes('Your own words come off the privacy page.'), off.join(' | '));
  ok('F6: no em-dash in anything the owner reads from this item', ![...on, ...off, W.footerLinkProblem({ label: 'T', href: 'x:y' }), W.cleanPrivacyUrl('/x/').problem, W.cleanFooterLinks([1, 2, 3, 4]).problem].join(' ').includes('—'));
}

// ═══ G: the publish list (GET /changes) hears the site's own addresses ═══
{
  const { handleChanges } = await import(`${P}/routes/room.ts`);
  const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
  const site = { id: SITE, client_id: 'client-a', status: 'live', last_published_at: null, template_slug: 'harbor', template_version: '1.0.0', custom_domain: 'copper.example', netlify_site_id: 'nf1', edition: 'presence' };
  const listed = async (privacy_url) => {
    db.reset({
      presence_sites: [{ ...site }],
      presence_identity: [{ site_id: SITE, business_name: 'Copper Line', description: 'Plumbers in Glendale.', phone: '555-0100', email: 'hello@copper.example', social: {} }],
      presence_locations: [{ id: 'l1', site_id: SITE, address_line1: '1 Main St', city: 'Glendale', region: 'CA', postal_code: '91201', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
      presence_settings: [{ site_id: SITE, blocks: [], pages: [], privacy_url }],
      presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_media: [], presence_content_library: [], presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [],
    });
    return (await (await handleChanges({ ...site }, {})).json()).data?.warning_list || [];
  };
  const note = (l) => l.some((w) => w.field === 'settings.privacy_url' && w.message.startsWith('Your own privacy page’s address is on this website now'));
  const onIt = await listed('https://copper.example/privacy'), off = await listed('https://law.example/privacy');
  ok('G1: the publish list names an own page that is on this website now, and nothing when it is elsewhere', note(onIt) && !note(off), JSON.stringify(onIt.map((w) => w.field)));
}

restoreClock();
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) { console.log('FAILED:', failed.join(' | ')); Deno.exit(1); }
