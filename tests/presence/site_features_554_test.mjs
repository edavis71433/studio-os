// ── Builder item 554: small things a first client will ask for ──
//   deno run --allow-read --allow-write --allow-env --allow-net tests/presence/site_features_554_test.mjs [--update-fixtures]
// A form's upload box takes Word files (A); logos in the Trusted by strip can link (B); an event
// can repeat weekly (C); a gallery titled "From our Instagram" has a Follow button, its photos
// picked by hand, never a live feed (D); the studio can name an outside tool for one site, shown
// on a press, in that site's safety rule and privacy page (E); a client's own brand font can be
// uploaded and goes out with the site (F). The browser half is tests/e2e/site-features-554.spec.ts,
// which serves the page this test writes (--update-fixtures). Every name and address is made up.
import { installFakePostgrest } from './fake_pgrst.mjs';

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };
const db = installFakePostgrest();

const P = '../../supabase/functions/presence';
const { sniffType, DOCX, DOC, isWordType } = await import(`${P}/lib/form_files.ts`);
const { FILE_FIELD, validateFormValues, renderForm, normalizeFormDefinition } = await import(`${P}/lib/forms.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const SB = await import(`${P}/lib/site_blocks.ts`);
const { validateBlocks, resolveBlockMedia, unresolveBlockMedia, renderSiteBlocks, weekdayOf, followWords } = SB;
const T = await import(`${P}/lib/outside_tools.ts`);
const F = await import(`${P}/lib/own_fonts.ts`);
const { saveOwnFont } = await import(`${P}/lib/own_fonts_store.ts`);
const { publishedCspFor } = await import(`${P}/lib/site_csp.ts`);
const { PUBLISHED_CSP_RESPONSE } = await import(`${P}/lib/security_headers.ts`);
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { composeBlocks } = await import(`${P}/lib/serializer.ts`);
const { handleSettings } = await import(`${P}/routes/content.ts`);
const { fixture } = await import('./full_fixture.mjs');

const enc = (s) => new TextEncoder().encode(s);
const join = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
const ctx = (now) => ({ esc, attr, safeHref, ...(now ? { now } : {}) });
const pic = (id) => ({ alt: 'A logo', variants: { w400: `/img/l${id.slice(-4)}-400.webp` }, width: 400, height: 200 });
const id = (n) => `00000000-0000-4000-8000-0000000554${String(n).padStart(2, '0')}`;
const html = (blocks, now) => renderSiteBlocks(resolveBlockMedia(validateBlocks(blocks), pic), ctx(now)).map((r) => r.html).join('');

// ═══ A · Word files ═══
{
  const zip = (names) => join(enc('PK\u0003\u0004'), new Uint8Array(26), ...names.map((n) => enc(n + '\u0000')));
  const ole = (names) => join(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), new Uint8Array(512), ...names.map((n) => enc([...n].map((c) => c + '\u0000').join(''))));
  ok('a .docx (a zip holding word/document.xml) is a Word file', sniffType(zip(['[Content_Types].xml', 'word/document.xml'])) === DOCX);
  ok('…one with macros in it (a vbaProject part, a .docm) is refused', sniffType(zip(['word/document.xml', 'word/vbaProject.bin'])) === null);
  ok('…and any other zip is refused', sniffType(zip(['xl/workbook.xml'])) === null);
  ok('an old .doc (an OLE file holding a WordDocument stream) is a Word file', sniffType(ole(['Root Entry', 'WordDocument', '1Table'])) === DOC);
  ok('…one with a Macros or VBA store is refused, and so is another OLE file (a spreadsheet)', sniffType(ole(['WordDocument', 'Macros'])) === null && sniffType(ole(['WordDocument', '_VBA_PROJECT'])) === null && sniffType(ole(['Workbook'])) === null);
  ok('photos and PDFs are as before', sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0])) === 'image/jpeg' && sniffType(enc('%PDF-1.7')) === 'application/pdf' && isWordType(DOCX) && isWordType(DOC) && !isWordType('application/pdf'));
  ok('the upload box offers Word files, by kind and by name', FILE_FIELD.accept.includes(DOCX) && FILE_FIELD.accept.includes('application/msword') && FILE_FIELD.accept.includes('.docx') && FILE_FIELD.accept.includes('.doc'));
  const def = normalizeFormDefinition({ type: 'form', id: 'jobs', title: 'Send us your résumé', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'cv', label: 'Your résumé', type: 'file', required: true }] }).form;
  const send = (file) => validateFormValues(def, { email: 'sam@applicant.example', cv: file.name }, { cv: [file] });
  ok('a résumé form takes a .docx', send({ name: 'Sam CV.docx', size: 40_000, type: DOCX }).ok);
  ok('…an old .doc', send({ name: 'cv.doc', size: 40_000, type: DOC }).ok);
  ok('…and a Word file the computer named no kind for (its bytes decide when kept)', send({ name: 'cv.docx', size: 40_000, type: '' }).ok);
  const bad = send({ name: 'run-me.exe', size: 40_000, type: 'application/x-msdownload' });
  ok('anything else is refused in plain words', !bad.ok && bad.error === '“run-me.exe” isn’t a photo, a PDF or a Word file.', JSON.stringify(bad));
  const drawn = renderForm(def, { esc, attr, safeHref, formEndpoint: 'https://db.test/f' });
  ok('the box says what it takes', drawn.includes('Photos, PDFs or Word files: up to 3, 10 MB each.') && drawn.includes('.docx,.doc'));
}

// ═══ B · logos that link ═══
{
  const stored = validateBlocks([{ type: 'partners', title: 'Trusted by', image_ids: [id(1), 'junk', id(2), id(3)], links: ['https://www.bbb.org/us/ca/burbank/profile/example', 'https://drop.example', '', 'javascript:alert(1)'] }])[0];
  ok('each logo keeps its own link, in step with its picture; a junk picture takes its link with it', JSON.stringify(stored.image_ids) === JSON.stringify([id(1), id(2), id(3)]) && JSON.stringify(stored.links) === JSON.stringify(['https://www.bbb.org/us/ca/burbank/profile/example', '', 'javascript:alert(1)']));
  ok('a strip with no links keeps no list (as it was)', !('links' in validateBlocks([{ type: 'partners', image_ids: [id(1)], links: ['', ''] }])[0]));
  const out = html([stored]);
  ok('a logo with a link opens it', out.includes('<a href="https://www.bbb.org/us/ca/burbank/profile/example" rel="noopener"><picture>'));
  ok('…one without stays a picture, and an unsafe link is never drawn', (out.match(/<a /g) || []).length === 1 && !out.includes('javascript:'));
  const back = unresolveBlockMedia(resolveBlockMedia([stored], pic), (m) => m.variants.w400.replace(/^\/img\/l(\d+)-400\.webp$/, (_, d) => `00000000-0000-4000-8000-000000${d.padStart(6, '0')}`));
  ok('a section’s links come back as stored when it is saved again', JSON.stringify(back[0].links) === JSON.stringify(stored.links));
}

// ═══ C · events that repeat weekly ═══
{
  ok('the weekday of a date', weekdayOf('2026-12-08') === 'Tuesday' && weekdayOf('2026-12-06') === 'Sunday' && weekdayOf('nope') === '');
  const stored = validateBlocks([{ type: 'events', items: [
    { name: 'Trivia night', date: '2026-12-08', time: '19:00', repeat: 'weekly', detail: 'Teams of up to six.' },
    { name: 'Open house', date: '2026-12-01' },
    { name: 'Late opening', date: 'Every Friday', repeat: 'weekly' },
  ] }])[0];
  ok('weekly needs a real date to name its day', stored.items[0].repeat === 'weekly' && !('repeat' in stored.items[2]));
  const before = html([stored], '2026-12-05T18:00:00Z');
  ok('before its first night: “Every Tuesday”, from its first date', before.includes('Every Tuesday<span class="ev-time">from <time datetime="2026-12-08">Dec 8</time></span>') && before.includes('class="ev-when ev-weekly"'));
  const after = html([stored], '2027-02-20T18:00:00Z');
  ok('long after: still listed, “Every Tuesday” alone; a one-off night has come off', after.includes('Every Tuesday<span class="ev-time" data-dds-field="items.0.time">19:00</span>') && !after.includes('from <time') && !after.includes('Open house'));
  // builder item 773 (review Dec 13, 02 #11): Google needs an event's place, so an event without one is left
  // out of what Google reads; here the business's address is the place, as on a site with a shopfront
  const ld = renderSiteBlocks(resolveBlockMedia([stored], pic), { ...ctx('2026-12-05T18:00:00Z'), place: { name: 'The Corner Pub', address: '1 Main St, Burbank, CA' } })[0].ld;
  ok('with no place at all (a business that goes to its customers), the nights are left out of Google’s data', !renderSiteBlocks(resolveBlockMedia([stored], pic), ctx('2026-12-05T18:00:00Z'))[0].ld);
  const ev = ld.itemListElement.find((x) => x.item.name === 'Trivia night').item;
  ok('Google is told it repeats each week on Tuesdays, from its first date and time', ev.eventSchedule?.repeatFrequency === 'P1W' && ev.eventSchedule.byDay === 'https://schema.org/Tuesday' && ev.eventSchedule.startDate === '2026-12-08' && ev.eventSchedule.startTime === '19:00' && ev.startDate === '2026-12-08T19:00');
}

// ═══ D · "From our Instagram" ═══
{
  const stored = validateBlocks([{ type: 'gallery', title: 'From our Instagram', image_ids: [id(1), id(2)], follow: 'https://www.instagram.com/example.bakery/' }])[0];
  ok('a gallery keeps its Follow button’s link', stored.follow === 'https://www.instagram.com/example.bakery/');
  ok('…a secure address only', !('follow' in validateBlocks([{ type: 'gallery', image_ids: [id(1)], follow: 'http://instagram.com/x' }])[0]) && !('follow' in validateBlocks([{ type: 'gallery', image_ids: [id(1)], follow: 'javascript:alert(1)' }])[0]));
  const out = html([stored]);
  ok('the photos picked by hand, then a Follow button to the profile', out.includes('<h2 data-dds-field="title">From our Instagram</h2>') && out.endsWith('<p class="gal-follow"><a class="btn" href="https://www.instagram.com/example.bakery/" rel="noopener">Follow us on Instagram</a></p></section>') || out.includes('<p class="gal-follow"><a class="btn" href="https://www.instagram.com/example.bakery/" rel="noopener">Follow us on Instagram</a></p></section>'));
  ok('…and nothing loads from Instagram itself: no frame, no script, no picture from there', !/<(iframe|script)/.test(out) && !/src="https?:\/\/[^"]*instagram/.test(out));
  ok('the button names the network it goes to', followWords('https://instagram.com/x') === 'Follow us on Instagram' && followWords('https://m.facebook.com/x') === 'Follow us on Facebook' && followWords('https://www.tiktok.com/@x') === 'Follow us on TikTok' && followWords('https://example.com/x') === 'Follow us');
  ok('a gallery without one is as it was', !html([{ type: 'gallery', image_ids: [id(1)] }]).includes('gal-follow'));
}

// ═══ E · an outside tool the studio names ═══
const TOOLS = [{ name: 'Example Tables', url: 'https://tables.example.com/widget?venue=42' }, { name: 'Example Gives', url: 'https://gives.example.org/box' }];
{
  const n = T.normalizeTools([...TOOLS, { name: 'Bad', url: 'http://plain.example.com' }, { name: 'Numbers', url: 'https://10.0.0.1/x' }, { name: 'Secret', url: 'https://user:pw@tables.example.com/' }, { name: '', url: 'https://ok.example.com' }, { name: 'Example Tables', url: 'https://other.example.com/' }]);
  ok('a tool needs a name and a secure address with a real host name; ids stay unique', n.length === 3 && n.map((t) => t.id).join() === 'example-tables,example-gives,example-tables-2' && n.every((t) => t.url.startsWith('https://')));
  ok('six at most', T.normalizeTools(Array.from({ length: 9 }, (_, i) => ({ name: `Tool ${i}`, url: `https://t${i}.example.com/` }))).length === T.MAX_TOOLS && T.MAX_TOOLS === 6);
  ok('their origins, for the safety rule', JSON.stringify(T.toolOrigins(TOOLS)) === JSON.stringify(['https://gives.example.org', 'https://tables.example.com']));
  const stored = validateBlocks([{ type: 'tool', title: 'Book a table', name: 'Example Tables', url: TOOLS[0].url, intro: 'Tonight or later this week.', height: 'l' }, { type: 'tool', name: 'Nowhere', url: 'javascript:alert(1)' }]);
  ok('a section keeps the tool it was given; one with no good address is nothing', stored.length === 1 && stored[0].type === 'tool' && stored[0].height === 'l');
  const named = resolveBlockMedia(stored, pic, { tools: T.normalizeTools(TOOLS) }), gone = resolveBlockMedia(stored, pic, { tools: [] });
  ok('it draws while the studio names its tool for the site, and not once they take it off', named.length === 1 && gone.length === 0);
  const out = renderSiteBlocks(named, ctx())[0].html;
  ok('a button first, with what pressing it does and whose privacy rules apply', out.includes('<a class="btn" href="https://tables.example.com/widget?venue=42" rel="noopener" target="_blank" data-open="https://tables.example.com/widget?venue=42" data-from="Example Tables" data-dds-field="button">Open Example Tables</a>') && out.includes('Pressing it shows Example Tables here, from Example Tables’s own website.') && out.includes('<div class="tool-box tool-l">'));
  ok('…nothing of the tool loads before the press: no frame in the page', !out.includes('<iframe'));
  // builder item 290: one script a page does every press, whatever is on it (video_tools_290_test.mjs)
  const page = T.injectPress({ 'index.html': `<!doctype html><html><head></head><body>${out}${out}</body></html>` });
  ok('the press’s script names no address of its own (the button carries it), so the site’s rule can name it by its hash; one a page', page['index.html'].split(`<script>${T.PRESS_JS}</script>`).length === 2 && !/https?:\/\//.test(T.PRESS_JS) && T.PRESS_JS.includes("sandbox','allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox'"));
  const csp = await publishedCspFor([page], 'https://db.test', ['https://shop.example'], T.toolOrigins(TOOLS));
  ok('the site’s safety rule stays strict and lets a frame load only from a tool the studio names that a page here uses', csp !== PUBLISHED_CSP_RESPONSE && /frame-src https:\/\/tables\.example\.com(;|$)/.test(csp) && csp.includes("script-src 'self' 'sha256-"), csp);
  ok('…and a site the studio names none for has no frame rule (frames stay its own)', !(await publishedCspFor([page], 'https://db.test', [])).includes('frame-src'));
  // the privacy page names the tools a page can show
  const fx = fixture('meadow');
  const [home] = [composeBlocks([{ type: 'tool', title: 'Book a table', name: 'Example Tables', url: TOOLS[0].url }], () => null, pic, { tools: T.normalizeTools(TOOLS) })];
  fx.content.settings = { ...fx.content.settings, blocks: home.blocks, blocks_src: home.src, outside_tools: T.normalizeTools(TOOLS) };
  const files = await renderSnapshot(fx, { baseUrl: 'https://shop.example', formEndpoint: 'https://db.test/f' });
  ok('the privacy page names the tool and says nothing loads before the press', String(files['privacy/index.html']).includes('<h2>Tools from other companies</h2>') && String(files['privacy/index.html']).includes('Some pages here can show a tool from another company: Example Tables. Nothing from it loads until you press its button.'));
  ok('…a site without one says nothing of it', !String((await renderSnapshot(fixture('meadow'), { baseUrl: 'https://shop.example' }))['privacy/index.html']).includes('Tools from other companies'));
  // only the studio may name them
  const SID = '55400000-0000-4000-8000-000000000001';
  const put = (principal) => handleSettings(new Request('https://db.test/functions/v1/presence/settings', { method: 'PUT', body: JSON.stringify({ outside_tools: TOOLS }) }), () => { throw new Error('no read before the check'); }, { id: SID }, principal, {});
  const refused = await put({ kind: 'client', userId: 'u1', clientId: 'c1' });
  ok('an owner can’t name a tool: the studio names them', refused.status === 403 && (await refused.json()).message === 'Your studio names the outside tools this site may show. Ask them to add one.');
  // the browser page the spec serves
  const ROOT = new URL('../../', import.meta.url);
  const pageFx = fixture('business-classic');
  const blocks = composeBlocks([
    { type: 'tool', title: 'Book a table', name: 'Example Tables', url: TOOLS[0].url, intro: 'Tonight or later this week.' },
    { type: 'gallery', title: 'From our Instagram', image_ids: [id(1), id(2)], follow: 'https://www.instagram.com/example.bakery/' },
    { type: 'partners', title: 'Trusted by', image_ids: [id(3), id(4)], links: ['https://www.bbb.org/us/ca/burbank/profile/example', ''] },
    { type: 'events', title: 'What’s on', items: [{ name: 'Trivia night', date: '2026-12-08', time: '7pm', repeat: 'weekly' }] },
  ], () => null, (x) => ({ alt: 'A sample photo', variants: { w400: `/img/s${x.slice(-4)}-400.webp` }, width: 400, height: 300 }), { tools: T.normalizeTools(TOOLS) });
  pageFx.content.settings = { ...pageFx.content.settings, pages: [{ slug: 'features', title: 'Features', blocks: blocks.blocks, blocks_src: blocks.src }] };
  pageFx.created_at = '2026-12-05T18:00:00Z';
  const drawn = await renderSnapshot(pageFx, { baseUrl: 'https://shop.example' });
  const cssPath = Object.keys(drawn).find((k) => /^assets\/site-[0-9a-f]+\.css$/.test(k));
  const browser = String(drawn['features/index.html']).replace(`<link rel="stylesheet" href="/${cssPath}">`, () => `<style>${drawn[cssPath]}</style>`).replace(/<script src="\/assets\/site-[0-9a-f]+\.js" defer><\/script>\n?/, '');
  ok('the browser page carries the four sections and its stylesheet', ['block-tool', 'gal-follow', 'block-partners', 'ev-weekly'].every((c) => browser.includes(c)) && !browser.includes('/assets/site-'));
  const url = new URL('tests/e2e/fixtures/site-features-554/features.html', ROOT);
  if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(new URL('.', url), { recursive: true }); Deno.writeTextFileSync(url, browser); }
  let onDisk = ''; try { onDisk = Deno.readTextFileSync(url); } catch { /* missing */ }
  ok('browser fixture is what the renderer draws today (regenerate: --update-fixtures)', onDisk === browser);
}

