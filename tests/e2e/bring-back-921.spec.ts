import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// ── Builder item 921: a removed post comes back (Dec 22 2026) ───────────────
// Remove took a blog post away in two presses, said "Removed", and that was the end of it, though the row was only
// marked as deleted. Now "Removed" has Undo beside it: on a post's card, after the writing screen's Remove, and on
// services, reviews and questions. A removed post also waits 30 days in Versions, beside the deleted pages. This holds:
//   · the question says it can be put back, and no word says a post has left the live site before a publish;
//   · Undo brings the row itself back to its place, shown or hidden as it was, and never twice;
//   · a way back that failed is offered again, and a list that couldn't be read is never "nothing was deleted";
//   · a post that is back but not on the live site says so, on its card and in the writing screen.
// Hermetic: the rows live in this file's own store. The server's side is in tests/presence/bring_back_921_test.mjs.

const NOW = '2026-12-22T18:00:00Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PHOTO = id(501), PATIO = id(11), WINE = id(12), SOUP = id(13);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
type Row = Record<string, unknown> & { id: string };
type Col = 'offerings' | 'testimonials' | 'faqs' | 'posts';
type Call = { method: string; path: string; body: Record<string, unknown> | null };
interface World {
  rows: Record<Col, Row[]>;
  gone: Record<string, { col: Col; row: Row; at: number }>;
  pages: Row[];                    // deleted pages
  onSite: Set<string>;             // the posts the live site shows
  calls: Call[];                   // every write, in order
  refuse: Record<string, number>;  // 'POST /posts/<id>/restore' → the status it answers
  hold?: Promise<void>;            // a save is answered only once this is settled
}
const post = (over: Partial<Row> & { id: string }): Row => ({ title: '', slug: '', body_md: 'A few words.', excerpt: '', hero_media_id: null, status: 'draft', published_at: null, tags: [], noindex: false, category: '', author: '', updated_at: daysFrom(NOW, -3), ...over });
const POSTS = () => [
  post({ id: PATIO, title: 'Summer patio is open', slug: 'summer-patio-is-open', hero_media_id: PHOTO, status: 'published', published_at: daysFrom(NOW, -21), tags: ['patio'], category: 'news' }),
  post({ id: WINE, title: 'Wine dinner', slug: 'wine-dinner', status: 'scheduled', published_at: daysFrom(NOW, 6) }),
  post({ id: SOUP, title: 'Our autumn squash soup', slug: 'squash-soup' }),
];
const SITE = { data: {
  site: { id: id(1), client_id: id(2), status: 'live', edition: 'presence', custom_domain: 'marlows.example', template_slug: 'restaurant-classic', last_published_at: daysFrom(NOW, -2), netlify_site_id: 'n1' },
  identity: { business_name: 'Marlow’s Kitchen' }, location: { timezone: 'America/Los_Angeles', city: 'Burbank' }, voice: {}, live: { published: true },
} };

