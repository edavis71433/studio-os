import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { API } from './helpers/editor';
import { pinClock } from './helpers/clock';

test.beforeEach(({ page }) => pinClock(page));   // an event below holds a date, read against one day whenever this runs

// Builder items 674 (what a column holds) and 667 (how much of a section's limit is used), Dec 21 2026. Every word here is invented.

type Block = Record<string, any>;
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MEDIA = ['m1', 'm2'].map((id) => ({ id, thumb: DOT, alt_text: `Photo ${id}`, used_by: [] }));
/** Edit site over these sections, with a server that keeps what it is sent, so a reload shows what was saved. */
async function open(page: Page, blocks: Block[]) {
  const n: Record<string, number> = {};
  const meta = blocks.map((b, i) => { const at = n[b.type] = (n[b.type] || 0) + 1, sid = at > 1 ? `${b.type}-${at}` : b.type; return { sid, key: `block_${sid}`, src_index: i }; });
  const kept: { settings: Block } = { settings: { blocks, pages: [], section_meta: { blocks: meta, pages: {} } } };
  await installApp(page, { api: { ...API, '/settings': { data: kept.settings }, '/media': { data: MEDIA } } as never });
  await page.route('**/functions/v1/presence/settings**', (route: Route) => {
    if (route.request().method() === 'PUT') kept.settings = { ...kept.settings, ...route.request().postDataJSON() };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: kept.settings }) });
  });
  const main = meta.map((m, i) => `<section id="${m.sid}" data-dds-sid="${m.sid}" data-dds-key="${m.key}" data-dds-src="${i}" class="block block-${blocks[i].type}"><h2>${m.sid}</h2></section>`).join('');
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main">${main}</main></body></html>` }));
  await page.goto('/presence.html#design');
  await ready(page);
  return kept;
}
async function ready(page: Page) {
  await page.frameLocator('#designPreview').locator('main h2').first().waitFor();
  await settled(page);
}
const edit = (page: Page, bi: number) => page.evaluate((i) => (window as any).eeEditBlock(i), bi);
const card = (page: Page) => page.locator('#blocksCard');

