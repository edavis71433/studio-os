// ── Builder item 290: a video plays in the page, and a short list of outside tools ──
//   deno run --allow-read --allow-write --allow-env --allow-net tests/presence/video_tools_290_test.mjs [--update-fixtures]
// A YouTube or Vimeo link plays right on a published page once the visitor presses its cover, on
// YouTube's no-cookie player or Vimeo's told not to track (A); Calendly, OpenTable and a Google map
// work from a pasted link or the company's own code, with nobody naming them (B, C). Nothing of any
// of them loads before the press (D); each address joins the site's own safety rule only when a page
// uses it (E), and the privacy page names it (F). A page grows by one short script, only when it has
// something to open (G). The browser half is tests/e2e/video-tools-290.spec.ts, which presses the
// pages this test writes (--update-fixtures). Every business, name and address is made up; the two
// videos are free ones made for trying players out.
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const P = '../../supabase/functions/presence';
const T = await import(`${P}/lib/outside_tools.ts`);
const SB = await import(`${P}/lib/site_blocks.ts`);
const { validateBlocks, resolveBlockMedia, unresolveBlockMedia, renderSiteBlocks, BLOCK_VARIANTS } = SB;
const { composeBlocks } = await import(`${P}/lib/serializer.ts`);
const { renderSnapshot, renderForBuilder } = await import(`${P}/lib/render.ts`);
const { publishedCspFor, cspIsLoose } = await import(`${P}/lib/site_csp.ts`);
const { mergeSecurityHeaders, PUBLISHED_CSP_RESPONSE } = await import(`${P}/lib/security_headers.ts`);
const { esc, attr, safeHref } = await import(`${P}/lib/markdown.ts`);
const { lockPages, newPageLock } = await import(`${P}/lib/page_access.ts`);
const { fixture } = await import('./full_fixture.mjs');

