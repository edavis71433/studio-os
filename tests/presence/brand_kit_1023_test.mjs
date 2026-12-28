// ── One press of "Build & apply brand kit" can't color a site nobody picked a color for (builder item 1023) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/brand_kit_1023_test.mjs
// Look, Colours opened on a site that still has its design's own colors showed a green, #23635a, as the brand color, whatever
// the design. It is what the editor drew with until the page beside the card had its styles, and the card kept it. One press
// painted the whole site green. Undo put the page back but left the green saved as the brand: the business's emails wore it,
// and "Apply my brand" offered to paint the site with it again.
// Here the editor's own functions (the card, the page's load step, Undo) talk to the server's own routes (routes/dev.ts) over
// the pretend database. Made-up ids and colors only.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
pinClock('2026-12-22T20:00:00Z');
const db = installFakePostgrest({}), dev = await import('../../supabase/functions/presence/routes/dev.ts');
let pass = 0, fail = 0;
const ok = (n, p, note = '') => { p ? pass++ : fail++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + (typeof note === 'string' ? note : JSON.stringify(note))}`); };
const same = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), a);

// ── a pretend page: as much of one as the card uses ──
let doc;
class Bit {
  constructor(type, tag, data) { Object.assign(this, { nodeType: type, tagName: tag, data, childNodes: [], parentNode: null, style: {}, dataset: {}, on: {}, className: '', id: '', value: '', disabled: false, hidden: false, attrs: {} }); }
  get textContent() { return this.nodeType === 3 ? this.data : this.childNodes.filter((n) => n.nodeType !== 8).map((n) => n.textContent).join(''); }
  set textContent(t) { [...this.childNodes].forEach((n) => n.remove()); if (t) this.append(String(t)); }
  append(...list) { list.forEach((n) => this.insertBefore(n instanceof Bit ? n : new Bit(3, '', String(n)), null)); }
  appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, at) { n.remove(); this.childNodes.splice(at ? this.childNodes.indexOf(at) : this.childNodes.length, 0, n); n.parentNode = this; return n; }
  remove() { if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; }
  replaceWith(n) { if (n === this || !this.parentNode) return; this.parentNode.insertBefore(n, this); this.remove(); }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get below() { return this.childNodes.flatMap((n) => (n.nodeType === 1 ? [n, ...n.below] : [])); }
  querySelectorAll(sel) { const want = sel.split(',').map((x) => x.trim()); return this.below.filter((n) => want.some((w) => (w[0] === '.' ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.replace(/\[.*/, '')))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest() { return null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  get classList() { const c = () => this.className.split(' ').filter(Boolean); return { add: (x) => { this.className = [...c(), x].join(' '); }, contains: (x) => c().includes(x), toggle: () => {} }; }
  focus() { doc.activeElement = this; }
}

// ── the editor's own functions, taken out of its two scripts by name ──
const read = (f) => Deno.readTextFileSync(new URL(`../../${f}`, import.meta.url));
const FILES = { core: read('presence-core.js').replace(/\/\/ ┌ the stand-ins[\s\S]*?\/\/ └ the stand-ins\n/, ''), edit: read('presence-edit.js') };
const take = (file, name) => {
  const src = FILES[file], line = src.match(new RegExp(`^(?:const|let) ${name} =.*$`, 'm'));
  if (line && !/[{[(]\s*(\/\/.*)?$/.test(line[0])) return line[0];
  const at = src.search(new RegExp(`^(?:(?:async )?function ${name}\\(|const ${name} =)`, 'm'));
  if (at < 0) return '';   // a function this item brought: main has none
  const one = src.slice(at, src.indexOf('\n', at));
  return /\}\s*(\/\/.*)?$/.test(one) && (one.match(/\{/g) || []).length === (one.match(/\}/g) || []).length ? one : src.slice(at, src.indexOf('\n}', at) + 2) + (/^const/.test(one) ? ';' : '');
};
const PARTS = [...['el', 'nice', 'remountInPlace', 'normHexJs', 'styleBrandColour', 'stylePalette', 'fontFirst', 'fontFacesFor', 'TEMPLATE_LOOK', 'undoSays', 'undoClone', 'undoPick', 'undoRecWord', 'UNDO_FIELD_WORDS', 'undoPlan', 'undoPlanOf', 'undoCommit', 'counted', 'undoRun', 'UNDO_NEWER', 'undoSince', 'undoBase', 'CARD_SOON', 'undoLate', 'undoThere', 'undoStep', 'undoSync', 'undoOnItsPage', 'STEPS_OUT', 'asStep', 'pressed', 'stepAt', 'stepIn', 'stepsDue', 'stepFor', 'afterStep', 'dcUndo', 'dcRedo', 'dcFrameDoc'].map((n) => take('core', n)),
  ...['designCardRedraw', 'mountBrandKitCard', 'mountDesignCard', 'designCardIn', 'stab', 'dcSiteColours', 'dcFontFaces', 'dcPatchTokens', 'lookPutBack', 'saveTokens'].map((n) => take('edit', n))].join('\n');
const LOAD = (() => { const s = FILES.edit, at = s.indexOf('(function installDesignCanvas() {'); return s.slice(at, s.indexOf('\n})();', at) + 6); })();   // what the page does each time the canvas is drawn

const SITE = '11111111-1111-4111-8111-111111111111', ME = { kind: 'client', userId: 'u1', email: 'owner@example.test', member: { site_id: SITE, role: 'business_owner' } };
const OLD = { primary: '#2f5d8a', corner: '2px' };
const wait = async (n = 25) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/** Look, Colours opened on a site. `tokens` and `kit` are what is saved; `design` its template and `own` the color that one
 *  really draws its buttons in; the page beside the card is not drawn until draw(). */
const open = async ({ tokens = {}, kit = null, design = 'atelier', own = '#9a7b4f' } = {}) => {
  db.reset({ presence_settings: [{ site_id: SITE, brand_kit: kit, logo_media_id: null }], presence_dev_customizations: [{ site_id: SITE, theme_tokens: tokens, custom_css: '', custom_html: '' }], presence_change_events: [], presence_visual_plans: [], presence_media: [] });
  const row = { id: SITE, client_id: 'c1', status: 'draft', template_slug: design, template_version: '1', edition: 'presence' };
  doc = { body: new Bit(1, 'body', '') }; doc.activeElement = doc.body;
  const host = new Bit(1, 'div', ''); host.id = 'designHost'; const frame = new Bit(1, 'iframe', ''); frame.id = 'designPreview'; frame.removeAttribute = () => {}; doc.body.append(host, frame);
  const site = { sent: [], said: [], asked: [], answer: true, hold: null };
  /** The page as the server draws it: the design's color, the saved one over it in #presence-dev. */
  const page = (accent) => {
    let st = accent ? { textContent: `:root{--accent:${accent}}`, remove: () => { st = null; } } : null;
    return { body: {}, querySelectorAll: () => [], head: { appendChild: (n) => { st = n; } }, documentElement: {}, getElementById: (id) => (id === 'presence-dev' ? st : null), createElement: () => ({ textContent: '', remove: () => { st = null; } }),
      defaultView: { getComputedStyle: () => ({ getPropertyValue: (v) => (v !== '--accent' ? '' : ' ' + ((st && (st.textContent.match(/--accent:([^;}]+)/) || [])[1]) || own)) }) } };
  };
  frame.contentDocument = { body: {}, documentElement: {}, defaultView: { getComputedStyle: () => ({ getPropertyValue: () => '' }) } };   // about:blank: no styles yet
  const nothing = () => {}, bit = (into) => { const n = new Bit(1, 'div', ''); into?.append?.(n); return n; };
  let E;
  const ctx = {
    document: { querySelectorAll: () => [], createElement: (t) => new Bit(1, t, ''), createTextNode: (t) => new Bit(3, '', t), createComment: (t) => new Bit(8, '', t), get activeElement() { return doc.activeElement; } },
    window: {}, navigator: { onLine: true }, $: (id) => doc.body.below.find((n) => n.id === id) || null, S: { site: { id: SITE, template_slug: design }, settings: { logo_media_id: null, nav_style: '', hero_layout: '' }, identity: {}, location: {} },
    api: async (method, route, body) => {
      const step = E.undoPlan(method, route, body);
      if (method !== 'GET') site.sent.push([method, route, body]);
      if (site.hold && method !== 'GET') await site.hold;
      const q = new Request('http://stub.local/x', { method, ...(body && method !== 'GET' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      const r = await (route === '/dev/brand-kit' ? (method === 'GET' ? dev.handleBrandKitGet('j', row, ME, {}) : dev.handleBrandKitPut(q, 'j', row, ME, {}))
        : route === '/dev/brand-kit/apply' ? dev.handleBrandKitApply('j', row, ME, {}) : method === 'GET' ? dev.handleDevCustomizationGet('j', row, ME, {}) : dev.handleDevCustomizationPut(q, 'j', row, ME, {}));
      const j = await r.json();
      if (site.older && j.data) delete j.data.was;   // a server from before this item
      if (!r.ok) throw Object.assign(new Error(j.message), { status: r.status });
      if (step) E.undoCommit(step, j);
      return j;
    },
    toast: (words, bad) => site.said.push(bad ? '! ' + words : words), askYes: async (words, o) => { site.asked.push([words, o.ok]); return site.answer; },
    mediaThumb: () => new Bit(1, 'img', ''), fontRows: bit, lookTiles: bit, motionRow: bit, pillRow: bit, navStyleRow: () => bit(), siteIconRow: () => bit(), lookIsOn: () => false, settingsTurn: (f) => f(), BK: { settings: {} },
    blocksDirty: () => false, dcStepPending: () => false, dcSavePendingEdits: async () => true, dcHeroRow: bit,
    ...Object.fromEntries(['whisper', 'scheduleChangesRefresh', 'refreshDesignPreview', 'openPicker', 'openingOfferCard', 'mountFontLibrary', 'heroLayoutSays', 'buttonSetRows', 'mountTemplateGallery', 'mountBlockTray', 'renderPagesBar', 'logoPalette', 'ovDarkenUntil', 'renderHFCard', 'renderBrandImageryReport', 'updateUndoButtons', 'stageStale', 'fillSingles',
      'dcWatchNav', 'dcGuardNav', 'dcMenuWire', 'pictureOpen', 'mountSectionsCard', 'mountBlocksCard', 'mountFormsCard', 'mountDevCssCard', 'identityLoaded'].map((n) => [n, nothing])),
    PALETTES: [], TYPE_PRESETS: [], SIZE_OPTS: [], CORNER_OPTS: [], BG_OPTS: [], DENSITY_OPTS: [], OPEN_NOW_OPTS: [], HERO_SIDES: {}, SUGGEST: {}, FIXED_COLOR_TEMPLATES: new Set(), DARK_LOOK_CLEAR: {}, LOOK_DRAWN: [], UNDO_LIST_FIELDS: {}, UNDO_ROW: {}, UNDO_RENDER: {},
  };
  E = new Function(...Object.keys(ctx), `let BRAND_KIT_FOLLOW = null, DESIGN_DEV = null, DESIGN_TOKENS = {}, DESIGN_FONTS = [], STYLE_LOOKS = [], LOOK_CLEAR = {}, TOKENS_SEQ = 0, EDIT_CARDS = true,
      UNDO_QUIET = 0, UNDO_BEFORE = null, UNDO_CHAIN = Promise.resolve(), PRESSED = 0, UNDO_DUE = [], FAILED = new Set(), debounceFns = {}, SAVES_OUT = 0, DC_UNDO = [], DC_REDO = [], DC_MODE = "edit", DC_PAGE = "", DP_PAINT_OPEN = 0, DC_PAGE_OPENS = 0, BLOCKS_SAVE_T = null, BLOCKS_WORK = [];
    ${PARTS}\n${LOAD}\nreturn { undoPlan, undoCommit, mountDesignCard, dcUndo, dcRedo, saveTokens, dcSiteColours, steps: () => DC_UNDO, mode: (m) => { DC_MODE = m; } };`)(...Object.values(ctx));
  const card = () => ctx.$('brandKitCard'), box = () => card().querySelectorAll('input').find((i) => i.type === 'text'), swatch = () => card().querySelectorAll('input').find((i) => i.type === 'color');
  const button = (words) => card().querySelectorAll('button').find((b) => b.textContent.startsWith(words)), db1 = (t) => db.tables[t][0];
  await E.mountDesignCard(); await wait();
  return {
    site, E, ctx, box, swatch, button, kit: () => db1('presence_settings').brand_kit, tokens: () => db1('presence_dev_customizations').theme_tokens, shows: () => [box().value, swatch().value],
    /** The server draws the page with what is saved by then, and the canvas has loaded it. */
    draw: async (accent = db1('presence_dev_customizations').theme_tokens.accent) => { frame.contentDocument = page(accent); frame.on.load(); await wait(3); },
    press: async (words) => { const b = button(words); if (!b) throw new Error(`no “${words}” button`); b.on.click(); await wait(); },
    type: async (hex, go = true) => { const b = box(); b.focus(); b.value = hex; b.on.input(); if (go) { b.on.change(); await wait(); } },
    undo: async () => { E.dcUndo(); await wait(); }, redo: async () => { E.dcRedo(); await wait(); },
    puts: () => site.sent.filter(([, r]) => r === '/dev/brand-kit').map((x) => x[2].brand_kit.primary),
  };
};

// ═══ 1 · a fresh open of a site without a color of its own ═══
{
  const e = await open();
  same('a fresh open, the page beside it not drawn yet: the design’s own color, never the green', e.shows(), ['#9a7b4f', '#9a7b4f']);
  await e.draw();
  same('…drawn: the same', e.shows(), ['#9a7b4f', '#9a7b4f']);
  for (const [slug, brand] of [['harbor', '#1b2a4a'], ['restaurant-classic', '#8c3b2e'], ['business-classic', '#23635a']]) same(`…on ${slug}: ${brand}`, (await open({ design: slug, own: brand })).shows(), [brand, brand]);

  const no = await open(); no.site.answer = false; await no.draw(); await no.press('Build & apply');
  same('Build & apply with no color picked: it asks, naming the color it would use', no.site.asked, [['Make #9a7b4f your brand colour? You haven’t picked one yet: this is the colour your design came with.', 'Use #9a7b4f']]);
  same('…answered with Cancel: nothing is sent, saved or said', [no.site.sent, no.kit(), no.tokens(), no.site.said], [[], null, {}, []]);
  no.site.answer = true; await no.press('Build & apply');
  ok('…answered with Use it: that color, and it is the brand', no.puts().join() === '#9a7b4f' && no.kit()?.primary === '#9a7b4f' && no.site.said.at(-1) === 'Applied. Publish to take it live', [no.puts(), no.kit(), no.site.said]);
  await no.press('Build & apply');
  ok('…it is picked now: the next press doesn’t ask', no.site.asked.length === 2 && no.puts().length === 2, no.site.asked);
}
{
  const e = await open({ design: 'made-by-the-studio', own: '#7a2f5d' });
  await e.draw();
  same('a design the editor doesn’t know, or a developer’s own color in its CSS: the box follows the page once it is drawn', e.shows(), ['#7a2f5d', '#7a2f5d']);
  e.site.answer = false; await e.press('Build & apply');
  ok('…and that is the color it asks about', /^Make #7a2f5d your/.test(e.site.asked[0]?.[0] || ''), e.site.asked);
  e.E.mode('timewarp'); await e.draw('#118833');
  same('an older version put on the page (Versions) changes nothing in the card', e.shows(), ['#7a2f5d', '#7a2f5d']);
}
{
  const e = await open({ tokens: { accent: '#225588' } }); await e.draw();
  same('a site with a color of its own: that one, as before', e.shows(), ['#225588', '#225588']);
  await e.press('Build & apply');
  ok('…and Build & apply builds with it without asking, as before', !e.site.asked.length && e.puts().join() === '#225588', [e.site.asked, e.puts()]);
}

// ═══ 2 · Undo and Redo take the saved kit with the colors ═══
{
  const e = await open(); await e.draw(); await e.press('Build & apply');
  ok('built: the site and the brand have the color', e.kit()?.primary === '#9a7b4f' && !!e.tokens().accent, [e.kit(), e.tokens()]);
  await e.draw(); await e.undo();
  same('Undo: the colors are the design’s again, and no brand is saved, as before the press', [e.tokens(), e.kit()], [{}, null]);
  ok('…it says what it took back', e.site.said.at(-1) === 'Undone: your brand colour.', e.site.said);
  same('…the box shows the design’s own again at once, before the page is drawn', e.shows(), ['#9a7b4f', '#9a7b4f']);
  ok('…and there is no "Apply my brand" to paint the site with it', !e.button('Apply my brand') && !!e.button('Build & apply'));
  await e.redo();
  ok('Redo: the colors and the brand are there again', e.kit()?.primary === '#9a7b4f' && !!e.tokens().accent && !!e.button('Apply my brand'), [e.kit(), e.tokens()]);
}
{
  const e = await open({ tokens: { accent: '#2f5d8a', radius: '2px' }, kit: OLD }); await e.draw();
  await e.type('#8c3b2e');
  ok('a color typed in the box is saved as the brand at once (item 560)', e.kit().primary === '#8c3b2e' && e.tokens().accent === '#8c3b2e', [e.kit(), e.tokens()]);
  await e.draw(); await e.undo();
  same('…Undo: the brand from before, not none', [e.kit(), e.tokens(), e.shows()], [OLD, { accent: '#2f5d8a', radius: '2px' }, ['#2f5d8a', '#2f5d8a']]);
  await e.type('#8c3b2e');
  ok('…typed again after the Undo: saved again', e.kit().primary === '#8c3b2e', e.kit());
}
{
  const e = await open({ tokens: { accent: '#2f5d8a' }, kit: OLD }); await e.draw();
  await e.type('#8c3b2e'); await e.type('#345c41');
  ok('two colors within four seconds are one step still', e.E.steps().length === 1 && e.kit().primary === '#345c41', e.E.steps());
  await e.undo();
  same('…and it goes back to before the first', [e.kit(), e.tokens()], [OLD, { accent: '#2f5d8a' }]);
  await e.redo();
  ok('…Redo brings the second', e.kit().primary === '#345c41' && e.tokens().accent === '#345c41', [e.kit(), e.tokens()]);
}
{
  const e = await open({ tokens: { accent: '#2f5d8a', radius: '18px' }, kit: OLD }); await e.draw();
  await e.press('Apply my brand');
  ok('Apply my brand with other corners now: the brand takes them first, and it is one step', e.E.steps().length === 1 && e.kit().corner === '18px' && e.site.sent.map((x) => x[1]).join() === '/dev/brand-kit,/dev/brand-kit/apply', [e.E.steps(), e.site.sent]);
  await e.undo();
  same('…and Undo gives back both', [e.kit(), e.tokens()], [OLD, { accent: '#2f5d8a', radius: '18px' }]);
}
{
  const e = await open({ tokens: { accent: '#2f5d8a' }, kit: OLD }); await e.draw();
  await e.E.saveTokens({ accent: '#37474f' }, 'Modern slate'); await wait();
  same('a palette picked below: the box follows', e.shows(), ['#37474f', '#37474f']);
  await e.type('#2f5d8a');
  ok('…and the brand’s own color typed back is saved (it was taken for the one already there)', e.tokens().accent === '#2f5d8a', e.tokens());
  ok('…one step with the palette, inside four seconds', e.E.steps().length === 1);
  await e.undo();
  same('…and Undo goes back to before both, the brand too', [e.tokens(), e.kit()], [{ accent: '#2f5d8a' }, OLD]);
}

// ═══ 3 · a color on its way, and one half typed ═══
{
  const e = await open(); await e.draw(); let go; e.site.hold = new Promise((r) => { go = r; });
  const typed = e.type('#8c3b2e'); await wait(3); await e.draw();
  same('the page drawn while a color is being saved: the box keeps the color', e.shows(), ['#8c3b2e', '#8c3b2e']);
  await e.press('Build & apply');
  ok('…and Build & apply sends that one, without asking', !e.site.asked.length && e.puts().at(-1) === '#8c3b2e', [e.site.asked, e.puts()]);
  go(); e.site.hold = null; await typed; await wait();
  ok('…saved', e.kit()?.primary === '#8c3b2e', e.kit());
  const h = await open({ design: 'made-by-the-studio', own: '#7a2f5d' });
  await h.type('#8c3', false); await h.draw();
  ok('a code half typed when the page is drawn stays as typed', h.box().value === '#8c3', h.shows());
}

// ═══ 4 · the server ═══
{
  const e = await open({ tokens: { accent: '#2f5d8a' }, kit: OLD });
  const put = async (route, body) => { const r = await dev[route](new Request('http://stub.local/x', { method: 'PUT', body: JSON.stringify(body) }), 'j', { id: SITE, template_slug: 'atelier' }, ME, {}); return { status: r.status, body: await r.json() }; };
  const quiet = async (f) => { const was = console.error; console.error = () => {}; try { return await f(); } finally { console.error = was; } };
  let r = await put('handleBrandKitPut', { brand_kit: { primary: '#8c3b2e' } });
  same('a saved kit answers with the one from before', r.body.data.was, OLD);
  r = await put('handleDevCustomizationPut', { theme_tokens: { accent: '#2f5d8a' } });
  ok('colors saved without a word about the kit leave it as it is', r.status === 200 && e.kit().primary === '#8c3b2e', e.kit());
  r = await put('handleDevCustomizationPut', { theme_tokens: { accent: '#111111' }, brand_kit: { corner: '2px' } });
  ok('a kit without a color is refused, and nothing changes', r.status === 422 && e.kit().primary === '#8c3b2e' && e.tokens().accent === '#2f5d8a', [r.status, e.kit(), e.tokens()]);
  r = await put('handleDevCustomizationPut', { brand_kit: null });
  ok('no colors with it: nothing to save, and the kit stays', r.status === 400 && e.kit().primary === '#8c3b2e', [r.status, e.kit()]);
  db.failMethod.set('presence_settings', 'POST'); r = await quiet(() => put('handleDevCustomizationPut', { theme_tokens: { accent: '#111111' }, brand_kit: null })); db.failMethod.delete('presence_settings');
  ok('the kit’s write fails: it says so, and the colors haven’t moved either', r.status === 502 && e.tokens().accent === '#2f5d8a', [r.status, e.tokens()]);
  db.failMethod.set('presence_settings', 'GET'); r = await quiet(() => put('handleBrandKitPut', { brand_kit: { primary: '#345c41' } })); db.failMethod.delete('presence_settings');
  ok('the kit from before can’t be read: the save goes on, and says nothing about it (never "there was none")', r.status === 200 && !('was' in r.body.data) && e.kit().primary === '#345c41', [r.status, r.body.data]);
}
{
  const e = await open({ tokens: { accent: '#2f5d8a' }, kit: OLD }); e.site.older = true; await e.draw();
  await e.type('#8c3b2e'); await e.undo();
  ok('a server that doesn’t say what the kit was: Undo puts back the colors and leaves the kit alone', e.tokens().accent === '#2f5d8a' && e.kit().primary === '#8c3b2e' && !('brand_kit' in e.site.sent.at(-1)[2]), [e.tokens(), e.kit(), e.site.sent.at(-1)]);
}
console.log(`\n════ THE BRAND KIT AND A COLOR NOBODY PICKED (builder 1023): ${pass}/${pass + fail} PASSED ════`);
if (fail) Deno.exit(1);