async function open(page: Page, hash = '#updates', set?: (w: World) => void): Promise<World> {
  const w: World = {
    rows: {
      posts: POSTS(),
      offerings: ['Soup', 'Pasta', 'Cake'].map((name, i) => ({ id: id(21 + i), name, category: 'Menu', description: '', price_text: '$9', media_id: null, is_visible: name !== 'Cake', sort_order: i })),
      faqs: ['Do you take walk-ins?', 'Is there parking?', 'Do you cater?'].map((question, i) => ({ id: id(31 + i), question, answer: 'Yes.', is_visible: i !== 2, sort_order: i })),
      testimonials: ['Ana', 'Ben', 'Cleo'].map((author, i) => ({ id: id(41 + i), quote: `Lovely, said ${author}.`, author, source: '', quote_date: null, is_visible: i !== 2, sort_order: i })),
    },
    gone: {}, pages: [], onSite: new Set([PATIO]), calls: [], refuse: {},
  };
  if (set) set(w);
  await pinClock(page, NOW);
  await installApp(page, { api: {
    '/site': SITE, '/health': { data: {} }, '/media': { data: [{ id: PHOTO, alt_text: 'The patio', mime: 'image/png', width: 800, height: 600, thumb: `/__e2e_photo__/${PHOTO}.png`, used_by: [] }] },
    '/settings': { data: { blocks: [], section_meta: {}, pages: [], post_categories: [{ id: 'news', name: 'News' }], post_authors: [] } },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } }, '/publishes': { data: [] }, '/schedule': { data: { scheduled: [] } },
  } as never });
  await page.route(/\/__e2e_photo__\//, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route('**/functions/v1/presence/**', async (route: Route) => {
    const req = route.request(), method = req.method(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const said = w.refuse[`${method} ${path}`];
    if (path === '/changes') {   // what the next publish would add: a published post the live site hasn't got
      const fresh = w.rows.posts.filter((p) => p.status === 'published' && !w.onSite.has(p.id));
      return json(200, { data: { count: fresh.length, first_publish: false, changes: fresh.map((p) => ({ section: 'updates', sentence: `New blog post: “${p.title}”.`, entity_id: p.id, new_post: true })), blockers: 0, warnings: 0, draft_hash: 'h' } });
    }
    if (path === '/pages/deleted') return said ? json(said, { error: 'read_failed', message: 'The database blinked.' }) : json(200, { data: w.pages, ready: true, keep_days: 30 });
    if (path === '/posts/deleted') return said ? json(said, { error: 'read_failed', message: 'The database blinked.' }) : json(200, { data: Object.values(w.gone).filter((g) => g.col === 'posts').map(({ row }) => ({ id: row.id, title: row.title, status: row.status, published_at: row.published_at, deleted_at: row.deleted_at || NOW, days_left: 30, on_live: w.onSite.has(row.id) })), keep_days: 30 });
    const m = path.match(/^\/(offerings|testimonials|faqs|posts)(?:\/([0-9a-f-]{36}))?(?:\/(restore|publish))?$/);
    if (!m) return route.fallback();
    const col = m[1] as Col, rid = m[2], act = m[3], rows = w.rows[col];
    if (method === 'GET') return json(200, { data: rows });
    const body = req.postData() ? req.postDataJSON() as Record<string, unknown> : null;
    w.calls.push({ method, path, body });
    if (said) return json(said, { error: 'write_failed', message: 'The database blinked.' });
    if (method === 'DELETE') { const at = rows.findIndex((r) => r.id === rid); w.gone[rid] = { col, at, row: rows[at] }; rows.splice(at, 1); return json(200, { data: { ok: true } }); }
    if (act === 'restore') {
      const g = w.gone[rid], here = rows.find((r) => r.id === rid);
      if (!g) return here ? json(200, { data: here }) : json(404, { error: 'not_found', message: 'That one isn’t kept any more.' });
      const row: Row = { ...g.row }; delete row.deleted_at; delete w.gone[rid];
      if (col !== 'posts') row.is_visible = body?.is_visible;
      const late = row.status === 'scheduled' && Date.parse(String(row.published_at)) <= Date.parse(NOW);
      if (late) Object.assign(row, { status: 'draft', published_at: null });
      rows.splice(g.at, 0, row);
      return json(200, { data: { ...row, ...(late ? { time_passed: true } : {}), ...(row.status === 'published' ? { on_live: w.onSite.has(rid) } : {}) } });
    }
    if (act === 'publish') { const row = rows.find((r) => r.id === rid)!; Object.assign(row, { status: 'published', published_at: row.published_at || NOW }); w.onSite.add(rid); return json(200, { data: { status: 'live', live: true, url: `https://marlows.example/updates/${row.slug}/` } }); }
    if (method === 'POST') { const row = post({ id: id(99), ...body }); rows.unshift(row); return json(201, { data: row }); }
    if (method === 'PATCH') {
      if (w.hold) await w.hold;
      const taken = body?.slug && [...rows, ...Object.values(w.gone).map((g) => g.row)].some((r) => r.id !== rid && r.slug === body.slug);
      if (taken) return json(409, { error: 'address_taken', message: 'A post you removed had that web address. Pick a different one.', free: `${body!.slug}-2` });
      const row = rows.find((r) => r.id === rid)!; Object.assign(row, body); return json(200, { data: row });
    }
    return json(200, { data: {} });
  });
  await page.goto('/presence.html' + hash);
  await expect(page.locator('#view-' + hash.slice(1))).toBeVisible();
  return w;
}
const card = (page: Page, title: string) => page.locator('.bl-card').filter({ hasText: title });
const titles = (page: Page) => page.locator('.bl-card .bl-title').allTextContents().then((t) => t.map((x) => x.trim()));
const toast = (page: Page, words: string) => page.locator('.dds-toast', { hasText: words });
const wrote = (w: World) => w.calls.map((c) => `${c.method} ${c.path}`);
const isPhone = (page: Page) => page.viewportSize()!.width <= 900;
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page must not scroll sideways').toBeLessThanOrEqual(1);
/** Remove on a post's card, both presses. */
async function removeFromCard(page: Page, title: string) {
  const rm = card(page, title).locator('[data-act="del"]');
  await rm.click();
  await expect(rm).toHaveText('Remove it? You can put it back.');
  await rm.click();
}
/** Opens a post, and waits until the writing screen has put the cursor in its words. That comes a moment after it shows, and
 *  what a test types in another box just then lands in the words instead. */