const BUNNY = 'aqz-KE-bpKQ', YT = `https://www.youtube.com/watch?v=${BUNNY}`, VIMEO = 'https://vimeo.com/76979871';
const ytPlayer = (more = '') => `https://www.youtube-nocookie.com/embed/${BUNNY}?autoplay=1&playsinline=1&rel=0${more}`;
const viPlayer = (code = '', at = '') => `https://player.vimeo.com/video/76979871?${code ? `h=${code}&` : ''}dnt=1&autoplay=1${at}`;
const PB = '!1m18!1m12!1m3!1d3300!2d-118.3089!3d34.1808!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0!2sOlive!5e0!3m2!1sen!2sus!4v1';
const MAP = `https://www.google.com/maps/embed?pb=${PB}`;
const id = (n) => `29000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pic = (x) => ({ alt: 'A sample photo', variants: { w400: `/img/s${x.slice(-4)}-400.webp`, w800: `/img/s${x.slice(-4)}-800.webp` }, width: 800, height: 600, ...(x === id(1) ? { focal: { x: 50, y: 20 } } : {}) });
const drawBlocks = (raw, tools) => renderSiteBlocks(resolveBlockMedia(validateBlocks(raw), pic, tools ? { tools } : { tools: [] }), { esc, attr, safeHref, offerings: [], formEndpoint: 'https://db.test/f' }).map((b) => b.html).join('\n');
const count = (text, part) => text.split(part).length - 1;

// ═══ A · which links play in the page, and on whose player ═══
{
  const V = T.playableVideo;
  const forms = [YT, `http://www.youtube.com/watch?v=${BUNNY}`, `https://youtube.com/watch?feature=shared&v=${BUNNY}`, `https://m.youtube.com/watch?v=${BUNNY}&pp=x`, `https://music.youtube.com/watch?v=${BUNNY}`, `https://youtu.be/${BUNNY}`, `https://youtu.be/${BUNNY}?si=Ab_c-1`,
    `https://www.youtube.com/live/${BUNNY}`, `https://www.youtube.com/embed/${BUNNY}`, `https://www.youtube-nocookie.com/embed/${BUNNY}?si=x`, `${YT}&list=PL1234567890`];
  ok('every way of writing a YouTube link plays on YouTube’s no-cookie player', forms.every((u) => V(u)?.player === ytPlayer() && V(u).key === `youtube:${BUNNY}` && V(u).name === 'YouTube'), forms.find((u) => V(u)?.player !== ytPlayer()));
  const vimeos = [[VIMEO, ''], [`${VIMEO}/`, ''], ['https://www.vimeo.com/76979871?share=copy', ''], ['https://vimeo.com/channels/staffpicks/76979871', ''], ['https://vimeo.com/groups/shortfilms/videos/76979871', ''], ['https://vimeo.com/showcase/1234567/video/76979871', ''], ['https://player.vimeo.com/video/76979871', ''],
    ['https://vimeo.com/76979871/0a1b2c3d4e', '0a1b2c3d4e'], ['https://vimeo.com/76979871/0a1b2c3d4e?share=copy', '0a1b2c3d4e'], ['https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&title=0', '0a1b2c3d4e']];
  ok('a Vimeo link plays on Vimeo’s player told not to track; an unlisted video keeps the code that lets it play', vimeos.every(([u, code]) => V(u)?.player === viPlayer(code) && V(u).key === `vimeo:76979871${code ? `/${code}` : ''}`), JSON.stringify(vimeos.find(([u, code]) => V(u)?.player !== viPlayer(code))));
  ok('a link that starts partway in starts there', V(`${YT}&t=90`).player === ytPlayer('&start=90') && V(`https://youtu.be/${BUNNY}?t=1m30s`).player === ytPlayer('&start=90') && V(`${YT}#t=1h2m3s`).player === ytPlayer('&start=3723') && V(`${VIMEO}#t=45s`).player === viPlayer('', '#t=45s'));
  ok('…and a start that isn’t one is left out', [`${YT}&t=soon`, `${YT}&t=-4`, `${YT}&t=999999`, `${YT}&t=`].every((u) => V(u).player === ytPlayer()));
  ok('a YouTube Short is upright', V(`https://www.youtube.com/shorts/${BUNNY}`).tall === true && !V(YT).tall);
  ok('a bare player’s address (from the company’s own code) leads out to the video’s page', V(`https://www.youtube.com/embed/${BUNNY}?start=90`).page === `${YT}&t=90s` && V('https://player.vimeo.com/video/76979871?h=0a1b2c3d4e').page === 'https://vimeo.com/76979871/0a1b2c3d4e' && !V(YT).page && !V(VIMEO).page);
  const never = ['https://www.youtube.com/playlist?list=PL1234567890', 'https://www.youtube.com/embed/videoseries?list=PL1', 'https://www.youtube.com/embed/live_stream?channel=UC1', 'https://www.youtube.com/@example', 'https://www.youtube.com/channel/UC1234567890', 'https://www.youtube.com/', 'https://vimeo.com/user123', 'https://vimeo.com/channels/staffpicks', 'https://videos.example.org/watch/9',
    'https://example.org/film.mp4', `https://youtube.com.example.org/watch?v=${BUNNY}`, `https://notyoutube.com/watch?v=${BUNNY}`, `https://example.org/?u=https://youtu.be/${BUNNY}`, `https://me:pw@www.youtube.com/watch?v=${BUNNY}`, `https://www.youtube.com:8443/watch?v=${BUNNY}`, `ftp://www.youtube.com/watch?v=${BUNNY}`, 'https://youtu.be/"><script>x', `https://www.youtube.com/watch?v=${BUNNY}x`, '', null, 42, {}];
  ok('a playlist, a channel, a file, another company’s page or a look-alike never plays in the page', never.every((u) => V(u) === null), JSON.stringify(never.find((u) => V(u) !== null)));
}

