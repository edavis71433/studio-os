import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { installApp, settled } from './helpers/app';
import { pinClock } from './helpers/clock';
import { API, META, PAGE_HTML, SECTIONS, BLOCKS } from './helpers/editor';

// ── The Reviews page (builder items 915 and 916) ─────────────────────────────────────
// 915: it says where an approved review shows, by what the server knows of the pages: on which one, after the next
// publish, or on no page yet, with a button that puts a Reviews wall on Home.
// 916: a press changes its own row and nothing else: what is half typed anywhere on the page stays, and so does the place.
// Hermetic: a small pretend server keeps the reviews; every name is made up.

type Rev = { id: string; reviewer_name: string; rating: number; body: string; status: 'pending' | 'approved' | 'hidden'; owner_reply: string; created_at: string; approved_at: string | null; on_site?: true; site_reply?: string };
type Wall = { on: string[]; live_on: string[]; max: number; published: boolean } | null | undefined;
const rev = (n: number, over: Partial<Rev> = {}): Rev => ({
  id: `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`, reviewer_name: `Rae Reviewer ${n}`, rating: 5, body: `Made-up review number ${n}.`, status: 'approved', owner_reply: '',
  created_at: `2026-12-${String(10 + n).padStart(2, '0')}T18:00:00Z`, approved_at: `2026-12-${String(10 + n).padStart(2, '0')}T19:00:00Z`, ...over });
const HOME: Wall = { on: ['Home'], live_on: ['Home'], max: 12, published: true };
const NONE: Wall = { on: [], live_on: [], max: 12, published: true };

type World = { reviews: Rev[]; wall?: Wall; google?: Record<string, unknown>; paid?: Array<Record<string, unknown>>; older?: { more: number; aggregate: { count: number; average: number } }; refuse?: string; hold?: Promise<unknown>; slow?: number; reads: number; savedBy: number[]; sent: Array<{ path: string; body: any }>; puts: any[] };
async function openReviews(page: Page, w: Partial<World> & { reviews: Rev[] }, at = '#reviews', drawn = true): Promise<World> {
  const world: World = { reads: 0, savedBy: [], sent: [], puts: [], ...w };
  const settings = { blocks: BLOCKS, section_meta: META, pages: [] };
  await installApp(page, { api: { ...API, '/settings': { data: settings } } as never });
  await page.route('**/functions/v1/presence/settings**', async (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: settings }) });
    const body = route.request().postDataJSON();
    if (world.slow) await new Promise((r) => setTimeout(r, world.slow));
    world.puts.push(body);
    if (world.wall && JSON.stringify(body.blocks || []).includes('"reviews_wall"')) world.wall = { ...world.wall, on: ['Home'] };   // the server reads the draft
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { ...settings, ...body } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML(SECTIONS) }));
  await page.route('**/functions/v1/presence/reviews**', async (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/presence/, '');
    const answer = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'GET') {
      world.reads++; world.savedBy.push(world.puts.length);   // how many saves had come in by each read
      const up = world.reviews.filter((r) => r.status === 'approved'), avg = up.length ? Math.round((up.reduce((n, r) => n + r.rating, 0) / up.length) * 10) / 10 : 0;
      return answer({ data: { reviews: world.reviews, ...(world.wall === undefined ? {} : { wall: world.wall }), more: 0, aggregate: { count: up.length, average: avg }, ...world.older,
        google: { connected: false, link: null, source: null, place_id: null, can_save_place_id: true, listing: null, ...world.google }, recently_paid: world.paid || [] } });
    }
    const body = req.postDataJSON(); world.sent.push({ path, body });
    if (world.hold) await world.hold;
    if (world.refuse && path.endsWith(world.refuse)) return answer({ error: 'unavailable', message: 'That didn’t go through. Try again.' }, 503);
    if (path === '/reviews/google-link') { const link = body.place_id ? 'https://g.example/r' : null; world.google = { link, source: link ? 'pasted' : null, place_id: body.place_id || null }; return answer({ data: { ok: true, place_id: body.place_id || null, link } }); }
    const [, , id, act] = path.split('/'), r = world.reviews.find((x) => x.id === id);
    if (!r) return answer({ error: 'not_found', message: 'That review is gone.' }, 404);
    if (act === 'approve') { r.status = 'approved'; r.approved_at = '2026-12-22T18:00:00Z'; }
    if (act === 'hide') r.status = 'hidden';
    if (act === 'reply') r.owner_reply = String(body.reply || '');
    return answer({ data: { ok: true, status: r.status, owner_reply: r.owner_reply } });
  });
  await page.goto('/presence.html' + at);
  if (drawn) await expect(page.getByRole('heading', { name: /^Approved/ })).toBeVisible();
  return world;
}
const card = (page: Page, title: RegExp) => page.locator('#reviewsWrap .card').filter({ has: page.getByRole('heading', { name: title }) });
const row = (page: Page, n: number) => page.locator('#reviewsWrap .rv-row').filter({ hasText: `Made-up review number ${n}.` });
const said = (page: Page, words: string) => expect(page.locator('.dds-toast, #toast').getByText(words)).toBeVisible();

