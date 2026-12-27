import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { addBlankPage, lastPut, mountPages, onPill, openPages, OWN_PAGES, pageMenu } from './helpers/editor';

// Builder item 970, by hand in the website editor: what somebody types keeps its letters.
// · ＋ Add page: a name with accents makes its address without them (/ninos-y-pinatas/); a name with no
//   letters from a to z ("Մեր մասին", "우리 이야기") asks for the address, where it used to be /page/.
// · A page's address, changed in its settings: folded the same way, and one it can't use is refused in
//   a sentence with the old address back in its box.
// · A post's tags keep every letter, and its address says when the title can't make one.
// The rules by themselves are in tests/presence/letters_970_test.mjs.

const ask = (page: Page) => page.locator('dialog.dds-ask[open]');
const toast = (page: Page) => page.locator('.dds-toast').last();
const READY = { groups: [{ key: 'introduce', name: 'Introduce', line: 'Pages that tell people who you are.' }],
  pages: [{ key: 'about_us', name: 'About us', group: 'introduce', title: 'About us', slug: 'about-us', description: 'Your story.', blocks: [{ type: 'title', title: 'About us' }] }] };

test.describe('a page’s address (builder item 970)', () => {
  test('a name in Armenian asks for the address, says why, and adds the page with it @touch', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await addBlankPage(page, 'Մեր մասին');
    await expect(ask(page).getByRole('heading', { name: 'Page address' })).toBeVisible();
    await expect(ask(page)).toContainText('the letters a to z, numbers and dashes');
    const field = ask(page).getByRole('textbox');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    expect(puts.length, 'nothing is saved while it asks').toBe(0);
    await field.fill('Մեր մասին');   // the same letters again: it asks again
    await field.press('Enter');
    await expect(ask(page).getByRole('textbox')).toHaveValue('');
    expect(puts.length).toBe(0);
    await ask(page).getByRole('textbox').fill('Mer Masin');
    await ask(page).getByRole('button', { name: 'Add the page' }).click();
    await expect.poll(() => lastPut(puts)?.pages?.at(-1)).toMatchObject({ title: 'Մեր մասին', slug: 'mer-masin' });
    await expect(onPill(page)).toHaveText('Մեր մասին');
    await expect(ask(page)).toHaveCount(0);
  });

  test('Cancel adds nothing', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await addBlankPage(page, '우리 이야기');
    await ask(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(ask(page)).toHaveCount(0);
    await openPages(page);
    await expect(page.locator('#pagesBar')).not.toContainText('우리 이야기');
    expect(puts.length).toBe(0);
  });

  test('a name with accents makes its own address, and nothing is asked', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await addBlankPage(page, 'Niños y piñatas');
    await expect.poll(() => lastPut(puts)?.pages?.at(-1)).toMatchObject({ title: 'Niños y piñatas', slug: 'ninos-y-pinatas' });
    await expect(ask(page)).toHaveCount(0);
  });

  test('a ready-made page with a name in Korean offers the address that page has', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await page.route('**/functions/v1/presence/pages/ready**', (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: READY }) }));
    await openPages(page); await page.locator('#pagesCard .page-add').click();
    const dlg = page.locator('dialog.ap-dlg');
    await dlg.locator('.ap-card[data-key="about_us"]').click();
    await dlg.getByPlaceholder('e.g. Services, Gallery, Pricing').fill('우리 이야기');
    await dlg.getByRole('button', { name: 'Add the 우리 이야기 page' }).click();
    await expect(ask(page).getByRole('textbox')).toHaveValue('about-us');
    await ask(page).getByRole('textbox').press('Enter');
    await expect.poll(() => lastPut(puts)?.pages?.at(-1)).toMatchObject({ title: '우리 이야기', slug: 'about-us' });
  });

  test('an address changed in the page’s settings is folded and forwarded; one it can’t use is refused', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await openPages(page);
    await page.locator('#pagesCard .pc-row').filter({ has: page.locator('.pp-name', { hasText: /^Gallery$/ }) }).locator('.pg-gear').click();
    const panel = page.locator('#pageSettings'), address = panel.getByLabel('Page address');
    await address.fill('Գալերի');
    await address.blur();
    await expect(toast(page)).toContainText('This page keeps the one it has');
    await expect(address).toHaveValue('gallery');
    expect(puts.length, 'nothing is saved').toBe(0);
    await address.fill('Café & fotos');
    await address.blur();
    await expect.poll(() => lastPut(puts)?.pages?.find((p) => p.title === 'Gallery')).toMatchObject({ slug: 'cafe-fotos', prev_slug: 'gallery' });
    await expect(address).toHaveValue('cafe-fotos');
    // emptied: the page keeps the one it has, the box says it, and there is nothing to save
    const saved = puts.length;
    await address.fill('');
    await address.blur();
    await expect(address).toHaveValue('cafe-fotos');
    expect(puts.length).toBe(saved);
  });

  test('Rename in a page’s menu: an address it can’t use stays as it was, and the new name is still saved', async ({ page }) => {
    const { puts } = await mountPages(page, '', OWN_PAGES);
    await pageMenu(page, 'Gallery', 'Rename');
    await page.locator('dialog input').fill('Պատկերասրահ');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.locator('dialog input').fill('Պատկերասրահ');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => lastPut(puts)?.pages?.find((p) => p.slug === 'gallery')?.title).toBe('Պատկերասրահ');
    await expect(toast(page)).toContainText('Renamed');
    await expect(toast(page)).toContainText('This page keeps the one it has');
  });
});