// ═══ B · what an owner may paste ═══
const pastedCodes = () => CODES.map((code, i) => [i < 2 ? 'video' : 'tool', code]);
let CODES = [];
{
  const pasted = [
    [`<iframe width="560" height="315" src="https://www.youtube.com/embed/${BUNNY}?si=Ab1&amp;start=90" title="YouTube video player" frameborder="0" allowfullscreen></iframe>`, `https://www.youtube.com/embed/${BUNNY}?si=Ab1&start=90`],
    ['<div style="padding:56.25% 0 0 0;position:relative;"><iframe src="https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&amp;badge=0" frameborder="0"></iframe></div><script src="https://player.vimeo.com/api/player.js"></script>', 'https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&badge=0'],
    ['<!-- Calendly inline widget begin -->\n<div class="calendly-inline-widget" data-url="https://calendly.com/example-studio/30min" style="min-width:320px;height:700px;"></div>\n<script type="text/javascript" src="https://assets.calendly.com/assets/external/widget.js" async></script>', 'https://calendly.com/example-studio/30min'],
    [`<iframe src="${MAP}" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>`, MAP],
    ['<script type="text/javascript" src="//www.opentable.com/widget/reservation/loader?rid=100000&type=standard&theme=standard&iframe=true&domain=com&lang=en-US&newtab=false"></script>', 'https://www.opentable.com/widget/reservation/loader?rid=100000&type=standard&theme=standard&iframe=true&domain=com&lang=en-US&newtab=false'],
    // Calendly's pop-up codes name the page to open inside their own script; and a person may copy the words before the code
    ['<link href="https://assets.calendly.com/assets/external/widget.css" rel="stylesheet">\n<script src="https://assets.calendly.com/assets/external/widget.js" async></script>\n<a href="" onclick="Calendly.initPopupWidget({url: \'https://calendly.com/example-studio/30min\'});return false;">Schedule time with me</a>', 'https://calendly.com/example-studio/30min'],
    ['Here is our map:\n' + `<iframe src="${MAP}" width="600"></iframe>`, MAP],
    ['calendly.com/example-studio/30min', 'https://calendly.com/example-studio/30min'], [`youtu.be/${BUNNY}`, `https://youtu.be/${BUNNY}`], ['  https://vimeo.com/76979871  ', VIMEO], ['<b>nothing here</b>', ''], [null, '']];
  ok('the address is found in a company’s own code for a page, and a link’s missing https:// is put back', pasted.every(([raw, at]) => T.pastedAddress(raw) === at), JSON.stringify(pasted.map(([raw, at]) => [T.pastedAddress(raw), at]).find(([a, b]) => a !== b)));
  CODES = pasted.slice(0, 5).map(([code]) => code);
  const [v] = validateBlocks([{ type: 'video', url: pasted[0][0], caption: 'Two minutes in the workshop' }]);
  ok('…so a video’s code can be pasted where its link goes, and nothing else of the code is kept', v?.url === pasted[0][1] && !JSON.stringify(v).includes('<'), JSON.stringify(v));
  const out = drawBlocks([{ type: 'video', url: pasted[0][0], caption: 'Two minutes in the workshop' }]);
  ok('…and with scripts off it opens the video’s own page, at the same moment', out.includes(`href="${YT}&amp;t=90s"`) && out.includes(`data-open="${ytPlayer('&start=90').replace(/&/g, '&amp;')}"`), out);
}

{
  // An older link or code starts with http://, and a page here only ever links to https://: the video wasn't drawn, and nothing said so
  const http = [[YT.replace('https:', 'http:'), YT], [`http://youtu.be/${BUNNY}`, `https://youtu.be/${BUNNY}`], ['HTTP://vimeo.com/76979871', VIMEO], [`//www.youtube.com/watch?v=${BUNNY}`, YT],
    [`<iframe width="420" height="315" src="http://www.youtube.com/embed/${BUNNY}" frameborder="0"></iframe>`, `https://www.youtube.com/embed/${BUNNY}`], ['http://videos.example.org/watch/9', 'https://videos.example.org/watch/9']];
  ok('a link that starts with http:// is kept at its https:// address, a pasted code’s too', http.every(([raw, at]) => T.pastedAddress(raw) === at), JSON.stringify(http.map(([raw, at]) => [T.pastedAddress(raw), at]).find(([a, b]) => a !== b)));
  const seen = http.map(([url]) => drawBlocks([{ type: 'video', url }])), inBlocks = drawBlocks([{ type: 'stack', items: [{ kind: 'video', url: http[0][0] }] }]);
  ok('…so its video is on the page, and plays there', seen.slice(0, 5).every((h) => count(h, ' data-open="') === 1) && count(seen[5], 'href="https://videos.example.org/watch/9"') === 1 && count(inBlocks, ' data-open="') === 1, JSON.stringify(seen.map((h) => count(h, ' data-open="'))));
}
{
  // Another company's code may hold no page to open, only a script that draws one: TikTok's, Instagram's, Wistia's. The first script's
  // address was taken for the video's link, so "Watch the video" opened a file of computer code on a client's live page.
  const scripts = {
    TikTok: '<blockquote class="tiktok-embed" cite="https://www.tiktok.com/@example/video/6718335390845095173" data-video-id="6718335390845095173"><section> <a target="_blank" href="https://www.tiktok.com/@example">@example</a> </section> </blockquote> <script async src="https://www.tiktok.com/embed.js"></script>',
    Instagram: '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/reel/Cexample/?utm_source=ig_embed" data-instgrm-version="14"></blockquote> <script async src="//www.instagram.com/embed.js"></script>',
    Wistia: '<script src="https://fast.wistia.com/player.js" async></script><script src="https://fast.wistia.com/embed/abc123.js" async type="module"></script><wistia-player media-id="abc123"></wistia-player>',
    'a look-alike': '<script src="//www.opentable.com.example.org/widget/reservation/loader?rid=100000"></script>' };
  const read = Object.entries(scripts).map(([who, code]) => [who, T.shortListTool(T.pastedAddress(code)), drawBlocks([{ type: 'video', url: code, caption: 'In a hurry' }, { type: 'tool', url: code }])]);
  ok('a script’s address is never a video’s link: TikTok’s, Instagram’s and Wistia’s codes draw nothing', read.every(([, tool, html]) => tool === null && !/href=|\.js/.test(html)), JSON.stringify(read.find(([, tool, html]) => tool || /href=|\.js/.test(html))));
  const words = (block) => { const c = SB.validateBlocks([block]); return c.length === 1 && SB.wordsCut(block, c[0]); };
  const codes = pastedCodes();
  ok('the publish check doesn’t say words were left off when a company’s code was pasted: in a section, in Blocks, in a column', codes.length === 5 && codes.every(([type, url]) => {
    const inBlocks = { kind: type === 'video' ? 'video' : 'tool', url }, b = { type, url, title: 'See us' };
    return words(b) === false && (type === 'tool' || words({ type: 'stack', items: [inBlocks] }) === false) && words({ type: 'columns', columns: [{ block: b }, { block: { type: 'richtext', body: 'Hello there' } }] }) === false;
  }), JSON.stringify(codes.map(([type, url]) => [type, words({ type, url, title: 'See us' })])));
  const long = `https://videos.example.org/watch/${'a'.repeat(900)}`;
  ok('…and still does when a link, or a text beside a pasted code, really was cut', SB.wordsCut({ url: long }, { url: long.slice(0, 500) }) === true && words({ type: 'tool', url: codes[2][1], intro: 'We take bookings every day of the week, morning and evening. '.repeat(12) }) === true, String(words({ type: 'tool', url: codes[2][1], intro: 'We take bookings every day of the week, morning and evening. '.repeat(12) })));
}

