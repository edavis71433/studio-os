import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, settled } from './helpers/app';

// Builder item 1191: the footer's social links, the words for Google and the Instagram Follow button read the site's
// social links, and no page wrote them. Business details has a box for each network now (social-links.js).
const IDENTITY = { business_name: 'Marlow’s Kitchen', description: 'Hello', phone: '555-0100' };
const FIELDS = ['business_name', 'tagline', 'description', 'phone', 'email', 'story', 'service_area', 'booking_url', 'ordering_url', 'social', 'seo_title', 'seo_description', 'short_description'];
const NETWORKS = ['Instagram', 'Facebook', 'LinkedIn', 'X', 'YouTube', 'TikTok', 'Yelp', 'Google Maps'];
type Save = { path: string; body: any };
async function mount(page: Page, opts: { social?: unknown; fields?: string[]; edition?: string; settings?: Record<string, unknown>; refuse?: unknown; fails?: number } = {}): Promise<Save[]> {
  let identity: Record<string, unknown> = { ...IDENTITY, social: opts.social ?? null };
  const saves: Save[] = []; let fails = opts.fails || 0;
  const site = () => ({ data: { site: { id: 's1', edition: opts.edition || 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity, identity_fields: opts.fields || FIELDS, location: { city: 'Burbank' }, limits: {} } });
  await installApp(page, { api: {
    '/site': site(), '/settings': { data: { industry_key: 'restaurant', blocks: [], pages: [], section_meta: { blocks: [], pages: {} }, ...opts.settings } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'x' }], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV } },
  } });
  await page.route((u) => /\/functions\/v1\/presence\/(identity|site)$/.test(u.pathname), (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (path === '/site' && req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...site(), parts: {} }) });
    if (path !== '/identity' || req.method() !== 'PUT') return route.fallback();
    const body = req.postDataJSON(); saves.push({ path, body });
    if (fails > 0) { fails--; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'busy', message: 'That didn’t save. Try again in a moment.' }) }); }
    if (opts.refuse) return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify(opts.refuse) });
    identity = { ...identity, ...body };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: identity }) });
  });
  await page.goto('/presence.html#business');
  return saves;
}
const box = (page: Page, name: string) => page.locator('#bizSocial').getByRole('textbox', { name, exact: true });
const under = (page: Page, key: string) => page.locator(`#err-soc-${key}`);

