import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 774 (Dec 21 2026): a page opened from an email wears the business it came from.
// join, intake, spam and unsubscribe draw what their server answered for the link's token; review
// shows the page the server draws. None of them takes a name from the address or from a studio a
// sign-in left in the browser, and a link that's no good names nobody. The server's side is
// tests/presence/client_pages_look_774_test.mjs. Every name here is made up.

test.beforeEach(({ page }) => pinClock(page, '2026-12-12T18:00:00Z'));

const FN = '**/functions/v1/presence';
const SHOP = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const STUDIO = { name: 'Juniper Floral', logo_url: null, accent: '#b4532a' };
const LONG = { name: 'The Very Long Named Neighborhood Flower and Garden Company of Greater Riverside', logo_url: null, accent: '#2f6a4a' };
const WRONG = { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', site_id: OTHER };   // what a sign-in leaves
const FORM = { status: 'open', business_name: 'Corner Bakery', questions: [{ id: 'about', label: 'About your business', hint: 'What you do', kind: 'words' }, { id: 'people', label: 'Your team', hint: '', kind: 'files' }],
  answers: { people: { text: '', files: [{ id: 'f1', name: 'team.png', mime: 'image/png', thumb_url: null }] } }, answered: 1, total: 2, files: 1, sent_at: null, saved_at: null, limits: { text: 4000, files_per_question: 20, files_per_form: 60, kinds: [] } };
type Studio = typeof STUDIO | null;
const PAGES: Array<{ name: string; url: string; api: string; data: (s: Studio) => unknown; heading: RegExp }> = [
  { name: 'join', url: '/join.html?t=abc.def', api: '/join?*', data: (s) => ({ business: s ? s.name : '', studio: s, email: 'sam@customer.example', joined: false }), heading: /^Join / },
  { name: 'spam', url: '/spam.html?t=abc.def', api: '/forms/spam?*', data: (s) => ({ who: 'Sam Rivera', preview: 'Cheap backlinks for your site!', spam: false, at: '2026-12-10T00:00:00Z', studio: s }), heading: /Is this message spam/ },
  { name: 'unsubscribe', url: '/unsubscribe.html?e=pat%40customer.example&t=tok', api: '/unsubscribe?*', data: (s) => ({ valid: true, unsubscribed: false, since: null, stopped: null, business: s ? s.name : null, studio: s, everyone: !s }), heading: /^Stop / },
  { name: 'intake', url: `/intake.html?t=${SHOP.replace(/-/g, '')}${'ab'.repeat(20)}`, api: '/intake/*', data: (s) => ({ ...FORM, studio: s }), heading: /Tell us about Corner Bakery/ },
];
const reply = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const answer = (page: Page, api: string, status: number, body: unknown) => page.route(`${FN}${api}`, (route) => reply(route, status, body));
const band = (page: Page) => page.locator('.pf-band').evaluate((el) => getComputedStyle(el).backgroundImage);
const leftByASignIn = (page: Page) => page.addInitScript((b) => { try { localStorage.setItem('dds-studio-brand', JSON.stringify(b)); } catch { /* storage may be denied */ } }, WRONG);

for (const p of PAGES) test.describe(`${p.name}: whose page it is (builder item 774)`, () => {
  test('the business the server names: on the band, in its colour, in the title and the foot', async ({ page }) => {
    await installApp(page, { session: null });
    await answer(page, p.api, 200, { data: p.data(STUDIO) });
    await page.goto(p.url);
    await expect(page.getByRole('heading', { name: p.heading })).toBeVisible();
    await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
    await expect(page.locator('#pf-studio')).toHaveCSS('opacity', '1');
    expect(await band(page)).toContain('rgb(180, 83, 42)');
    await expect(page).toHaveTitle(/ \| Juniper Floral$/);
    await expect(page.locator('[data-pf-foot]')).toHaveText('Juniper Floral');
    await expect(page.getByText(/Studio OS|Davis Digital/)).toHaveCount(0);
  });

  test('neither the address nor a studio this browser remembers is ever drawn', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => { if (/\/public\/studio\//.test(r.url())) asked.push(r.url()); });
    await installApp(page, { session: null, api: { [`/public/studio/${OTHER}/brand`]: { data: { ...WRONG, is_default: false } } } });
    await leftByASignIn(page);
    await answer(page, p.api, 200, { data: p.data(null) });
    await page.goto(`${p.url}&studio=${OTHER}`);
    await expect(page.getByRole('heading', { name: p.heading })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(page.locator('[data-pf-foot]')).toBeEmpty();
    await expect(page.getByText(/Marlow|undefined|null/)).toHaveCount(0);
    expect(asked).toEqual([]);
    // the sign-in's own memory is left as it was
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dds-studio-brand') || 'null')?.name)).toBe('Marlow & Co');
  });

  test('a link that’s no good names nobody', async ({ page }) => {
    await installApp(page, { session: null });
    await leftByASignIn(page);
    await answer(page, p.api, p.name === 'intake' ? 404 : 400, { error: 'bad_link', message: 'This link isn’t complete.' });
    await page.goto(`${p.url}&studio=${OTHER}`);
    await expect(page.getByRole('heading', { name: /didn’t work|isn’t live/ })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(page.getByText(/Marlow|Studio OS|Davis Digital/)).toHaveCount(0);
  });

  test('a long name fits, and every press is a finger’s size', async ({ page }) => {
    await installApp(page, { session: null });
    await answer(page, p.api, 200, { data: p.data(LONG) });
    await page.goto(p.url);
    await expect(page.locator('#pf-studio')).toContainText('Greater Riverside');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    const inBand = await page.evaluate(() => { const b = document.querySelector('.pf-studio')!.getBoundingClientRect(), c = document.querySelector('.pf-card, .top')!.getBoundingClientRect(); return b.bottom <= c.top; });
    expect(inBand).toBe(true);
    for (const b of await page.locator('main button:visible').all()) {
      const size = await b.evaluate((el) => { const r = el.getBoundingClientRect(), a = getComputedStyle(el, '::after'); return a.content !== 'none' ? parseFloat(a.height) : r.height; });
      expect(size).toBeGreaterThanOrEqual(44);
    }
  });
});

test('a logo stands in for the name, and one that won’t load gives the name back', async ({ page }) => {
  await installApp(page, { session: null });
  await answer(page, '/join?*', 200, { data: { business: 'Juniper Floral', studio: { ...STUDIO, logo_url: 'https://files.example/logo.png' }, email: 'sam@customer.example', joined: false } });
  let broken = false;
  await page.route('https://files.example/logo.png', (route) => broken ? route.abort() : route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="36"><rect width="120" height="36" fill="#fff"/></svg>' }));
  await page.goto('/join.html?t=abc.def');
  await expect(page.locator('#pf-studio').getByRole('img', { name: 'Juniper Floral' })).toBeVisible();
  broken = true;
  await page.goto('/join.html?t=abc.deg');
  await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
});

test.describe('review: whose page it is (builder item 774)', () => {
  // the shape routes/reviews.ts reviewPageHtml sends, cut to its frame
  const DRAWN = `<!doctype html><html lang="en" data-pf-link><head><meta charset="utf-8"><title>Leave a review</title><link rel="stylesheet" href="/public-frame.css"><script src="/public-frame.js" defer></script></head><body><header class="pf-band" data-pf-band><div class="pf-in"><div class="pf-studio" id="pf-studio" data-pf-studio></div></div></header><main class="pf-wrap"><div class="pf-card"><h1>Leave a review</h1></div></main><footer class="pf-foot" data-pf-foot></footer><script>(function(){var S=${JSON.stringify(STUDIO)};function wear(){if(S&&window.PublicFrame)window.PublicFrame.paint(S);}if(window.PublicFrame)wear();else document.addEventListener('DOMContentLoaded',wear);})();</script></body></html>`;
  test('the page the server draws wears the business, never the address’s or a remembered one', async ({ page }) => {
    await installApp(page, { session: null });
    await leftByASignIn(page);
    await page.route(`${FN}/reviews/${SHOP}?embed=1`, (route) => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: DRAWN }));
    await page.goto(`/review.html?site=${SHOP}&studio=${OTHER}`);
    await expect(page.getByRole('heading', { name: 'Leave a review' })).toBeVisible();
    await expect(page.locator('#pf-studio')).toHaveText('JJuniper Floral');
    await expect(page).toHaveTitle('Leave a review | Juniper Floral');
    expect(await band(page)).toContain('rgb(180, 83, 42)');
    await expect(page.getByText(/Marlow|Studio OS|Davis Digital/)).toHaveCount(0);
  });
  test('a link that’s no good names nobody', async ({ page }) => {
    await installApp(page, { session: null });
    await leftByASignIn(page);
    await page.route(`${FN}/reviews/${SHOP}?embed=1`, (route) => route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }));
    await page.goto(`/review.html?site=${SHOP}&studio=${OTHER}`);
    await expect(page.getByRole('heading', { name: 'This review link doesn’t work' })).toBeVisible();
    await expect(page.locator('#pf-studio')).toBeEmpty();
    await expect(page.getByText(/Marlow|Studio OS|Davis Digital/)).toHaveCount(0);
  });
});