// ═══ C · the short list ═══
{
  const S = T.shortListTool;
  const cal = S('https://calendly.com/example-studio/30min?hide_gdpr_banner=1');
  ok('a Calendly link opens in the page, and on its own site', cal?.name === 'Calendly' && cal.open === 'https://calendly.com/example-studio/30min?hide_gdpr_banner=1' && cal.link === cal.open);
  ok('…but not Calendly’s own screens, its home page or a look-alike', ['https://calendly.com/', 'https://calendly.com/app/scheduled_events/user/me', 'https://calendly.com/login', 'https://calendly.com.example.org/x/30min', 'https://example.org/calendly.com/x'].every((u) => S(u) === null));
  const ot = S('https://www.opentable.com/restref/client/?rid=100000&restref=100000&lang=es-MX');
  ok('an OpenTable link with the restaurant’s number opens its table finder in the page', ot?.name === 'OpenTable' && /^https:\/\/www\.opentable\.com\/widget\/reservation\/canvas\?rid=100000&/.test(ot.open) && ot.open.includes('lang=es-MX') && ot.link.startsWith('https://www.opentable.com/restref/client/?rid=100000'), JSON.stringify(ot));
  const plain = S('https://www.opentable.com/r/example-bistro-burbank');
  ok('…one without a number only opens on OpenTable’s own site, and says so', plain?.open === null && plain.link === 'https://www.opentable.com/r/example-bistro-burbank');
  const map = S(MAP);
  ok('Google’s “Embed a map” code shows its map; the way out is the same spot on Google Maps', map?.name === 'Google Maps' && map.open === `https://www.google.com/maps/embed?pb=${encodeURIComponent(PB)}` && map.link === 'https://www.google.com/maps/search/?api=1&query=34.1808,-118.3089');
  const stops = `${PB}${'!4m2!2sStop on the way!3m1!1i5'.repeat(48)}`, far = `https://www.google.com/maps/embed?pb=${stops.replace(/ /g, '%20')}`;
  ok('…a long one, a route with many stops, is read whole', far.length > 1500 && far.length < 2000 && T.pastedAddress(far) === far && S(far)?.open === `https://www.google.com/maps/embed?pb=${encodeURIComponent(stops)}`, String(far.length));
  // the first is too long as pasted; the second only once its colons are written out, three letters each
  const tooLong = [`${MAP}${'!4m2!2sStop!3m1!1i5'.repeat(120)}`, `${MAP}${':'.repeat(700)}`];
  ok('…one too long to keep whole is refused, never cut and shown broken', tooLong.every((u) => S(T.pastedAddress(u)) === null && !validateBlocks([{ type: 'tool', url: u }]).length), tooLong.map((u) => u.length).join());
  ok('…any other Google page is not a map', ['https://www.google.com/maps/place/Burbank', 'https://www.google.com/maps/embed?pb=hello', 'https://www.google.com/search?q=x', 'https://forms.google.com/x', 'https://www.google.com.example.org/maps/embed?pb=!1m18!2d1.0!3d1.0!'].every((u) => S(u) === null));
  // stored, drawn and put back
  const raw = [{ type: 'tool', url: 'https://calendly.com/example-studio/30min' }, { type: 'tool', url: 'https://www.opentable.com/r/example-bistro-burbank', title: 'Dinner' }, { type: 'tool', url: `<iframe src="${MAP}"></iframe>` }, { type: 'tool', name: 'Not On The List', url: 'https://tool.example.org/x' }];
  const stored = validateBlocks(raw), drawn = resolveBlockMedia(stored, pic, { tools: [] });
  ok('an owner’s pasted link needs nobody to name it; any other company’s still does', drawn.map((b) => b.name).join() === 'Calendly,OpenTable,Google Maps', JSON.stringify(drawn));
  ok('an http:// link to one of the three is kept, at its https:// address', validateBlocks([{ type: 'tool', url: 'http://calendly.com/example-studio/30min' }])[0]?.url === 'https://calendly.com/example-studio/30min' && drawBlocks([{ type: 'tool', url: 'http://tool.example.org/x', name: 'Not On The List' }]) === '', JSON.stringify(validateBlocks([{ type: 'tool', url: 'http://calendly.com/example-studio/30min' }])));
  // the studio may name a tool of the same company: its own link stays its own, and an owner's pasted one still works
  const ours = [{ id: 'cal', name: 'Our calendar', url: 'https://calendly.com/example-studio/60min' }], whose = (b) => { const [d] = resolveBlockMedia(validateBlocks([{ type: 'tool', ...b }]), pic, { tools: ours }); return `${d?.name} ${!!d?.short}`; };
  ok('a pasted link goes by its maker’s name, even when the studio named another of the same company’s', whose({ url: 'https://calendly.com/example-studio/30min' }) === 'Calendly true', whose({ url: 'https://calendly.com/example-studio/30min' }));
  ok('…and the studio’s own link, or one under a name of its own, stays the studio’s', whose({ name: 'Our calendar', url: ours[0].url }) === 'Our calendar false' && whose({ name: 'Our calendar', url: 'https://calendly.com/example-studio/30min' }) === 'Our calendar false');
  ok('nothing worked out is stored: it goes back as the link it was', JSON.stringify(unresolveBlockMedia(drawn).map((b) => [b.url, 'short' in b])) === JSON.stringify(stored.slice(0, 3).map((b) => [b.url, false])), JSON.stringify(unresolveBlockMedia(drawn)));
  ok('…and a version holds its link once, so a list of what changed says “the link” and nothing more', drawn.every((b) => Object.values(b).filter((x) => /^https:/.test(x)).length === 1), JSON.stringify(drawn));
  const html = drawBlocks(raw);
  ok('each has the words a visitor wants, not the tool’s name', html.includes('>Book a time</h2>') && html.includes('>See open times</a>') && html.includes('>Dinner</h2>') && html.includes('>Find a table</a>') && html.includes('>Find us</h2>') && html.includes('>Show the map</a>'), html.slice(0, 400));
  ok('…and says what a press does: here, or on its own website', html.includes('Pressing it shows Calendly here, from Calendly’s own website.') && html.includes('It opens on OpenTable’s own website.') && !html.includes('Pressing it shows OpenTable'));
  ok('…only what a press can show carries an address to open', count(html, ' data-open="') === 2 && !/opentable[^>]*data-open/.test(html));
}