test.describe('Social links in Business details (item 1191)', () => {
  test('a box for each network; a name or a bare address becomes the link, and the others go along untouched @layout', async ({ page }) => {
    const saves = await mount(page, { social: { yelp: 'https://www.yelp.com/biz/marlows' } });
    await expect(page.locator('#bizSocial label')).toHaveText(NETWORKS);
    await expect(box(page, 'Yelp')).toHaveValue('https://www.yelp.com/biz/marlows');
    await expect(page.locator('#socialHint')).toHaveText('Each one you fill in shows at the foot of every page, and tells Google that page is yours.');
    await box(page, 'Instagram').fill('@marlows');
    await box(page, 'Instagram').press('Tab');
    await expect(box(page, 'Instagram')).toHaveValue('https://www.instagram.com/marlows');
    await expect.poll(() => saves.at(-1)?.body).toEqual({ social: { instagram: 'https://www.instagram.com/marlows', yelp: 'https://www.yelp.com/biz/marlows' } });
    await box(page, 'Facebook').fill('facebook.com/marlows');
    await box(page, 'Facebook').press('Tab');
    await expect.poll(() => saves.at(-1)?.body.social.facebook).toBe('https://facebook.com/marlows');
    expect(Object.keys(saves.at(-1)!.body.social).sort()).toEqual(['facebook', 'instagram', 'yelp']);
    for (const n of ['Instagram', 'Facebook', 'Yelp']) expect(await box(page, n).evaluate((b: HTMLInputElement) => b.scrollWidth - b.clientWidth), `${n}: the whole address shows, on a phone too`).toBeLessThan(2);
    // nothing sticks out of its card, on any size
    const card = (await page.locator('#bizSocial').boundingBox())!;
    for (const n of NETWORKS) { const b = (await box(page, n).boundingBox())!; expect(b.x).toBeGreaterThan(card.x); expect(b.x + b.width).toBeLessThanOrEqual(card.x + card.width); }
  });

  test('something that isn’t an address is said under its box and never saved; the rest still saves', async ({ page }) => {
    const saves = await mount(page, { social: { instagram: 'https://www.instagram.com/marlows' } });
    await box(page, 'Instagram').fill('my page');
    await box(page, 'Instagram').press('Tab');
    await expect(under(page, 'instagram')).toHaveText('Type your name on Instagram, like @yourname, or the page’s whole address, like https://www.instagram.com/yourname.');
    await expect(box(page, 'Instagram')).toHaveAttribute('aria-invalid', 'true');
    await expect(box(page, 'Instagram')).toHaveAttribute('aria-describedby', 'err-soc-instagram');
    await box(page, 'Yelp').fill('marlows');
    await box(page, 'Yelp').press('Tab');
    await expect(under(page, 'yelp')).toHaveText('Use the page’s whole address. It starts with https://.');
    await box(page, 'X').fill('x.com/marlows');
    await box(page, 'X').press('Tab');
    // what was saved for Instagram stays, as its box holds no address yet
    await expect.poll(() => saves.map((s) => s.body)).toEqual([{ social: { instagram: 'https://www.instagram.com/marlows', x: 'https://x.com/marlows' } }]);
    await expect(page.locator('#save-social')).toHaveText('Unsaved changes');
    await box(page, 'Instagram').fill('');
    await box(page, 'Yelp').fill('');
    await box(page, 'Yelp').press('Tab');
    await expect.poll(() => saves.at(-1)?.body).toEqual({ social: { x: 'https://x.com/marlows' } });   // an emptied box takes its link off
    await expect(under(page, 'instagram')).toBeHidden();
  });

  test('a link to somewhere else is saved, and its box says where it goes', async ({ page }) => {
    const saves = await mount(page);
    await box(page, 'Instagram').fill('https://www.facebook.com/marlows');
    await box(page, 'Instagram').press('Tab');
    await expect(under(page, 'instagram')).toHaveText('This goes to facebook.com, and your footer will call it Instagram.');
    await expect(box(page, 'Instagram')).not.toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => saves.at(-1)?.body.social).toEqual({ instagram: 'https://www.facebook.com/marlows' });
  });

  test('Undo takes a link back, in its box and on the site', async ({ page }) => {
    const saves = await mount(page, { social: { x: 'https://x.com/marlows' } });
    await box(page, 'X').fill('https://x.com/other');
    await box(page, 'X').press('Tab');
    await expect.poll(() => saves.length).toBe(1);
    await page.locator('#btnUndoTop').click();
    await expect(page.locator('.dds-toast, #toast').filter({ hasText: 'Undone: your social links' }).first()).toBeVisible();
    await expect.poll(() => saves.at(-1)?.body).toEqual({ social: { x: 'https://x.com/marlows' } });
    await expect(box(page, 'X')).toHaveValue('https://x.com/marlows');
  });

  test('a save that fails keeps the words and goes again; one the server refuses says why under its box', async ({ page }) => {
    const saves = await mount(page, { fails: 1 });
    await box(page, 'TikTok').fill('@marlows');
    await box(page, 'TikTok').press('Tab');
    await expect(page.locator('#save-social')).toHaveText('Not saved · Try again');
    await page.locator('#save-social').click();
    await expect.poll(() => saves.length).toBe(2);
    expect(saves[1].body).toEqual({ social: { tiktok: 'https://www.tiktok.com/@marlows' } });
    await expect(box(page, 'TikTok')).toHaveValue('https://www.tiktok.com/@marlows');
  });

  test('the server’s own refusal is said under the box it is about', async ({ page }) => {
    await mount(page, { refuse: { error: 'validation_failed', message: 'Some fields need a second look.', fields: [{ field: 'social.yelp', message: 'Link is too long (max 500).' }] } });
    await box(page, 'Yelp').fill('https://www.yelp.com/biz/marlows');
    await box(page, 'Yelp').press('Tab');
    await expect(under(page, 'yelp')).toHaveText('Link is too long (max 500).');
    await expect(page.locator('#save-social')).toHaveText('Not saved');
  });

  test('links that couldn’t be read are shut, and a footer that doesn’t show them says so', async ({ page }) => {
    await mount(page, { fields: FIELDS.filter((f) => f !== 'social') });
    await expect(box(page, 'Instagram')).toBeDisabled();
    await expect(page.locator('#socialHint')).toHaveText('This couldn’t be read just now, so it can’t be changed here. Reload the page to change it.');
    await mount(page, { settings: { footer_social: false } });
    await page.reload();
    await expect(page.locator('#socialHint')).toHaveText('Your footer’s social links are switched off in Edit mode, so for now these only tell Google which pages are yours.');
    await settled(page);
    await expect(box(page, 'Instagram')).toBeEnabled();
  });

  test('a website on another host has no footer of ours, so it has no boxes', async ({ page }) => {
    await mount(page, { edition: 'monitor' });
    await expect(page.locator('#f-business_name')).toBeVisible();
    await expect(page.locator('#bizSocial')).toBeHidden();
  });
});
