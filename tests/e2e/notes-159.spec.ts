import { test, expect, type Page, type Route } from '@playwright/test';
import { META, mountCanvas, SETTINGS } from './helpers/editor';
import { injectFeedbackPanel } from '../../supabase/functions/presence/lib/feedback_panel';

// Builder list item 159 (Nov 2026): notes take a picture, a thread shows Open, Done or
// All, and feedback on a shared draft carries the name the person typed.
// tests/presence/comments_159_test.mjs covers the server and the panel's script.

const PIC = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#c9a77c"/></svg>');
const THREADS = { data: { total_open: 2, threads: [{ page_slug: '', block_id: '', open_count: 2, comments: [
  { id: 'c1', page_slug: '', block_id: '', author_kind: 'client', author_name: 'Dana', body: 'The phone number is wrong', status: 'open', created_at: '2026-11-12T10:00:00Z', picture: { url: PIC, w: 320, h: 180 } },
  { id: 'c2', page_slug: '', block_id: '', author_kind: 'client', author_name: null, body: 'Love the photos', status: 'open', created_at: '2026-11-12T09:00:00Z', picture: null },
  { id: 'c3', page_slug: '', block_id: '', author_kind: 'operator', body: 'Fixed the hours', status: 'resolved', created_at: '2026-11-11T09:00:00Z', picture: null },
] }] } };
// a small real PNG for the file picker (1x1)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function openNotes(page: Page) {
  const posts: Array<Record<string, unknown>> = [];
  await mountCanvas(page, { beforeGoto: async (p) => {
    await p.route(/\/functions\/v1\/presence\/comments$/, (route: Route) => {
      if (route.request().method() === 'POST') { posts.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(THREADS) });
    });
  } });
  await page.evaluate(async () => { const w = window as unknown as { cmLoad: () => Promise<void>; openCommentsThread: (s: string, b: string, n: string) => void }; await w.cmLoad(); w.openCommentsThread('', '', 'Home'); });
  const panel = page.locator('#cmPanelBody');
  await expect(panel.locator('.cm-item').first()).toBeVisible();
  return { panel, posts };
}