async function write(page: Page, title: string) {
  await card(page, title).locator('.bl-title button').click();
  await expect(page.locator('.bs-body')).toBeFocused();
}
/** The writing screen's Remove post: opens the post and presses it; the question is left open. */
async function askInWritingScreen(page: Page, title: string) {
  await card(page, title).locator('.bl-title button').click();
  await expect(page.locator('.bs-body')).toBeVisible();
  if (isPhone(page)) await page.locator('.bs-tools .bs-set').click();
  await page.locator('.bs-card').getByRole('button', { name: 'Remove post' }).click();
  return page.locator('dialog.ask-yes[open]');
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => { expect((page as unknown as { __errors: string[] }).__errors).toEqual([]); });

test.describe('builder 921: Undo beside Removed, on a blog post', () => {
  test('a card’s Remove says it can be put back, and Undo returns the post to its place, as it was', { tag: '@touch' }, async ({ page }) => {
    const w = await open(page), before = await titles(page);
    const rm = card(page, 'Summer patio is open').locator('[data-act="del"]');
    await rm.click();
    await expect(rm).toHaveText('Remove it? You can put it back.');
    await noSidewaysScroll(page);
    expect(w.calls).toEqual([]);   // the first press only asks
    await rm.click();
    const gone = toast(page, 'Removed');
    await expect(gone).toContainText('Removed. It comes off your site with your next publish.');   // it is on the live site until then
    await expect(page.locator('.bl-card')).toHaveCount(2);
    await gone.getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page, 'is back')).toContainText('“Summer patio is open” is back.');
    expect(await titles(page)).toEqual(before);
    await expect(card(page, 'Summer patio is open').locator('.bl-photo img')).toHaveAttribute('src', new RegExp(PHOTO));
    await expect(card(page, 'Summer patio is open').locator('.bl-chip')).toHaveText('Live');
    await expect(card(page, 'Summer patio is open').locator('.bl-cat')).toHaveText('News');
    expect(wrote(w)).toEqual([`DELETE /posts/${PATIO}`, `POST /posts/${PATIO}/restore`]);
    await expect(page.locator('#btnUndoTop')).toBeHidden();   // it was the editor's own step, so nothing is left to undo
  });

  test('from the writing screen: the question says where it can be put back from, and Undo is there after it closes', async ({ page }) => {
    const w = await open(page);
    const ask = await askInWritingScreen(page, 'Summer patio is open');
    await expect(ask.locator('.ask-msg')).toHaveText('Remove “Summer patio is open”? It comes off your site with your next publish. You can put it back for 30 days, from Versions.');
    await ask.getByRole('button', { name: 'Remove it' }).click();
    await expect(page.locator('.bs[role="dialog"]')).toHaveCount(0);
    await expect(page.locator('.bl-card')).toHaveCount(2);
    await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.bl-card')).toHaveCount(3);
    expect(wrote(w)).toEqual([`DELETE /posts/${PATIO}`, `POST /posts/${PATIO}/restore`]);
  });

  test('a post that isn’t on the site yet: no word about a publish, and a scheduled one won’t go out', async ({ page }) => {
    await open(page);
    const draft = await askInWritingScreen(page, 'Our autumn squash soup');
    await expect(draft.locator('.ask-msg')).toHaveText('Remove “Our autumn squash soup”? You can put it back for 30 days, from Versions.');
    await draft.getByRole('button', { name: 'Remove it' }).click();
    await expect(toast(page, 'Removed')).not.toContainText('publish');
    const sched = await askInWritingScreen(page, 'Wine dinner');
    await expect(sched.locator('.ask-msg')).toHaveText('Remove “Wine dinner”? It won’t go out. You can put it back for 30 days, from Versions.');
    await sched.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('.bs[role="dialog"]')).toBeVisible();   // the post stays open
  });

  test('a scheduled post comes back for its time, or as a draft once that has passed, and says which', async ({ page }) => {
    const w = await open(page);
    await removeFromCard(page, 'Wine dinner');
    await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).click();
    await expect(toast(page, 'is back')).toContainText('“Wine dinner” is back. It goes out Mon, Dec 28');
    await expect(card(page, 'Wine dinner').locator('.bl-chip')).toContainText('Goes out');
    await removeFromCard(page, 'Wine dinner');
    await expect.poll(() => !!w.gone[WINE]).toBe(true);   // the press shows at once, and its delete arrives a moment after
    w.gone[WINE].row.published_at = daysFrom(NOW, -1);   // it was removed over its own time
    await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).last().click();
    await expect(toast(page, 'as a draft')).toContainText('“Wine dinner” is back as a draft: its time to go out has passed.');
    await expect(card(page, 'Wine dinner').locator('.bl-chip')).toHaveText('Draft');
  });

  test('the editor’s own Undo and Redo do the same, and the two never bring it back twice', { tag: '@touch' }, async ({ page }) => {
    const w = await open(page), before = await titles(page);
    await removeFromCard(page, 'Summer patio is open');
    const message = toast(page, 'Removed').getByRole('button', { name: 'Undo' });
    await expect(message).toBeVisible();
    await page.locator('#btnUndoTop').click();
    await expect(page.locator('.bl-card')).toHaveCount(3);
    await message.click();   // the message is still up: the row is back already
    await expect(toast(page, 'is back')).toBeVisible();
    expect(await titles(page)).toEqual(before);
    await page.locator('#btnRedoTop').click();
    await expect(page.locator('.bl-card')).toHaveCount(2);
    await page.locator('#btnUndoTop').click();
    await expect(page.locator('.bl-card')).toHaveCount(3);
    expect(await titles(page)).toEqual(before);
    expect(wrote(w).filter((c) => c.startsWith('POST /posts') && !c.endsWith('/restore'))).toEqual([]);   // never a copy
  });

  test('when it can’t come back just now, it says so and the way back is offered again', async ({ page }) => {
    const w = await open(page);
    w.refuse[`POST /posts/${PATIO}/restore`] = 500;
    await removeFromCard(page, 'Summer patio is open');
    await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).click();
    const why = toast(page, 'The database blinked.');
    await expect(why).toHaveCount(1);   // said once, with the way back beside it
    await expect(why).toHaveClass(/\berr\b/);
    await expect(page.locator('.bl-card')).toHaveCount(2);
    w.refuse = {};
    await why.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.bl-card')).toHaveCount(3);
    await expect(toast(page, 'is back')).toBeVisible();
  });
});

