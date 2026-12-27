import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { animationsDone, installApp, settled } from './helpers/app';
import { API } from './helpers/editor';

// The editor's half of videos and outside tools that run on the page (builder item 290) and of the map we draw of the business's
// address (749), Dec 22 2026. The business, its links and its address are invented; the two videos are public test films.
// tests/presence/pasted_link_290_test.mjs holds the editor's reader of a link to the server's, one link at a time.

type Block = Record<string, any>;
const FILM = 'aqz-KE-bpKQ', YT = `https://www.youtube.com/watch?v=${FILM}`, VIMEO = 'https://vimeo.com/76979871';
const CAL = 'https://calendly.com/example-studio/30min', OT = 'https://www.opentable.com/restref/client/?rid=100000&restref=100000&lang=en-US';
const PB = '!1m18!1m12!1m3!1d3300!2d-118.3089!3d34.1808!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0!2sOlive!5e0!3m2!1sen!2sus!4v1';
const MAP = `https://www.google.com/maps/embed?pb=${encodeURIComponent(PB)}`;
const TABLES = { id: 'example-tables', name: 'Example Tables', url: 'https://tables.example.com/widget?venue=42' };
const YT_CODE = `<iframe width="560" height="315" src="https://www.youtube.com/embed/${FILM}?start=90" title="YouTube video player" frameborder="0" allowfullscreen></iframe>`;
const CAL_CODE = '<!-- Calendly inline widget begin -->\n<div class="calendly-inline-widget" data-url="https://calendly.com/example-studio/30min" style="min-width:320px;height:700px;"></div>\n<script type="text/javascript" src="https://assets.calendly.com/assets/external/widget.js" async></script>';
const POPUP = '<link href="https://assets.calendly.com/assets/external/widget.css" rel="stylesheet">\n<a href="" onclick="Calendly.initPopupWidget({url: \'https://calendly.com/example-studio/30min\'});return false;">Schedule time with me</a>';
const OT_CODE = '<script type="text/javascript" src="//www.opentable.com/widget/reservation/loader?rid=100000&type=standard&theme=standard&iframe=true&domain=com&lang=en-US&newtab=false"></script>';
const MAP_CODE = `<iframe src="https://www.google.com/maps/embed?pb=${PB}" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>`;

const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MEDIA = [{ id: 'ours', thumb: DOT, alt_text: 'The workshop', used_by: [] }, { id: 'still-yt', thumb: DOT, alt_text: '', used_by: [] }, { id: 'still-vimeo', thumb: DOT, alt_text: '', used_by: [] }];
const LOCATION = { id: 'l1', address_line1: '14 Example Way', address_line2: null, city: 'Sampletown', region: 'CA', postal_code: '90001', country: 'US', hours: [] };
const AT = '14 Example Way, Sampletown, CA 90001';
const json = (r: Route, body: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/** What the save does with a video that has no cover of the owner's own: it keeps the video's own picture beside it (lib/video_picture.ts). */
function pictured(b: any): any {
  if (Array.isArray(b)) return b.map(pictured);
  if (!b || typeof b !== 'object') return b;
  const o: Block = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, pictured(v)]));
  if (o.type === 'video' || o.kind === 'video') {
    const own = !o.poster_id && (String(o.url).includes(FILM) ? { of: `youtube:${FILM}`, id: 'still-yt' } : o.url === VIMEO ? { of: 'vimeo:76979871', id: 'still-vimeo' } : null);
    if (own) o.thumb = own; else delete o.thumb;
  }
  return o;
}