test.describe('builder 674: what a column holds stays in it', () => {
  const table = { type: 'table', headers: ['Job', 'Price'], rows: [['Leak', '$95'], ['Drain', '$40']] };
  const question = (page: Page, title: string) => page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: title });
  const column = (page: Page, n: number) => card(page).getByRole('group', { name: `Column ${n}`, exact: true });
  test('a table in a column is still there once its width is changed, and after a reload', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: '', block: table }, { body: 'Call us any day.' }] }]);
    await edit(page, 0);
    const lines = card(page).getByPlaceholder('Name | Price').first(), width = card(page).locator('select').filter({ has: page.locator('option', { hasText: 'Auto (equal)' }) }).first();
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
    await width.selectOption('6');
    await settled(page);
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
    expect(kept.settings.blocks[0].columns[0]).toEqual({ body: '', span: 6, block: table });
    await page.reload();
    await ready(page);
    await edit(page, 0);
    await expect(width).toHaveValue('6');
    await expect(lines).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
  });

  test('fewer columns asks first when the one to go holds only a table', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: 'Call us any day.' }, { body: '', block: table }] }]);
    const before = JSON.stringify(kept.settings.blocks);
    await page.evaluate(() => { void (window as any).dcSetColumns(0, 1); });
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'The extra column’s content will be removed' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: /^(Cancel|Keep|No)/ }).first().click();
    await settled(page);
    expect(JSON.stringify(kept.settings.blocks), 'left as it was').toBe(before);
  });
  test('and when more than one goes with something in it, the question says so', async ({ page }) => {
    await open(page, [{ type: 'columns', id: 'columns', columns: [{ body: 'Call us any day.' }, { body: '', block: table }, { body: '' }, { body: 'Or write.' }] }]);
    await page.evaluate(() => { void (window as any).dcSetColumns(0, 1); });
    await expect(question(page, 'Show 1 column?')).toContainText('The extra columns’ content will be removed.');
    await question(page, 'Show 1 column?').getByRole('button', { name: 'Cancel' }).click();
    await page.evaluate(() => { void (window as any).dcSetColumns(0, 3); });
    await expect(question(page, 'Show 3 columns?')).toContainText('The extra column’s content will be removed.');
  });

  // ── the two other ways to lose what a column holds asked nothing (review of Dec 22, 11) ──
  test('Remove column asks first when something is in it, and not when nothing is', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: 'Call us any day.' }, { body: '', block: table }, { body: '' }] }]);
    const before = JSON.stringify(kept.settings.blocks), ask = question(page, 'Remove column 2?');
    await edit(page, 0);
    await column(page, 2).getByRole('button', { name: 'Remove column' }).click();
    await expect(ask).toContainText('What is in it will be removed.');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toHaveCount(0);
    await settled(page);
    expect(JSON.stringify(kept.settings.blocks), 'left as it was').toBe(before);
    await expect(column(page, 2).getByPlaceholder('Name | Price')).toHaveValue('Job | Price\nLeak | $95\nDrain | $40');
    await column(page, 2).getByRole('button', { name: 'Remove column' }).click();
    await ask.getByRole('button', { name: 'Remove column' }).click();
    await expect(column(page, 3)).toHaveCount(0);
    await expect(column(page, 2).getByPlaceholder('This column’s text…')).toHaveValue('');
    // words typed a moment ago are in it too, though the box hasn't been left
    await column(page, 2).getByPlaceholder('This column’s text…').fill('Open every day.');
    await column(page, 2).getByRole('button', { name: 'Remove column' }).click();
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toHaveCount(0);
    await column(page, 2).getByPlaceholder('This column’s text…').fill('');
    await column(page, 2).getByRole('button', { name: 'Remove column' }).click();
    await expect(column(page, 2), 'an empty one goes at once').toHaveCount(0);
    await expect(ask).toHaveCount(0);
  });

  test('another component over one with something in it asks first, and no puts the chooser back', async ({ page }) => {
    const kept = await open(page, [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: '', block: table }, { body: 'Call us any day.' }] }]);
    const before = JSON.stringify(kept.settings.blocks), ask = question(page, 'Change column 1?');
    await edit(page, 0);
    const choose = column(page, 1).getByRole('combobox', { name: 'Or drop a component here:' });
    await expect(choose).toHaveValue('table');
    for (const pick of ['video', '']) {
      await choose.focus();
      await choose.selectOption(pick);
      await expect(ask).toContainText('The component in it now will be removed.');
      await ask.getByRole('button', { name: 'Cancel' }).click();
      await expect(ask).toHaveCount(0);
      await expect(choose, 'the chooser says what is there').toHaveValue('table');
      await expect(choose).toBeFocused();
    }
    await settled(page);
    expect(JSON.stringify(kept.settings.blocks), 'left as it was').toBe(before);
    await choose.selectOption('video');
    await ask.getByRole('button', { name: 'Change it' }).click();
    await expect(column(page, 1).getByRole('textbox', { name: 'Video link' })).toBeVisible();
    // a new one that nobody touched has nothing to lose
    await choose.selectOption('features');
    await expect(choose).toHaveValue('features');
    await choose.selectOption('');
    await expect(choose).toHaveValue('');
    await expect(ask).toHaveCount(0);
    await choose.selectOption('stats');
    await settled(page);
    expect(kept.settings.blocks[0].columns[0].block.type).toBe('stats');
  });

  // ── A save goes out 0.7 s after the last word, and can land while a question is being read. It puts fresh copies of the
  //    sections in the list, and the answer went to the copies from before: the question closed, and nothing happened ──
  const three = (): Block[] => [{ type: 'columns', id: 'columns', title: 'Side by side', columns: [{ body: 'Call us any day.' }, { body: '', block: table }, { body: 'Or write.' }] }, { type: 'richtext', title: 'Hours', body: 'Open every day.' }];
  const holds = (kept: { settings: Block }) => kept.settings.blocks.map((b: Block) => (b.columns ? b.columns.map((c: Block) => (c.block ? c.block.type : c.body)) : b.type));
  const ways: Array<[string, (page: Page) => Promise<unknown>, string, string, unknown[]]> = [
    ['Remove column', (page) => column(page, 2).getByRole('button', { name: 'Remove column' }).click(), 'Remove column 2?', 'Remove column', [['Weekdays only.', 'Or write.'], 'richtext']],
    ['another component', (page) => column(page, 2).getByRole('combobox', { name: 'Or drop a component here:' }).selectOption('video'), 'Change column 2?', 'Change it', [['Weekdays only.', 'video', 'Or write.'], 'richtext']],
    ['fewer columns', (page) => page.evaluate(() => { void (window as any).dcSetColumns(0, 1); }), 'Show 1 column?', 'Remove the extra content', [['Weekdays only.'], 'richtext']],
    ['Delete a section', (page) => page.evaluate(() => { void (window as any).dcDelete(0); }), 'Delete “Side by side”?', 'Delete', ['richtext']],
  ];
  for (const [what, press, title, yes, left] of ways) {
    test(`the answer counts when a save lands while the question is up: ${what}`, async ({ page }) => {
      const kept = await open(page, three());
      await edit(page, 0);
      await column(page, 1).getByPlaceholder('This column’s text…').fill('Weekdays only.');
      await column(page, 1).getByPlaceholder('This column’s text…').blur();
      await press(page);
      await expect(question(page, title)).toBeVisible();
      await settled(page);
      expect(holds(kept), 'the save has landed, and nothing went before the answer').toEqual([['Weekdays only.', 'table', 'Or write.'], 'richtext']);
      await question(page, title).getByRole('button', { name: yes }).click();
      await expect.poll(() => holds(kept)).toEqual(left);
    });
  }
  test('the answer counts when a save lands while the question is up: Remove form', async ({ page }) => {
    const kept = await open(page, [{ type: 'richtext', title: 'Hours', body: 'Open every day.' }, { type: 'form', id: 'contact', title: 'Contact us', kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text' }], rules: [] }]);
    await page.evaluate(() => (window as any).openSettingsPanel('forms'));
    await expect(page.locator('#btnSettingsClose')).toBeFocused();   // the panel takes the focus 40ms after it opens
    await page.locator('#formsCard input[placeholder="Form title"]').first().fill('Say hello');
    await page.locator('#formsCard').getByRole('button', { name: 'Remove form' }).click();
    const ask = question(page, 'Remove this form?');
    await expect(ask).toBeVisible();
    await settled(page);
    expect(kept.settings.blocks[1].title, 'the save has landed').toBe('Say hello');
    await ask.getByRole('button', { name: 'Remove form' }).click();
    await expect.poll(() => holds(kept)).toEqual(['richtext']);
  });
  test('a save refused while the question is up puts the page back, and no other section goes in its place', async ({ page }) => {
    const kept = await open(page, [{ type: 'richtext', title: 'One', body: 'The first.' }, { type: 'richtext', title: 'Two', body: 'The second.' }]);
    let refused = 0;   // that one save only: one that took the wrong section out would go through, and stay
    await page.route('**/functions/v1/presence/settings**', (route: Route) => (route.request().method() === 'PUT' && !refused++ ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'locked', message: 'Your studio locked that section.' }) }) : route.fallback()));
    await page.evaluate(() => { const w = window as any; w.dcMove(1, 0); void w.dcDelete(0); });   // Two stands first, and Delete asks about it
    const ask = question(page, 'Delete “Two”?'), titles = () => page.evaluate(() => (0, eval)('BLOCKS_WORK.map((b) => b.title)'));
    await expect(ask).toBeVisible();
    await expect.poll(titles, { message: 'the page is back as it was saved' }).toEqual(['One', 'Two']);
    await ask.getByRole('button', { name: 'Delete' }).click();
    await expect(ask).toHaveCount(0);
    await settled(page);
    expect(await titles()).toEqual(['One', 'Two']);
    expect(kept.settings.blocks.map((b: Block) => b.title)).toEqual(['One', 'Two']);
  });

  test('each column is a group with its number, and its Width chooser has a name', async ({ page }) => {
    await open(page, [{ type: 'columns', id: 'columns', columns: [{ body: 'One' }, { body: 'Two', span: 8 }] }]);
    await edit(page, 0);
    await expect(column(page, 2).getByRole('combobox', { name: 'Width' })).toHaveValue('8');
    await expect(column(page, 1).getByRole('combobox', { name: 'Width' })).toHaveValue('0');
  });
});