// ═══ D · on a published page ═══
const CAPTION = 'Two minutes in the workshop';
const WATCH = [
  { type: 'video', title: 'See us at work', url: YT, poster_id: id(1), caption: CAPTION },
  { type: 'stack', look: { background: 'dark' }, items: [{ kind: 'heading', text: 'How we make them' }, { kind: 'video', url: VIMEO, thumb: { of: 'vimeo:76979871', id: id(2) }, caption: 'From drawing to door' }] },
  { type: 'video', title: 'In a hurry', url: `https://www.youtube.com/shorts/${BUNNY}`, poster_id: id(3), look: { align: 'center' } },
  { type: 'stack', items: [{ kind: 'text', body: 'No picture for this one yet.' }, { kind: 'video', url: `https://youtu.be/${BUNNY}?t=90` }] },
  { type: 'video', title: 'On another site', url: 'https://videos.example.org/watch/9', poster_id: id(4), caption: 'Held somewhere else' },
];
const NAMED = [{ id: 'tables', name: 'Example Tables', url: 'https://tables.example.com/widget?venue=42' }, { id: 'gives', name: 'Example Gives', url: 'https://gives.example.org/box' }];
const BOOK = [
  { type: 'tool', url: 'https://calendly.com/example-studio/30min' },
  { type: 'tool', url: 'https://www.opentable.com/restref/client/?rid=100000&restref=100000' },
  { type: 'tool', url: MAP, height: 's' },
  { type: 'tool', title: 'A tool of the studio’s choosing', name: 'Example Tables', url: NAMED[0].url },
];
const site = (pages, more = {}) => {
  const fx = fixture('business-classic');
  fx.created_at = '2026-12-05T18:00:00Z';
  fx.content.settings = { ...fx.content.settings, outside_tools: NAMED, pages: pages.map(([slug, title, raw]) => { const { blocks, src } = composeBlocks(structuredClone(raw), () => null, pic, { tools: NAMED }); return { slug, title, blocks, blocks_src: src }; }), ...more };
  return fx;
};
const CONFIG = { baseUrl: 'https://shop.example', formEndpoint: 'https://db.test/f' };
const THREE = [['watch', 'Watch', WATCH], ['book', 'Book', BOOK], ['members', 'Members', [WATCH[0]]]];
const files = await renderSnapshot(site(THREE), CONFIG);
const page = (slug) => String(files[`${slug}/index.html`]);
const OUTSIDE = /youtube\.com|youtube-nocookie|youtu\.be|ytimg|vimeo\.com|vimeocdn|calendly\.com|opentable\.|google\.com|gstatic|tables\.example\.com/i;
{
  const watch = page('watch'), book = page('book');
  const pages = Object.entries(files).filter(([k, v]) => k.endsWith('.html') && typeof v === 'string');
  // the only places another company's address may stand: a link to press, and the privacy page's words
  const leaks = pages.filter(([, v]) => OUTSIDE.test(v.replace(/<a\b[^>]*>/g, ''))).map(([k]) => k);
  ok('nothing of another company is in a page but the links to press: no frame, no script, no picture, no early connection', !leaks.length && pages.every(([, v]) => !/<iframe|preconnect|dns-prefetch/i.test(v)), leaks.join(', '));
  ok('…nor in the stylesheet', !OUTSIDE.test(Object.entries(files).filter(([k]) => k.endsWith('.css')).map(([, v]) => v).join('')));
  ok('the picture the owner chose is the cover, with a play mark that is drawn, not a letter an iPhone turns into a sticker', watch.includes('/img/s0001-800.webp') && watch.includes('<span class="v-play" aria-hidden="true"><svg') && !watch.includes('▶'));
  // a page nobody touched must not lose the top and bottom of a square cover at its next publish: only a picture we fetched
  // ourselves (`thumb`) is cut to the player's shape
  const css = Object.entries(files).filter(([k]) => k.endsWith('.css')).map(([, v]) => v).join(''), fits = [...css.matchAll(/([^{}]+)\{[^}]*object-fit:cover[^}]*\}/g)].map((m) => m[1]).filter((s) => s.includes('.v-poster'));
  ok('…whole, whatever its shape: only the video’s own picture, fetched by us, is cut to the player’s shape', [...watch.matchAll(/class="v-link([^"]*)"/g)].map((m) => m[1].trim()).join('|') === '|vid-pic|vid-tall||' && fits.length > 0 && fits.every((s) => s.includes('.vid-pic ')) && !/(?:^|[},\n])\.vid-tall\{[^}]*max-width/.test(css), JSON.stringify([[...watch.matchAll(/class="v-link([^"]*)"/g)].map((m) => m[1]), fits]));
  ok('with scripts off each cover still opens the video on its own site', [YT, VIMEO, `https://www.youtube.com/shorts/${BUNNY}`, `https://youtu.be/${BUNNY}?t=90`, 'https://videos.example.org/watch/9'].every((u) => watch.includes(`href="${u}"`)));
  ok('…and the address its press opens rides beside it', [ytPlayer(), viPlayer(), ytPlayer('&start=90')].every((u) => watch.includes(`data-open="${u.replace(/&/g, '&amp;')}"`)));
  ok('a video held anywhere else stays a link out: no press', count(watch, 'class="v-link') === 5 && count(watch, ' data-open="') === 4 && !/videos\.example\.org[^>]*data-open/.test(watch));
  const seen = watch.replace(/<[^>]*>/g, ' ');
  ok('a caption shows once', count(seen, CAPTION) === 1 && count(seen, 'From drawing to door') === 1 && count(seen, 'Held somewhere else') === 1);
  ok('a screen reader hears which video each cover plays', ['Watch: Two minutes in the workshop', 'Watch: From drawing to door', 'Watch: In a hurry', 'Watch: Held somewhere else'].every((n) => watch.includes(`aria-label="${n}"`)));
  ok('…and the one with no picture is its own words, so its name is what it says', /data-from="YouTube"><span class="v-textlink"><svg[^>]*>.*?<\/svg>Watch the video<\/span><\/a>/.test(watch));
  ok('the four tools each have their button first', count(book, ' data-open="') === 4 && ['Calendly', 'OpenTable', 'Google Maps', 'Example Tables'].every((n) => book.includes(`data-from="${n}"`)));
}

