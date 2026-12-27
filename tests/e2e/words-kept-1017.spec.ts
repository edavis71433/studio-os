import { test, expect, type Page } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, daysFrom, PINNED_NOW } from './helpers/clock';

// ── A long blog post keeps its end (builder item 1017) ──
// The writing screen cut a post at 20,000 characters as it saved, and said nothing. Now it cuts nothing: a post past the
// most one holds (200,000 characters) stays whole on the screen, says how much is over, saves its title and settings, and
// saves by itself once it fits. Until then it can't be published or scheduled, and leaving asks first. Hermetic: the posts
// live here, and the stand-in refuses what the server refuses.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LIMIT = 200_000, LAST = 'The very last words of this post.';
const longPost = (n: number) => { const paras: string[] = []; let left = n - LAST.length - 2; for (let i = 1; left > 0; i++) { const p = `Paragraph ${i}. ${'We bake before the sun is up, and the first loaves are out by six. '.repeat(6)}`.slice(0, left).trim() || 'So'; paras.push(p); left -= p.length + 2; } return [...paras, LAST].join('\n\n'); };
const SITE = { data: {
  site: { id: id(1), client_id: id(2), status: 'live', edition: 'presence', custom_domain: 'marlows.example', template_slug: 'restaurant-classic', last_published_at: '2026-07-01T00:00:00Z', netlify_site_id: 'n1' },
  identity: { business_name: 'Marlow’s Kitchen' }, location: { timezone: 'America/Los_Angeles', city: 'Burbank' }, voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
} };
type Call = { method: string; path: string; body: Record<string, unknown> | null };
interface World { posts: Array<Record<string, unknown>>; calls: Call[]; failSaves?: boolean }
const DRAFT = id(13), LIVE = id(11), WAITING = id(12);

async function open(page: Page, post: string, set?: (w: World) => void): Promise<World> {
  const base = { excerpt: '', hero_media_id: null, tags: [], noindex: false, category: '', author: '', updated_at: '2026-11-10T17:00:00Z' };
  const w: World = { calls: [], posts: [
    { ...base, id: LIVE, title: 'Summer patio is open', slug: 'summer-patio', body_md: 'Our patio opens Friday.', status: 'published', published_at: '2026-06-01T17:00:00Z' },
    { ...base, id: WAITING, title: 'Wine dinner', slug: 'wine-dinner', body_md: 'Five courses.', status: 'scheduled', published_at: daysFrom(PINNED_NOW, 6) },
    { ...base, id: DRAFT, title: 'Our whole story', slug: 'our-whole-story', body_md: longPost(30_000), status: 'draft', published_at: null },
  ] };
  if (set) set(w);
  await page.addInitScript(() => {
    const win = window as unknown as { __said: string[] }; win.__said = [];
    let real: ((...a: unknown[]) => unknown) | undefined;
    Object.defineProperty(window, 'ddsToast', { configurable: true, get: () => real, set(fn) { real = function (this: unknown, ...a: unknown[]) { if (a[1] === 'err') win.__said.push(String(a[0])); return fn.apply(this, a); }; } });
  });
  await installApp(page, { api: { '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } }, '/settings': { data: { blocks: [], section_meta: {}, pages: [], post_categories: [], post_authors: [] } }, '/site': SITE } as never });
  await page.route('**/functions/v1/presence/posts**', async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, ''), m = req.method();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const body = m === 'GET' ? null : (req.postDataJSON() as Record<string, unknown> | null);
    if (path === '/posts' && m === 'GET') return json(200, { data: w.posts });
    w.calls.push({ method: m, path, body });
    const row = w.posts.find((p) => path.startsWith(`/posts/${p.id}`)) || {};
    if (m === 'PATCH') {
      if (w.failSaves) return json(500, { error: 'boom', message: 'The database blinked.' });
      if (typeof body?.body_md === 'string' && body.body_md.length > LIMIT) return json(422, { error: 'invalid_fields', message: 'This post is too long to save.' });
      Object.assign(row, body); return json(200, { data: row });
    }
    if (path.endsWith('/publish')) { Object.assign(row, { status: 'published', published_at: PINNED_NOW }); return json(200, { data: { status: 'live', live: true, url: 'https://marlows.example/updates/x/' } }); }
    return json(200, { data: {} });
  });
  await pinClock(page);
  await page.goto('/presence.html#updates');
  await expect(page.locator('.bl-card')).toHaveCount(3);
  await page.locator('.bl-card', { hasText: String(w.posts.find((p) => p.id === post)!.title) }).locator('.bl-title button').click();
  await expect(page.locator('.bs-body')).toBeVisible();
  return w;
}
const words = (w: World, post: string) => w.calls.filter((c) => c.method === 'PATCH' && c.path === `/posts/${post}` && typeof c.body?.body_md === 'string').map((c) => String(c.body!.body_md));
const published = (w: World) => w.calls.filter((c) => c.path.endsWith('/publish') || (c.method === 'PATCH' && c.body?.status === 'scheduled'));
const said = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
/** Words pasted at the end of the post, as a browser hands them over. */
const paste = (page: Page, text: string) => page.locator('.bs-body').evaluate((body: HTMLElement, t) => {
  body.focus(); const r = document.createRange(); r.selectNodeContents(body); r.collapse(false); const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
  const e = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => (k === 'text/plain' ? t : '') } }); body.dispatchEvent(e);
}, text);
/** Everything after the first paragraph taken out, as cutting it does. */
const cutToFirst = (page: Page) => page.locator('.bs-body').evaluate((body: HTMLElement) => { body.focus(); const r = document.createRange(); r.setStartAfter(body.firstElementChild!); r.setEndAfter(body.lastChild!); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); document.execCommand('delete'); });
const wouldAsk = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const press = async (page: Page, name: RegExp) => { await page.locator('.bs-pub').click(); await page.locator('.bs-menu').getByRole('menuitem', { name }).click(); };

