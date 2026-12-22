// ── Developer tools in an old tab (builder item 979): a save never puts older colors back ──
//   deno run --allow-read tests/presence/developer_tools_979_test.mjs
// "Which pages carry it", under the HTML block, is kept with the colors and the type. They were sent as this page had read
// them when it was opened, so choosing the pages in a tab open since the morning put the morning's colors back.
// The page's own save, with pretend boxes and a pretend site. Made-up colors only.
let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];

const PAGE = Deno.readTextFileSync(new URL('../../developer.html', import.meta.url));
const from = (start, end) => { const at = PAGE.indexOf(start); if (at < 0 || PAGE.indexOf(start, at + 1) > 0) throw new Error(`“${start}” isn’t there once`); return PAGE.slice(at, PAGE.indexOf(end, at)); };
const CODE = from('function collect(){', 'function buildPreviewDoc(') + from('const BOXES=', 'function said(') + from('async function save(){', 'function notEnabled(').replace(/^/, PAGE.includes('const onto=') ? from('const onto=', '// One save at a time') : '');

const OLD = { accent: '#225588', radius: '6px' }, NEWER = { accent: '#1f4d3a', font_display: 'Fraunces', radius: '6px' };
/** The page as it was opened, with one file's boxes on it: [name, value]. `site.tokens` is what the site has. */
const open = (boxes, o = {}) => {
  const site = { tokens: { ...OLD }, css: '.a{}', html: '<p>Hi</p>', sent: [], refuse: '', gate: null, drawn: 0, said: [], ...o };
  const box = (k) => ({ k, value: OLD[k] || '', getAttribute: () => k }), all = Object.fromEntries(boxes.map((k) => [k, box(k)])), pick = { value: OLD.accent };
  const document = { querySelectorAll: () => Object.values(all), querySelector: (s) => (s.includes('"accent"') ? pick : null) };
  const api = async (path, method = 'GET', body) => {
    if (site.refuse === method) return { ok: false, status: 502, body: {} };
    if (method === 'GET') return { ok: true, body: { data: { theme_tokens: { ...site.tokens }, custom_css: site.css, custom_html: site.html } } };
    site.sent.push(structuredClone(body)); await site.gate;
    if (body.theme_tokens) site.tokens = Object.fromEntries(Object.entries(body.theme_tokens).filter(([, v]) => v !== 'not a color'));   // the server leaves out what it doesn't allow
    if ('custom_html' in body) site.html = body.custom_html;
    return { ok: true, body: { data: { saved: { theme_tokens: site.tokens, custom_css: site.css, custom_html: site.html } } } };
  };
  const page = new Function('document', '$', 'api', 'said', 'refreshPreview', `const STATE = { cust: { theme_tokens: ${JSON.stringify(OLD)}, custom_css: '.a{}', custom_html: '<p>Hi</p>' } };
    ${CODE}
    BOXES.forEach((k) => { KEPT[k] = JSON.stringify(STATE.cust[k]); });   // as load() leaves it
    return { save, STATE };`)(document, () => null, api, (x) => { if (x != null) site.said.push(x); }, () => { site.drawn++; });
  return { ...page, site, pick, set: (k, v) => { all[k].value = v; }, value: (k) => all[k].value };
};

{ // the pages chosen in a tab that was open while the colors changed
  const e = open(['html_pages']); e.site.tokens = { ...NEWER };
  e.set('html_pages', 'home'); await e.save();
  ok('979: choosing the pages keeps the colors and the type the site has now', ...same(e.site.tokens, { ...NEWER, html_pages: 'home' }));
  ok('979: and the colors’ own boxes, opened after it, show those', ...same(e.STATE.cust.theme_tokens, { ...NEWER, html_pages: 'home' }));
  e.set('html_pages', ''); await e.save();
  ok('979: “Every page” again takes only that away', ...same(e.site.tokens, NEWER));
  await e.save();
  ok('979: nothing changed, nothing sent', ...same(e.site.sent.length, 2));
}
{ // one color box changed in the old tab: the others follow the site
  const e = open(['accent', 'ink', 'radius', 'font_display']); e.site.tokens = { ...NEWER };
  e.set('radius', '12px'); await e.save();
  ok('979: one box changed: that one is saved, over what the site has now', ...same(e.site.tokens, { ...NEWER, radius: '12px' }));
  ok('979: the boxes nobody touched show it, the picker too, and the sample is drawn again', ...same([e.value('accent'), e.pick.value, e.value('font_display'), e.value('radius'), e.site.drawn], ['#1f4d3a', '#1f4d3a', 'Fraunces', '12px', 1]));
  e.set('ink', '#111111'); await e.save();
  ok('979: so the next one doesn’t put the old color back either', ...same(e.site.tokens, { ...NEWER, radius: '12px', ink: '#111111' }));
  e.site.tokens = { ink: '#111111' };   // the look set back to the original meanwhile
  e.set('radius', '4px'); await e.save();
  ok('979: a color taken off meanwhile stays off', ...same([e.site.tokens, e.value('accent'), e.value('font_display')], [{ ink: '#111111', radius: '4px' }, '', '']));
}
{ // both changed the same thing: the last one to choose wins, as it did
  const e = open(['accent']); e.site.tokens = { ...NEWER };
  e.set('accent', '#aa3300'); await e.save();
  ok('979: the same box changed in both places: this one, chosen last', ...same(e.site.tokens, { ...NEWER, accent: '#aa3300' }));
}
{ // typed on while the save is out
  let go; const e = open(['accent', 'radius'], { gate: new Promise((r) => { go = r; }) }); e.site.tokens = { ...NEWER };
  e.set('radius', '12px'); const first = e.save(); await new Promise((r) => setTimeout(r, 5));
  e.set('radius', '14px'); const second = e.save(); go(); e.site.gate = null; await first; await second;
  ok('979: changed again while its save was out: the newer one goes next, still with the site’s colors', ...same([e.site.sent.length, e.site.tokens, e.value('accent')], [2, { ...NEWER, radius: '14px' }, '#1f4d3a']));
}
{ // the read before the save is refused
  const e = open(['html_pages']); e.site.tokens = { ...NEWER }; e.site.refuse = 'GET';
  e.set('html_pages', 'home'); await e.save();
  ok('979: what the site has now can’t be read: it says it didn’t save, and nothing is sent', ...same([e.site.sent, e.site.said, e.value('html_pages')], [[], [false], 'home']));
  e.site.refuse = ''; await e.save();
  ok('979: Try again then saves it', ...same([e.site.tokens, e.site.said], [{ ...NEWER, html_pages: 'home' }, [false, true]]));
}
{ // as before: words that aren't allowed stay in their box, and the HTML goes by itself
  const e = open(['accent']); e.set('accent', 'not a color'); await e.save();
  ok('979: a value that isn’t allowed stays in its box, to be put right', e.value('accent') === 'not a color' && e.site.tokens.accent === undefined, e.value('accent'));
  const h = open([]); h.site.tokens = { ...NEWER }; h.STATE.cust.custom_html = '<p>Closed Mondays.</p>'; await h.save();
  ok('979: the HTML goes alone, without a read', ...same([h.site.sent, h.site.tokens], [[{ custom_html: '<p>Closed Mondays.</p>' }], NEWER]));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