test.describe('builder 921: the same Undo on services, questions and reviews', () => {
  for (const c of [
    { col: 'offerings' as const, view: '#offerings', what: 'services', rows: '#view-offerings [data-offering]', back: '“Pasta” is back.' },
    { col: 'faqs' as const, view: '#faqs', what: 'questions', rows: '#faqList .artifact', back: '“Is there parking?” is back.' },
    { col: 'testimonials' as const, view: '#testimonials', what: 'reviews', rows: '#tesList .artifact', back: '“Ben” is back.' },
  ]) {
    test(`${c.what}: back in its place, shown or hidden as it was`, async ({ page }) => {
      const w = await open(page, c.view), rows = page.locator(c.rows);
      await expect(rows).toHaveCount(3);
      const order = () => rows.evaluateAll((all) => all.map((r) => { const d = (r as HTMLElement).dataset; return d.offering || d.faq || d.tes; }));
      const before = await order();
      const remove = async (at: number) => {
        const row = rows.nth(at);
        if (c.col === 'offerings') await row.locator('button.dish').click(); else await row.getByRole('button', { name: 'edit' }).click();
        const rm = row.locator('[data-act="del"]');
        await rm.click(); await expect(rm).toHaveText('Are you sure? This one really goes.'); await rm.click();
        await expect(rows).toHaveCount(2);
        await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).last().click();
        await expect(rows).toHaveCount(3);
      };
      await remove(1);
      await expect(toast(page, 'is back')).toContainText(c.back);
      await remove(2);   // this one was hidden, and stays hidden
      expect(await order()).toEqual(before);
      expect(w.calls.filter((x) => x.path.endsWith('/restore')).map((x) => x.body)).toEqual([{ is_visible: true }, { is_visible: false }]);
      expect(w.rows[c.col][2].is_visible).toBe(false);
      if (c.col !== 'offerings') await expect(rows.nth(2)).toContainText('not shown');
    });
  }
});

