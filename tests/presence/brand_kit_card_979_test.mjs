// ── "Logo and brand colour" in Styles (builder item 979): what it says, and where it stands ──
//   deno run --allow-read tests/presence/brand_kit_card_979_test.mjs
// A brand kit that couldn't be read was "no kit yet": "Apply my brand" was gone, and nothing said why. After "Try again"
// on a look that couldn't load, the card stood below all the others until the page was opened again, and a pick of a
// header or a front-page layout, or either "apply" here, sent "Colours and fonts" down there too.
// The editor's own functions on a pretend page. Made-up colours and ids only.
let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const same = (a, b) => [JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)];

// ── the page: as much of one as the cards use ──
let doc;
class Bit {
  constructor(type, tag, data) { Object.assign(this, { nodeType: type, tagName: tag, data, childNodes: [], parentNode: null, style: {}, dataset: {}, on: {}, className: '', id: '', value: '', disabled: false, hidden: false, attrs: {} }); }
  get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.filter((n) => n.nodeType !== 8).map((n) => n.textContent).join(''); }
  set textContent(t) { [...this.childNodes].forEach((n) => n.remove()); if (t) this.append(String(t)); }
  set innerHTML(_) { this.textContent = ''; }
  append(...list) { list.forEach((n) => this.insertBefore(n instanceof Bit ? n : new Bit(3, '', String(n)), null)); }
  appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, at) {
    n.remove(); const i = at ? this.childNodes.indexOf(at) : this.childNodes.length;
    if (i < 0) throw new Error('that isn’t a child of it'); this.childNodes.splice(i, 0, n); n.parentNode = this; return n;
  }
  remove() {
    if (this.contains(doc.activeElement)) doc.activeElement = doc.body;
    if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null;
  }
  replaceWith(n) { if (n === this || !this.parentNode) return; this.parentNode.insertBefore(n, this); this.remove(); }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get below() { return this.childNodes.flatMap((n) => (n.nodeType === 1 ? [n, ...n.below] : [])); }
  querySelectorAll(sel) { const want = sel.split(',').map((x) => x.trim()); return this.below.filter((n) => want.some((w) => (w[0] === '.' ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.replace(/\[.*/, '')))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest() { return null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  get classList() { const c = () => this.className.split(' ').filter(Boolean); return { add: (x) => { this.className = [...c(), x].join(' '); }, contains: (x) => c().includes(x) }; }
  focus() { doc.activeElement = this; }
}

// ── the editor's own functions ──
const read = (f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
const FILES = { core: read('presence-core.js'), edit: read('presence-edit.js') };
const source = (file, name) => {
  const src = FILES[file], at = src.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  if (at < 0) throw new Error(`no ${name} in ${file}`);
  const one = src.slice(at, src.indexOf('\n', at));
  return /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : src.slice(at, src.indexOf('\n}', at) + 2);
};
const EL = FILES.core.match(/^const el = .*$/m)[0], NICE = source('core', 'nice');
const PARTS = [EL, NICE, ...['remountInPlace', 'normHexJs', 'styleBrandColour', 'stylePalette'].map((n) => source('core', n)),
  ...['designCardRedraw', 'mountBrandKitCard', 'mountDesignCard', 'designCardIn', 'pillRow', 'navStyleRow', 'stab'].map((n) => source('edit', n))].join('\n');
const LOGO = '00000000-0000-4000-8000-000000000001', KIT = { primary: '#2f5d8a', heading_font: 'Fraunces', body_font: 'Inter', corner: '8px', logo_media_id: LOGO };
const TOKENS = { accent: '#2f5d8a', font_display: 'Fraunces', font_body: 'Inter', radius: '8px' };

/** Styles opened on a site: `kit` and `look` are what the server answers for each, or a status it refuses with. */
const open = async (o = {}) => {
  doc = { body: new Bit(1, 'body', '') }; doc.activeElement = doc.body;
  const host = new Bit(1, 'div', ''); host.id = 'designHost'; doc.body.append(host);
  const site = { kit: KIT, look: 200, sent: [], said: [], ...o };
  const refused = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const card = (id) => () => { if (doc.body.below.some((n) => n.id === id)) return; const n = new Bit(1, 'div', ''); n.id = id; host.append(n); };
  const nothing = () => {}, row = (into) => { const n = new Bit(1, 'div', ''); into?.append?.(n); return n; };
  const ctx = {
    document: { createElement: (t) => new Bit(1, t, ''), createTextNode: (t) => new Bit(3, '', t), createComment: (t) => new Bit(8, '', t), get activeElement() { return doc.activeElement; } },
    $: (id) => doc.body.below.find((n) => n.id === id) || null, S: { site: { id: 's1', template_slug: 'harbor' }, settings: { logo_media_id: LOGO, nav_style: '', hero_layout: '' } },
    api: async (method, route, body) => {
      if (method !== 'GET') site.sent.push([method, route, body]);
      if (route === '/dev/customization') return site.look === 200 ? { data: { theme_tokens: { ...TOKENS }, looks: [], font_library: [] } } : refused(site.look, 'That couldn’t load just now.');
      if (route === '/dev/brand-kit' && method === 'GET') return typeof site.kit === 'number' ? refused(site.kit, 'The brand kit couldn’t load just now. Please try again.') : { data: { brand_kit: site.kit && { ...site.kit } } };
      if (route === '/dev/brand-kit') site.kit = { ...body.brand_kit };
      return { data: { brand_kit: site.kit, applied_tokens: { ...TOKENS, accent: site.kit.primary } } };
    },
    settingsPut: async (v) => { site.sent.push(['PUT', '/settings', v]); Object.assign(ctx.S.settings, v); }, toast: (words, bad) => site.said.push(bad ? '! ' + words : words),
    dcSiteColours: () => ({ accent: '#2f5d8a' }), mediaThumb: () => new Bit(1, 'img', ''), fontRows: row, lookTiles: row, motionRow: row, siteIconRow: () => row(), renderBrandImageryReport: nothing, lookIsOn: () => false,
    ...Object.fromEntries(['whisper', 'scheduleChangesRefresh', 'refreshDesignPreview', 'openPicker', 'saveTokens', 'openingOfferCard', 'mountFontLibrary', 'heroLayoutSays', 'buttonSetRows', 'mountTemplateGallery', 'mountBlockTray', 'renderPagesBar', 'logoPalette', 'ovDarkenUntil', 'renderHFCard'].map((n) => [n, nothing])),
    mountSectionsCard: card('sectionsCard'), mountBlocksCard: card('blocksCard'), mountFormsCard: card('formsCard'), mountDevCssCard: card('devCssCard'),
    PALETTES: [], TYPE_PRESETS: [], SIZE_OPTS: [], CORNER_OPTS: [], BG_OPTS: [], DENSITY_OPTS: [], OPEN_NOW_OPTS: [], HERO_SIDES: {}, SUGGEST: {}, FIXED_COLOR_TEMPLATES: new Set(),
  };
  const page = new Function(...Object.keys(ctx), `let BRAND_KIT_FOLLOW = null, DESIGN_DEV = null, DESIGN_TOKENS = {}, DESIGN_FONTS = [], STYLE_LOOKS = [], LOOK_CLEAR = {};
    ${PARTS}\nreturn { mountDesignCard, designCardRedraw };`)(...Object.values(ctx));
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
  const first = page.mountDesignCard(); if (o.meanwhile) o.meanwhile(page); await first; await settle();
  const kit = () => ctx.$('brandKitCard'), button = (words, into = doc.body) => into.querySelectorAll('button').find((b) => b.textContent.startsWith(words));
  return {
    site, ctx, page, settle, kit, button, order: () => host.childNodes.map((n) => (n.nodeType === 8 ? `(${n.data})` : n.id)),
    press: async (words, into) => { const b = button(words, into); if (!b) throw new Error(`no “${words}” button`); b.focus(); b.on.click(); await settle(); },
  };
};
const ORDER = ['brandKitCard', 'designCard', 'sectionsCard', 'blocksCard', 'formsCard', 'devCssCard'];

// ═══ 1 · a brand kit that couldn't be read ═══
{
  const e = await open({ kit: 502 }), words = () => e.kit()?.textContent || '';
  ok('979: the card is there, with the site’s logo and colour', words().includes('Logo and brand colour') && !!e.button('Change logo', e.kit()) && e.kit().querySelectorAll('input').some((i) => i.value === '#2f5d8a'), words());
  ok('979: it says the saved kit couldn’t be checked, with a way to try again', /couldn’t check/.test(words()) && !!e.button('Try again', e.kit()) && !e.button('Apply my brand'), words());
  await e.press('Try again', e.kit());
  ok('979: still refused: still said, and the button keeps the keyboard', /couldn’t check/.test(words()) && doc.activeElement === e.button('Try again', e.kit()) && doc.activeElement !== undefined, doc.activeElement?.textContent);
  e.site.kit = KIT;
  await e.press('Try again', e.kit());
  ok('979: read: “Apply my brand” is there, and the words are gone', !!e.button('Apply my brand', e.kit()) && !/couldn’t check/.test(words()) && !e.button('Try again'), words());
  ok('979: in its own place, first', ...same(e.order(), ORDER));
  ok('979: nothing was saved by any of it', ...same(e.site.sent, []));

  const none = await open({ kit: null });
  ok('979: a site with no kit yet says nothing about one, as before', !/couldn’t check/.test(none.kit().textContent) && !none.button('Apply my brand') && !none.button('Try again') && !!none.button('Build & apply brand kit'));
  const not = await open({ kit: 403 });
  ok('979: someone who may not set the look has no card, as before', !not.kit());
}

{ // "Apply my brand" after the kit was changed: by "Build & apply" in this same card, or in another window
  const NEWER = { ...KIT, primary: '#1f4d3a', heading_font: 'Lora' }, puts = (e) => e.site.sent.filter(([m, r]) => m === 'PUT' && r === '/dev/brand-kit').map((x) => x[2].brand_kit);
  const e = await open(); e.site.kit = { ...NEWER };
  await e.press('Apply my brand');
  ok('979: “Apply my brand” keeps the colour saved last, with the type the site has now (was: the colour this card opened with)', ...same(puts(e).map((k) => [k.primary, k.heading_font]), [['#1f4d3a', 'Fraunces']]));
  const as = await open(); await as.press('Apply my brand');
  ok('979: with the type and corners as the kit has them, it only applies it', ...same([puts(as), as.site.said], [[], ['Brand applied — publish to take it live']]));
  const no = await open(); no.site.kit = 502;
  await no.press('Apply my brand');
  ok('979: a kit that can’t be read just then: it says so, and nothing is saved or applied', ...same([no.site.sent, no.site.said], [[], ['! The brand kit couldn’t load just now. Please try again.']]));
}

// ═══ 2 · where the two cards stand ═══
{
  const lost = await open({ look: 502 });
  ok('979: a look that couldn’t load is said, and the rest is there', /couldn’t load just now/.test(lost.ctx.$('designCard').textContent) && !lost.kit() && !!lost.ctx.$('blocksCard'), lost.order().join(' '));
  lost.site.look = 200;
  await lost.press('Try again');
  ok('979: Try again puts “Logo and brand colour” first, above the colours', ...same(lost.order(), ORDER));

  const e = await open();
  ok('979: opened as before', ...same(e.order(), ORDER));
  await e.press('Centered');
  ok('979: a header picked: the cards stay where they were', ...same(e.order(), ORDER));
  ok('979: and the pick keeps the keyboard', doc.activeElement.textContent.startsWith('Centered'), doc.activeElement.textContent);
  await e.press('Type only');
  ok('979: a front-page layout picked: the same', ...same([e.order(), e.site.sent.map((x) => x[2])], [ORDER, [{ nav_style: 'centered' }, { hero_layout: 'type' }]]));
  await e.press('Apply my brand');
  ok('979: the brand applied: the same', ...same([e.order(), e.site.said.at(-1)], [ORDER, 'Brand applied — publish to take it live']));
  await e.press('Build & apply brand kit');
  ok('979: the kit built again: the same', ...same([e.order(), e.site.said.at(-1)], [ORDER, 'Applied. Publish to take it live']));

  // an Undo of something else draws the card again while a pick is still reading the look
  const both = await open(), pick = both.press('Standard'); both.page.designCardRedraw(); await pick; await both.settle();
  ok('979: drawn twice at once, it is still one card, in its place', ...same(both.order(), ORDER));
  const early = await open({ meanwhile: (p) => { p.designCardRedraw(); } });
  ok('979: the same while the look is being read for the first time', ...same(early.order(), ORDER));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
