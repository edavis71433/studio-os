import { test, expect, type Page } from '@playwright/test';
import { touchScreen } from './helpers/app';
import { BLOCKS, META, PAGE_HTML, SECTIONS, mountCanvas, selectInBody, lastPut } from './helpers/editor';

// ── The text bar (builder items 477 and 582, full review of Nov 29 and full test of Nov 30 2026) ──
// 477 its ten buttons were words; Size and Colour changed the whole section, not the words picked;
//     List bulleted only the first of three lines; Colour offered four near-identical blues; no
//     button could be used from the keyboard; a spoken hint said "Escape cancels". Now: icons with
//     their names, Tab or Alt+F10 to the bar and the arrow keys along it, colour (the look's accent,
//     a light and a dark of it) and size on the words picked, List on every line picked, true hints.
// 582 on an item card the bar sat over the section's heading, and a single click selected nothing.
//     Now the bar keeps clear of the heading, and one click starts typing in a card's words.
// Hermetic: the pretend server answers every save. The made-up business is invented.

type Blk = { title?: string; body?: string; style?: Record<string, string>; steps?: Array<{ step: string; detail: string }> };
const body = (puts: Array<Record<string, unknown>>) => (lastPut(puts) as { blocks?: Blk[] } | undefined)?.blocks?.[1];
const computerOnly = () => test.skip(touchScreen(), 'the keyboard and the mouse: a computer');
const bar = (frame: Awaited<ReturnType<typeof mountCanvas>>['frame']) => frame.locator('#dds-ipe-bar.on');
async function openBody(page: Page) {
  const m = await mountCanvas(page);
  const prose = m.frame.locator('[data-dds-field="body"]');
  await prose.dblclick();
  await expect(prose).toHaveAttribute('contenteditable', 'true');
  await expect(bar(m.frame)).toBeVisible();
  return { ...m, prose };
}

test.describe('477: a real toolbar', () => {
  test('each button is an icon, its name read out and shown on hover; the words’ hint is true', async ({ page }) => {
    computerOnly();
    const { frame, prose } = await openBody(page);
    const buttons = bar(frame).locator('button');
    const named = await buttons.evaluateAll((bs) => bs.map((b) => ({ k: (b as HTMLElement).dataset.k, svg: !!b.querySelector('svg'), words: (b.textContent || '').trim(), name: b.getAttribute('aria-label'), tip: (b as HTMLElement).title })));
    expect(named.map((b) => b.k)).toEqual(['bold', 'italic', 'link', 'heading', 'list', 'quote', 'colour', 'size', 'left', 'centre']);
    for (const b of named) { expect(b.svg, b.k).toBe(true); expect(b.words, b.k).toBe(''); expect(b.name, b.k).toBeTruthy(); expect(b.tip).toBe(b.name); }
    await expect(bar(frame)).toHaveAttribute('role', 'toolbar');
    await expect(prose).toHaveAttribute('aria-label', /Control Enter or Escape saves and leaves the box; Tab goes to the text tools/);
    await expect(prose).not.toHaveAttribute('aria-label', /cancels/);
  });

  test('the keyboard: Tab from the words reaches the bar, the arrows move along it, Enter presses, Escape goes back with the words still open', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await page.keyboard.press('Tab');
    const focusedKey = () => frame.locator('#dds-ipe-bar button:focus').evaluate((b) => (b as HTMLElement).dataset.k).catch(() => null);
    await expect.poll(focusedKey).toBe('bold');
    await expect(prose).toHaveAttribute('contenteditable', 'true');   // going to the bar is not leaving the words
    await page.keyboard.press('ArrowRight');
    await expect.poll(focusedKey).toBe('italic');
    await page.keyboard.press('End');
    await expect.poll(focusedKey).toBe('centre');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');   // Italic, on the words picked
    await expect(prose.locator('em')).toHaveText('Hello');
    await expect.poll(focusedKey).toBe('italic');   // the focus stays on the button pressed
    await page.keyboard.press('Escape');   // back to the words, still open
    await expect(prose).toBeFocused();
    await expect(prose).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('*Hello* **world**\n\n- first\n- second');
  });

  test('after the keyboard used the bar, a click back in the words keeps the typing there', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');   // Bold, from the keyboard
    await expect(prose.locator('strong').first()).toHaveText('Hello');
    await prose.locator('li').first().click();   // the mouse, back in the words
    await page.keyboard.press('End');
    await page.keyboard.type(' place');
    await expect(prose.locator('li').first()).toHaveText('first place');   // the bar drawing again never took the typing
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('**Hello** **world**\n\n- first place\n- second');
  });

  test('Alt+F10 reaches the bar too, and the colour row opens and is pressed from the keyboard', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await page.keyboard.press('Alt+F10');
    const focusedKey = () => frame.locator('#dds-ipe-bar button:focus').evaluate((b) => (b as HTMLElement).dataset.k).catch(() => null);
    await expect.poll(focusedKey).toBe('bold');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(focusedKey).toBe('colour');
    await page.keyboard.press('Enter');
    await expect(bar(frame).locator('button[data-k="colour"]')).toHaveAttribute('aria-expanded', 'true');
    await expect(bar(frame).locator('.ipe-sw')).toHaveCount(4);
    await page.keyboard.press('ArrowRight');   // the usual colour
    await page.keyboard.press('ArrowRight');   // the look's accent
    await expect.poll(focusedKey).toBe('c-accent');
    await page.keyboard.press('Enter');
    await expect(prose.locator('span.mk-accent')).toHaveText('Hello');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('[Hello]{.accent} **world**\n\n- first\n- second');
    expect(body(puts)?.style).toBeUndefined();   // the section's own colour is untouched
  });
});