test.describe('builder 921: removed posts in Versions', () => {
  const bothGone = (w: World) => {
    w.gone[PATIO] = { col: 'posts', at: 0, row: { ...w.rows.posts[0], deleted_at: daysFrom(NOW, -1) } };
    w.gone[SOUP] = { col: 'posts', at: 1, row: { ...w.rows.posts[2], deleted_at: daysFrom(NOW, -5) } };
    w.rows.posts = [w.rows.posts[1]];
    w.pages = [{ id: 'dddddddd-0000-4000-8000-000000000001', slug: 'gallery', title: 'Gallery', deleted_at: daysFrom(NOW, -3), sections: 6, days_left: 27 }];
  };
  test('they wait beside the deleted pages, newest first, and Put back returns one', { tag: '@layout' }, async ({ page }) => {
    const w = await open(page, '#history', bothGone), box = page.locator('#deletedPagesBox');
    await expect(box.locator('label')).toHaveText('Recently deleted pages and posts');
    await expect(box.locator('strong')).toHaveText(['Summer patio is open', 'Gallery', 'Our autumn squash soup']);
    await expect(box).toContainText('Deleted Dec 21 · blog post · 30 days left · on your site until you publish');
    await expect(box).toContainText('Deleted Dec 19 · 6 sections · 27 days left');
    await noSidewaysScroll(page);
    expect((await new AxeBuilder({ page }).include('#deletedPagesBox').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => v.id)).toEqual([]);
    await box.getByRole('button', { name: 'Put back the post Summer patio is open' }).click();
    await expect(toast(page, 'is back')).toContainText('“Summer patio is open” is back.');
    await expect(box.locator('strong')).toHaveText(['Gallery', 'Our autumn squash soup']);   // read again
    expect(wrote(w)).toEqual([`POST /posts/${PATIO}/restore`]);
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('updates'));
    expect(await titles(page)).toEqual(['Summer patio is open', 'Wine dinner']);
  });

  test('a list that couldn’t be read says so, and the other still shows', async ({ page }) => {
    await open(page, '#history', (w) => { bothGone(w); w.refuse['GET /posts/deleted'] = 502; });
    const box = page.locator('#deletedPagesBox');
    await expect(box).toContainText('Deleted posts couldn’t load just now. Open Versions again in a moment.');
    await expect(box.locator('label')).toHaveText('Recently deleted pages');
    await expect(box.locator('strong')).toHaveText(['Gallery']);
  });

  test('the list’s own file didn’t come: it says so, the rest of Versions works, and the next visit brings it', async ({ page }) => {
    let lost = true;
    await page.route(/\/presence-deleted\.js/, (route) => (lost ? route.abort('failed') : route.fallback()));
    await open(page, '#history', bothGone);
    await expect(toast(page, 'Part of the editor didn’t load. Check your connection and try again, or refresh the page.')).toBeVisible();
    await expect(page.locator('#pubList')).not.toBeEmpty();
    await expect(page.locator('#deletedPagesBox')).toHaveCount(0);
    lost = false;
    for (const view of ['updates', 'history']) await page.evaluate((v) => (window as unknown as { go: (v: string) => void }).go(v), view);
    await expect(page.locator('#deletedPagesBox strong')).toHaveText(['Summer patio is open', 'Gallery', 'Our autumn squash soup']);
  });

  test('a plan without a blog, or nothing removed: no box, and no word about it', async ({ page }) => {
    await open(page, '#history', (w) => { w.refuse['GET /posts/deleted'] = 403; });
    await expect(page.locator('#pubList')).not.toBeEmpty();
    await expect(page.locator('#deletedPagesBox')).toBeEmpty();
  });

  test('put back after a publish went without it: the card and the writing screen say it isn’t on the site yet', async ({ page }) => {
    const w = await open(page, '#history', (x) => { bothGone(x); x.onSite.clear(); }), box = page.locator('#deletedPagesBox');
    await expect(box).toContainText('Deleted Dec 21 · blog post · 30 days left');
    await expect(box).not.toContainText('on your site until you publish');
    await box.getByRole('button', { name: 'Put back the post Summer patio is open' }).click();
    await expect(toast(page, 'is back')).toContainText('“Summer patio is open” is back. It goes on your site with your next publish.');
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('updates'));
    const patio = card(page, 'Summer patio is open');
    await expect(patio.locator('.bl-chip')).toHaveText('Ready to publish');
    await expect(patio.locator('.bl-act')).toHaveText('Edit');   // nobody is offered to email a post that isn't up
    await patio.locator('.bl-title button').click();
    if (!isPhone(page)) await expect(page.locator('.bs-card')).toContainText('With your next publish. Publish in the bar puts it on your site now.');
    await expect(page.locator('.bs-state')).toContainText('Goes out with your next publish · Saved');
    await page.locator('.bs-pub').click();
    const menu = page.locator('.bs-menu');
    await expect(menu).toContainText('Not on your site yet');
    await expect(menu.getByRole('menuitem', { name: /Make it a draft/ })).toBeVisible();
    await menu.getByRole('menuitem', { name: /Publish now/ }).click();
    await expect(page.locator('.bs-done')).toContainText('Your post is live');
    await expect(page.locator('.bs-state')).toHaveText('Live');
    expect(wrote(w)).toEqual([`POST /posts/${PATIO}/restore`, `POST /posts/${PATIO}/publish`]);
  });
});

