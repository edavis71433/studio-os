// Builder item 968: a business whose name is its web address ("BurbankPipePros.example") had an opening headline wider than
// a phone in all eight designs, and the whole page slid sideways with it. This draws the real pages; the widths are measured
// in a browser (tests/e2e/looks-and-dates-dec-22.spec.ts).
const P = '../../supabase/functions/presence';
Deno.env.set('PRESENCE_PUBLIC_URL', 'https://example-site.example');
const { renderSnapshot } = await import(`${P}/lib/render.ts`);
const { fullFixture, TEMPLATES } = await import('./full_fixture.mjs');
const { FORM_CSS } = await import(`${P}/lib/forms.ts`);
const { POPUP_STYLE } = await import(`${P}/lib/site_send.ts`);
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) pass++; else { fail++; console.log('FAIL ', n, note); } };
const SITE = { baseUrl: 'https://example-site.example', siteId: '11111111-1111-4111-8111-111111111111' };
const LONG = 'BurbankPipePros.example';
const draw = async (t, over = {}, settings = {}) => {
  const snap = fullFixture(t);
  snap.content.identity = { ...snap.content.identity, ...over };
  snap.content.settings = { ...snap.content.settings, ...settings };
  return await renderSnapshot(snap, SITE);
};
const headline = (html) => (/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html) || [''])[0];
/** the shared style file: its name carries a fingerprint, so it is found, never guessed */
const styles = (files) => { const k = Object.keys(files).find((x) => /^\/?assets\/site-[^/]*\.css$/.test(x)); if (!k) throw new Error('no shared style file'); return String(files[k]); };
const words = (html) => html.replace(/<[^>]+>/g, '');
/** a style sheet's rules: the widths each one holds at, its selectors, and what it says */
const rulesOf = (css, at = '') => {
  const out = [];
  for (let i = 0, a; (a = css.indexOf('{', i)) >= 0;) {
    let b = a + 1;
    for (let deep = 1; deep && b < css.length; b++) deep += css[b] === '{' ? 1 : css[b] === '}' ? -1 : 0;
    const head = css.slice(i, a).trim(), body = css.slice(a + 1, b - 1);
    if (head.startsWith('@')) out.push(...rulesOf(body, at + head)); else out.push({ at, names: head.split(/,(?![^()]*\))/).map((x) => x.trim()), body });
    i = b;
  }
  return out;
};
/** the selectors whose words may break anywhere, at any width */
const breaksAnywhere = (css) => rulesOf(css.replace(/<\/?style>/g, '')).filter((r) => !r.at && /(?:^|;)overflow-wrap:anywhere(?:;|$)/.test(r.body)).flatMap((r) => r.names);