test.describe('477: colour and size on the words picked', () => {
  test('the four colours are the usual one, the look’s accent, a light and a dark of it', async ({ page }) => {
    const { frame } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await bar(frame).locator('button[data-k="colour"]').click();
    const sw = bar(frame).locator('.ipe-sw');
    await expect(sw).toHaveCount(4);
    expect(await sw.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))).toEqual(['The usual colour', 'The look’s accent colour', 'A light shade of the accent', 'A dark shade of the accent']);
    const fills = await sw.evaluateAll((bs) => bs.slice(1).map((b) => getComputedStyle(b).backgroundColor));
    expect(new Set(fills).size).toBe(3);   // three colours a person can tell apart
  });

  test('a colour and a size go on the words picked, together, and come off again', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await bar(frame).locator('button[data-k="size"]').click();
    await bar(frame).locator('button[data-k="z-l"]').click();
    await expect(prose.locator('span.mk-l')).toHaveText('Hello');
    await bar(frame).locator('button[data-k="colour"]').click();
    await bar(frame).locator('button[data-k="c-dark"]').click();
    await expect(prose.locator('span.mk-dark.mk-l')).toHaveText('Hello');   // one mark, both classes
    await expect(prose.locator('span[class*="mk-"]')).toHaveCount(1);
    await expect(bar(frame).locator('button[data-k="c-dark"]')).toHaveAttribute('aria-pressed', 'true');
    // the size comes off again, the colour stays
    await bar(frame).locator('button[data-k="size"]').click();
    await expect(bar(frame).locator('button[data-k="z-l"]')).toHaveAttribute('aria-pressed', 'true');
    await bar(frame).locator('button[data-k="z-none"]').click();
    await expect(prose.locator('span[class*="mk-"]')).toHaveCount(1);
    await expect(prose.locator('span.mk-dark')).toHaveText('Hello');
    await expect(prose.locator('span.mk-l')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('[Hello]{.dark} **world**\n\n- first\n- second');
  });

  test('a colour on part of a coloured run splits it, never one mark inside another', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await selectInBody(frame, 'Hello');
    await bar(frame).locator('button[data-k="colour"]').click();
    await bar(frame).locator('button[data-k="c-accent"]').click();
    await prose.locator('span.mk-accent').evaluate((sp) => {   // "ell" picked inside "Hello"
      const t = sp.firstChild!, r = document.createRange(); r.setStart(t, 1); r.setEnd(t, 4);
      const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
    });
    await bar(frame).locator('button[data-k="c-light"]').click();
    await expect(prose.locator('span[class*="mk-"] span[class*="mk-"]')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('[H]{.accent}[ell]{.light}[o]{.accent} **world**\n\n- first\n- second');
  });

  test('a heading is one plain line: its bar lines up the section and offers no colour or size', async ({ page }) => {
    const { frame } = await mountCanvas(page);
    const h2 = frame.locator('#your-heading h2');
    if (touchScreen()) { await h2.tap(); await h2.tap(); } else await h2.dblclick();
    await expect(bar(frame)).toBeVisible();
    expect(await bar(frame).locator('button').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.k))).toEqual(['left', 'centre']);
  });
});