test.describe('builder 921: the keyboard keeps its place', () => {
  /** What the keyboard is on: its words, or its label where the words repeat on every row. */
  const on = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement; return a === document.body ? 'nothing' : (a.getAttribute('aria-label') || a.textContent || '').trim(); });
  const press = async (page: Page, what: ReturnType<Page['locator']>, times = 1) => { await what.focus(); for (let i = 0; i < times; i++) await page.keyboard.press('Enter'); };

  test('a post that goes hands it to the next one, and Undo to the one that is back', async ({ page }) => {
    const w = await open(page);
    await press(page, card(page, 'Wine dinner').locator('[data-act="del"]'), 2);
    await expect(page.locator('.bl-card')).toHaveCount(2);
    await expect.poll(() => on(page)).toBe('Our autumn squash soup');
    await press(page, toast(page, 'Removed').getByRole('button', { name: 'Undo' }));
    await expect.poll(() => on(page)).toBe('Wine dinner');
    // the last of the list hands it to the one before
    await press(page, card(page, 'Our autumn squash soup').locator('[data-act="del"]'), 2);
    await expect.poll(() => on(page)).toBe('Wine dinner');
    // over the writing screen it stays in the writing screen
    await card(page, 'Wine dinner').locator('.bl-title button').click();
    await expect(page.locator('.bs-body')).toBeVisible();
    await toast(page, 'Removed').getByRole('button', { name: 'Undo' }).last().click();
    await expect.poll(() => wrote(w).at(-1)).toBe(`POST /posts/${SOUP}/restore`);
    await settled(page);
    expect(await page.evaluate(() => !!document.activeElement!.closest('.bl-card'))).toBe(false);
    await page.getByRole('button', { name: 'All posts' }).click();
    // none left to show under this button: the one that adds a post
    await page.locator('#blFilters [data-show="sched"]').click();
    await press(page, card(page, 'Wine dinner').locator('[data-act="del"]'), 2);
    await expect(page.locator('.bl-card')).toHaveCount(0);
    await expect.poll(() => on(page)).toBe('+ New post');
  });

  test('after a click or a tap it is there too, on an iPhone and an iPad as well', async ({ page }) => {
    await open(page);
    await removeFromCard(page, 'Wine dinner');
    await expect(page.locator('.bl-card')).toHaveCount(2);
    await expect.poll(() => on(page)).toBe('Our autumn squash soup');
  });

  test('a card drawn again because another one’s word changed keeps it', async ({ page }) => {
    const w = await open(page, '#history', (x) => { x.gone[PATIO] = { col: 'posts', at: 0, row: { ...x.rows.posts[0], deleted_at: daysFrom(NOW, -1) } }; x.rows.posts = x.rows.posts.slice(1); x.onSite.clear(); });
    await page.locator('#deletedPagesBox').getByRole('button', { name: /Put back the post/ }).click();
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('updates'));
    await expect(card(page, 'Summer patio is open').locator('.bl-chip')).toHaveText('Ready to publish');
    await settled(page);   // the read after Put back
    w.onSite.add(PATIO);   // somebody published meanwhile
    await card(page, 'Wine dinner').locator('.bl-title button').focus();
    await page.evaluate(() => (window as unknown as { scheduleChangesRefresh: () => void }).scheduleChangesRefresh());
    await expect(card(page, 'Summer patio is open').locator('.bl-chip')).toHaveText('Live');
    await expect.poll(() => on(page)).toBe('Wine dinner');
  });

  test('a service, and Put back in Versions down to the last one', async ({ page }) => {
    const w = await open(page, '#offerings', (x) => { x.gone[PATIO] = { col: 'posts', at: 0, row: { ...x.rows.posts[0], deleted_at: daysFrom(NOW, -1) } }; x.gone[SOUP] = { col: 'posts', at: 1, row: { ...x.rows.posts[2], deleted_at: daysFrom(NOW, -5) } }; x.rows.posts = [x.rows.posts[1]]; });
    const rows = page.locator('#view-offerings [data-offering]');
    await rows.nth(1).locator('button.dish').click();
    await press(page, rows.nth(1).locator('[data-act="del"]'), 2);
    await expect(rows).toHaveCount(2);
    await expect.poll(() => on(page)).toContain('Cake');
    await press(page, toast(page, 'Removed').getByRole('button', { name: 'Undo' }));
    await expect.poll(() => on(page)).toContain('Pasta');
    await page.evaluate(() => (window as unknown as { go: (v: string) => void }).go('history'));
    const back = (name: string) => page.locator('#deletedPagesBox').getByRole('button', { name: `Put back the post ${name}` });
    w.refuse[`POST /posts/${PATIO}/restore`] = 500;
    await press(page, back('Summer patio is open'));
    await expect(toast(page, 'The database blinked.')).toBeVisible();
    await expect.poll(() => on(page)).toBe('Put back the post Summer patio is open');   // it didn't work: it is still on the button
    w.refuse = {};
    await page.keyboard.press('Enter');
    await expect.poll(() => on(page)).toBe('Put back the post Our autumn squash soup');
    await page.keyboard.press('Enter');
    await expect.poll(() => on(page)).toBe('Share a private preview');   // nothing is left to put back: what comes after the list
  });
});

