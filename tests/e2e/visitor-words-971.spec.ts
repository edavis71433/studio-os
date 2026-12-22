import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { postListBody, POST_CSS } from '../../supabase/functions/presence/lib/post_render';
import { SEARCH_CSS } from '../../supabase/functions/presence/lib/search_css';

// Builder item 971, on a published blog, pressed for real: a tag of two words ("live music") shows
// the posts that have it. It showed an empty page: the posts' tags were written with spaces between
// them and split at every space. The page is drawn by the renderer's own parts, served at a made-up
// address, and nothing else is there to help it: no other file, no server.

type Post = { title: string; tags: string[] };
const POSTS: Post[] = [
  { title: 'Friday jazz on the patio', tags: ['live music', 'events'] },
  { title: 'The new winter menu', tags: ['food & drink', 'menu'] },
  { title: 'A quartet for New Year', tags: ['live music', 'new year'] },
  { title: 'Flowers for the first Sunday of May', tags: ['mother’s day', "teacher's pick"] },
  { title: 'Coffee, twice as long', tags: ['café', 'gluten-free'] },
  { title: 'Live from the kitchen', tags: ['live'] },
  { title: 'We are hiring', tags: [] },
];
const blog = (posts: Post[]) => {
  const all = posts.map((p, i) => ({ id: `p${i}`, title: p.title, slug: `post-${i}`, body_md: 'A few words.', excerpt: '', hero: null, noindex: false, tags: p.tags, published_at: `2026-06-0${9 - i}T10:00:00Z`, category: i % 2 ? { id: 'news', name: 'News' } : { id: 'events', name: 'Events' } }));
  const body = postListBody({ posts: all } as never, { img: () => '', date: () => 'Jun 1, 2026', prE: () => '', frame: '' });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Updates</title><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;--accent:#1f5f4a}.wrap{max-width:1080px;margin:0 auto;padding:24px}${POST_CSS}${SEARCH_CSS}</style></head><body><main>${body}</main></body></html>`;
};
async function open(page: Page, html: string) {
  await page.route('**/zz-blog/**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto('/zz-blog/updates/');
  await expect(page.locator('.tagbar')).toBeVisible();   // the page's own script shows it
}
const press = (l: Locator) => (test.info().project.use.hasTouch ? l.tap() : l.click());
const shown = (page: Page) => page.locator('.post-list article:visible h2').allTextContents();
const tags = (page: Page) => page.getByRole('group', { name: 'Filter updates by tag' }).getByRole('button');

test.describe('a tag on a published blog (builder item 971)', () => {
  test('every tag shows the posts that have it, two words or one, and no others @touch', async ({ page }) => {
    await open(page, blog(POSTS));
    await press(tags(page).filter({ hasText: /^live music$/ }));
    expect(await shown(page), 'the two evenings of live music').toEqual(['Friday jazz on the patio', 'A quartet for New Year']);
    // each tag, as the visitor reads it: its posts are the ones that name it under them
    const words = (await tags(page).allTextContents()).slice(1);
    expect(words.length, words.join(', ')).toBe(new Set(POSTS.flatMap((p) => p.tags)).size);
    for (const word of words) {
      const chip = tags(page).nth(words.indexOf(word) + 1);
      await press(chip);
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      const named = await page.locator('.post-list article').evaluateAll((list, w) => list.filter((a) => [...a.querySelectorAll('.post-tags li')].some((li) => li.textContent === w)).map((a) => a.querySelector('h2')!.textContent), word);
      expect(named.length, `“${word}” is on a post`).toBeGreaterThan(0);
      expect(await shown(page), `“${word}”`).toEqual(named);
    }
    await press(tags(page).first());
    expect(await shown(page), 'every post is back').toEqual(POSTS.map((p) => p.title));
  });

  test('the first button of each row says what it brings back', async ({ page }) => {
    await open(page, blog(POSTS));
    await expect(page.getByRole('navigation', { name: 'Categories' }).getByRole('link').first()).toHaveText('All');
    await expect(tags(page).first()).toHaveText('All tags');
    await expect(tags(page).first()).toHaveAttribute('aria-pressed', 'true');
  });

  test('the keyboard presses a tag of two words too', async ({ page }) => {
    await open(page, blog(POSTS));
    await tags(page).filter({ hasText: /^new year$/ }).focus();
    await page.keyboard.press('Enter');
    expect(await shown(page)).toEqual(['A quartet for New Year']);
  });
});