test.describe('477: List on every line picked', () => {
  test('three lines of one paragraph become three items; out of the list they are three paragraphs', async ({ page }) => {
    computerOnly();
    const blocks = [BLOCKS[0], { type: 'richtext', title: 'Our story', body: 'Bread\nCakes\nCoffee' }, BLOCKS[2], BLOCKS[3]];
    const html = PAGE_HTML(SECTIONS.replace(/<div class="prose" data-dds-field="body" data-dds-md="1">[\s\S]*?<\/div><\/section>/, '<div class="prose" data-dds-field="body" data-dds-md="1"><p>Bread<br>Cakes<br>Coffee</p></div></section>'));
    const { frame, puts } = await mountCanvas(page, { settings: { blocks, section_meta: META }, html });
    const prose = frame.locator('[data-dds-field="body"]');
    await prose.dblclick();
    await expect(prose).toHaveAttribute('contenteditable', 'true');
    await prose.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el.querySelector('p')!); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
    await bar(frame).locator('button[data-k="list"]').click();
    await expect(prose.locator('ul > li')).toHaveText(['Bread', 'Cakes', 'Coffee']);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('- Bread\n- Cakes\n- Coffee');
  });

  test('items picked in a list come out of it, each a paragraph where it stood', async ({ page }) => {
    computerOnly();
    const { frame, prose, puts } = await openBody(page);
    await prose.evaluate((el) => { const lis = el.querySelectorAll('li'); const r = document.createRange(); r.setStart(lis[0].firstChild!, 0); r.setEnd(lis[1].firstChild!, 3); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
    await bar(frame).locator('button[data-k="list"]').click();
    await expect(prose.locator('li')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => body(puts)?.body).toBe('Hello **world**\n\nfirst\n\nsecond');
  });
});

// ── 582: an item card's words ──
const PROCESS = { type: 'process', title: 'How it works', steps: [{ step: 'Get in touch', detail: 'Call or write.' }, { step: 'We take a look', detail: 'At the yard.' }] };
const PROCESS_HTML = '<section id="how-it-works" data-dds-sid="process" data-dds-key="block_process" data-dds-src="2" class="block alt block-process"><div class="wrap"><h2 data-dds-field="title">How it works</h2><ol class="process">'
  + '<li><span class="step-t" data-dds-field="steps.0.step">Get in touch</span><span class="step-d" data-dds-field="steps.0.detail">Call or write.</span></li>'
  + '<li><span class="step-t" data-dds-field="steps.1.step">We take a look</span><span class="step-d" data-dds-field="steps.1.detail">At the yard.</span></li></ol></div></section>';
const STEPS_CSS = '<style>.block-process h2{margin:0 0 6px}.process{list-style:none;margin:0;padding:0}.process li{display:flex;flex-direction:column;gap:2px;margin:0 0 14px}.step-t{font-weight:700;font-size:18px}</style>';
async function mountSteps(page: Page, steps = PROCESS_HTML) {
  const two = SECTIONS.slice(0, SECTIONS.indexOf('<section id="cta"'));
  const html = PAGE_HTML(two + steps).replace('</head>', STEPS_CSS + '</head>');
  const meta = { blocks: [META.blocks[0], META.blocks[1], { sid: 'process', key: 'block_process', src_index: 2 }], pages: {} };
  return mountCanvas(page, { settings: { blocks: [BLOCKS[0], BLOCKS[1], PROCESS], section_meta: meta }, html });
}

test.describe('582: an item card’s words', () => {
  test('@layout the bar on a step’s title keeps clear of the section’s heading', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) <= 760, 'a phone: the bar takes the foot of the page');
    const { frame } = await mountSteps(page);
    const title = frame.locator('[data-dds-field="steps.0.step"]');
    if (touchScreen()) { await title.tap(); await title.tap(); } else await title.click();
    await expect(title).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await expect(bar(frame)).toBeVisible();
    const b = (await bar(frame).boundingBox())!, h2 = (await frame.locator('#how-it-works h2').boundingBox())!, t = (await title.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(h2.y + h2.height - 1);   // never over the heading
    expect(b.y).toBeGreaterThanOrEqual(t.y + t.height - 1);     // the gap above is too small: below the words
  });

  test('one click on a step’s words starts the typing, the caret where it was clicked', async ({ page }) => {
    computerOnly();
    const { frame, puts } = await mountSteps(page);
    const title = frame.locator('[data-dds-field="steps.1.step"]');
    await title.click({ position: { x: 4, y: 8 } });
    await expect(title).toHaveAttribute('contenteditable', /true|plaintext-only/);
    await page.keyboard.type('Then ');
    await page.keyboard.press('Enter');
    await expect.poll(() => ((lastPut(puts) as { blocks?: Blk[] } | undefined)?.blocks?.[2]?.steps || [])[1]?.step).toBe('Then We take a look');
  });

  test('one click on a section’s heading still only shows its tools: a double-click types there', async ({ page }) => {
    computerOnly();
    const { frame } = await mountSteps(page);
    const h2 = frame.locator('#how-it-works h2');
    await h2.click();
    await expect(h2).not.toHaveAttribute('contenteditable', /.+/);
    await h2.dblclick();
    await expect(h2).toHaveAttribute('contenteditable', /true|plaintext-only/);
  });
});

