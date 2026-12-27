// ── Builder item 290: a link, or a company's code for a page, pasted into the editor ──
//   deno run --allow-read --allow-env --allow-net tests/presence/pasted_link_290_test.mjs
// The section panel says at once what a pasted link does (it plays on the page, it opens in a new
// tab, it can't go there and why), before anything is saved. The editor can't load the server's
// TypeScript, so presence-edit.js (and presence-tools.js, for the three tools) reads a paste with a copy of lib/outside_tools.ts. This gives both
// the same links and codes, one of every kind, and fails when they answer differently (A, B); then it
// holds what the panel says to the person (C, D). Every business, name and address is made up; the
// two videos are free ones made for trying players out.
import { liftFrom } from './page_fns.mjs';
const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${note && !p ? ' — ' + note : ''}`); };

const T = await import('../../supabase/functions/presence/lib/outside_tools.ts');
const SB = await import('../../supabase/functions/presence/lib/site_blocks.ts');
const edit = liftFrom('presence-edit.js', ['PASTED_CODE', 'pastedLink', 'webLink', 'linkKept', 'videoKey', 'NO_LINK_IN_CODE', 'videoNo']);
// the tools' own half is a part that loads as such a section is opened, and reads a paste with Edit mode's
const E = { ...edit, ...liftFrom('presence-tools.js', ['TOOL_WORDS', 'toolLink', 'linkSite', 'toolPasted', 'toolYes', 'toolNo'], { scope: edit }) };

const BUNNY = 'aqz-KE-bpKQ', YT = `https://www.youtube.com/watch?v=${BUNNY}`, VIMEO = 'https://vimeo.com/76979871';
const PB = '!1m18!1m12!1m3!1d3300!2d-118.3089!3d34.1808!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0!2sOlive!5e0!3m2!1sen!2sus!4v1';
const MAP = `https://www.google.com/maps/embed?pb=${PB}`;
const CAL = 'https://calendly.com/example-studio/30min', OT = 'https://www.opentable.com/restref/client/?rid=100000&restref=100000';
// the codes each company gives out, as they are copied
const CODE = {
  youtube: `<iframe width="560" height="315" src="https://www.youtube.com/embed/${BUNNY}?si=Ab1&amp;start=90" title="YouTube video player" frameborder="0" allowfullscreen></iframe>`,
  vimeo: '<div style="padding:56.25% 0 0 0;position:relative;"><iframe src="https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&amp;badge=0" frameborder="0"></iframe></div><script src="https://player.vimeo.com/api/player.js"></script>',
  calendlyInline: '<!-- Calendly inline widget begin -->\n<div class="calendly-inline-widget" data-url="https://calendly.com/example-studio/30min" style="min-width:320px;height:700px;"></div>\n<script type="text/javascript" src="https://assets.calendly.com/assets/external/widget.js" async></script>\n<!-- Calendly inline widget end -->',
  calendlyText: '<!-- Calendly link widget begin -->\n<link href="https://assets.calendly.com/assets/external/widget.css" rel="stylesheet">\n<script src="https://assets.calendly.com/assets/external/widget.js" type="text/javascript" async></script>\n<a href="" onclick="Calendly.initPopupWidget({url: \'https://calendly.com/example-studio/30min\'});return false;">Schedule time with me</a>\n<!-- Calendly link widget end -->',
  calendlyBadge: '<link href="https://assets.calendly.com/assets/external/widget.css" rel="stylesheet">\n<script src="https://assets.calendly.com/assets/external/widget.js" type="text/javascript" async></script>\n<script type="text/javascript">window.onload = function() { Calendly.initBadgeWidget({ url: \'https://calendly.com/example-studio/30min\', text: \'Schedule time with me\', color: \'#0069ff\' }); }</script>',
  opentable: '<script type="text/javascript" src="//www.opentable.com/widget/reservation/loader?rid=100000&type=standard&theme=standard&iframe=true&domain=com&lang=en-US&newtab=false"></script>',
  google: `<iframe src="${MAP}" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>`,
};
// codes that hold a script of their own and no page to open: the script is never the link (the reader's finding 8, Dec 21)
const SCRIPTS = {
  tiktok: '<blockquote class="tiktok-embed" cite="https://www.tiktok.com/@example/video/6718335390845095173" data-video-id="6718335390845095173"><section> <a target="_blank" href="https://www.tiktok.com/@example">@example</a> </section> </blockquote> <script async src="https://www.tiktok.com/embed.js"></script>',
  instagram: '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/reel/Cexample/" data-instgrm-version="14"></blockquote> <script async src="//www.instagram.com/embed.js"></script>',
  wistia: '<script src="https://fast.wistia.com/player.js" async></script><script src="https://fast.wistia.com/embed/abc123.js" async type="module"></script><wistia-player media-id="abc123"></wistia-player>',
  lookalike: '<script src="//www.opentable.com.example.org/widget/reservation/loader?rid=100000"></script>',
};
const LINKS = [
  ...Object.values(SCRIPTS), `<iframe width="420" height="315" src="http://www.youtube.com/embed/${BUNNY}" frameborder="0"></iframe>`, `//www.youtube.com/watch?v=${BUNNY}`, 'HTTP://vimeo.com/76979871', 'http://videos.example.org/watch/9',
  ...Object.values(CODE), ...Object.values(CODE).map((c) => `Here is the code for our page:\n${c}`),
  YT, `${YT}&t=90`, `http://www.youtube.com/watch?v=${BUNNY}`, `https://youtube.com/watch?feature=shared&v=${BUNNY}`, `https://m.youtube.com/watch?v=${BUNNY}&pp=x`, `https://music.youtube.com/watch?v=${BUNNY}`, `https://youtu.be/${BUNNY}`, `https://youtu.be/${BUNNY}?si=Ab_c-1`, `youtu.be/${BUNNY}`, `www.youtube.com/watch?v=${BUNNY}`,
  `https://www.youtube.com/live/${BUNNY}`, `https://www.youtube.com/v/${BUNNY}`, `https://www.youtube.com/shorts/${BUNNY}`, `https://www.youtube.com/embed/${BUNNY}`, `https://www.youtube-nocookie.com/embed/${BUNNY}?si=x`, `${YT}&list=PL1234567890`,
  'https://www.youtube.com/playlist?list=PL1234567890', 'https://www.youtube.com/embed/videoseries?list=PL1', 'https://www.youtube.com/embed/live_stream?channel=UC1', 'https://www.youtube.com/@example', 'https://www.youtube.com/', `https://www.youtube.com/watch?v=${BUNNY}x`, `https://youtube.com.example.org/watch?v=${BUNNY}`, `https://notyoutube.com/watch?v=${BUNNY}`, `https://me:pw@www.youtube.com/watch?v=${BUNNY}`, `https://www.youtube.com:8443/watch?v=${BUNNY}`, `ftp://www.youtube.com/watch?v=${BUNNY}`,
  VIMEO, `${VIMEO}/`, `  ${VIMEO}  `, `${VIMEO}#t=45s`, 'https://www.vimeo.com/76979871?share=copy', 'https://vimeo.com/channels/staffpicks/76979871', 'https://vimeo.com/groups/shortfilms/videos/76979871', 'https://vimeo.com/showcase/1234567/video/76979871', 'https://vimeo.com/album/1234567/video/76979871', 'https://vimeo.com/manage/videos/76979871', 'https://player.vimeo.com/video/76979871', 'https://vimeo.com/76979871/0a1b2c3d4e', 'https://vimeo.com/76979871/0a1b2c3d4e?share=copy', 'https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&title=0', 'https://player.vimeo.com/video/76979871?h=not-a-code', 'https://vimeo.com/user123', 'https://vimeo.com/channels/staffpicks', 'https://vimeo.com/',
  CAL, 'calendly.com/example-studio/30min', 'http://calendly.com/example-studio/30min', 'https://www.calendly.com/example-studio', 'https://calendly.com/example-studio/30min?hide_gdpr_banner=1&primary_color=0069ff', 'https://calendly.com/d/abc-123/consultation', 'https://calendly.com/', 'https://calendly.com/app/scheduled_events/user/me', 'https://calendly.com/event_types/user/me', 'https://calendly.com/login', 'https://calendly.com/Login', 'https://calendly.com.example.org/x/30min', 'https://example.org/calendly.com/x',
  OT, `${OT}&lang=es-MX`, `${OT}&lang=../x`, 'https://www.opentable.com/r/example-bistro-burbank', 'https://www.opentable.com/r/example-bistro-burbank?rid=100000', 'opentable.com/r/example-bistro-burbank', 'http://opentable.com/r/example-bistro-burbank', 'https://www.opentable.co.uk/restref/client/?rid=7', 'https://www.opentable.com/restref/client/?rid=abc', 'https://www.opentable.com/', 'https://www.opentable.com.example.org/r/x', 'https://www.opentable.xyz/r/x',
  MAP, `https://maps.google.com/maps/embed?pb=${PB}`, `${MAP}#x`, 'https://www.google.com/maps/embed?pb=hello', 'https://www.google.com/maps/embed?pb=!4v1!6m8!1m7!1sxyz!2m2!1d34.1!2d-118.3!3f90', 'https://www.google.com/maps/place/Example', 'https://maps.app.goo.gl/AbCdEf123', 'https://goo.gl/maps/AbCd', 'https://g.page/example', 'https://www.google.com/search?q=x', 'https://forms.google.com/x', 'https://www.google.com.example.org/maps/embed?pb=!1m18!2d1.0!3d1.0!', `${MAP}${'!4m2!2sStop!3m1!1i5'.repeat(48)}`, `${MAP}${'!4m2!2sStop!3m1!1i5'.repeat(120)}`, `${MAP}${':'.repeat(700)}`,
  'https://tables.example.com/widget?venue=42', 'https://videos.example.org/watch/9', 'https://example.org/film.mp4', `https://example.org/?u=https://youtu.be/${BUNNY}`, '<b>nothing here</b>', '<iframe src=""></iframe>', '<iframe src="javascript:alert(1)"></iframe>', '<iframe src="data:text/html,hello"></iframe>', '<img src="https://example.org/x.png">', 'javascript:alert(1)', 'hello there', 'two  words\nand a line', 'example.org', '5 < 6', '', '   ', null, undefined, 42,
];
const say = (x) => JSON.stringify(String(x).slice(0, 110));

