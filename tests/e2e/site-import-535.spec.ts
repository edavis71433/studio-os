import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';

// Builder item 535 (Nov 29 2026 whole-product check, going-live gap 1): bring in an old website.
// The Pages panel's "Bring in pages from an old website…" reads the old site's list, offers each
// page and post with a tick, brings the ticked ones in a few at a time, and says what came in.
// Hermetic; the server's side is tests/presence/site_import_535_test.mjs.

const HTML = '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="main"><section class="hero" data-dds-core="hero"><h1>Willow Bakery</h1></section></main></body></html>';
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 };
const API = {
  '/site': { data: { site: SITE, identity: { business_name: 'Willow Bakery', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [{ slug: 'prices', title: 'Prices', blocks: [] }] } },
  '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } },
};
const PLAN = { data: { host: 'old-bakery.example', left_out: 2, batch: 3, room: { pages: 19, posts: 200, files: 500, pagesNow: 1 }, items: [
  { url: 'https://old-bakery.example/our-story/', path: '/our-story/', kind: 'page', done: false },
  { url: 'https://old-bakery.example/catering', path: '/catering', kind: 'page', done: true },
  { url: 'https://old-bakery.example/gallery', path: '/gallery', kind: 'page', done: false },
  { url: 'https://old-bakery.example/blog/fresh-bread-day', path: '/blog/fresh-bread-day', kind: 'post', done: false },
  { url: 'https://old-bakery.example/blog/spring', path: '/blog/spring', kind: 'post', done: false },
] } };

async function open(page: Page, answer?: (path: string, body: any) => { status: number; body: unknown } | null) {
  const sent: Array<{ path: string; body: any }> = [];
  await installApp(page, { api: API });
  await page.route(/\/functions\/v1\/presence\/import\/old-site\/(plan|bring)$/, (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = route.request().postDataJSON(); sent.push({ path, body });
    const own = answer && answer(path, body);
    if (own) return route.fulfill({ status: own.status, contentType: 'application/json', body: JSON.stringify(own.body) });
    if (path.endsWith('/plan')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PLAN) });
    const results = (body.urls as string[]).map((u) => ({ url: u, path: new URL(u).pathname, state: 'in', kind: /\/blog\//.test(u) ? 'post' : /\/home$/.test(u) ? 'home' : 'page', photos: 2 }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { results, forwards: results.filter((r) => r.kind === 'post').length, room: PLAN.data.room } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  await expect(page.locator('html')).toHaveClass(/dc-edit/);
  await page.locator('#dcPageSwitch').click();
  await expect(page.locator('#pagesCard')).toBeVisible();
  return sent;
}

test.describe('item 535: bring in an old website', () => {
  // builder item 645: the result line promised posts with the next publish when none came in
  test('645: pages alone came in, so the line says where they wait and nothing about posts', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill('old-bakery.example');
    await dlg.getByRole('button', { name: 'Read its pages' }).click();
    await expect(dlg.locator('.si-item')).toHaveCount(5);
    await dlg.locator('.si-item').filter({ hasText: '/our-story/' }).getByRole('checkbox').check();
    await dlg.locator('.si-item').filter({ hasText: '/gallery' }).getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Bring in 2' }).click();
    await expect(dlg.locator('.si-prog')).toHaveText('Brought in 2 pages, with 4 photos in Files. The pages wait under Not in the menu.');
  });

  test('read its list, tick what to bring, and it comes in a few at a time', async ({ page }) => {
    const sent = await open(page);
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await expect(dlg.getByRole('heading', { name: 'Bring in an old website' })).toBeVisible();
    await expect(dlg).toContainText('Nothing goes live until you publish.');
    const box = dlg.getByRole('textbox', { name: 'The old website’s address' });
    await expect(box).toBeFocused();
    await box.fill('old-bakery.example');
    await dlg.getByRole('button', { name: 'Read its pages' }).click();
    await expect.poll(() => sent[0]?.body).toEqual({ from: 'old-bakery.example' });
    await expect(dlg.locator('.si-sum')).toHaveText('old-bakery.example has 3 pages and 2 posts. 2 other addresses are left out: archives, tags and files. Room here for 19 more pages, 200 more posts and 500 more photos.');
    await expect(dlg.locator('.si-item')).toHaveCount(5);
    const done = dlg.locator('.si-item').filter({ hasText: '/catering' });
    await expect(done).toContainText('Already in');
    await expect(done.getByRole('checkbox')).toBeDisabled();
    // item 617: nothing starts ticked (a first press brought in a whole site); Tick all ticks what isn't in yet
    await expect(dlg.getByRole('button', { name: 'Tick what to bring in' })).toBeDisabled();
    await dlg.getByRole('button', { name: 'Tick all' }).click();
    const go = dlg.getByRole('button', { name: 'Bring in 4' });
    await expect(go).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Untick all' })).toBeVisible();
    await dlg.locator('.si-item').filter({ hasText: '/gallery' }).getByRole('checkbox').uncheck();
    await expect(dlg.getByRole('button', { name: 'Tick all' })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Bring in 3' })).toBeVisible();
    await dlg.getByRole('button', { name: 'Bring in 3' }).click();
    await expect.poll(() => sent.filter((s) => s.path.endsWith('/bring')).length).toBe(1);
    expect(sent.find((s) => s.path.endsWith('/bring'))!.body).toEqual({ from: 'old-bakery.example', urls: ['https://old-bakery.example/our-story/', 'https://old-bakery.example/blog/fresh-bread-day', 'https://old-bakery.example/blog/spring'] });
    await expect(dlg.locator('.si-prog')).toHaveText('Brought in 1 page and 2 posts, with 6 photos in Files and 2 forwards from old addresses. The page waits under Not in the menu; the posts go up with your next publish.');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // item 617: the box opened pinned to the top-left corner (the page's margin reset beat the
  // browser's centring); the old home page is offered first, as the home page
  // builder item 878: pressed while pages came in, Read its pages drew the next website's list over theirs. The line that says
  // what came in was gone, and the ones still to come were asked for under the other website's name.
  test('one at a time: no other website is read while pages come in, and none comes in while one is read', async ({ page }) => {
    await open(page);
    const wait = { plan: Promise.resolve(), bring: Promise.resolve() }, hold = (what: 'plan' | 'bring') => { let go = () => {}; wait[what] = new Promise<void>((r) => { go = r; }); return () => go(); };
    await page.route(/\/functions\/v1\/presence\/import\/old-site\/(plan|bring)$/, async (route: Route) => { await wait[/plan$/.test(route.request().url()) ? 'plan' : 'bring']; await route.fallback(); });
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg'), box = dlg.getByRole('textbox', { name: 'The old website’s address' }), read = dlg.getByRole('button', { name: 'Read its pages' });
    await box.fill('old-bakery.example');
    await read.click();
    await dlg.getByRole('button', { name: 'Tick all' }).click();
    const comeIn = hold('bring');
    await dlg.getByRole('button', { name: 'Bring in 4' }).click();
    await expect(dlg.locator('.si-prog')).toHaveText('Bringing in 3 of 4…');
    await expect(read).toBeDisabled();
    await expect(box).toBeDisabled();
    comeIn();
    await expect(dlg.locator('.si-prog')).toContainText('Brought in 2 pages and 2 posts');
    await expect(box).toBeEnabled();
    const answer = hold('plan');
    await read.click();
    await expect(dlg.getByRole('button', { name: 'Reading…' })).toBeDisabled();
    await expect(dlg.locator('.si-item')).toHaveCount(0);   // the last website's list can't be pressed meanwhile
    answer();
    await expect(dlg.locator('.si-item')).toHaveCount(5);
  });

  test('the box opens in the middle, and an old home page is offered as the home page', async ({ page }) => {
    PLAN.data.items.unshift({ url: 'https://old-bakery.example/home', path: '/home', kind: 'home', done: false } as any);
    try {
      const sent = await open(page);
      await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
      const dlg = page.locator('dialog.sv-dlg');
      await expect(dlg).toBeVisible();
      const box = await dlg.boundingBox();
      const vp = page.viewportSize()!;
      expect(box).not.toBeNull();
      expect(Math.abs((box!.x + box!.width / 2) - vp.width / 2)).toBeLessThanOrEqual(2);
      expect(box!.y).toBeGreaterThan(0);
      await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill('old-bakery.example');
      await dlg.getByRole('button', { name: 'Read its pages' }).click();
      await expect.poll(() => sent.length).toBe(1);
      await expect(dlg.locator('.si-sum')).toHaveText('old-bakery.example has its home page, 3 other pages and 2 posts. 2 other addresses are left out: archives, tags and files. Room here for 19 more pages, 200 more posts and 500 more photos.');
      await expect(dlg.locator('.si-group').first()).toHaveText(/home page/i);
      const home = dlg.locator('.si-item').first();
      await expect(home).toContainText('/home');
      await expect(home).toContainText('Home page');
      await home.getByRole('checkbox').check();
      await dlg.getByRole('button', { name: 'Bring in 1' }).click();
      // builder item 645: only the home page came in, so nothing is said about other pages or posts
      await expect(dlg.locator('.si-prog')).toHaveText('Brought in the home page, with 2 photos in Files. The old home page’s words are under Old home page, for Home.');
    } finally { PLAN.data.items.shift(); }
  });
});

// Builder item 878 (seen live, Dec 21 2026): an old website with no page list couldn't be brought in at all. The line
// said its pages can be added one at a time by address, and the box had nowhere to type one.
const OLD = 'old-diner.example';
const NONE = { error: 'no_sitemap', host: OLD, origin: `https://${OLD}`, batch: 3, room: { pages: 40, posts: 200, files: 500, pagesNow: 0 }, message: `We couldn’t find a list of pages on ${OLD}. Its pages can be added one at a time by address.` };
const LINKED = { data: { host: OLD, origin: `https://${OLD}`, from_home: true, left_out: 1, batch: 3, room: NONE.room, items: [
  { url: `https://${OLD}/`, path: '/', kind: 'home', done: false }, { url: `https://${OLD}/about.html`, path: '/about.html', kind: 'page', done: false },
  { url: `https://${OLD}/menu.html`, path: '/menu.html', kind: 'page', done: true }, { url: `https://${OLD}/blog/pie-week`, path: '/blog/pie-week', kind: 'post', done: false }] } };
async function readOld(page: Page) {
  await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
  const dlg = page.locator('dialog.sv-dlg');
  await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill(OLD);
  await dlg.getByRole('button', { name: 'Read its pages' }).click();
  return { dlg, box: dlg.getByLabel('Add a page by its address'), add: dlg.getByRole('button', { name: 'Add', exact: true }), said: dlg.locator('.si-add .hint'), prog: dlg.locator('.si-prog'), row: (t: string) => dlg.locator('.si-item').filter({ hasText: t }) };
}

test.describe('item 878: an old website with no page list', () => {
  // the box is a part of its own, loaded on the first press: a slow line must not make two of it, nor open it over what came next
  test('pressed, and the Pages card closed before it is in: nothing opens', async ({ page }) => {
    let go = () => {}; const until = new Promise<void>((r) => { go = r; }); let asked = 0;
    await page.route(/\/presence-import\.js/, async (r) => { asked++; await until; await r.fallback(); });
    await open(page);
    const row = page.getByRole('button', { name: 'Bring in pages from an old website…' }), box = page.locator('dialog.sv-dlg[open]');
    await row.click();
    await expect.poll(() => asked).toBe(1);
    await page.locator('#btnPagesClose').click();
    const inNow = page.waitForFunction(() => !!(window as any).ddsSiteImport); go(); await inNow;
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));   // the part's turn has come and gone
    await expect(box).toHaveCount(0);
    await page.locator('#dcPageSwitch').click();
    await row.click();
    await expect(box).toHaveCount(1);
  });
  test('two presses on a slow line open one box', async ({ page }) => {
    let go = () => {}; const until = new Promise<void>((r) => { go = r; });
    await page.route(/\/presence-import\.js/, async (r) => { await until; await r.fallback(); });
    await open(page);
    const row = page.getByRole('button', { name: 'Bring in pages from an old website…' }), box = page.locator('dialog.sv-dlg[open]');
    await row.click(); await row.click(); go();
    await expect(box.first()).toBeVisible();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));   // the part's turn has come and gone
    await expect(box).toHaveCount(1);
  });
  test('its pages are added by address, one after another, and brought in', async ({ page }) => {
    const sent = await open(page, (path) => (path.endsWith('/plan') ? { status: 422, body: NONE } : null));
    const { dlg, box, add, said, prog, row } = await readOld(page);
    await expect(dlg.locator('.si-sum')).toHaveText(NONE.message);
    await expect(dlg.getByRole('button', { name: /^(Tick|Bring in)/ })).toHaveCount(0);   // nothing to tick yet
    await box.fill('about.html'); await add.click();
    await expect(row('/about.html').getByRole('checkbox')).toBeChecked();
    await expect(said).toHaveText('Added /about.html.');
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();   // ready for the next one
    for (const typed of [` https://www.${OLD}/hours.html#sunday `, `${OLD}/index.php?page=gifts`, '/find-us/']) { await box.fill(typed); await box.press('Enter'); }
    await expect(dlg.locator('.si-item code')).toHaveText(['/about.html', '/hours.html', '/index.php?page=gifts', '/find-us/']);
    await dlg.getByRole('button', { name: 'Bring in 4' }).click();
    await expect(prog).toHaveText('Brought in 4 pages, with 8 photos in Files. The pages wait under Not in the menu.');
    expect(sent.filter((s) => s.path.endsWith('/bring')).map((s) => s.body)).toEqual([
      { from: OLD, urls: [`https://${OLD}/about.html`, `https://www.${OLD}/hours.html`, `https://${OLD}/index.php?page=gifts`] }, { from: OLD, urls: [`https://${OLD}/find-us/`] }]);
    // what came in can't come in twice, and the box goes on
    await expect(row('/about.html')).toContainText('Already in');
    await expect(row('/about.html').getByRole('checkbox')).toBeDisabled();
    await box.fill('/about.html'); await add.click();
    await expect(said).toHaveText('That page is already in.');
    await box.fill('/pies'); await add.click();
    await dlg.getByRole('button', { name: 'Bring in 1' }).click();
    await expect.poll(() => sent.at(-1)!.body).toEqual({ from: OLD, urls: [`https://${OLD}/pies`] });
    await expect(prog).toHaveText('Brought in 1 page, with 2 photos in Files. The page waits under Not in the menu.');
    await box.fill(OLD); await add.click();
    await expect(said).toHaveText('Added its home page.');
    await expect(dlg.locator('.si-item').last()).toContainText('Home page');
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      for (const el of [box, add, dlg.getByRole('button', { name: /^(Bring in|Tick what)/ }), dlg.getByRole('button', { name: 'Close' })]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await dlg.getByRole('button', { name: 'Close' }).boundingBox())!.width).toBeGreaterThanOrEqual(44);
      expect(parseFloat(await box.evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);   // under 16, an iPhone zooms in on a press
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('with no list, the pages its home page links to are offered, and the box is under them', async ({ page }) => {
    const sent = await open(page, (path) => (path.endsWith('/plan') ? { status: 200, body: LINKED } : null));
    const { dlg, box, add, said, row } = await readOld(page);
    await expect(dlg.locator('.si-sum')).toHaveText(`${OLD} has no list of its pages. Its home page links to 2 other pages and 1 post. 1 other address is left out: archives, tags and files. Room here for 40 more pages, 200 more posts and 500 more photos.`);
    await expect(dlg.locator('.si-item')).toHaveCount(4);
    // one that is in the list is ticked there, never listed twice
    await box.fill(`www.${OLD}/About.html`); await add.click();
    await expect(said).toHaveText('It’s in the list, and ticked now.');
    await expect(row('/about.html').getByRole('checkbox')).toBeChecked();
    await expect(dlg.locator('.si-item')).toHaveCount(4);
    await box.fill('/secret-recipe.html'); await add.click();
    await expect(dlg.locator('.si-group').last()).toHaveText('Added by address');
    await expect(row('/secret-recipe.html')).toBeInViewport();   // on a phone too: the row, and the button that brings it in
    await expect(dlg.getByRole('button', { name: 'Bring in 2' })).toBeInViewport();
    await dlg.getByRole('button', { name: 'Bring in 2' }).click();
    await expect.poll(() => sent.at(-1)!.body).toEqual({ from: OLD, urls: [`https://${OLD}/about.html`, `https://${OLD}/secret-recipe.html`] });
  });

  test('an address that isn’t a page of that website is asked for again, and one with no page there says so', async ({ page }) => {
    const sent = await open(page, (path, body) => (path.endsWith('/plan') ? { status: 422, body: NONE } : { status: 200, body: { data: { forwards: 0, room: NONE.room, results: body.urls.map((url: string) => /abuot/.test(url)
      ? { url, path: '/abuot.html', state: 'unread', gone: true, message: 'There is no page at that address.' } : { url, path: '/slow', state: 'unread', message: 'That page didn’t answer just now.' }) } } }));
    const { dlg, box, add, said, prog, row } = await readOld(page);
    await add.click();
    await expect(said).toHaveText(`Type a page’s address, like ${OLD}/about.`);
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    for (const typed of ['https://facebook.com/olddiner', 'other-diner.example/about', `shop.${OLD}/pies`, 'mailto:hi@old-diner.example', 'http://']) {
      await box.fill(typed); await add.click();
      await expect(said, typed).toHaveText(`That isn’t a page of ${OLD}. Type one like ${OLD}/about.`);
      await expect(said).toBeInViewport();
    }
    await expect(dlg.locator('.si-item')).toHaveCount(0);
    for (const typed of ['/abuot.html', '/slow']) { await box.fill(typed); await add.click(); }
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await dlg.getByRole('button', { name: 'Bring in 2' }).click();
    await expect(prog).toHaveText('1 didn’t come in; try it again. There is no page at /abuot.html.');
    await expect(prog).toBeInViewport();
    await expect(said).toHaveText('');   // “Added /slow.” is over
    await expect(row('/abuot.html')).toContainText('No page there');
    await expect(row('/slow').getByRole('checkbox')).toBeChecked();   // still ticked, to try again
    await dlg.getByRole('button', { name: 'Bring in 1' }).click();
    await expect.poll(() => sent.at(-1)!.body.urls).toEqual([`https://${OLD}/slow`]);
  });

  test('a page that leads somewhere else is left out, and the line says where to', async ({ page }) => {
    await open(page, (path, body) => (path.endsWith('/plan') ? { status: 200, body: LINKED } : { status: 200, body: { data: { forwards: 0, room: NONE.room, results: body.urls.map((url: string) => ({ url, path: new URL(url).pathname,
      ...(/about/.test(url) ? { state: 'unread', gone: true, why: 'sends visitors to booking-company.example', message: 'That address sends visitors to booking-company.example.' } : { state: 'unread', gone: true, why: 'leads to the home page', message: 'That address leads to the home page.' }) })) } } }));
    const { dlg, prog, row } = await readOld(page);
    await row('/about.html').getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Bring in 1' }).click();
    await expect(prog).toHaveText('/about.html sends visitors to booking-company.example, so it was left out.');
    await expect(row('/about.html')).toContainText('Left out');
    await expect(row('/about.html').getByRole('checkbox')).not.toBeChecked();
    await row('/about.html').getByRole('checkbox').check(); await row('/blog/pie-week').getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Bring in 2' }).click();
    await expect(prog).toHaveText('/about.html sends visitors to booking-company.example and /blog/pie-week leads to the home page, so they were left out.');
  });

  test('what came in and couldn’t be noted is said, so nobody brings it in twice', async ({ page }) => {
    // review of Dec 22, 14: the list of what came in is saved apart from the pages, and nothing said when it wasn't
    await open(page, (path, body) => (path.endsWith('/plan') ? { status: 200, body: LINKED } : { status: 200, body: { data: { forwards: 0, room: NONE.room, ...(/about/.test(body.urls.join()) ? { unnoted: true } : {}),
      results: body.urls.map((url: string) => ({ url, path: new URL(url).pathname, state: 'in', kind: 'page', slug: 'x', title: 'X', sections: 1, left_out: 0, photos: 0 })) } } }));
    const { dlg, prog, row } = await readOld(page);
    await row('/about.html').getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Bring in 1' }).click();
    await expect(prog).toHaveText('Brought in 1 page, with 0 photos in Files. We couldn’t note that /about.html is in, so don’t bring it in again if this list offers it later. The page waits under Not in the menu.');
  });

  test('an address with a folder in it says that only what is under it is listed', async ({ page }) => {
    const sent = await open(page, (path) => (path.endsWith('/plan') ? { status: 200, body: { data: { host: 'homepages.example', origin: 'https://homepages.example', from_home: true, under: 'homepages.example/~smith', left_out: 0, batch: 3, room: NONE.room, items: [
      { url: 'https://homepages.example/~smith/', path: '/~smith/', kind: 'page', done: false }, { url: 'https://homepages.example/~smith/about.html', path: '/~smith/about.html', kind: 'page', done: false }] } } } : null));
    await page.getByRole('button', { name: 'Bring in pages from an old website…' }).click();
    const dlg = page.locator('dialog.sv-dlg');
    await dlg.getByRole('textbox', { name: 'The old website’s address' }).fill('homepages.example/~smith');
    await dlg.getByRole('button', { name: 'Read its pages' }).click();
    await expect(dlg.locator('.si-sum')).toHaveText('Only what is under homepages.example/~smith is listed: 2 pages and 0 posts. For the rest of homepages.example, type homepages.example alone. Room here for 40 more pages, 200 more posts and 500 more photos.');
    expect(sent[0].body).toEqual({ from: 'homepages.example/~smith' });
    await expect(dlg.locator('.si-item')).toHaveCount(2);
  });

  test('another website’s address says where that one went, with no box to add its pages', async ({ page }) => {
    await open(page, () => ({ status: 422, body: { error: 'moved', message: 'That address sends visitors to new-diner.example. Type that one instead.' } }));
    const { dlg, box } = await readOld(page);
    await expect(dlg.locator('.si-out')).toHaveText('That address sends visitors to new-diner.example. Type that one instead.');
    await expect(box).toHaveCount(0);
  });
});