// ═══ F · a client's own brand font ═══
{
  const SID = '55400000-0000-4000-8000-000000000002';
  ok('a family’s name: letters, numbers and spaces', F.familyName(' Acme  Sans ') === 'Acme Sans' && F.familyName('A') === null && F.familyName('Acme;}') === null && F.familyName('9 Lives') === null);
  const woff2 = join(enc('wOF2'), new Uint8Array(40)), woff = join(enc('wOFF'), new Uint8Array(40)), otf = join(enc('OTTO'), new Uint8Array(40)), ttf = join(new Uint8Array([0, 1, 0, 0]), new Uint8Array(40));
  ok('a font file is known by its first bytes: WOFF2, WOFF, OTF, TTF', F.fontKind(woff2) === 'woff2' && F.fontKind(woff) === 'woff' && F.fontKind(otf) === 'otf' && F.fontKind(ttf) === 'ttf' && F.fontKind(enc('%PDF-1.7 and more bytes')) === null);
  const puts = [], removed = [];
  const deps = { put: async (path, bytes, type) => { puts.push({ path, size: bytes.length, type }); return true; }, remove: async (paths) => { removed.push(...paths); return true; } };
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
  db.reset({ presence_settings: [{ site_id: SID, own_fonts: null }] });
  const add = (o) => saveOwnFont(SID, { own_font: { family: 'Acme Sans', weight: '400', data: b64(woff2), licence: true, ...o } }, deps);
  ok('no licence tick, nothing kept', !(await add({ licence: false })).ok && !puts.length);
  ok('not a font, nothing kept', (await add({ data: b64(enc('%PDF-1.7 not a font at all')) })).status === 415 && !puts.length);
  ok('too big, nothing kept', (await add({ data: b64(join(enc('wOF2'), new Uint8Array(F.MAX_FONT_BYTES))) })).status === 413 && !puts.length);
  const a1 = await add({});
  ok('the regular file is kept privately, under fonts/<site>/, as a WOFF2', a1.ok && puts.length === 1 && puts[0].type === 'font/woff2' && new RegExp(`^fonts/${SID}/[0-9a-f-]{36}\\.woff2$`).test(puts[0].path));
  const a2 = await add({ weight: '700', data: b64(otf) });
  ok('the bold joins the same family', a2.ok && a2.fonts.length === 1 && a2.fonts[0].files['700']?.ext === 'otf' && a2.fonts[0].css === 'Acme Sans Own');
  const a3 = await saveOwnFont(SID, { own_font: { family: 'Second Face', data: b64(ttf), licence: true } }, deps);
  const a4 = await saveOwnFont(SID, { own_font: { family: 'Third Face', data: b64(ttf), licence: true } }, deps);
  ok('two families of its own at most', a3.ok && a4.status === 409);
  const stored = F.normalizeOwnFonts(db.tables.presence_settings[0].own_fonts);
  ok('the site keeps both families as stored', stored.length === 2 && stored[0].family === 'Acme Sans');
  const T2 = { font_display: 'Acme Sans Own, system-ui, sans-serif', font_body: 'Inter, system-ui, sans-serif' };
  ok('a style that names a family of its own picks it, as a library one', F.ownFontsIn(T2, stored).map((f) => f.family).join() === 'Acme Sans');
  const css = F.ownFontFaceCss(F.ownFontsIn(T2, stored));
  ok('its rules load from the site’s own copy, each file in its own format', css.includes(`url(/fonts/own/${stored[0].id}-400.woff2) format('woff2');font-weight:400`) && css.includes(`url(/fonts/own/${stored[0].id}-700.otf) format('opentype');font-weight:700`));
  const fx = fixture('harbor');
  fx.content.settings = { ...fx.content.settings, own_fonts: stored };
  fx.dev_customization = { theme_tokens: T2, custom_css: '', custom_html: '' };
  const pages = await renderSnapshot(fx, { baseUrl: 'https://shop.example' });
  ok('every page carries the rules for the family its style names', String(pages['index.html']).includes('<style id="presence-own-fonts">@font-face{font-family:\'Acme Sans Own\'') && String(pages['about/index.html']).includes('id="presence-own-fonts"'));
  const plain = await renderSnapshot(fixture('harbor'), { baseUrl: 'https://shop.example' });
  ok('…a site that names none carries none', !String(plain['index.html']).includes('presence-own-fonts'));
  const r = await saveOwnFont(SID, { remove_own_font: stored[0].id }, deps);
  ok('taking a family away removes its files too', r.ok && r.fonts.length === 1 && removed.length === 2 && removed.every((p) => p.startsWith(`fonts/${SID}/`)));
  ok('a stored path outside fonts/<site>/ is never trusted', F.normalizeOwnFonts([{ id: 'abcdefgh12', family: 'Evil', files: { '400': { path: 'forms/x/../../y.woff2', ext: 'woff2' } } }]).length === 0);
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ SITE FEATURES (554): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