// ── Builder item 643: and the bar covers none of the step's second line ──
// Dec 7 live check: with no room above or below a step's title, the bar sat under it, over the start
// of the step's second line. It still sits under the title, moved right past the words it would cover.
test.describe('643: the bar on a step’s title covers no words', () => {
  const LONG = PROCESS_HTML.replace('Call or write.', 'Tell us about your yard and what you would like changed.');
  for (const [name, steps] of [['a short second line', PROCESS_HTML], ['a long second line', LONG]] as const) {
    test(`@layout ${name}: the bar sits under the title, over no words`, async ({ page }) => {
      test.skip((page.viewportSize()?.width ?? 0) <= 760, 'a phone: the bar takes the foot of the page');
      const { frame } = await mountSteps(page, steps);
      const title = frame.locator('[data-dds-field="steps.0.step"]');
      if (touchScreen()) { await title.tap(); await title.tap(); } else await title.click();
      await expect(title).toHaveAttribute('contenteditable', /true|plaintext-only/);
      await expect(bar(frame)).toBeVisible();
      const b = (await bar(frame).boundingBox())!, t = (await title.boundingBox())!;
      expect(b.y).toBeGreaterThanOrEqual(t.y + t.height - 1);   // still under the words being edited
      const covered = await frame.locator('body').evaluate(() => {
        const r = document.getElementById('dds-ipe-bar')!.getBoundingClientRect(), hits: string[] = [];
        const tw = document.createTreeWalker(document.getElementById('how-it-works')!, NodeFilter.SHOW_TEXT), rg = document.createRange();
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!/\S/.test(n.nodeValue || '')) continue;
          rg.selectNodeContents(n);
          for (const w of Array.from(rg.getClientRects())) if (w.left < r.right && w.right > r.left && w.top < r.bottom && w.bottom > r.top) hits.push(n.nodeValue!.trim());
        }
        return hits;
      });
      expect(covered).toEqual([]);
    });
  }
});