test('builder 921: an address typed by hand that a removed post had goes back, and everything else is saved', async ({ page }) => {
  const w = await open(page);
  await removeFromCard(page, 'Summer patio is open');
  await write(page, 'Our autumn squash soup');
  const settings = async () => { if (isPhone(page)) await page.locator('.bs-tools .bs-set').click(); await expect(page.locator('#bsSlug')).toBeVisible(); };
  const done = async () => { if (isPhone(page)) await page.locator('.bs-card').getByRole('button', { name: 'Done' }).click(); };
  const soup = () => w.rows.posts.find((p) => p.id === SOUP)!;
  await settings();
  await page.locator('#bsSlug').fill('summer patio is open');
  await page.locator('#bsSlug').blur();
  await expect(toast(page, 'web address')).toContainText('A post you removed had that web address. Pick a different one.');
  await expect(page.locator('#bsSlug')).toHaveValue('squash-soup');
  await done();
  await page.locator('.bs-body').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Then the cream.');
  await expect.poll(() => soup().body_md).toBe('A few words. Then the cream.');   // it used to wait behind the refused address for good
  await expect(page.locator('.bs-state')).toHaveText('Draft · Saved');
  // pressed Publish before the answer came: nothing goes out under an address nobody picked
  let answer = () => {}; w.hold = new Promise((yes) => { answer = yes; });
  await settings();
  await page.locator('#bsSlug').fill('summer-patio-is-open');
  await page.locator('#bsSlug').blur();
  await done();
  await page.locator('.bs-pub').click();
  await page.locator('.bs-menu').getByRole('menuitem', { name: /Publish now/ }).click();
  answer(); w.hold = undefined;
  await expect(toast(page, 'web address').last()).toBeVisible();
  await expect(page.locator('.bs-state')).toHaveText('Draft · Saved');
  expect(wrote(w).filter((c) => c.endsWith('/publish'))).toEqual([]);
  // one that's free is kept
  await settings();
  await page.locator('#bsSlug').fill('Patio soup');
  await page.locator('#bsSlug').blur();
  await expect.poll(() => soup().slug).toBe('patio-soup');
  await expect(page.locator('#bsSlug')).toHaveValue('patio-soup');
});