test('a post of 30,000 characters saves to its last word when its first word changes', async ({ page }) => {
  const w = await open(page, DRAFT);
  await page.locator('.bs-body > p').first().evaluate((p: HTMLElement) => { p.parentElement!.focus(); const r = document.createRange(); r.setStart(p.firstChild!, 0); r.collapse(true); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
  await page.keyboard.type('First. ');
  await expect.poll(() => words(w, DRAFT).at(-1)?.slice(0, 19)).toBe('First. Paragraph 1.');
  expect(words(w, DRAFT).at(-1)).toBe('First. ' + longPost(30_000));
  await expect(page.locator('.bs-state')).toHaveText('Draft · Saved');
  await expect(page.locator('.bs-long')).toBeHidden();
  expect(await said(page)).toEqual([]);
});

test('a post past the most one holds says so, keeps every word on the screen, and saves by itself once it fits', async ({ page }) => {
  const w = await open(page, DRAFT);
  await paste(page, longPost(LIMIT));
  const note = page.locator('.bs-long');
  await expect(note).toContainText('characters too long to save. A post holds 200,000, about 33,000 words. Everything you wrote is still here.');
  await expect(page.locator('.bs-state')).toHaveText('Draft · Too long to save');
  await page.locator('.bs-body > p').last().scrollIntoViewIfNeeded();   // the end, where the words went in: the note stays in view, clear of the bar
  await expect(note).toBeInViewport({ ratio: 1 });
  expect(await note.evaluate((n) => Math.round(n.getBoundingClientRect().top - document.querySelector('.bs-bar')!.getBoundingClientRect().bottom))).toBeGreaterThan(4);
  await expect(page.locator('.bs-title')).not.toBeInViewport();
  expect(await page.locator('.bs-body').evaluate((b: HTMLElement) => b.textContent!.split('The very last words of this post.').length - 1)).toBe(2);
  // its title still saves, and none of its words were sent cut
  await page.locator('.bs-title').fill('Our whole long story');
  await expect.poll(() => w.posts.find((p) => p.id === DRAFT)?.title).toBe('Our whole long story');
  expect(words(w, DRAFT)).toEqual([]);
  expect(await wouldAsk(page)).toBe(true);
  // it doesn't go out as it was before them
  await press(page, /Publish now/);
  await expect.poll(async () => (await said(page)).at(-1) || '').toContain('This post can’t go out yet');
  expect(published(w)).toEqual([]);
  // leaving asks, and staying keeps it open
  await page.locator('.bs-back').click();
  const ask = page.locator('dialog.ask-yes[open]');
  await expect(ask).toContainText('This post is too long to save');
  await ask.getByRole('button', { name: 'Keep it open' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.locator('.bs-body')).toBeVisible();
  // cut down, it saves by itself, and then it can go out
  await cutToFirst(page);
  await expect.poll(() => words(w, DRAFT).length).toBeGreaterThan(0);
  expect(words(w, DRAFT).at(-1)).toBe(longPost(30_000).split('\n\n')[0]);
  await expect(note).toBeHidden();
  await expect(page.locator('.bs-state')).toHaveText('Draft · Saved');
  expect(await wouldAsk(page)).toBe(false);
  await press(page, /Publish now/);
  await expect(page.locator('.bs-done')).toContainText('Your post is live');
  expect(published(w)).toHaveLength(1);
});

test('a live post and one waiting for its day say it too, and Leave anyway leaves', async ({ page }) => {
  const w = await open(page, WAITING);
  await paste(page, longPost(LIMIT));
  await expect(page.locator('.bs-state')).toHaveText('Scheduled · Too long to save');
  await press(page, /Publish now instead/);
  await expect.poll(async () => (await said(page)).at(-1) || '').toContain('This post can’t go out yet');
  expect(published(w)).toEqual([]);
  await page.locator('.bs-back').click();
  await page.locator('dialog.ask-yes[open]').getByRole('button', { name: 'Leave anyway' }).click();
  await expect(page.locator('.bs[role="dialog"]')).toHaveCount(0);
  await page.locator('.bl-card', { hasText: 'Summer patio is open' }).locator('.bl-title button').click();
  await paste(page, longPost(LIMIT));
  await expect(page.locator('.bs-state')).toHaveText('Live · Too long to save');
  expect(words(w, LIVE)).toEqual([]);
});

test('after a save that failed, Publish doesn’t send the older words', async ({ page }) => {
  const w = await open(page, LIVE);
  w.failSaves = true;
  await paste(page, 'We close early on the 24th.');
  await expect(page.locator('.bs-state')).toHaveText('Live · Not saved, try again');   // it said only "Live"
  await press(page, /Publish my edits/);
  await expect.poll(async () => (await said(page)).length).toBeGreaterThan(1);   // the save was tried again, and said why
  expect(published(w)).toEqual([]);
  w.failSaves = false;
  await press(page, /Publish my edits/);
  await expect(page.locator('.bs-done')).toContainText('Your edits are live');
  expect(words(w, LIVE).at(-1)).toContain('We close early on the 24th.');
});

test('a post waiting for its day says that a save failed, and its day again once it is saved', async ({ page }) => {
  const w = await open(page, WAITING), state = page.locator('.bs-state');
  const day = 'Scheduled · Sat Nov 28 at 10:00 am';
  await expect(state).toHaveText(day);   // the same words in every browser: Safari's said "at at 10:00 am", Chrome's "Nov 28, at"
  w.failSaves = true;
  await paste(page, 'Six courses now.');
  await expect(state).toHaveText('Scheduled · Not saved, try again');
  await expect(state.locator('.bs-dot')).toHaveClass(/\bwarn\b/);
  w.failSaves = false;
  await paste(page, 'With wine.');
  await expect(state).toHaveText(day);
  expect(words(w, WAITING).at(-1)).toContain('Six courses now.');
});

test('so does one that is back and goes out with the next publish (builder item 921)', async ({ page }) => {
  const w = await open(page, LIVE, (x) => { x.posts[0].on_live = false; }), state = page.locator('.bs-state');
  await expect(state).toHaveText('Goes out with your next publish · Saved');
  await expect(state.locator('.bs-dot')).not.toHaveClass(/\bwarn\b/);
  w.failSaves = true;
  await paste(page, 'We close early on the 24th.');
  await expect(state).toHaveText('Goes out with your next publish · Not saved, try again');
  await expect(state.locator('.bs-dot')).toHaveClass(/\bwarn\b/);   // the same sign as on every other post that isn't saved
  w.failSaves = false;
  await paste(page, 'And open late on the 26th.');
  await expect(state).toHaveText('Goes out with your next publish · Saved');
  // past the most a post holds, it isn't called live either
  await paste(page, longPost(LIMIT));
  await expect(state).toHaveText('Goes out with your next publish · Too long to save');
});