test.describe('item 159 — notes in the editor', () => {
  test('a thread shows its open notes first, then Done or All', async ({ page }) => {
    const { panel } = await openNotes(page);
    const seg = panel.getByRole('group', { name: 'Show notes' });
    await expect(seg.getByRole('button', { name: 'Open (2)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('.cm-item')).toHaveCount(2);
    await seg.getByRole('button', { name: 'Done (1)' }).click();
    await expect(panel.locator('.cm-item')).toHaveCount(1);
    await expect(panel.locator('.cm-item')).toContainText('Fixed the hours');
    await expect(panel.getByRole('button', { name: 'Done (1)' })).toBeFocused();
    await panel.getByRole('button', { name: 'All' }).click();
    await expect(panel.locator('.cm-item')).toHaveCount(3);
  });

  test('a client’s note shows the name they gave and its picture, which opens full size', async ({ page }) => {
    const { panel } = await openNotes(page);
    const first = panel.locator('.cm-item').first();
    await expect(first.locator('.cm-who')).toContainText('Client');
    await expect(first.locator('.cm-name')).toHaveText('Dana');
    const link = first.locator('a.cm-pic');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link.locator('img')).toHaveAttribute('alt', 'Picture sent with this note');
    await expect(panel.locator('.cm-item').nth(1).locator('.cm-name')).toHaveCount(0);   // no name given: just "Client"
  });

  test('the studio adds a picture to its own note, and can take it back off', async ({ page }) => {
    const { panel, posts } = await openNotes(page);
    await panel.locator('.cm-attach input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
    await expect(panel.locator('.cm-thumb img')).toBeVisible();
    await panel.locator('.cm-thumb').getByRole('button', { name: 'Remove' }).click();
    await expect(panel.locator('.cm-thumb')).toBeHidden();
    await panel.locator('.cm-attach input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
    await panel.getByRole('textbox', { name: 'Your note' }).fill('Like this one');
    await panel.getByRole('button', { name: 'Reply' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0].body).toBe('Like this one');
    expect(String(posts[0].image)).toMatch(/^data:image\/jpeg;base64,/);
    expect(posts[0].w).toBe(1); expect(posts[0].h).toBe(1);
  });
});

// Builder item 918: a client can leave a note on the pages every site has, from the portal and the timed link. It is kept
// under the page's name in its address ("about"), and the canvas calls that page something else: "~about", or the page
// its sections are kept on. So the note was only counted, and the studio's own note there was refused.
test.describe('item 918 — notes on the pages every site has', () => {
  test.beforeEach(({}, testInfo) => { test.skip(!!testInfo.project.use.hasTouch, 'the computer’s dock'); });
  const note = (id: string, page_slug: string, block_id: string, body: string, at: string, more = {}) => ({ id, page_slug, block_id, author_kind: 'client', author_name: null, body, status: 'open', created_at: `2026-11-12T${at}:00Z`, picture: null, ...more });
  const thread = (comments: Array<ReturnType<typeof note>>) => ({ page_slug: comments[0].page_slug, block_id: comments[0].block_id, open_count: comments.filter((c) => c.status === 'open').length, comments });
  const KEPT = [
    thread([note('n1', 'about', '', 'There are three of us now', '12:00')]),
    thread([note('n2', 'about', 'stats:b2', 'Fifteen years, not twelve', '11:00')]),
    thread([note('n3', 'about-sections', 'stats:b2', 'Which number is right?', '10:00', { author_kind: 'operator' })]),   // the studio's own, kept under the other name before this
    thread([note('n4', 'contact', '', 'We close at five', '09:00')]),
    thread([note('n5', 'our-work', 'gallery', 'Newer photos, please', '08:00')]),
    thread([note('n6', 'our-work', '', 'All good now', '07:00', { status: 'resolved' })]),
  ];
  const STATS = { type: 'stats', id: 'b2', title: 'In numbers', items: [{ value: '12', label: 'years' }] };
  async function notes(page: Page, at = '') {
    const posts: Array<Record<string, unknown>> = [];
    const settings = { ...SETTINGS, pages: [{ slug: 'our-work', title: 'Our work', blocks: [] }, { slug: 'about-sections', title: 'About', serves: 'about', hideNav: true, blocks: [STATS] }],
      section_meta: { ...META, pages: { 'our-work': [], 'about-sections': [{ sid: 'stats:b2', key: 'block_stats_b2', src_index: 0 }] } } };
    await mountCanvas(page, { settings, beforeGoto: (p) => p.route(/\/functions\/v1\/presence\/comments$/, (route: Route) => {
      if (route.request().method() === 'POST') { posts.push(route.request().postDataJSON()); return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ data: { id: 'new' } }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { threads: KEPT, total_open: 5 } }) });
    }) });
    if (at) { await page.evaluate((slug) => (0, eval)(`dcSwitchPage(${JSON.stringify(slug)})`), at); await expect(page.locator('#dcPageName')).not.toHaveText('Home'); }
    await page.locator('#btnComments').click();
    const card = page.locator('#commentsPanel'), row = (name: string) => card.locator('.cm-row').filter({ has: page.getByRole('button', { name, exact: true }) });
    await expect(card).toContainText('5 open notes on this draft.');
    return { card, posts, row, names: () => card.locator('.cm-row-n').allTextContents() };
  }

  test('the Notes card lists the open notes on other pages, by the page, and opens each', async ({ page }) => {
    const { card, posts, row, names } = await notes(page);
    expect((await names()).slice(-4)).toEqual(['Whole page — About', 'About: Numbers that build trust', 'Whole page — Contact', 'Our work: Photo gallery']);   // the one that's done isn't listed
    await expect(row('About: Numbers that build trust').locator('.cm-badge')).toHaveText('2');
    await card.getByRole('button', { name: 'Whole page — About', exact: true }).click();
    await expect(card.locator('.cm-item')).toHaveText(/There are three of us now/);
    await expect(card).toContainText('/about/');
    await card.getByRole('textbox', { name: 'Your note' }).fill('Lovely, send me a photo');
    await card.getByRole('button', { name: 'Reply' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toEqual({ page_slug: 'about', block_id: '', body: 'Lovely, send me a photo' });
  });

  test('on About itself they are the page’s own, with its sections’ notes beside what the studio wrote before', async ({ page }) => {
    const { card, posts, row, names } = await notes(page, 'about-sections');
    const list = await names();
    expect(list[0]).toBe('Whole page — About');
    expect(list.filter((n) => /About/.test(n))).toHaveLength(1);
    expect(list.slice(-2)).toEqual(['Whole page — Contact', 'Our work: Photo gallery']);
    await expect(row('Whole page — About').locator('.cm-badge')).toHaveText('1');
    await page.evaluate(() => (0, eval)('openCommentsThread("about-sections", "stats:b2", "Numbers")'));
    await expect(card.locator('.cm-item .cm-body')).toHaveText(['Fifteen years, not twelve', 'Which number is right?']);   // newest first
    await expect(card).toContainText('/about/');
    await card.getByRole('textbox', { name: 'Your note' }).fill('Changed');
    await card.getByRole('button', { name: 'Reply' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toEqual({ page_slug: 'about', block_id: 'stats:b2', body: 'Changed' });
  });

  test('on Contact, which has no sections of its own, the studio reads the note and can leave one', async ({ page }) => {
    const { card, posts, row, names } = await notes(page, '~contact');
    expect((await names())[0]).toBe('Whole page — Contact');
    await expect(row('Whole page — Contact').locator('.cm-badge')).toHaveText('1');
    await card.getByRole('button', { name: 'Whole page — Contact', exact: true }).click();
    await expect(card.locator('.cm-item .cm-body')).toHaveText('We close at five');
    await card.getByRole('textbox', { name: 'Your note' }).fill('Fixed');
    await card.getByRole('button', { name: 'Reply' }).click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toEqual({ page_slug: 'contact', block_id: '', body: 'Fixed' });
  });
});

test.describe('item 159 — feedback on a shared draft', () => {
  test('a name typed once goes with every note, and a screenshot goes with its note', async ({ page }) => {
    const sent: Array<Record<string, unknown>> = [];
    await page.route(/\/functions\/v1\/presence\/p\/s\/[^/]+\/sections/, (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { page_slug: '', sections: [{ id: 'gallery', name: 'Photo gallery' }] } }) }));
    await page.route(/\/functions\/v1\/presence\/p\/s\/[^/]+\/comments/, (route: Route) => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ok: true } }) }); });
    // the draft as the server sends it, with its feedback panel (the real one, from the server's own code)
    const html = injectFeedbackPanel('<!doctype html><html lang="en"><head><title>Draft</title></head><body><main><h1>Marlow’s Kitchen</h1></main></body></html>', { pfx: 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/p/s/tok123', page: '/' });
    await page.route(/\/functions\/v1\/presence\/p\/s\/tok123\?/, (route: Route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
    await page.goto('/draft.html?s=tok123');
    await page.getByRole('button', { name: /Leave feedback/ }).click();
    const name = page.getByLabel('Your name (so the studio knows who wrote)');
    await expect(name).toBeVisible();
    await name.fill('Dana');
    const whole = page.locator('.pfb-row').first();
    await whole.locator('textarea').fill('The phone number is wrong');
    await whole.locator('.pfb-pic input[type=file]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
    await expect(whole.locator('.pfb-thumb img')).toBeVisible();
    await whole.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].name).toBe('Dana');
    expect(sent[0].body).toBe('The phone number is wrong');
    expect(String(sent[0].image)).toMatch(/^data:image\/jpeg;base64,/);
    await expect(whole).toContainText('Thanks');
    // the next note on another section carries the same name, typed once
    const gallery = page.locator('.pfb-row', { hasText: 'Photo gallery' });
    await gallery.getByRole('button', { name: 'Add a note' }).click();
    await gallery.locator('textarea').fill('More of the bread, please');
    await gallery.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual({ page: '/', block_id: 'gallery', body: 'More of the bread, please', name: 'Dana' });
  });
});