// ═══ E · the site's own safety rule ═══
// as a publish builds it (routes/publish.ts): the drawn pages, and the same with Members sealed behind its password
const sealed = await lockPages(files, [{ slug: 'members', title: 'Members', ...await newPageLock('open sesame', 1000) }]);
const csp = await publishedCspFor([files, sealed], 'https://db.test', ['https://shop.example'], T.toolOrigins(NAMED));
const framesOf = (rule) => (/frame-src ([^;]+)/.exec(rule) || [])[1] || '';
{
  ok('the rule stays strict, and lets a frame load only from the companies these pages use', !cspIsLoose(csp) && framesOf(csp) === 'https://calendly.com https://player.vimeo.com https://tables.example.com https://www.google.com/maps/ https://www.opentable.com https://www.youtube-nocookie.com', csp);
  ok('…never the tool the studio named that no page shows', !csp.includes('gives.example.org'));
  const cspOf = async (pages, named = T.toolOrigins(NAMED)) => framesOf(await publishedCspFor([await renderSnapshot(site(pages), CONFIG)], 'https://db.test', [], named));
  const [one, none, out] = await Promise.all([cspOf([['watch', 'Watch', [WATCH[0]]]]), cspOf([['about-us', 'About us', [{ type: 'richtext', title: 'Hello', body: 'Words' }]]]), cspOf([['watch', 'Watch', [WATCH[4]]], ['book', 'Book', [{ type: 'tool', url: 'https://www.opentable.com/r/example-bistro-burbank' }]]])]);
  ok('one YouTube video adds one address', one === 'https://www.youtube-nocookie.com', one);
  ok('a site with nothing to open, or with links out only, allows no frame of anyone’s', none === '' && out === '', JSON.stringify([none, out]));
  ok('the press’s script is named by its fingerprint, and holds no address', csp.includes(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(T.PRESS_JS)))))}'`) && !/https?:|\/\//.test(T.PRESS_JS));
  ok('a page behind a password opens nothing to a reader of its file, and its press is named all the same', !/youtube|data-open/.test(String(sealed['members/index.html'])) && csp === await publishedCspFor([files, sealed], 'https://db.test', ['https://shop.example'], T.toolOrigins(NAMED)));
  const forged = { 'x.html': `<a data-open="https://evil.example.net/x">x</a><a data-open="https://www.google.com/accounts">x</a><a data-open="http://calendly.com/x">x</a><a data-open="https://calendly.com.evil.example.net/x">x</a><a data-open="https://www.opentable.com:8443/x">x</a><a data-open="javascript:1">x</a>` };
  ok('an address nobody named, put on a page by hand, is not let in', framesOf(await publishedCspFor([forged], 'https://db.test', [], T.toolOrigins(NAMED))) === '');
  ok('a site on the looser rule (its owner added an ad tag) can show them too: that rule lets secure pages in', /default-src [^;]*https:/.test(PUBLISHED_CSP_RESPONSE) && !/frame-src/.test(PUBLISHED_CSP_RESPONSE));
}