// ═══ A · the editor finds the same address, and the same video, as the server ═══
{
  const off = LINKS.filter((l) => E.pastedLink(l).slice(0, 2000) !== T.pastedAddress(l));
  ok(`both read the same one address out of ${LINKS.length} pastes`, !off.length, off.map((l) => `${say(l)}: ${say(E.pastedLink(l))} / ${say(T.pastedAddress(l))}`).join('; '));
  const vids = LINKS.filter((l) => E.videoKey(l) !== (T.playableVideo(T.pastedAddress(l))?.key || ''));
  ok('…name the same video, or none', !vids.length, vids.map((l) => `${say(l)}: ${E.videoKey(l)}`).join('; '));
  ok('…and the table has both kinds, many times over', LINKS.filter(E.videoKey).length > 25 && LINKS.filter((l) => !E.videoKey(l)).length > 60, `${LINKS.filter(E.videoKey).length}`);
  ok('code never comes through as code: what is read is one address, or nothing', LINKS.every((l) => { const at = E.pastedLink(l); return !E.PASTED_CODE.test(String(l)) || (!/[<>"]/.test(at) && !/\s/.test(at)); }), LINKS.filter((l) => /[<>"]/.test(E.pastedLink(l))).map(say).join());
}

// ═══ B · the same three tools, and the same address of each ═══
{
  const off = LINKS.filter((l) => !E.toolLink(l) !== !T.shortListTool(T.pastedAddress(l)));
  ok('the editor takes a tool’s link exactly when the server draws it', !off.length, off.map(say).join('; '));
  const good = LINKS.filter((l) => E.toolLink(l));
  ok('…many of each of the three', ['Calendly', 'OpenTable', 'Google Maps'].every((n) => good.filter((l) => E.toolLink(l).name === n).length >= 3), good.map((l) => E.toolLink(l).name).join());
  const same = (l) => JSON.stringify(T.shortListTool(E.toolLink(l).url)) === JSON.stringify(T.shortListTool(T.pastedAddress(l)));
  ok('…and the one address it keeps draws the very same tool as what was pasted', good.every(same), good.filter((l) => !same(l)).map(say).join('; '));
  ok('…and says rightly whether a press opens it on the page', good.every((l) => E.toolLink(l).here === !!T.shortListTool(T.pastedAddress(l)).open));
  ok('the address it keeps goes through the server’s own check and is drawn', good.every((l) => { const [b] = SB.validateBlocks([{ type: 'tool', name: '', url: E.toolLink(l).url }]); const [d] = b ? SB.resolveBlockMedia([b], () => null, { tools: [] }) : []; return d?.short === true && d.name === E.toolLink(l).name; }), good.filter((l) => !SB.validateBlocks([{ type: 'tool', name: '', url: E.toolLink(l).url }]).length).map(say).join('; '));
  ok('it keeps nothing but a web address: no code, no spaces', good.every((l) => /^https:\/\/[^\s<>"]+$/.test(E.toolLink(l).url)));
  ok('the words in gray in the boxes are the words the page shows', JSON.stringify(Object.entries(E.TOOL_WORDS)) === JSON.stringify(Object.entries(T.SHORT_LIST_WORDS).map(([k, v]) => [k, [v.heading, v.button]])));
}

// ═══ C · whose tool a section shows, when the studio names some too ═══
{
  const drawn = (b, tools) => { const [v] = SB.validateBlocks([{ type: 'tool', ...b }]); const [d] = v ? SB.resolveBlockMedia([v], () => null, { tools }) : []; return d ? (d.short ? 'pasted' : 'named') : 'none'; };
  const mine = (b, tools) => (E.toolPasted(b, tools) ? 'pasted' : tools.some((t) => E.linkSite(t.url) === E.linkSite(b.url)) ? 'named' : 'none');
  const other = { id: 'cal', name: 'Our calendar', url: 'https://calendly.com/example-studio/60min' }, tables = { id: 'tables', name: 'Example Tables', url: 'https://tables.example.com/widget?venue=42' };
  const cases = [[{ url: CAL }, []], [{ url: CAL }, [tables]], [{ url: CAL }, [other]], [{ name: 'Our calendar', url: other.url }, [other]], [{ name: '', url: other.url }, [other]], [{ name: 'Calendly', url: other.url }, [other]], [{ name: 'Our calendar', url: CAL }, [other]], [{ name: 'Calendly', url: CAL }, [other]],
    [{ name: tables.name, url: tables.url }, [tables]], [{ name: tables.name, url: tables.url }, []], [{ name: 'Example Tables', url: 'https://tables.example.com/widget?venue=9' }, [tables]], [{ name: '', url: '' }, [tables]], [{ url: 'https://calendly.com/' }, []]];
  const off = cases.filter(([b, t]) => mine(b, t) !== drawn(b, t));
  ok('the panel and the page agree on whose tool it is: pasted here, named by the studio, or neither', !off.length, off.map((c) => `${JSON.stringify(c)}: ${mine(...c)} / ${drawn(...c)}`).join('; '));
}

// ═══ D · what the panel says ═══
{
  const no = (raw, tools = [], studio = false) => E.toolNo(raw, tools, studio);
  const says = [
    ['https://maps.app.goo.gl/AbCdEf123', /^That link opens Google Maps, but a page can’t show it\. .*choose Share, then Embed a map, and paste the code here\.$/],
    ['https://www.google.com/maps/place/Example', /^That link opens Google Maps/], ['https://www.google.com/maps/embed?pb=!4v1!6m8!1m7', /^That map can’t go on a page\./],
    ['https://calendly.com/login', /^That’s one of Calendly’s own pages\./], ['https://www.opentable.com/', /^That’s OpenTable’s front page\./],
    [YT, /^That’s a video\. Add a Video section, and paste it there\.$/], [CODE.vimeo, /^That’s a video\./],
    ['https://www.example.org/widget', /^That’s from example\.org\. Only Calendly, OpenTable and Google Maps go here\. For any other tool, ask your studio\.$/],
    ['<b>nothing here</b>', /^There’s no link in that code\./], ['hello there', /^That isn’t a link\./], ['calendly', /^That isn’t a link\./],
  ];
  const off = says.filter(([raw, want]) => E.toolLink(raw) || !want.test(no(raw)));
  ok('each wrong paste is refused with what to do about it', !off.length, off.map(([raw]) => `${say(raw)}: ${no(raw)}`).join('; '));
  ok('the studio is told to name another tool, not to ask itself', /Name any other tool for this site below\.$/.test(no('https://example.org/x', [], true)));
  ok('a link to a tool the studio already named points to the list below', no('https://tables.example.com/anything', [{ id: 't', name: 'Example Tables', url: 'https://tables.example.com/widget' }]) === 'Example Tables is already here to choose, below.');
  const wrong = LINKS.filter((l) => String(l ?? '').trim() && !E.toolLink(l)), poor = wrong.map((l) => [l, no(l)]).filter(([, w]) => !w || w.length >= 190 || !/\.$/.test(w) || /undefined|null|iframe|URL|HTML/.test(w));
  ok('every refusal is short, plain and ends its sentence', wrong.length > 40 && !poor.length, poor.map(([l, w]) => `${say(l)}: ${w}`).join('; '));
  ok('a good one says where it opens', E.toolYes(E.toolLink(CAL)) === 'That’s your Calendly link. It opens right on your page when a visitor presses the button.' && /^That’s your Google map\. It opens right on your page/.test(E.toolYes(E.toolLink(MAP))) && /^That’s your OpenTable link\. The button opens it on OpenTable’s own website\. To show it on your page, paste the code OpenTable gives you instead\.$/.test(E.toolYes(E.toolLink('https://www.opentable.com/r/example-bistro-burbank'))));
  // a video's box: silent when the video plays on the page, or the box is empty
  ok('a video that plays on the page needs no words', [YT, VIMEO, CODE.youtube, '', '  '].every((l) => E.videoNo(l) === ''));
  ok('…one that doesn’t says so, and why', E.videoNo('https://www.youtube.com/playlist?list=PL1') === 'This one opens on its own website: it isn’t a link to one video.' && E.videoNo('https://videos.example.org/watch/9') === 'This one opens on its own website: only a YouTube or Vimeo video plays on your page.' && E.videoNo('our film') === 'That isn’t a link. Paste a YouTube or Vimeo link.' && E.videoNo('<b>x</b>') === E.NO_LINK_IN_CODE);
  // a link with words after it, or two at once: the page draws nothing for it, so the box doesn't take it
  const MORE = [`${YT} our tour`, 'https://youtu.be/' + BUNNY + '?si=abc our tour', `${VIMEO} ${YT}`, `${CAL} book with me`];
  ok('a link with more after it isn’t a link: the good one stays, and the box says why', MORE.every((l) => E.webLink(E.pastedLink(l)) === null && E.linkKept(l, YT) === YT && E.toolLink(l) === null && /^That isn’t a link\./.test(E.videoNo(l)) && /^That isn’t a link\./.test(no(l))),
    MORE.map((l) => `${say(l)}: ${E.videoNo(l) || 'nothing said'} / ${no(l) || 'nothing said'}`).join('; '));
  ok('…and a code with a script and no page in it asks for the link itself', Object.values(SCRIPTS).every((c) => E.pastedLink(c) === '' && E.videoNo(c) === E.NO_LINK_IN_CODE && no(c) === E.NO_LINK_IN_CODE), Object.values(SCRIPTS).map((c) => E.videoNo(c)).join(' / '));
  // what a box keeps
  ok('an older http:// link is kept at its https:// address, the only kind a page here opens', E.linkKept(`http://www.youtube.com/watch?v=${BUNNY}`, '') === YT && E.linkKept('http://videos.example.org/watch/9', '') === 'https://videos.example.org/watch/9');
  ok('a box keeps its link, nothing once it is emptied, and the last good one when this isn’t a link', E.linkKept(CODE.youtube, 'https://a.example') === `https://www.youtube.com/embed/${BUNNY}?si=Ab1&start=90` && E.linkKept('  ', VIMEO) === '' && E.linkKept('our film', VIMEO) === VIMEO && E.linkKept('<b>x</b>', '') === '' && E.linkKept(`youtu.be/${BUNNY}`, '') === `https://youtu.be/${BUNNY}`);
  ok('…so no code is ever saved from it', LINKS.every((l) => !/[<>]/.test(E.linkKept(String(l ?? ''), ''))));
}

const passed = results.filter(Boolean).length;
console.log(`\nresult: ${passed}/${results.length} passed`);
if (passed !== results.length) Deno.exit(1);