test.beforeEach(async ({ page }) => {
  await pinClock(page, '2026-12-22T18:00:00Z');   // the reviews hold dates (builder item 421), before any page.goto
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => { expect((page as unknown as { __errors: string[] }).__errors).toEqual([]); });

// The page's own script is a part of its own (presence-reviews.js): a first visit to the builder doesn't carry it.
test.describe('the page’s own script', () => {
  const PART = /\/presence-reviews\.js(\?|$)/;
  const go = (page: Page, view: string) => page.evaluate((v) => (window as unknown as { go: (v: string) => void }).go(v), view);
  test('comes with the page’s first opening, not with the builder', { tag: '@layout' }, async ({ page }) => {
    let asked = 0;
    page.on('request', (r) => { if (PART.test(r.url())) asked++; });
    await openReviews(page, { reviews: [rev(1)], wall: HOME }, '', false);
    await expect(page.locator('#ssStatus')).not.toBeEmpty();
    await settled(page, { requests: false });
    expect(asked, 'the Overview doesn’t ask for it').toBe(0);
    await go(page, 'reviews');
    await expect(card(page, /^Approved/).locator('.rv-where')).toContainText('On your Home page.');
    await go(page, 'today'); await go(page, 'reviews');
    await expect(row(page, 1)).toBeVisible();
    expect(asked).toBe(1);
  });
  test('that doesn’t come: the page says so, and Try again brings it', { tag: '@layout' }, async ({ page }) => {
    let refuse = true;
    await page.route(PART, (route: Route) => (refuse ? route.abort('failed') : route.fallback()));
    await openReviews(page, { reviews: [rev(1)], wall: HOME }, '#reviews', false);   // as a link on Home, in the bell or in an email opens it
    const wrap = page.locator('#reviewsWrap');
    await expect(wrap.getByRole('alert')).toHaveText('That didn’t open. Check your connection and try again.');
    await expect(wrap).not.toContainText('Loading');
    refuse = false;
    await wrap.getByRole('button', { name: 'Try again' }).click();
    await expect(row(page, 1)).toBeVisible();
    await expect(wrap.getByRole('alert')).toHaveCount(0);
  });
});

test.describe('on the clock of the person reading it (735)', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('a review left, and an invoice paid, at 6 PM in Burbank say that day', async ({ page }) => {
    const at = '2026-12-20T02:00:00Z';
    await openReviews(page, { reviews: [rev(1, { created_at: at })], wall: HOME, paid: [{ contact_id: 'c1', name: 'Pat Example', email: 'pat@example.com', purpose: 'balance', title: 'Website', paid_at: at }] });
    await expect(row(page, 1)).toContainText('Sat, Dec 19');
    await expect(card(page, /^Just paid you/)).toContainText('Sat, Dec 19');
  });
});