/** Edit site over these sections, with a server that keeps what it is sent, so a reload shows what was saved. */
async function open(page: Page, blocks: Block[], more: { tools?: Block[]; why?: string; goes?: boolean } = {}) {
  const kept = { blocks: pictured(blocks) as Block[], sent: [] as string[] };
  const settings = () => {
    const n: Record<string, number> = {};
    const meta = kept.blocks.map((b, i) => { const at = n[b.type] = (n[b.type] || 0) + 1, sid = at > 1 ? `${b.type}-${at}` : b.type; return { sid, key: `block_${sid}`, src_index: i }; });
    return { blocks: kept.blocks, pages: [], outside_tools: more.tools || [], section_meta: { blocks: meta, pages: {} } };
  };
  await installApp(page, { api: { ...API, '/site': { data: { ...API['/site'].data, location: { ...LOCATION, goes_to_customers: !!more.goes } } }, '/settings': { data: settings() }, '/media': { data: MEDIA } } as never });
  await page.route('**/functions/v1/presence/settings**', (r) => {
    if (r.request().method() === 'PUT') { kept.sent.push(r.request().postData() || ''); const put = r.request().postDataJSON(); if (put.blocks) kept.blocks = pictured(put.blocks); }
    return json(r, { data: settings() });
  });
  // the draft: each section as the site draws it, as far as the editor looks, and in its head the line saying why there is no map
  await page.route('**/functions/v1/presence/preview**', (r) => {
    const contact = /contact/.test(new URL(r.request().url()).searchParams.get('page') || '');
    const map = (b: Block) => (b.image_media_id ? `<div class="map-img"><img src="${DOT}" alt=""></div>` : '') + `<p class="map-addr">${b.address || AT}</p>`;
    const main = contact ? `<h1>Contact</h1><div class="cards"><div class="card">${AT}</div></div>`
      : settings().section_meta.blocks.map((m, i) => { const b = kept.blocks[i]; return `<section id="${m.sid}" data-dds-sid="${m.sid}" data-dds-key="${m.key}" data-dds-src="${i}" class="block block-${b.type}"><h2>${b.title || m.sid}</h2>${b.type === 'map' ? map(b) : ''}</section>`; }).join('');
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8">${more.why ? `<meta name="dds-map" data-line="${more.why}">` : ''}</head><body><main id="main">${main}</main></body></html>` });
  });
  await page.goto('/presence.html#design');
  await ready(page);
  return kept;
}
const canvas = (page: Page) => page.frameLocator('#designPreview');
async function ready(page: Page) {
  await canvas(page).locator('main h1, main h2').first().waitFor();
  await canvas(page).locator('#dds-dc-bar').waitFor({ state: 'attached' });
  await settled(page);
}
/** Opens a section's panel, or a block's in it. The panel puts the cursor in its first box a moment later: wait for that, or it lands mid-test. */
const edit = async (page: Page, bi: number, item?: number) => {
  await page.evaluate(([i, j]) => { const w = window as any; if (j == null) w.eeEditBlock(i); else w.stkEdit(i, j, 'content'); }, [bi, item]);
  await expect(card(page)).toBeVisible();
  await settled(page);
};
const card = (page: Page) => page.locator('#blocksCard');
const link = (page: Page) => card(page).getByLabel('Your Calendly, OpenTable or Google Maps link');
const says = (page: Page) => card(page).locator('.paste-say');
/** What a paste does: the event first, and the words themselves only when nobody took it over. Never the machine's own clipboard. */
const paste = (box: Locator, text: string) => box.evaluate((n: HTMLInputElement, t) => {
  n.focus(); n.select();
  const d = new DataTransfer(); d.setData('text/plain', t);
  if (n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, t);
}, text);
/** Holds presence-tools.js, the part with this section's options, until go(); `refuse` answers it with a failure until it is turned off. */
async function holdOptions(page: Page, refuse = false) {
  let go = () => {};
  const until = new Promise<void>((r) => { go = r; }), state = { refuse, asked: 0 };
  await page.route(/\/presence-tools\.js(\?|$)/, async (r) => { state.asked++; if (state.refuse) return r.abort('failed'); await until; return r.fallback(); });
  return { state, go: () => go() };
}
const undo = (page: Page) => page.locator('#btnUndo, #btnUndoTop').filter({ visible: true }).first().click();
async function noFaults(page: Page, within = '#settingsPanel') {   // nothing axe calls serious there
  await animationsDone(page);
  const r = await new AxeBuilder({ page }).include(within).analyze();
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

// @touch: on a pull request the tablet runs these too (e2e.yml runs only @touch and @layout there)
test.describe('an Outside tool section takes a pasted link', { tag: '@touch' }, () => {
  test('a link, or the code the company gives out, comes down to one address, and is there after a reload', async ({ page }) => {
    const kept = await open(page, [{ type: 'tool', title: '', name: '', url: '' }]);
    await edit(page, 0);
    for (const [text, name, url] of [
      [CAL, 'Calendly', CAL], [OT_CODE, 'OpenTable', OT], [MAP_CODE, 'Google Maps', MAP], [POPUP, 'Calendly', CAL],
      ['https://www.opentable.com/r/example-bistro-sampletown', 'OpenTable', 'https://www.opentable.com/r/example-bistro-sampletown'], [CAL_CODE, 'Calendly', CAL],
    ]) {
      await paste(link(page), text);
      await expect(link(page)).toHaveValue(url);
      await expect(says(page)).toContainText(`That’s your ${name === 'Google Maps' ? 'Google map' : `${name} link`}. `);
      await expect(link(page)).toHaveAccessibleDescription(/^That’s your /);
      await expect.poll(() => kept.blocks[0], 'the address alone: the site reads whose it is from it').toEqual({ type: 'tool', title: '', name: '', url });
    }
    expect(kept.sent.filter((s) => /<|script|iframe/i.test(s)), 'code never leaves the box').toEqual([]);
    // the page's own words for this tool show in the empty boxes, in gray
    await expect(card(page).getByLabel('Words on the button (optional)')).toHaveAttribute('placeholder', 'See open times');
    await page.reload();
    await ready(page);
    await edit(page, 0);
    await expect(link(page)).toHaveValue(CAL);
    await expect(says(page)).toHaveText('That’s your Calendly link. It opens right on your page when a visitor presses the button.');
  });

  test('a wrong one is refused in plain words, and the good one stays', async ({ page }) => {
    const kept = await open(page, [{ type: 'tool', title: 'Book', name: 'Calendly', url: CAL }]);
    await edit(page, 0);
    await expect(link(page)).toHaveValue(CAL);
    for (const [text, why] of [
      ['<iframe src="https://forms.example.org/embed/9"></iframe>', 'That’s from forms.example.org. Only Calendly, OpenTable and Google Maps go here. For any other tool, ask your studio.'],
      ['<script>alert(1)</script>', 'There’s no link in that code. Copy all of it again, or paste just the link.'],
      ['javascript:alert(1)', 'That isn’t a link. Paste your Calendly, OpenTable or Google Maps link, or the code they give you.'],
      ['https://calendly.com/', 'That’s one of Calendly’s own pages. In Calendly, copy the link people book you with, and paste it here.'],
      ['https://maps.app.goo.gl/abc123', 'That link opens Google Maps, but a page can’t show it. On a computer, find your address in Google Maps, choose Share, then Embed a map, and paste the code here.'],
      [YT, 'That’s a video. Add a Video section, and paste it there.'],
    ]) {
      await paste(link(page), text);
      if (!/^<|^http/.test(text)) await link(page).blur();   // plain words go in as typed ones do, and are read when the box is left
      await expect(says(page)).toHaveText(`${why} Nothing was changed.`);
      await expect(link(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(says(page)).toBeInViewport();
    }
    await noFaults(page);
    await settled(page);
    expect(kept.blocks[0], 'the page still shows the good one').toEqual({ type: 'tool', title: 'Book', name: 'Calendly', url: CAL });
    expect(kept.sent, 'and nothing was sent').toEqual([]);
  });

  test('Undo steps back over a paste, in the box and in the editor', async ({ page, browserName }) => {
    const kept = await open(page, [{ type: 'tool', title: 'Book', name: '', url: CAL }]);
    await edit(page, 0);
    await paste(link(page), OT_CODE);
    await expect(link(page)).toHaveValue(OT);
    if (browserName !== 'webkit') await expect.poll(() => kept.blocks[0].url).toBe(OT);   // Safari drops its own list, for every box, once the page is drawn again: there, before the save
    await link(page).evaluate(() => document.execCommand('undo'));   // ⌘Z
    await expect(link(page)).toHaveValue(CAL);
    await expect.poll(() => kept.blocks[0].url, 'what the box shows is what is kept, the box still open').toBe(CAL);
    await expect(says(page)).toContainText('That’s your Calendly link.');
    await expect(link(page)).toBeFocused();
    await settled(page);

    await paste(link(page), OT_CODE);
    await expect.poll(() => kept.blocks[0].url).toBe(OT);
    await link(page).blur();
    await settled(page);
    await undo(page);
    await expect.poll(() => kept.blocks[0].url).toBe(CAL);
    await expect(link(page)).toHaveValue(CAL);
  });

  test('a tool the studio added is still chosen from the list, whose words show whole', async ({ page }) => {
    const kept = await open(page, [{ type: 'tool', title: '', name: 'Calendly', url: CAL }], { tools: [TABLES] });
    await edit(page, 0);
    const list = card(page).getByLabel('Or a tool your studio added');
    await list.selectOption({ label: 'Example Tables' });
    await expect(link(page)).toHaveValue('');
    await expect.poll(() => kept.blocks[0]).toEqual({ type: 'tool', title: '', name: 'Example Tables', url: TABLES.url });
    // the boxes' room for a line of words: a chooser's were cut off along the bottom on a computer
    const room = (n: HTMLElement) => { const c = getComputedStyle(n); return n.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) - parseFloat(c.fontSize) * 1.2; };
    expect(await list.evaluate(room)).toBeGreaterThanOrEqual(0);
    await paste(link(page), CAL);
    await expect(list).toHaveValue('');
    await expect.poll(() => kept.blocks[0]).toEqual({ type: 'tool', title: '', name: '', url: CAL });
    await paste(link(page), 'https://tables.example.com/widget?venue=42');
    await expect(says(page)).toHaveText('Example Tables is already here to choose, below. Nothing was changed.');
  });

  // twice: with the options there as the section is opened, and with them coming in after it, when the rest of the card is already held
  for (const late of [false, true]) test(`in a section the studio locked, its client can’t change which tool shows${late ? ', nor when the options come in late' : ''}`, async ({ page }) => {
    const part = await holdOptions(page); if (!late) part.go();
    try {
      const kept = await open(page, [{ type: 'tool', title: 'Book', name: 'Calendly', url: CAL, lock: { id: 'lock-one', words: true } }], { tools: [TABLES] });
      if (!late) await expect.poll(() => page.evaluate(() => (window as any).__ddsParts?.tools)).toBe(true);
      await page.evaluate(() => (window as any).eeEditBlock(0));
      await expect(card(page).getByLabel('Heading', { exact: true })).toHaveValue('Book');
      if (late) { await expect(link(page)).toHaveCount(0); part.go(); }
      await expect(link(page)).toHaveAttribute('readonly', '');
      await expect(card(page).getByLabel('Or a tool your studio added')).toBeDisabled();
      await expect(card(page).getByRole('button', { name: 'Tall' })).toBeDisabled();
      await paste(link(page), OT);
      await expect(link(page)).toHaveValue(CAL);
      await settled(page);
      expect(kept.sent).toEqual([]);
    } finally { part.go(); }
  });

  // its options are a part of their own: few pages have such a section, so Edit mode doesn't carry them
  test('a page without one never fetches its options, and adding one brings them', async ({ page }) => {
    const part = await holdOptions(page); part.go();
    await open(page, [{ type: 'richtext', title: 'Hello', body: 'Good to see you.' }, { type: 'video', title: 'See us at work', url: YT }]);
    for (const i of [0, 1]) await edit(page, i);
    await page.evaluate(() => (window as any).openSettingsPanel('sections'));   // the whole list
    await settled(page);
    expect(part.state.asked).toBe(0);
    await page.evaluate(() => (0, eval)('dcAddAt("tool", 0)'));
    await edit(page, 0);
    await expect(link(page)).toBeVisible();
    expect(part.state.asked).toBe(1);
  });

  test('its options come in with the page that has one, and the words typed in the heading meanwhile stay', async ({ page }) => {
    const part = await holdOptions(page), heading = card(page).getByLabel('Heading', { exact: true });
    const kept = await open(page, [{ type: 'richtext', title: 'Hello', body: 'Good to see you.' }, { type: 'tool', title: '', name: '', url: '' }, { type: 'tool', title: 'A table', name: '', url: OT }]);
    try {
      await expect.poll(() => part.state.asked, 'asked for as the page opens, before anybody needs them').toBe(1);
      await page.evaluate(() => (window as any).eeEditBlock(1));
      await expect(heading).toBeFocused();
      await expect(link(page)).toHaveCount(0);
      await page.keyboard.type('Book with us');
    } finally { part.go(); }
    await expect(link(page)).toBeVisible();
    await expect(heading).toHaveValue('Book with us');
    await expect(heading).toBeFocused();
    await paste(link(page), CAL_CODE);
    await expect.poll(() => kept.blocks[1]).toEqual({ type: 'tool', title: 'Book with us', name: '', url: CAL });
    await edit(page, 2);   // the next one has them at once, and they are fetched once
    await expect(link(page)).toHaveValue(OT);
    expect(part.state.asked).toBe(1);
  });

  test('options that don’t load say so, and opening the section again brings them', async ({ page }) => {
    const part = await holdOptions(page, true);
    await open(page, [{ type: 'tool', title: 'Book', name: 'Calendly', url: CAL }]);
    await page.evaluate(() => (window as any).eeEditBlock(0));
    await expect(page.locator('.dds-toast, [role="status"], [role="alert"]').filter({ hasText: 'didn’t load' }).first()).toBeVisible();
    await expect(card(page).getByLabel('Heading', { exact: true })).toHaveValue('Book');
    await expect(link(page)).toHaveCount(0);
    part.state.refuse = false; part.go();
    await page.evaluate(() => { const w = window as any; w.closeSettingsPanel(); w.eeEditBlock(0); });
    await expect(link(page)).toHaveValue(CAL);
  });
});

test.describe('a video’s link and its cover', () => {
  // the three places a video goes: its own section, a column, and Blocks inside a section
  for (const [where, blocks, at, show] of [
    ['its section', [{ type: 'video', title: 'See us at work', url: '' }], (b: Block[]) => b[0], (p: Page) => edit(p, 0)],
    ['a column', [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: 'Come and see the workshop.' }, { body: '', block: { type: 'video', url: '' } }] }], (b: Block[]) => b[0].columns[1].block, (p: Page) => edit(p, 0)],
    ['Blocks', [{ type: 'stack', items: [{ kind: 'heading', text: 'From drawing to door' }, { kind: 'video', url: '' }] }], (b: Block[]) => b[0].items[1], (p: Page) => edit(p, 0, 1)],
  ] as Array<[string, Block[], (b: Block[]) => Block, (p: Page) => Promise<unknown>]>) {
    test(`in ${where}: a link or its code, the video’s own picture, a cover of your own, and back`, async ({ page }) => {
      const kept = await open(page, blocks);
      const video = () => at(kept.blocks);
      await show(page);
      const box = card(page).getByLabel('Video link'), cover = card(page).locator('.vid-cover');
      await expect(cover.getByRole('button', { name: 'Choose your own cover' })).toBeVisible();
      await expect(cover.locator('img')).toHaveCount(0);
      await paste(box, YT_CODE);
      await expect(box).toHaveValue(`https://www.youtube.com/embed/${FILM}?start=90`);
      await expect.poll(() => [video().url, video().thumb?.of, video().poster_id]).toEqual([`https://www.youtube.com/embed/${FILM}?start=90`, `youtube:${FILM}`, undefined]);
      await expect(cover.locator('img'), 'the video’s own picture, once the save has brought it in').toHaveCount(1);
      await paste(box, VIMEO);
      await expect.poll(() => video().thumb?.of).toBe('vimeo:76979871');
      await expect(cover.locator('img')).toHaveCount(1);

      await cover.getByRole('button', { name: 'Choose your own cover' }).click();
      await page.locator('#pickerScrim').getByRole('button', { name: /The workshop/ }).or(page.locator('#pickerScrim img').first()).first().click();
      await expect.poll(() => [video().url, video().poster_id, video().thumb]).toEqual([VIMEO, 'ours', undefined]);
      await expect(cover.getByRole('button', { name: 'Change your cover' })).toBeVisible();
      await cover.getByRole('button', { name: 'Use the video’s own picture' }).click();
      await expect.poll(() => [video().poster_id, video().thumb?.of]).toEqual([undefined, 'vimeo:76979871']);
      await expect(cover.getByRole('button', { name: 'Choose your own cover' })).toBeFocused();   // the button pressed is gone: the one beside it takes over

      // plain words change nothing; a link that isn't one video says what it will do
      await box.fill('our film');
      await box.blur();
      await expect(says(page)).toHaveText('That isn’t a link. Paste a YouTube or Vimeo link. Nothing was changed.');
      await settled(page);
      expect(video().url).toBe(VIMEO);
      await box.fill(YT + ' our tour');   // a link with words after it isn't one either: the page would draw nothing
      await box.blur();
      await expect(says(page)).toHaveText('That isn’t a link. Paste a YouTube or Vimeo link. Nothing was changed.');
      await settled(page);
      expect(video().url).toBe(VIMEO);
      await box.fill('https://www.youtube.com/playlist?list=PL1234567890');
      await box.blur();
      await expect(says(page)).toHaveText('This one opens on its own website: it isn’t a link to one video.');
      await expect.poll(() => [video().url, video().thumb]).toEqual(['https://www.youtube.com/playlist?list=PL1234567890', undefined]);
      await settled(page);
      await undo(page);
      await expect.poll(() => [video().url, video().thumb?.of]).toEqual([VIMEO, 'vimeo:76979871']);

      await page.reload();
      await ready(page);
      await show(page);
      await expect(box).toHaveValue(VIMEO);
      await expect(cover.locator('img')).toHaveCount(1);
      await box.evaluate((n) => n.closest('.ins-field')!.setAttribute('data-e2e-link', ''));
      await noFaults(page, '[data-e2e-link]');
      await noFaults(page, '.vid-cover');
    });
  }

  test('a video that came without a picture says so, once it is saved', async ({ page }) => {
    const kept = await open(page, [{ type: 'video', title: 'See us at work', url: '' }]);
    await edit(page, 0);
    const box = card(page).getByLabel('Video link'), cover = card(page).locator('.vid-cover'), why = cover.getByText('There’s no picture for this video yet, so your page shows a “Watch the video” button instead.');
    await expect(cover).toBeVisible();
    await expect(why).toBeHidden();   // no video, so nothing to say
    await paste(box, 'http://www.youtube.com/watch?v=NoPicture01');   // an older link: kept at its https:// address
    await expect(box).toHaveValue('https://www.youtube.com/watch?v=NoPicture01');
    await expect.poll(() => kept.blocks[0].url).toBe('https://www.youtube.com/watch?v=NoPicture01');
    await expect(why).toBeVisible();
    await noFaults(page, '.vid-cover');
    await cover.getByRole('button', { name: 'Choose your own cover' }).click();
    await page.locator('#pickerScrim').getByRole('button', { name: /The workshop/ }).or(page.locator('#pickerScrim img').first()).first().click();
    await expect.poll(() => kept.blocks[0].poster_id).toBe('ours');
    await expect(cover.locator('img')).toHaveCount(1);
    await expect(why).toBeHidden();
    await cover.getByRole('button', { name: 'Use the video’s own picture' }).click();
    await expect.poll(() => kept.blocks[0].poster_id).toBeUndefined();
    await expect(why).toBeVisible();
    await paste(box, YT);   // and another video, whose picture does come
    await expect(cover.locator('img')).toHaveCount(1);
    await expect(why).toBeHidden();
  });

  test('a half-deleted link is never saved over the good one', async ({ page }) => {
    const kept = await open(page, [{ type: 'video', title: 'See us at work', url: YT, caption: '' }]);
    await edit(page, 0);
    const box = card(page).getByLabel('Video link');
    await box.fill('https://');
    await card(page).getByLabel('Caption').focus();
    await expect(says(page)).toHaveText('That isn’t a link. Paste a YouTube or Vimeo link. Nothing was changed.');
    await card(page).getByLabel('Caption').fill('Our workshop, start to finish');
    await card(page).getByLabel('Caption').blur();
    await expect.poll(() => kept.blocks[0].caption).toBe('Our workshop, start to finish');
    expect(kept.blocks[0].url).toBe(YT);
    await expect(box, 'drawn again, the box shows the link that was kept').toHaveValue(YT);
    await expect(says(page)).toHaveText('');
    await box.fill('');   // emptied on purpose is empty
    await box.blur();
    await expect.poll(() => kept.blocks[0].url).toBe('');
    await expect(says(page)).toHaveText('');
  });
});