// ── the blog's writing screen: tags, and a post's address ──
type Post = Record<string, unknown>;
async function openPost(page: Page): Promise<Post[]> {
  await pinClock(page);
  const sent: Post[] = [];
  const row: Post = { id: '00000000-0000-4000-8000-000000000099', excerpt: '', hero_media_id: null, published_at: null, tags: [], noindex: false, category: '', author: '', body_md: '' };
  await installApp(page, { api: { '/site': { data: { site: { id: 's1', status: 'live', edition: 'presence', template_slug: 'business-classic', last_published_at: '2026-07-01T00:00:00Z' }, identity: { business_name: 'Marlow’s Kitchen' }, location: { timezone: 'America/Los_Angeles' }, voice: {} } },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/health': { data: {} }, '/media': { data: [] }, '/settings': { data: { blocks: [], section_meta: {}, pages: [] } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/dev/customization': { data: { theme_tokens: {}, font_library: [] } } } as never });
  await page.route('**/functions/v1/presence/posts**', (r: Route) => {
    const m = r.request().method(), body = m === 'GET' ? null : r.request().postDataJSON() as Post;
    if (body) { sent.push(body); Object.assign(row, body); }
    return r.fulfill({ status: m === 'POST' ? 201 : 200, contentType: 'application/json', body: JSON.stringify({ data: m === 'GET' ? [] : row }) });
  });
  await page.goto('/presence.html#updates');
  await expect(page.locator('#view-updates')).toBeVisible();
  await page.locator('#btnAddPost').click();
  await expect(page.locator('.bs-body')).toBeVisible();
  return sent;
}
const settings = async (page: Page) => { const card = page.locator('.bs-card'); if (!(await card.isVisible())) await page.locator('.bs-tools .bs-set').click(); await expect(card).toBeVisible(); return card; };
const done = async (page: Page) => { if (page.viewportSize()!.width <= 900) await page.locator('.bs-card [data-k="hide"]').click(); };

test.describe('a post’s tags and address (builder item 970)', () => {
  test('every letter typed in the tags is saved @touch', async ({ page }) => {
    const sent = await openPost(page), card = await settings(page);
    await card.getByLabel('Tags').fill("Café, piñata party, Ծննդյան տոն, 생일 파티, Mother's Day, food & drink");
    await card.getByLabel('Tags').blur();
    await expect.poll(() => sent.findLast((b) => b.tags)?.tags).toEqual(['café', 'piñata party', 'ծննդյան տոն', '생일 파티', 'mother’s day', 'food & drink']);
  });

  test('a title in Armenian leaves the post’s first address and says to type one; one with accents makes its own', async ({ page }) => {
    const sent = await openPost(page), first = String(sent[0].slug), title = page.locator('.bs-title');
    expect(first).toMatch(/^post-/);
    await title.fill('Łódź y Ñandú');
    let card = await settings(page);
    await expect(card.getByLabel('Web address')).toHaveValue('lodz-y-nandu');
    await expect(card).toContainText('Set from the title when it first goes live');
    await done(page);
    await title.fill('Նոր Տարի 2026');
    card = await settings(page);
    await expect(card.getByLabel('Web address')).toHaveValue(first);   // not "2026", and not the title before it
    await expect(card).toContainText('The title has no letters from a to z, so type a short address here');
    await card.getByLabel('Web address').fill('Նոր Տարի');
    await card.getByLabel('Web address').blur();
    await expect(toast(page)).toContainText('This post keeps the one it has');
    await expect(card.getByLabel('Web address')).toHaveValue(first);
    await card.getByLabel('Web address').fill('Nor Tari');
    await card.getByLabel('Web address').blur();
    await expect.poll(() => sent.findLast((b) => b.slug)?.slug).toBe('nor-tari');
  });
});