// ═══ F · the privacy page ═══
{
  const privacy = String(files['privacy/index.html']);
  ok('the privacy page names both video companies, once each, and says nothing loads before the press', privacy.includes('<h2>Videos</h2>') && privacy.includes('Some pages here can play a video from YouTube and Vimeo. Nothing from either loads until you press the video. Then that company’s player loads from its own website, inside this page, and its own privacy policy applies to what it collects.'));
  ok('…and every tool', privacy.includes('Some pages here can show a tool from another company: Calendly, OpenTable, Google Maps and Example Tables. Nothing from it loads until you press its button.'), (/Some pages here can show a tool[^<]*/.exec(privacy) || [])[0]);
  const say = async (pages) => String((await renderSnapshot(site(pages), CONFIG))['privacy/index.html']);
  const [one, links] = await Promise.all([say([['watch', 'Watch', [{ type: 'columns', columns: [{ block: { type: 'video', url: VIMEO } }, { block: { type: 'richtext', body: 'Words' } }] }]]]), say([['watch', 'Watch', [WATCH[4], { type: 'tool', url: 'https://www.opentable.com/r/example-bistro-burbank' }]]])]);
  ok('one company is named by name, from a video inside columns too', one.includes('Some pages here can play a video from Vimeo. Nothing from Vimeo loads until you press the video. Then Vimeo’s player loads'), (/<h2>Videos<\/h2>[\s\S]{0,300}/.exec(one) || [])[0]);
  ok('links out load nothing here, so the page doesn’t claim them', !links.includes('<h2>Videos</h2>') && !links.includes('Tools from other companies'));
}