for (const t of TEMPLATES) {
  const usual = await draw(t, { business_name: 'Harbor & Pine Studio' }), long = await draw(t, { business_name: LONG, tagline: 'Drains and water heaters, done right.' });
  const h = headline(String(long['index.html']));
  ok(`${t}: a long name’s headline shrinks with its column`, words(h) === LONG && /container-type:inline-size/.test(h) && /font-size:min\(1em,calc\(100cqw \/ \d+(?:\.\d+)?\)/.test(h), h.slice(0, 260));
  ok(`${t}: …and a name with no long word is drawn as it always was`, !/container-type/.test(headline(String(usual['index.html']))), headline(String(usual['index.html'])).slice(0, 200));
  const about = headline(String(long['about/index.html'] ?? ''));
  ok(`${t}: the About page’s heading holds the name, so it shrinks too`, words(about) === `About ${LONG}` && /container-type:inline-size/.test(about), about.slice(0, 200));
  ok(`${t}: …and stays as it was for a name with no long word`, headline(String(usual['about/index.html'] ?? '')) === '<h1>About Harbor &amp; Pine Studio</h1>', headline(String(usual['about/index.html'] ?? '')).slice(0, 200));
  const css = styles(long);
  const rows = breaksAnywhere(css), all = rulesOf(css);
  ok(`${t}: any other word in the opening may break before it leaves the page`, rows.includes('.hero'), rows.join(' '));
  ok(`${t}: …and so may one anywhere on a page, a post, Privacy and Accessibility too, where a table keeps its columns`, all.some((r) => !r.at && r.names.includes('body') && r.body === 'overflow-wrap:break-word'));
  // words in a row (a post in the list, the bar at the top, a sentence to agree to) hold the row as wide as their longest word unless they may break anywhere
  ok(`${t}: …and one in a row lets the row go narrower`, ['.hero', '.annbar', '.post-cats', '.post-text', '.post-author', '.post-more', '.search-hit', '.item'].every((k) => rows.includes(k)), rows.join(' '));
  ok(`${t}: …but not the rows that hold a button beside something, where its word would break in two`, !rows.some((k) => /^\.(?:presence-form|nl-form|ff-nav|ps-pop|btn|nav|primary)$/.test(k)), rows.join(' '));
  const menu = all.filter((r) => /overflow-wrap/.test(r.body) && r.names.some((k) => /site-menu|primary/.test(k)));
  ok(`${t}: …and a long menu label only in the phone’s menu, never squeezing the row on a computer`, menu.length === 1 && menu[0].names.includes('.site-menu') && /overflow-wrap:anywhere/.test(menu[0].body) && Number(/^@media \(max-width:(\d+)px\)$/.exec(menu[0].at)?.[1]) >= 720, JSON.stringify(menu));
  ok(`${t}: no list keeps a column wider than a small phone`, !/minmax\((?:29[0-9]|[3-9][0-9]{2})px/.test(css), (css.match(/[^{}]*\{[^{}]*minmax\((?:29[0-9]|[3-9][0-9]{2})px[^{}]*\}/g) || []).join(' ').slice(0, 200));
}
// a sentence to tick and a pop-up's buttons stand in rows too: their rules ride with the form and with the pop-up, so a site with neither carries nothing for them
ok('a sentence to tick may break in its row', breaksAnywhere(FORM_CSS).join(' ') === '.presence-form :is(.ff-opt,.ff-consent label)', breaksAnywhere(FORM_CSS).join(' '));
ok('…and so may the words on a pop-up’s buttons', breaksAnywhere(POPUP_STYLE).join(' ') === '.ps-pop-btns', breaksAnywhere(POPUP_STYLE).join(' '));
ok('…and a site with no form and no pop-up says nothing of them', !/\.ff-opt|\.ff-consent|ps-pop/.test(styles(await draw('harbor'))));
// a long email runs off a small phone too, and so does the name in the footer: they may wrap after an @ or a dot, and the words stay the same
{
  const EMAIL = 'service@burbankpipefittings.example', files = await draw('harbor', { business_name: LONG, email: EMAIL }), short = await draw('harbor', { business_name: 'Harbor & Pine Studio', email: 'hello@pine.example' });
  const links = (html) => [...html.matchAll(/<a href="mailto:[^"]*">([\s\S]*?)<\/a>/g)].map((m) => m[1]).filter((w) => /@/.test(w));
  for (const at of ['index.html', 'contact/index.html']) {
    const got = links(String(files[at]));
    ok(`${at}: a long email may wrap after its @ and its dots`, got.length > 1 && got.every((w) => w === '<span>service@<wbr>burbankpipefittings.<wbr>example</span>'), JSON.stringify(got));
    ok(`${at}: …and the link still holds the whole address`, String(files[at]).split(`href="mailto:${EMAIL}"`).length - 1 >= got.length);
    ok(`${at}: a short one is drawn as it was`, links(String(short[at])).every((w) => w === 'hello@pine.example'), JSON.stringify(links(String(short[at]))));
  }
  const html = String(files['index.html']);
  ok('the name in the header and in the footer may wrap before a capital and after its dot', /<span class="brand-name">Burbank<wbr>Pipe<wbr>Pros\.<wbr>example<\/span>/.test(html) && /<footer[\s\S]*<h2>Burbank<wbr>Pipe<wbr>Pros\.<wbr>example<\/h2>/.test(html));
  ok('…and on the page for a wrong address, where the button leads back Home', String(files['404.html']).includes('<a class="btn" href="/"><span>Back to Burbank<wbr>Pipe<wbr>Pros.<wbr>example</span></a>') && String(short['404.html']).includes('<a class="btn" href="/">Back to Harbor &amp; Pine Studio</a>'));
  ok('…and one no longer than words are is left alone', /<span class="brand-name">MacGillicuddy’s Place<\/span>/.test(String((await draw('harbor', { business_name: 'MacGillicuddy’s Place' }))['index.html'])));
  ok('the footer gets that from the page, and only the figures, which are sized to fit, take it back', (styles(files).match(/[^{}]*\{[^{}]*overflow-wrap:normal/g) || []).every((r) => /\.stats-fit \.stat-v\{/.test(r)), (styles(files).match(/[^{}]*\{[^{}]*overflow-wrap:normal/g) || []).join(' '));
}
// the newer openings: the line under the name is the headline there, and the name is when there is none
for (const opening of ['panel', 'editorial', 'type']) {
  const html = String((await draw('aurora', { business_name: LONG, tagline: '' }, { hero_layout: opening }))['index.html']), h = headline(html);
  ok(`the newer opening '${opening}': the same`, words(h) === LONG && /container-type:inline-size/.test(h), h.slice(0, 200));
}
// Privacy and Accessibility say the email in a sentence: one too long for a small phone's line wraps after its @ and its dots
for (const [email, says] of [['appointments@burbankpipefittings.example', 'appointments@<wbr>burbankpipefittings.<wbr>example'], ['hello@vermilionandvine.example', 'hello@vermilionandvine.example']]) {
  const files = await draw('harbor', { email });
  for (const page of ['privacy', 'accessibility']) ok(`${page}: ${email} is said as ${says}`, String(files[`${page}/index.html`]).includes(` · ${says}`), (/ · [^·]*@[^ ]*/.exec(String(files[`${page}/index.html`])) || ['no email there'])[0]);
}
// a price with no room beside its name goes under it (the widths are measured in a browser): the rule reaches a site that has
// only one of the two arrangements, as a site gets only the rules its pages use
{
  const { validateBlocks, sectionStyles, pageClasses, renderSiteBlocks } = await import(`${P}/lib/site_blocks.ts`);
  const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
  const css = (variant) => sectionStyles(pageClasses(renderSiteBlocks(validateBlocks([{ type: 'pricing', title: 'Prices', ...(variant ? { variant } : {}), tiers: [{ name: 'Photography', price_text: '$95', features: [] }] }]), { esc, attr, safeHref }).map((b) => b.html).join('')));
  const name = /\{flex:99999 1 auto;width:min-content;min-width:0;max-width:max-content;overflow-wrap:break-word\}/, price = /\.p[lm]-price\)?\{margin-left:auto;text-align:right\}/;
  for (const [variant, row] of [['list', '.pl-head'], ['menu', '.pm-line']]) {
    const c = css(variant);
    ok(`a site with only the '${variant}' prices has the whole rule`, name.test(c) && price.test(c) && c.includes(`${row}{display:flex;flex-wrap:wrap;`), c.slice(0, 300));
    ok(`…and nothing there says a price never wraps`, !/\.p[lm]-price\{[^}]*white-space:nowrap/.test(c));
  }
  ok('a site with neither is no heavier for it', !name.test(css('')));
}
// beside Call and Menu a small phone leaves the name little room: the buttons are a little narrower there, on any phone for a name marked to wrap
for (const t of TEMPLATES) {
  const [usual, long] = [rulesOf(styles(await draw(t))), rulesOf(styles(await draw(t, { business_name: LONG })))];
  const tight = (rules, w) => { const at = rules.filter((r) => r.at === `@media (max-width:${w}px)`), says = (name, what) => at.some((r) => r.names.includes(name) && r.body.split(';').includes(what)); return says('header.site .nav', 'gap:8px') && says('header.site .call-btn', 'padding:0 10px') && says('.menu-btn', 'padding:0 10px'); };
  ok(`${t}: the header gives the name more room on a phone 345 wide or less`, [usual, long].every((r) => tight(r, 345) && r.some((x) => x.at === '@media (max-width:345px)' && x.names.includes('header.site .brand') && x.body === 'font-size:.95rem')));
  ok(`${t}: …and on any phone for a name that is a web address, a rule no other site carries`, tight(long, 430) && !tight(usual, 430));
  // these stand after the rules they answer to, with the same weight: the order is what makes them win
  const last = (name, what) => long.reduce((n, r, i) => (r.names.includes(name) && new RegExp(`(?:^|;)${what}:`).test(r.body) ? i : n), -1), of = (name, what) => long[last(name, what)]?.at;
  ok(`${t}: …and nothing later in the style sheet takes that room back`, ['header.site .nav', 'header.site .call-btn', '.menu-btn'].every((k, i) => of(k, ['gap', 'padding', 'padding'][i]) === '@media (max-width:430px)') && of('header.site .brand', 'font-size') === '@media (max-width:345px)');
}
// a look that sets its headings in capitals (lib/site_looks.ts) draws the words wider than they are typed, so they are counted as they are drawn
const emsOf = (html) => Number(/100cqw \/ (\d+(?:\.\d+)?)\)/.exec(html)?.[1] || 0);
for (const t of TEMPLATES) for (const hero_layout of ['', 'type']) {
  const site = async (theme_tokens) => { const snap = fullFixture(t); snap.content.identity = { ...snap.content.identity, business_name: LONG, tagline: '' }; snap.content.settings = { ...snap.content.settings, hero_layout }; snap.dev_customization = { theme_tokens }; const f = await renderSnapshot(snap, SITE); return [f['index.html'], f['about/index.html']].map((x) => emsOf(headline(String(x)))); };
  const typed = await site({}), capitals = await site({ heading_case: 'upper' });
  ok(`${t}${hero_layout && ', words only'}: a headline drawn in capitals is counted in capitals, on About too`, typed.every((n, i) => n > 10 && capitals[i] > n * 1.1), `${typed} ${capitals}`);
}
// a sentence written without spaces (Japanese, Chinese, Thai) starts a new line at almost any letter, so it is no long word
for (const [name, line] of [['Japanese', '東京ラーメン横丁と季節の料理の店'], ['Korean', '서울 정원과 계절 요리를 매일 만드는 가게입니다'], ['Thai', 'ร้านอาหารตามฤดูกาลในกรุงเทพ']]) {
  const drawn = headline(String((await draw('harbor', { business_name: line }))['index.html']));
  ok(`${name} words keep their size`, !/container-type/.test(drawn), drawn.slice(0, 200));
}
// ── how wide a word is comes from the font it is drawn in (lib/head_widths.ts). It was guessed: "Golden Hour Photography" shrank for nothing ──
{
  const { fitHeadline, headFace } = await import(`${P}/lib/head_fit.ts`);
  const { LETTERS, WIDTHS } = await import(`${P}/lib/head_widths.ts`);
  const { FONT_LIBRARY, fontStack } = await import(`${P}/lib/fonts.ts`);
  const { STYLE_LOOKS } = await import(`${P}/lib/style_looks.ts`);
  // what is known of each design is what its own style sheet says of a headline
  const FAMILY = { georgia: 'georgia', 'iowan old style': 'iowan', 'palatino linotype': 'palatino', 'system-ui': 'system', '-apple-system': 'system' };
  for (const t of TEMPLATES) for (const hero_layout of ['', 'type']) {
    const css = rulesOf(styles(await draw(t, {}, { hero_layout }))).filter((r) => !r.at), face = headFace(t, {}, hero_layout);
    const says = (what, names) => css.filter((r) => names.some((n) => r.names.includes(n))).flatMap((r) => r.body.split(';')).filter((d) => d.startsWith(`${what}:`)).map((d) => d.slice(what.length + 1)).pop();
    const track = parseFloat(says('letter-spacing', hero_layout ? ['h1', '.op-type h1'] : ['h1']) || '0'), weight = Number(says('font-weight', ['h1']));
    let fonts = says('font-family', ['h1']).replace(/^var\(--font-display,(.*)\)$/, '$1'); if (fonts === 'inherit') fonts = says('font-family', ['body']).replace(/^var\(--font-body,(.*)\)$/, '$1');
    const list = fonts.split(',').map((f) => f.replace(/['"]/g, '').trim().toLowerCase()), row = `${FAMILY[list[0]]}-${weight >= 800 && FAMILY[list[0]] === 'system' ? 800 : weight >= 600 ? 700 : 400}`;
    ok(`${t}${hero_layout && ', words only'}: the room between a headline's letters, its weight and its fonts are its style sheet's`, face.track === track && face.rows[0] === row && face.sure && list.includes('georgia') === face.rows.some((r) => r.startsWith('georgia')), `${JSON.stringify(face)} ${track} ${row} ${fonts}`);
  }
  // Four designs name no font for their headings, so with only a text font chosen the headline is drawn in that one: Libre Baskerville is a quarter wider than what was counted
  for (const t of TEMPLATES) {
    const only = async (theme_tokens) => { const snap = fullFixture(t); snap.dev_customization = { theme_tokens }; const css = rulesOf(styles(await renderSnapshot(snap, SITE))); return css.filter((r) => !r.at && r.names.includes('h1')).flatMap((r) => r.body.split(';')).filter((d) => d.startsWith('font-family:')).pop(); };
    const tokens = { font_body: fontStack(FONT_LIBRARY.find((f) => f.id === 'libre-baskerville')) }, asText = (await only(tokens)) === 'font-family:var(--font-display,inherit)';
    ok(`${t}: with only the text's font chosen, a headline is counted in the font it is drawn in`, headFace(t, tokens).rows[0].startsWith('libre-baskerville') === asText && headFace(t, { ...tokens, font_display: 'Georgia, serif' }).rows[0].startsWith('georgia'), JSON.stringify(headFace(t, tokens).rows));
  }
  const hard = fullFixture('harbor'); hard.dev_customization = { theme_tokens: { heading_case: 'upper' } };
  ok('a look in capitals has its own room between the letters', /text-transform:uppercase;letter-spacing:\.01em/.test(Object.values(await renderSnapshot(hard, SITE)).join('')) && headFace('harbor', { heading_case: 'upper' }).track === .01);
  // every font a site can pick has its widths, in each weight there is, and a letter for each place
  const missing = FONT_LIBRARY.flatMap((f) => f.weights.map((w) => `${f.id}-${w}`)).filter((r) => WIDTHS[r]?.length !== LETTERS.length * 2);
  ok('every font of the library has its widths', missing.length === 0 && new Set(LETTERS).size === LETTERS.length, missing.join(' '));
  for (const f of FONT_LIBRARY) for (const heading_weight of ['', '400']) { const face = headFace('harbor', { font_display: fontStack(f), heading_weight }); if (face.rows.length !== 1 || !face.sure || !face.rows[0].startsWith(f.id)) ok(`${f.name}: drawn from its own row`, false, JSON.stringify(face)); }
  // "Transportation" as a Mac's browsers drew it on Dec 27, in ems: the table is never lower, and not 4% higher (Iowan sets some pairs closer)
  for (const [row, real] of [['georgia-700', 7.89], ['georgia-400', 6.69], ['iowan-700', 7.09], ['palatino-700', 6.72], ['arial-700', 7], ['system-700', 6.87], ['system-800', 7.1]]) {
    const E = Number(/--e:([\d.]+)em/.exec(fitHeadline('Transportation', '', { rows: [row], track: 0, caps: false, scale: 1, sure: true }).on)?.[1]);
    ok(`${row}: a word is counted as wide as it is drawn`, E >= real && E <= real * 1.04, `${E} for ${real}`);
  }
  // a font nobody measured: the widest of the usual three counts, and its words may still break
  const other = headFace('harbor', { font_display: "'Somebody Else', serif" });
  ok('a font nobody measured: the widest of the usual ones, and a word may still break', !other.sure && other.rows.length === 3 && !/overflow-wrap/.test(fitHeadline('Transportation', '', other).words), JSON.stringify(other));
  ok('…and so for one that is only named', !headFace('harbor', { font_display: 'Avenir Next' }).sure && headFace('harbor', { font_display: 'Avenir Next' }).rows.length === 3);
  ok('the site’s own CSS for the room between letters is left to it', !/letter-spacing/.test(fitHeadline('Transportation', '', headFace('slate', {}, '', 'h1{letter-spacing:0}')).words) && /letter-spacing/.test(fitHeadline('Transportation', '', headFace('slate')).words));
  // a site's own CSS for its headline: how wide a word is then nobody here can know, so it is drawn as it always was, and never cut
  const own = (css) => fitHeadline('Transportation', 'Transportation', headFace('harbor', {}, '', css)), left = (css) => own(css).on === ' style="overflow-wrap:normal"' && own(css).words === 'Transportation';
  ok('a headline the site’s own CSS draws is left as it is, and not cut', ['h1{font-size:6rem}', '.hero h1 { letter-spacing: .12em }', '@media (min-width:900px){h1{font:700 5rem Verdana}}', 'body{font-family:Verdana}', ':root{--font-display:Verdana}', '.a{color:red}h1,h2{text-transform:uppercase}', 'main>h1{font-size:5rem}', ':is(h1,h2){font-weight:900}', 'H1{Font-Size:5rem}', '/* title */h1{font-size:5rem}', '.hero{font-size:2rem;h1{color:red}}', '.hero{color:red;h1{font-size:5rem}}'].every(left));
  ok('…and other own CSS changes nothing', ['h1{color:#123}', 'body{-webkit-font-smoothing:antialiased}', '.kicker{font-size:2rem}', '.h1-like{font-size:2rem}', '.op-panel{padding:0}', '/* Buttons */\n.btn{font-weight:600}', '/*\n * h1 {\n */ .btn{font-weight:600}', ''].every((css) => own(css).on === own('').on && /container-type/.test(own(css).on)));
  // …as a browser reads it (12,000 made-up style sheets in Chrome and in Safari's engine, Dec 27): a rule inside a rule, and signs that are only text
  const missed = ['h1{color:red;@media (min-width:900px){font-size:6rem}}', 'h1{@supports (display:grid){@media (min-width:9px){font-size:6rem}}}', '@supports (display:grid){@media (min-width:9px){.a{color:red}h1{font-size:6rem}}}', '@container (min-width:9px){h1{font-size:6rem}}',
    'h1{&:hover{color:red}font-size:6rem}', '.hero{.btn{color:red}.kicker{color:blue}letter-spacing:.2em}', 'h1{&.big{font-size:6rem}}', 'h1{.home &{font-size:6rem}}', 'h1{.home &, &:hover{font-size:6rem}}', '&{font-size:6rem}', '}.a{color:red}&{font-size:6rem}', '\\*{font-size:6rem}',
    '.a::before{content:"/*"}h1{font-size:6rem}', '.a{background:url(/img/*.png)}h1{font-size:6rem}', 'h1{quotes:"}" "{";font-size:6rem}', 'h1{background:url(data:x,a}b);font-size:6rem}', '.a::before{content:"\\""}h1{font-size:6rem}', '.a\\"b{color:red}h1{font-size:6rem}', '.a::before{content:"x\n}h1{font-size:6rem}', "/* don't */h1{font-size:6rem}",
    '\\h1{font-size:6rem}', '\\68 1{font-size:6rem}', 'h1{font-size:6rem', '@media (min-width:9px){h1{letter-spacing:.2em', 'main, footer{letter-spacing:.2em}', '.op-in{letter-spacing:.2em}', '.hl-words{letter-spacing:.2em}', '.hc-words{letter-spacing:.2em}'].filter((css) => !left(css));
  ok('…nor one that is styled in a rule inside a rule, or after a sign that is only text', missed.length === 0, missed.join(' | '));
  const extra = ['/* h1{font-size:6rem} */.btn{color:red}', '.btn{color:red}/* h1{font-size:6rem}', '.a::before{content:"h1{font-size:6rem}"}', 'h1{color:red}.btn{font-weight:600}', '@media print{h1{color:red}.btn{font-weight:600}}', '.hero{color:red;.btn{font-weight:600}}', 'h1{color:red;& .btn{font-weight:600}}', '.a{width:calc(100% * 2);.b{font-size:1rem}}',
    '@font-face{font-family:X;src:url(/x.woff2)}', '@keyframes x{from{font-size:1rem}}', 'main p{font-size:18px}', '.md\\:h1{font-size:2rem}', '.a\\{b{font-size:2rem}', '}.btn{font-weight:600}'].filter((css) => own(css).on === own('h1{font-size:6rem}').on);
  ok('…and what is a note, a text, an animation or another part’s rule takes nothing away', extra.length === 0, extra.join(' | '));
  const took = (css) => { const at = performance.now(); headFace('harbor', {}, '', css); return performance.now() - at; };
  ok('…and the longest own CSS there may be is read at once', ['h1 ', '* ', '/* ', 'h1{', 'body, ', 'h1{&{', '&', '"', '\\"', 'url( ', '.hero-', 'main  '].every((s) => took(s.repeat(40000 / s.length)) < 500));   // a rule at a time: read as one text, 40,000 letters of "* " took ten seconds
  // beside the color panel a line is 13 figures long: a narrow hand's figures hold less than "TRANSMISSION", which was cut there though it has the room
  const hand = headFace('meadow', { font_display: fontStack(FONT_LIBRARY.find((f) => f.id === 'caveat')) }), one = fitHeadline('TRANSMISSION', 'TRANSMISSION', hand);
  ok('a word wider than the panel’s line says how wide it is, and keeps its size', /^ style="--e:6[\d.]*em"$/.test(one.on) && one.words === 'TRANSMISSION' && fitHeadline('Transmission', '', hand).on === '', JSON.stringify(one));
  // four parts of the rule that no other check sees taken away
  ok('a word in a known font is never cut, not even while that font still loads', /overflow-wrap:normal/.test(fitHeadline('Transportation', '', headFace('harbor')).words));
  ok('…but one in a font the site’s own CSS names may be', !headFace('harbor', {}, '', "h1{font-family:'Somebody Else'}").sure);
  ok('a larger size of text leaves a word less room', !fitHeadline('Refrigeration', '', headFace('harbor')).on && !!fitHeadline('Refrigeration', '', headFace('harbor', { font_scale: '1.08' })).on);
  const two = headFace('editorial'), [, one1, both] = /calc\(100cqw \/ ([\d.]+)\),calc\(\(100cqw \+ 20px\) \/ ([\d.]+)\)/.exec(fitHeadline('WATERPROOFING', '', two).words) || [];
  ok('a design that names several fonts: the first sets the size, and the widest fits too', two.rows.length > 1 && +both > +one1, `${two.rows} ${one1} ${both}`);
  // a word no wider than any column is drawn as it always was, in every design and look
  const touched = TEMPLATES.flatMap((t) => STYLE_LOOKS.flatMap((l) => ['Harbor & Pine Studio', 'Smith Dental', 'Green Garden Care'].filter((n) => fitHeadline(n, n, headFace(t, l.tokens)).on).map((n) => `${t} ${l.key} ${n}`)));
  ok('a name of short words is never touched', touched.length === 0, touched.slice(0, 5).join('; '));
}
console.log(`\n════ A LONG NAME ON A PHONE (builder item 968): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) Deno.exit(1);