// ── 477: an answer typed on the page holds formatting, so it gets the bar too ──
const FAQ_ROW = { id: 'f1', question: 'Do you aerate lawns?', answer: 'Yes, in spring and fall.', is_visible: true, sort_order: 0 };
async function mountAnswer(page: Page) {
  const patches: Array<Record<string, unknown>> = [];
  const html = PAGE_HTML(SECTIONS + '<section class="block alt" data-dds-core="faqs"><div class="wrap"><h2>Good to know</h2><dl class="faq">'
    + '<dt data-pr="faq" data-pr-id="f1">Do you aerate lawns?</dt><dd class="prose"><p>Yes, in spring and fall.</p></dd></dl></div></section>');
  const { frame } = await mountCanvas(page, { html, beforeGoto: async (p) => {
    await p.route('**/functions/v1/presence/faqs**', (route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [FAQ_ROW] }) }) : route.fallback());
    await p.route('**/functions/v1/presence/faqs/f1', (route) => {
      patches.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...FAQ_ROW, ...route.request().postDataJSON() } }) });
    });
  } });
  const dd = frame.locator('dt[data-pr="faq"] + dd');
  if (touchScreen()) { await dd.tap(); await dd.dispatchEvent('dblclick'); } else await dd.dblclick();
  await expect(dd).toHaveAttribute('contenteditable', 'true');
  return { frame, dd, patches };
}
const pick = (dd: ReturnType<Awaited<ReturnType<typeof mountCanvas>>['frame']['locator']>, word: string) => dd.evaluate((el, w) => {
  const t = el.querySelector('p')!.firstChild!, i = (t.nodeValue || '').indexOf(w), r = el.ownerDocument.createRange();
  r.setStart(t, i); r.setEnd(t, i + w.length); const s = el.ownerDocument.getSelection()!; s.removeAllRanges(); s.addRange(r);
}, word);

test.describe('477: the bar on an answer typed on the page', () => {
  test('an answer’s bar has the formatting buttons, no line-up, and Bold saves into the answer', async ({ page }) => {
    const { frame, dd, patches } = await mountAnswer(page);
    await expect(bar(frame)).toBeVisible();
    expect(await bar(frame).locator('button').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.k))).toEqual(['bold', 'italic', 'link', 'heading', 'list', 'quote', 'colour', 'size']);
    await pick(dd, 'spring');
    await bar(frame).locator('button[data-k="bold"]').click();
    await expect(dd.locator('strong')).toHaveText('spring');
    await expect(dd).toHaveAttribute('contenteditable', 'true');   // the press didn't end the typing
    await dd.press('Control+Enter');
    await expect.poll(() => patches).toEqual([{ answer: 'Yes, in **spring** and fall.' }]);
    await expect(frame.locator('#dds-ipe-bar.on')).toHaveCount(0);   // the bar goes with the typing
  });

  test('the keyboard reaches an answer’s bar and back, and a colour goes on the words picked', async ({ page }) => {
    computerOnly();
    const { frame, dd, patches } = await mountAnswer(page);
    await pick(dd, 'fall');
    await page.keyboard.press('Tab');
    const focusedKey = () => frame.locator('#dds-ipe-bar button:focus').evaluate((b) => (b as HTMLElement).dataset.k).catch(() => null);
    await expect.poll(focusedKey).toBe('bold');
    await expect(dd).toHaveAttribute('contenteditable', 'true');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect.poll(focusedKey).toBe('colour');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');   // the look's accent
    await expect(dd.locator('span.mk-accent')).toHaveText('fall');
    await page.keyboard.press('Escape');
    await expect(dd).toBeFocused();
    await dd.press('Control+Enter');
    await expect.poll(() => patches).toEqual([{ answer: 'Yes, in spring and [fall]{.accent}.' }]);
  });
});
