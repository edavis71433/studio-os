import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock, daysFrom } from './helpers/clock';

// Builder item 1243: a post kept from "Draft it with help" is a draft, as one written by hand: its card says so and
// offers no email to the list. A post kept that way before (saved as published, never on the site) says it waits, and
// can be made a draft from its own Publish menu; nothing changes it by itself. The server's half is
// tests/presence/drafted_post_1243_test.mjs. Every name is made up.
const NOW = '2026-12-27T18:00:00Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DRAFT = id(90), KEPT = id(11), ONSITE = id(12), FRESH = id(13), JUSTNOW = id(14);
type Post = Record<string, unknown> & { id: string; title: string; status: string };
const post = (p: Partial<Post> & { id: string; title: string }): Post => ({ slug: p.title.toLowerCase().replace(/ /g, '-'), body_md: 'A few words.', excerpt: '', hero_media_id: null, status: 'draft', published_at: null, tags: [], noindex: false, category: '', author: '', updated_at: daysFrom(NOW, -3), ...p });
const SITE = { data: {
  site: { id: id(1), client_id: id(2), status: 'live', edition: 'presence', custom_domain: 'lamps.example', template_slug: 'harbor', last_published_at: daysFrom(NOW, -2), netlify_site_id: 'n1' },
  identity: { business_name: 'Example Lamps' }, location: { timezone: 'America/Los_Angeles', city: 'Burbank' }, voice: {}, live: { published: true },
} };

async function open(page: Page, posts: Post[], onSite: string[]) {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> | null }> = [];
  await pinClock(page, NOW);
  await installApp(page, { api: {
    '/site': SITE, '/health': { data: {} }, '/media': { data: [] }, '/settings': { data: { blocks: [], section_meta: {}, pages: [], post_categories: [], post_authors: [] } },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } }, '/publishes': { data: [] }, '/schedule': { data: { scheduled: [] } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] },
  } as never });
  await page.route('**/functions/v1/presence/**', async (route: Route) => {
    const req = route.request(), method = req.method(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const body = req.postData() ? req.postDataJSON() as Record<string, unknown> : null;
    if (method !== 'GET') calls.push({ method, path, body });
    if (path === '/changes') {
      const fresh = posts.filter((p) => p.status === 'published' && !onSite.includes(p.id));
      return json(200, { data: { count: fresh.length, first_publish: false, changes: fresh.map((p) => ({ section: 'updates', sentence: `New blog post: “${p.title}”.`, entity_id: p.id, new_post: true })), blockers: 0, warnings: 0, draft_hash: 'h' } });
    }
    if (path === '/writer/generate') return json(200, { data: { draft_id: DRAFT } });
    if (path === `/writer/drafts/${DRAFT}`) return json(200, { data: { id: DRAFT, kind: 'post', status: 'proposed', options: [{ label: 'Warm', tone: 'warm', payload: { post: { title: 'Winter hours', body_md: 'We open at nine.' } } }] } });
    if (path === `/writer/drafts/${DRAFT}/accept`) {
      posts.unshift(post({ id: FRESH, title: 'Winter hours' }));
      return json(200, { data: { ok: true, applied_summary: 'Accepted a drafted proposal: a blog post, as a draft', note: 'It’s in your blog as a draft. Change anything you like, and publish it when it reads right.' } });
    }
    const m = path.match(/^\/posts(?:\/([0-9a-f-]{36}))?$/);
    if (!m) return route.fallback();
    if (method === 'GET') return json(200, { data: posts });
    const row = posts.find((p) => p.id === m[1])!; Object.assign(row, body);
    return json(200, { data: row });
  });
  await page.goto('/presence.html#updates');
  await expect(page.locator('#view-updates')).toBeVisible();
  return calls;
}
const card = (page: Page, title: string) => page.locator('.bl-card', { has: page.getByRole('heading', { name: title, exact: true }) });

test.describe('a post drafted with help (builder item 1243)', () => {
  test('“Keep this one” leaves a draft: the card says so and nothing offers to email it @touch', async ({ page }) => {
    await open(page, [post({ id: ONSITE, title: 'Open house', status: 'published', published_at: daysFrom(NOW, -5) })], [ONSITE]);
    await page.locator('#btnPostHelp').click();
    await page.locator('#deskGo').click();
    await page.getByRole('button', { name: 'Keep this one' }).click();
    await expect(page.getByText('It’s in your blog as a draft. Change anything you like, and publish it when it reads right.')).toBeVisible();
    const made = card(page, 'Winter hours');
    await expect(made.locator('.bl-chip')).toHaveText('Draft');
    await expect(made.getByRole('link', { name: /Email it to your list/ })).toHaveCount(0);
    await expect(made.getByRole('button', { name: 'Keep writing' })).toBeVisible();
    await expect(card(page, 'Open house').getByRole('link', { name: /Email it to your list/ })).toBeVisible();   // one that is on the site still can be
  });

  test('one kept before, never on the site, says it waits and can be made a draft', async ({ page }) => {
    const calls = await open(page, [
      post({ id: KEPT, title: 'Holiday hours', status: 'published', published_at: '2026-12-27T15:00:00Z' }),   // three hours ago, after the last publish
      post({ id: JUSTNOW, title: 'Late opening', status: 'published', published_at: '2026-12-27T17:55:00Z' }),   // on its way to the site this minute
    ], []);
    const old = card(page, 'Holiday hours');
    await expect(old.locator('.bl-chip')).toHaveText('Ready to publish');
    await expect(old.getByRole('link', { name: /Email it to your list/ })).toHaveCount(0);
    await expect(card(page, 'Late opening').locator('.bl-chip')).toHaveText('Live');
    expect(calls.filter((c) => c.path.startsWith('/posts/'))).toEqual([]);   // looking changes nothing
    await old.getByRole('button', { name: 'Holiday hours' }).click();
    await expect(page.locator('.bs-state')).toContainText('Goes out with your next publish · Saved');
    await page.locator('.bs-pub').click();
    await page.getByRole('menuitem', { name: /Make it a draft/ }).click();
    await expect.poll(() => calls.find((c) => c.method === 'PATCH' && c.path === `/posts/${KEPT}`)?.body?.status).toBe('draft');
  });
});