// ═══ G · one short script, only where it's needed ═══
{
  const tag = `<script>${T.PRESS_JS}</script>`, at = Object.entries(files).filter(([k, v]) => k.endsWith('.html') && String(v).includes(tag)).map(([k]) => k).sort();
  ok('the press’s script is on the three pages with something to open, once each, and on no other', at.join() === 'book/index.html,members/index.html,watch/index.html' && at.every((k) => count(String(files[k]), tag) === 1), at.join());
  ok('it is short: under 1.5 KB, once a page however many videos', T.PRESS_JS.length < 1500, String(T.PRESS_JS.length));
  const plain = { 'a.html': '<html><body>Hello</body></html>', 'b.css': 'a[data-open]{}', 'c.bin': new Uint8Array(3) };
  ok('a page with none keeps its exact bytes', Object.entries(T.injectPress(plain)).every(([k, v]) => v === plain[k]));
  const canvas = await renderForBuilder(site(THREE), CONFIG), draft = await renderSnapshot(site(THREE), CONFIG, { inApp: true });
  ok('in the builder and on a shared draft (the app’s own address, which shows nobody’s frame) a press opens the video’s own site', [canvas, draft].every((m) => !String(m['watch/index.html']).includes(T.PRESS_JS) && String(m['watch/index.html']).includes(`href="${YT}"`)));
  const css = String(Object.entries(files).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))[1]), without = String(Object.entries(await renderSnapshot(site([['about-us', 'About us', [{ type: 'richtext', title: 'Hello', body: 'Words' }]]]), CONFIG)).find(([k]) => /^assets\/site-[0-9a-f]+\.css$/.test(k))[1]);
  ok('the frames’ styles go out with a page that has one, though only the script writes their names', ['.vid-frame{', '.tool-frame{', '.way-out{', '.tool-on'].every((c) => css.includes(c)));
  ok('…and not with a site that has none', ['.vid-', '.tool-', '.way-out', '.v-play'].every((c) => !without.includes(c)), ['.vid-', '.tool-', '.way-out', '.v-play'].filter((c) => without.includes(c)).join());
  // a section's layout is named v-<layout> on its own element (v-frame is a photo's coloured frame), so nothing of a video may be
  const layouts = new Set(Object.values(BLOCK_VARIANTS).flat().map((v) => `v-${v}`));
  const own = [...new Set([...page('watch').matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(' ')).filter((c) => /^v(id)?-/.test(c))), 'vid-frame', 'way-out'];
  ok('no class of a video is also a section layout’s name', own.length >= 6 && own.every((c) => !layouts.has(c)) && !SB.BLOCK_CSS.split('\n').some((l) => /^\.v-frame\b/.test(l)), own.filter((c) => layouts.has(c)).join());
}

// ═══ H · the pages the browser presses ═══
{
  const dir = new URL('../e2e/fixtures/video-tools-290/', import.meta.url);
  const cssPath = Object.keys(files).find((k) => /^assets\/site-[0-9a-f]+\.css$/.test(k));
  const bare = (html) => html.replace(/<script src="\/assets\/site-[0-9a-f]+\.js" defer><\/script>\n?/, '').replace(cssPath, 'assets/site.css');
  const want = { 'watch.html': bare(page('watch')), 'book.html': bare(page('book')), 'members.html': bare(page('members')), 'site.css': String(files[cssPath]), '_headers': mergeSecurityHeaders('', csp) };
  if (Deno.args.includes('--update-fixtures')) { Deno.mkdirSync(dir, { recursive: true }); for (const [k, v] of Object.entries(want)) Deno.writeTextFileSync(new URL(k, dir), v); }
  const stale = Object.entries(want).filter(([k, v]) => { try { return Deno.readTextFileSync(new URL(k, dir)) !== v; } catch { return true; } }).map(([k]) => k);
  ok('the browser’s pages are what the renderer draws today (regenerate: --update-fixtures)', !stale.length, stale.join(', '));
}

const failed = results.filter((x) => !x).length;
console.log(`\n════ VIDEOS AND TOOLS IN THE PAGE (290): ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