test('builder 921: words that couldn’t be saved don’t go out without them', async ({ page }) => {
  const w = await open(page, '#updates', (x) => { x.refuse[`PATCH /posts/${SOUP}`] = 502; });
  await card(page, 'Our autumn squash soup').locator('.bl-title button').click();
  await page.locator('.bs-body').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Then the cream.');
  const publish = async () => { await page.locator('.bs-pub').click(); await page.locator('.bs-menu').getByRole('menuitem', { name: /Publish now/ }).click(); };
  await publish();
  await expect(toast(page, 'The database blinked.').last()).toBeVisible();
  await expect(page.locator('.bs-state')).toHaveText('Draft · Not saved, try again');
  await expect(page.locator('.bs-pub')).toBeEnabled();
  expect(wrote(w).filter((c) => c.endsWith('/publish'))).toEqual([]);
  w.refuse = {};
  await publish();
  await expect(page.locator('.bs-done')).toContainText('Your post is live');
  expect(w.rows.posts.find((p) => p.id === SOUP)?.body_md).toBe('A few words. Then the cream.');
  expect(wrote(w).slice(-2)).toEqual([`PATCH /posts/${SOUP}`, `POST /posts/${SOUP}/publish`]);
  expect(wrote(w).filter((c) => c.endsWith('/publish'))).toHaveLength(1);
});

test('builder 921: a new post with a removed one’s title takes the next free address, and publishes', async ({ page }) => {
  const w = await open(page);
  await removeFromCard(page, 'Summer patio is open');
  await write(page, 'Our autumn squash soup');
  await page.locator('.bs-title').fill('Summer patio is open');
  await expect.poll(() => w.rows.posts.find((p) => p.id === SOUP)?.title).toBe('Summer patio is open');
  await page.locator('.bs-pub').click();
  await page.locator('.bs-menu').getByRole('menuitem', { name: /Publish now/ }).click();
  await expect(page.locator('.bs-done')).toContainText('Your post is live');
  expect(w.rows.posts.find((p) => p.id === SOUP)?.slug).toBe('summer-patio-is-open-2');
  expect(w.gone[PATIO].row.slug).toBe('summer-patio-is-open');   // the removed one keeps its own
});