test.describe('builder 667: a box of words says how much of its limit is used', () => {
  const note = (page: Page) => card(page).locator('.cap-note.on');
  test('a Text section: nothing while there’s room, the count when it’s nearly full, and what happens past it', async ({ page }) => {
    const kept = await open(page, [{ type: 'richtext', title: 'Privacy', body: 'We keep your details safe.' }]);
    await edit(page, 0);
    const words = card(page).getByPlaceholder('Write your text here…');
    await expect(words).toHaveValue('We keep your details safe.');
    await expect(note(page)).toHaveCount(0);
    await words.fill('a'.repeat(17999));
    await expect(note(page)).toHaveCount(0);
    await words.fill('a'.repeat(18204));
    await expect(note(page)).toHaveText('18,204 of 20,000 characters used. Almost full.');
    await expect(words).toHaveAccessibleDescription('18,204 of 20,000 characters used. Almost full.');
    await expect(note(page).getByRole('status')).toHaveText('Almost full.');   // read out as it changes; the count itself isn't, at every key
    await words.fill('a'.repeat(20412));
    await expect(note(page)).toHaveText('20,412 of 20,000 characters used. The last words are left off your page.');
    await expect(note(page)).toHaveClass(/warn/);
    await words.blur();
    await settled(page);
    expect(kept.settings.blocks[0].body, 'every word is kept, to shorten or to split').toHaveLength(20412);
    await page.reload();   // and it says so again the next time the section is opened
    await ready(page);
    await edit(page, 0);
    await expect(note(page)).toHaveText('20,412 of 20,000 characters used. The last words are left off your page.');
    await words.fill('We keep your details safe.');
    await expect(note(page)).toHaveCount(0);
    await expect(words).toHaveAccessibleDescription('');
  });

  // every field at exactly its limit: each box of words in the section's card says it's full, so none was forgotten
  const w = (n: number) => 'x'.repeat(n), link = 'https://example.com/page', T = w(80);
  const KINDS: Array<[Block, number]> = [
    [{ type: 'features', title: T, items: [{ title: w(80), text: w(240) }] }, 3], [{ type: 'stats', title: T, items: [{ value: w(24), label: w(60) }] }, 3],
    [{ type: 'team', title: T, members: [{ name: w(80), role: w(80), bio: w(300) }] }, 4], [{ type: 'process', title: T, steps: [{ step: w(80), detail: w(300) }] }, 3],
    [{ type: 'pricing', title: T, tiers: [{ name: w(60), price_text: w(40), features: ['Short', w(100)] }] }, 4], [{ type: 'certifications', title: T, items: [{ name: w(100), issuer: w(100) }] }, 3],
    [{ type: 'service_areas', title: T, areas: [w(60)] }, 2], [{ type: 'cta', title: T, text: w(160), button: w(40), url: link }, 3],
    [{ type: 'gallery', title: T, image_ids: ['m1'], captions: [w(160)] }, 2], [{ type: 'before_after', title: T, items: [{ before_id: 'm1', after_id: 'm2', caption: w(120) }] }, 2],
    [{ type: 'video', title: T, url: link, caption: w(160) }, 2], [{ type: 'reviews', title: T, rating: 4.9, count: 12, source: w(40) }, 2],
    [{ type: 'appointment', title: T, text: w(200), button: w(40), url: link }, 3], [{ type: 'booking', title: T, intro: w(400) }, 2],
    [{ type: 'newsletter', title: T, text: w(200), button: w(40), collect: true }, 3], [{ type: 'events', title: T, items: [{ name: w(100), date: '2027-05-01', time: w(40), detail: w(240), place: w(160) }] }, 5],
    [{ type: 'map', title: T, address: w(200) }, 2], [{ type: 'richtext', title: T, body: w(20000) }, 2], [{ type: 'image', title: T, image_id: 'm1', caption: w(200), alt: w(200) }, 3],
    [{ type: 'image_text', title: T, image_id: 'm1', body: w(2000), button: { label: w(40), url: link }, variant: 'frame', number: w(12), number_label: w(60) }, 5],
    [{ type: 'accordion', title: T, items: [{ summary: w(120), body: w(1500) }], intro: w(200), variant: 'side' }, 4], [{ type: 'tabs', title: T, tabs: [{ label: w(40), body: w(1500) }] }, 3],
    [{ type: 'carousel', title: T, slides: [{ image_id: 'm1', caption: w(160) }] }, 2], [{ type: 'progress', title: T, items: [{ label: w(60), percent: 50 }] }, 2],
    [{ type: 'buttons', title: T, buttons: [{ label: w(40), url: link }] }, 2], [{ type: 'columns', id: 'columns', title: T, columns: [{ body: w(1200), button: { label: w(40), url: link } }, { body: '', block: { type: 'title', title: w(120), subtitle: w(200) } }] }, 5],
    [{ type: 'cards', id: 'cards', title: T, cards: [{ heading: w(80), text: w(240) }] }, 3], [{ type: 'download', title: T, file_id: 'm1', label: w(80) }, 2], [{ type: 'toc', title: T }, 1],
    [{ type: 'title', title: w(120), subtitle: w(200) }, 2], [{ type: 'link_list', title: T, links: [{ label: w(80), url: link }] }, 2],
    [{ type: 'table', title: T, headers: [w(80), 'Price'], rows: [[w(200), '$1']] }, 3], [{ type: 'spotlight', title: w(120), eyebrow: w(60), body: w(800), button: { label: w(40), url: link } }, 4],
  ];
  test('every box of words has its limit, in every kind of section', async ({ page }) => {
    await open(page, KINDS.map(([b]) => b));
    for (const [i, [b, many]] of KINDS.entries()) {
      await edit(page, i);
      await expect.soft(note(page).filter({ hasText: / Full\.$/ }), b.type).toHaveCount(many);
      // …and a name of its own: a box named only by its grey words has none once they are typed over, and the count isn't a name
      const unnamed = await card(page).locator('[aria-describedby^="cap-"]').evaluateAll((els) => (els as HTMLInputElement[]).filter((e) => !e.labels?.length && !['aria-label', 'aria-labelledby', 'title'].some((a) => e.getAttribute(a))).map((e) => e.placeholder));
      expect.soft(unnamed, `${b.type}: named only by its grey words`).toEqual([]);
    }
  });
  test('and in a block of a Blocks section, and a form', async ({ page }) => {
    const form = { type: 'form', id: 'ask', title: w(120), kind: 'contact', submit_label: w(40), confirmation_text: w(500), rules: [], fields: [{ key: 'email', label: w(200), type: 'email', help: w(300) }, { key: 'pick', label: 'Which one?', type: 'select', choices: ['This', w(120)] }] };
    const items: Array<[Block, number]> = [[{ kind: 'heading', text: w(160) }, 1], [{ kind: 'text', body: w(4000) }, 1], [{ kind: 'image', image_id: 'm1', caption: w(200), alt: w(200) }, 2],
      [{ kind: 'button', buttons: [{ label: w(40), url: link }] }, 1], [{ kind: 'video', url: link, caption: w(200) }, 1], [{ kind: 'map', address: w(200) }, 1], [{ kind: 'form', form: { ...form, id: 'inner' } }, 4]];
    await open(page, [{ type: 'stack', items: items.map(([b]) => b) }, form]);
    for (const [j, [b, many]] of items.entries()) {
      await page.evaluate((k) => (window as any).stkEdit(0, k, 'content'), j);
      await expect.soft(note(page).filter({ hasText: / Full\.$/ }), b.kind).toHaveCount(many);
    }
    // the same words on the Forms card: the title, two questions' label, help and choices, the button and the thank-you
    await page.evaluate(() => { const w = window as any; w.eeEditBlock(1); document.querySelectorAll('#formsCard details').forEach((d) => { (d as HTMLDetailsElement).open = true; }); });
    await expect.soft(page.locator('#formsCard .cap-note.on').filter({ hasText: / Full\.$/ })).toHaveCount(6);
    await expect.soft(page.locator('#formsCard .cap-note.on').filter({ hasText: 'The longest line: 120 of 120' })).toHaveCount(1);
  });
});