test.describe('why there is no map of the address', () => {
  const WHY = 'No map yet: we couldn’t find this address. Check it in Settings, under Your business.';
  const MAPS = [{ type: 'map', title: 'Find us', address: '' }, { type: 'map', title: 'Typed out', address: '14 example way,  Sampletown, CA 90001' }, { type: 'map', title: 'Another place', address: '200 Other Road, Elsewhere, CA 90002' }, { type: 'map', title: 'With our picture', address: '', image_media_id: 'ours' }];
  const shown = (page: Page) => canvas(page).locator('.dds-map-why').evaluateAll((ns) => ns.map((n) => n.closest('section')?.querySelector('h2')?.textContent || n.previousElementSibling?.className));

  test('it says so where the map would be, on the page and in the panel, and nowhere else', async ({ page }) => {
    await open(page, MAPS, { why: WHY });
    await expect.poll(() => shown(page)).toEqual(['Find us', 'Typed out']);
    await expect(canvas(page).locator('.dds-map-why').first()).toHaveText(WHY);
    const why = card(page).locator('.map-why');
    await edit(page, 0);
    await expect(why).toHaveText(WHY);
    await expect(card(page).getByLabel('Address')).toHaveAttribute('placeholder', 'Empty shows your business’s address');
    await noFaults(page);
    await edit(page, 2);   // another address has no map of ours, so there is nothing to explain
    await expect(card(page).getByLabel('Address')).toHaveValue('200 Other Road, Elsewhere, CA 90002');
    await expect(why).toHaveText('');
    await page.evaluate(() => (window as any).dcSwitchPage('~contact'));
    await expect(canvas(page).locator('h1')).toHaveText('Contact');
    await expect.poll(() => shown(page)).toEqual(['cards']);
  });

  test('with a map drawn it says nothing', async ({ page }) => {
    await open(page, MAPS);
    await edit(page, 0);
    await expect(card(page).locator('.map-why')).toHaveText('');
    await expect(canvas(page).locator('.dds-map-why')).toHaveCount(0);
  });

  // found by hand, Dec 26: it promised the map of an address that is kept off the site
  test('a business that goes to its customers is told its own address stays off the site', async ({ page }) => {
    await open(page, [{ type: 'map', title: 'Where we work', address: '' }], { goes: true });
    await edit(page, 0);
    await expect(card(page).getByLabel('Address')).toHaveAttribute('placeholder', 'Empty shows no address');
    await expect(card(page)).toContainText('You go to your customers, so your own address and its map stay off your site. Add a picture of where you work, or an address to show with a Get directions link.');
    await expect(card(page)).not.toContainText('the map we draw');
    await noFaults(page);
  });
});