test.describe('where an approved review shows (915)', () => {
  test('on no page: it says so, and its button puts a Reviews wall at the end of Home', { tag: '@layout' }, async ({ page }) => {
    const w = await openReviews(page, { reviews: [rev(1)], wall: NONE });
    const c = card(page, /^Approved/);
    await expect(c.getByRole('heading')).toHaveText('Approved · 5★ from 1');
    await expect(c.locator('.rv-where')).toContainText('On no page yet. They show once a page has a Reviews wall.');
    await expect(page.getByText('Showing on your site')).toHaveCount(0);
    await expect(row(page, 1).locator('.rv-mark')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await c.getByRole('button', { name: 'Add one to your Home page' }).click();
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await said(page, 'A Reviews wall is at the end of your Home page. It goes live when you publish.');
    await expect.poll(() => w.puts.length).toBe(1);
    expect(w.puts[0].blocks.map((b: { type: string }) => b.type)).toEqual([...BLOCKS.map((b) => b.type), 'reviews_wall']);
  });

  test('on Home: it says so, and what waits for the next publish says that for itself', { tag: '@layout' }, async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: [
      rev(1, { on_site: true, site_reply: '' }), rev(2), rev(3, { on_site: true, site_reply: '', owner_reply: 'Thank you, Rae.' }),
      rev(4, { status: 'hidden', on_site: true, site_reply: '' }), rev(5, { status: 'hidden' }), rev(6, { status: 'pending', approved_at: null })] });
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('On your Home page.');
    await expect(card(page, /^Approved/).getByRole('button', { name: /your Home page/ })).toHaveCount(0);
    await expect(row(page, 1).locator('.rv-mark')).toHaveCount(0);
    await expect(row(page, 2).locator('.rv-mark')).toHaveText('After your next publish');
    await expect(row(page, 3).locator('.rv-mark')).toHaveText('Your reply shows after your next publish');
    await expect(row(page, 4).locator('.rv-mark')).toHaveText('On your site until your next publish');
    await expect(row(page, 5).locator('.rv-mark')).toHaveCount(0);
    await expect(row(page, 6).locator('.rv-mark')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test('what isn’t known isn’t said: a server from before this', async ({ page }) => {
    await openReviews(page, { reviews: [rev(1)] });
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('They show where a page has a Reviews wall, once you publish.');
    await expect(card(page, /^Approved/).getByRole('button', { name: /your Home page/ })).toHaveCount(0);
  });
});

test.describe('a press changes only its own row (916)', () => {
  const WAITS = { status: 'pending' as const, approved_at: null }, LIVE = { on_site: true as const, site_reply: '' }, HIDDEN = { status: 'hidden' as const };
  const list = () => [rev(9, WAITS), rev(8, WAITS), rev(7, WAITS), rev(6, LIVE), rev(5, LIVE), rev(4, LIVE), rev(3, HIDDEN), rev(2, HIDDEN)];
  const box = (r: Locator) => r.getByPlaceholder('A short public reply (optional)');
  const press = (r: Locator, name: string) => r.getByRole('button', { name, exact: true }).click();
  const top = (r: Locator) => r.evaluate((n) => Math.round(n.getBoundingClientRect().top));
  const inView = (r: Locator) => r.evaluate((n) => { n.scrollIntoView({ block: 'center', behavior: 'instant' }); });
  const where = (page: Page) => page.evaluate(() => (document.activeElement?.closest('.rv-row')?.textContent || document.activeElement?.textContent || '').match(/number \d|Waiting for you|Approved/)?.[0] || '');
  // what a person has half done on the page: an address, a name, a Google link, and two replies
  async function halfDone(page: Page) {
    await page.getByPlaceholder('Customer email').fill('rae@customer.example');
    await page.getByPlaceholder('Their name (optional)').fill('Rae');
    await page.getByLabel('Your Google review link').fill('https://g.example/half');
    for (const n of [8, 5]) { await press(row(page, n), 'Reply'); await box(row(page, n)).fill(`Half a reply to ${n}`); }
  }
  async function stillThere(page: Page, replies = [8, 5]) {
    await expect(page.getByPlaceholder('Customer email')).toHaveValue('rae@customer.example');
    await expect(page.getByPlaceholder('Their name (optional)')).toHaveValue('Rae');
    for (const n of replies) await expect(box(row(page, n))).toHaveValue(`Half a reply to ${n}`);
  }

  test('Approve: the row goes to its card, and everything half typed and the place stay', { tag: '@touch' }, async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    await inView(row(page, 9));
    const was = await top(row(page, 9));
    await press(row(page, 9), 'Approve');
    await said(page, 'Approved. It shows after your next publish.');
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (2)');
    await expect(card(page, /^Approved/).getByRole('heading')).toHaveText('Approved · 5★ from 4');
    await expect(card(page, /^Approved/).locator('.rv-row')).toHaveCount(4);
    await expect(card(page, /^Approved/).locator('.rv-row').first()).toContainText('Made-up review number 9.');
    await expect(row(page, 9).locator('.rv-mark')).toHaveText('After your next publish');
    await expect(row(page, 9).getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await stillThere(page);
    await expect(page.getByLabel('Your Google review link')).toHaveValue('https://g.example/half');
    expect(Math.abs((await top(row(page, 8))) - was)).toBeLessThanOrEqual(1);   // the next one is where the pressed one was
    expect(w.reads).toBe(1);
    expect(w.sent.map((s) => s.path)).toEqual([`/reviews/${rev(9).id}/approve`]);
  });

  test('Hide, and Approve on a hidden one: a card above grows, and the next one still stands where it stood', { tag: '@touch' }, async ({ page }) => {
    const older = Array.from({ length: 9 }, (_, i) => rev(20 + i, { ...HIDDEN, created_at: `2026-11-${28 - i}T18:00:00Z`, approved_at: null }));   // room under them to scroll into
    await openReviews(page, { wall: HOME, reviews: [...list(), ...older] });
    await halfDone(page);
    await inView(row(page, 6));
    let was = await top(row(page, 6));
    await press(row(page, 6), 'Hide');
    await said(page, 'Hidden. It comes off your site with your next publish.');
    await expect(card(page, /^Hidden/).getByRole('heading')).toHaveText('Hidden (12)');
    await expect(row(page, 6).locator('.rv-mark')).toHaveText('On your site until your next publish');
    expect(Math.abs((await top(row(page, 5))) - was)).toBeLessThanOrEqual(1);
    await inView(row(page, 3));
    was = await top(row(page, 3));
    await press(row(page, 3), 'Approve');
    await expect(card(page, /^Hidden/).getByRole('heading')).toHaveText('Hidden (11)');
    expect(Math.abs((await top(row(page, 2))) - was)).toBeLessThanOrEqual(1);
    await stillThere(page);
  });

  test('the last hidden one: its card goes with it, and the page stays with the review', async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    for (const n of [3, 2]) { await inView(row(page, n)); await press(row(page, n), 'Approve'); await expect(card(page, /^Approved/).locator('.rv-row').filter({ hasText: `number ${n}.` })).toHaveCount(1); }
    await expect(card(page, /^Hidden/)).toHaveCount(0);
    await expect(row(page, 2)).toBeInViewport();
    expect(await where(page)).toBe('number 2');
    await stillThere(page);
  });

  test('Save reply: its own box closes over the reply, and every other box stays open', { tag: '@touch' }, async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    await inView(row(page, 5));
    const was = await top(row(page, 5));
    await press(row(page, 5), 'Save reply');
    await said(page, 'Reply saved. It shows after your next publish.');
    await expect(row(page, 5)).toContainText('You replied: Half a reply to 5');
    await expect(row(page, 5).locator('.rv-mark')).toHaveText('Your reply shows after your next publish');
    await expect(box(row(page, 5))).toHaveCount(0);
    expect(Math.abs((await top(row(page, 5))) - was)).toBeLessThanOrEqual(1);
    await stillThere(page, [8]);
    await press(row(page, 5), 'Edit reply');
    await expect(box(row(page, 5))).toHaveValue('Half a reply to 5');
    expect(w.reads).toBe(1);
  });

  test('a review approved with its own reply half typed keeps the reply, on the screen', async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    await inView(row(page, 8));
    const was = await top(row(page, 8));
    await press(row(page, 8), 'Approve');
    await expect(card(page, /^Approved/).locator('.rv-row').filter({ hasText: 'number 8.' })).toHaveCount(1);
    await stillThere(page);
    expect(Math.abs((await top(row(page, 8))) - was)).toBeLessThanOrEqual(1);
  });

  test('a press that is refused changes nothing, and can be made again', async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list(), refuse: '/approve' });
    await halfDone(page);
    await press(row(page, 9), 'Approve');
    await said(page, 'That didn’t go through. Try again.');
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (3)');
    await expect(row(page, 9).getByRole('button', { name: 'Approve' })).toBeEnabled();
    await stillThere(page);
    w.refuse = undefined;
    await press(row(page, 9), 'Approve');
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (2)');
  });

  test('the keyboard goes on to the next review; a person typing by then is left alone', async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    await row(page, 9).getByRole('button', { name: 'Approve' }).focus();
    await page.keyboard.press('Enter');
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (2)');
    expect(await where(page)).toBe('number 8');
    await press(row(page, 7), 'Reply');
    let go = () => {}; w.hold = new Promise<void>((r) => { go = r; });
    await press(row(page, 8), 'Approve');
    await box(row(page, 7)).click();
    await page.keyboard.type('Thank ');
    go(); w.hold = undefined;
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (1)');
    await page.keyboard.type('you');
    await expect(box(row(page, 7))).toHaveValue('Thank you');
  });

  test('scrolled on by the time it is answered: what is on the screen stays where it is', { tag: '@touch' }, async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    let go = () => {}; w.hold = new Promise<void>((r) => { go = r; });
    await press(row(page, 3), 'Approve');   // it goes up a card, and all under that moves down
    const email = page.getByPlaceholder('Customer email');
    await inView(email); await email.click(); await page.keyboard.type('rae@');
    const was = await top(email);
    go(); w.hold = undefined;
    await expect(card(page, /^Hidden/).getByRole('heading')).toHaveText('Hidden (1)');
    await page.keyboard.type('customer.example');
    await expect(email).toHaveValue('rae@customer.example');
    expect(Math.abs((await top(email)) - was)).toBeLessThanOrEqual(1);
  });

  test('the last waiting one: the card says nothing waits', async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: [rev(9, WAITS), rev(6, LIVE)] });
    await expect(page.getByText('Nothing waiting.')).toHaveCount(0);
    await press(row(page, 9), 'Hide');
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you');
    await expect(card(page, /^Waiting/).getByText('Nothing waiting.')).toBeVisible();
    expect(await where(page)).toBe('Waiting for you');
    await press(row(page, 6), 'Hide');
    await expect(card(page, /^Approved/).getByRole('heading')).toHaveText('Approved');
    await expect(card(page, /^Approved/).getByText('No approved reviews yet.')).toBeVisible();
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveCount(0);
  });

  test('Save Google link: the Google choice opens, and what is typed stays', async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    await expect(page.getByRole('radio', { name: 'Your Google review box' })).toBeDisabled();
    await page.getByRole('button', { name: 'Save Google link' }).click();
    await said(page, 'Saved — Google requests are ready');
    await expect(page.getByText('Google requests use the review link you pasted.')).toBeVisible();
    await stillThere(page);
    await page.getByRole('radio', { name: 'Your Google review box' }).check();
    await page.getByLabel('Your Google review link').fill('');
    await page.getByRole('button', { name: 'Save Google link' }).click();
    await expect(page.getByText('To send people to your Google review box, paste your Google review link.')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Your website’s review page' })).toBeChecked();
    await stillThere(page);
    expect(w.reads).toBe(1);
  });

  test('back from Edit with the wall just added: the page says where they show, at once', { tag: '@layout' }, async ({ page }) => {
    const w = await openReviews(page, { wall: NONE, reviews: list(), slow: 600 });   // the editor's save is still on its way
    await card(page, /^Approved/).getByRole('button', { name: 'Add one to your Home page' }).click();
    await said(page, 'A Reviews wall is at the end of your Home page. It goes live when you publish.');
    await page.evaluate(() => { location.hash = '#reviews'; });
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('On your Home page after your next publish.');
    expect(w.savedBy).toEqual([0, 1]);   // the read waited for it
  });

  test('published from this page: nothing says any more that it waits for a publish', { tag: '@layout' }, async ({ page }) => {
    const w = await openReviews(page, { wall: HOME, reviews: list() });
    await halfDone(page);
    await press(row(page, 9), 'Approve');
    await expect(row(page, 9).locator('.rv-mark')).toHaveText('After your next publish');
    const json = (data: unknown) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    await page.route('**/functions/v1/presence/changes**', json({ count: 1, first_publish: false, changes: [{ section: 'reviews', sentence: 'A review was approved.' }], blockers: 0, warnings: 0, draft_hash: 'h2' }));
    await page.route('**/functions/v1/presence/publish', (route) => { const r = w.reviews.find((x) => x.id === rev(9).id)!; r.on_site = true; r.site_reply = ''; return json({ status: 'live' })(route); });
    await page.locator('#btnPublish:visible, #dock button:visible').filter({ hasText: 'Publish' }).first().click();
    await page.getByRole('button', { name: 'Publish this change' }).click();
    await page.locator('#btnRitualBack').click();
    await expect(row(page, 9).locator('.rv-mark')).toHaveCount(0);
    await stillThere(page);
  });

  test('past the newest 300, the count and the stars still move with a press', async ({ page }) => {
    await openReviews(page, { wall: HOME, reviews: [rev(9, { ...WAITS, rating: 1 }), rev(6, LIVE)], older: { more: 120, aggregate: { count: 19, average: 4.6 } } });
    await expect(card(page, /^Approved/).getByRole('heading')).toHaveText('Approved · 4.6★ from 19');
    await press(row(page, 9), 'Approve');
    await expect(card(page, /^Approved/).getByRole('heading')).toHaveText('Approved · 4.4★ from 20');
    await expect(page.getByText('And 120 older reviews not listed here.')).toBeVisible();
  });

  test('back from another page: read again, with what was half typed still there', async ({ page }) => {
    const paid = (n: number) => ({ contact_id: `c${n}`, name: `Paid Person ${n}`, email: `p${n}@customer.example`, paid_at: '2026-12-20T18:00:00Z', title: 'Dinner', amount_cents: 5000, purpose: 'final' });
    const w = await openReviews(page, { wall: NONE, reviews: list(), paid: [paid(1), paid(2)] });
    await halfDone(page);
    await page.getByRole('checkbox', { name: 'Paid Person 2' }).check();
    await page.evaluate(() => { location.hash = '#search'; });
    await expect(page.locator('#view-reviews')).toBeHidden();
    w.reviews = [rev(1, { ...WAITS, body: 'It came in while the page was away.' }), ...w.reviews.filter((r) => r.id !== rev(6).id)]; w.wall = HOME; w.paid = [paid(3), paid(2)];
    await page.evaluate(() => { location.hash = '#reviews'; });
    await expect(page.getByText('It came in while the page was away.')).toBeVisible();
    await expect(card(page, /^Waiting/).getByRole('heading')).toHaveText('Waiting for you (4)');
    await expect(row(page, 6)).toHaveCount(0);
    await expect(card(page, /^Approved/).locator('.rv-where')).toHaveText('On your Home page.');
    await stillThere(page);
    await expect(page.getByLabel('Your Google review link')).toHaveValue('https://g.example/half');
    await expect(page.getByRole('checkbox', { name: 'Paid Person 1' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Paid Person 2' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Paid Person 3' })).not.toBeChecked();
    expect(w.reads).toBe(2);
  });
});
