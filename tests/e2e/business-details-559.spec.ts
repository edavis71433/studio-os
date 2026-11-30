import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 559: the editor never loaded a site's story, short description or emergency line,
// so after every reload those Business details boxes were empty while their words stayed saved;
// typing in one replaced words nobody could see, and its Undo put back an empty box. Now the
// editor's read brings them and says which details it could bring; a box it didn't bring is
// read-only, never saved and never undone (a server from before this change names none, and its
// boxes work as they always did). These reload the page and save other boxes without touching
// those three. The server's half is tests/presence/identity_read_559_test.mjs.
const SITE = { id: 's1', edition: 'presence', status: 'live', template_slug: 'harbor', template_version: 1, custom_domain: 'copper.example', last_published_at: '2026-11-08T12:00:00Z' };
const SAVED: Record<string, unknown> = {
  business_name: 'Copper Line', tagline: 'Plumbing done right', description: 'Plumbers in Glendale.', phone: '555-0100', email: '',
  story: 'We started in 2009 with one van.', service_area: 'Serving Glendale', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '',
  short_description: 'Plumbers who come to you in Glendale.', emergency_line: 'Burst pipe? Call 555-0100',
};
const ALL = ['business_name', 'tagline', 'description', 'phone', 'email', 'story', 'service_area', 'booking_url', 'ordering_url', 'social', 'seo_title', 'seo_description', 'short_description', 'emergency_line'];
const THREE = ['story', 'short_description', 'emergency_line'];
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is live and up to date.', detail: '', first_run: false, facts: { website: { state: 'live', label: 'Live', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Sun, Nov 8', detail: 'published by you' }, domain: { label: 'copper.example', state: 'ok', detail: '' } } } };
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };

// `fields`: what the server says it read (null for a server from before item 559, which said nothing)
async function mount(page: Page, identity: Record<string, unknown>, fields: string[] | null) {
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity, ...(fields ? { identity_fields: fields } : {}), location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': HEALTH, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/settings': { data: { industry_key: 'plumber' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/brand/profile': { data: null },
    '/portal/context': ctx,
  } });
  const saves: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : {};
    if (path === '/identity') saves.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: path === '/identity' ? { ...identity, ...body } : body }) });
  });
  await pinClock(page);   // the fixtures hold a last publish date
  await page.goto('/presence.html#business');
  await expect(page.locator('#f-business_name')).toHaveValue('Copper Line');
  return { saves };
}
// as mount, for a read that brought nothing: the name box stays empty
async function mountRaw(page: Page, identity: Record<string, unknown> | null, fields: string[]) {
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity, identity_fields: fields, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/health': HEALTH, '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } }, '/settings': { data: { industry_key: 'plumber' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } }, '/brand/profile': { data: null },
    '/portal/context': ctx,
  } });
  const saves: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    if (new URL(req.url()).pathname.endsWith('/identity')) saves.push(req.postData() ? req.postDataJSON() : {});
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {} }) });
  });
  await pinClock(page);
  await page.goto('/presence.html#business');
  await expect(page.locator('#view-business')).toBeVisible();
  return { saves };
}
const box = (page: Page, field: string) => page.locator(`#f-${field}`);
const hint = (page: Page, field: string) => page.locator(`#view-business [data-shows="${field}"]`);

test.describe('Business details shows every saved detail, and never saves over one it didn’t load (builder item 559)', () => {
  test('after a reload the story, short description and emergency line show their saved words; saving other boxes sends only those boxes', async ({ page }) => {
    const { saves } = await mount(page, SAVED, ALL);
    for (const f of THREE) await expect(box(page, f)).toHaveValue(String(SAVED[f]));
    for (const f of THREE) await expect(box(page, f)).not.toHaveAttribute('readonly', /.*/);
    await page.reload();
    await expect(page.locator('#f-business_name')).toHaveValue('Copper Line');
    for (const f of THREE) await expect(box(page, f)).toHaveValue(String(SAVED[f]));
    await box(page, 'tagline').fill('Drains cleared the same day');
    await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThan(0);
    await box(page, 'phone').fill('555-0199');
    await expect.poll(() => saves.some((b) => 'phone' in b), { timeout: 8000 }).toBe(true);
    expect(saves.every((b) => Object.keys(b).every((k) => k === 'tagline' || k === 'phone'))).toBe(true);
    for (const f of THREE) await expect(box(page, f)).toHaveValue(String(SAVED[f]));
  });

  test('a detail the read couldn’t bring is read-only, says why, and is never saved or undone', async ({ page }) => {
    const { emergency_line: _skip, ...before0312 } = SAVED;
    const { saves } = await mount(page, before0312, ALL.filter((f) => f !== 'emergency_line'));
    await expect(box(page, 'emergency_line')).toHaveAttribute('readonly', '');
    await expect(hint(page, 'emergency_line')).toContainText('couldn’t be read just now');
    await expect(box(page, 'story')).toHaveValue(String(SAVED.story));
    // a script or the text tools changing it still sends nothing
    await box(page, 'emergency_line').evaluate((n: HTMLInputElement) => { n.value = 'typed over'; n.dispatchEvent(new Event('input', { bubbles: true })); });
    await box(page, 'tagline').fill('Drains cleared the same day');
    await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThan(0);
    await page.waitForTimeout(900);   // past the details' 0.7 s wait, so a save of the read-only box would be in by now
    expect(saves.some((b) => 'emergency_line' in b)).toBe(false);
    // Undo takes back the tagline, and only the tagline
    const n = saves.length;
    await page.evaluate(() => (window as unknown as { dcUndo: () => void }).dcUndo());
    await expect.poll(() => saves.length, { timeout: 8000 }).toBeGreaterThan(n);
    expect(saves.slice(n)).toEqual([{ tagline: 'Plumbing done right' }]);
  });

  test('when the details couldn’t be read at all, no box can be typed over', async ({ page }) => {
    // the read failed: no details, none named (a brand-new site's empty read names them all instead)
    const { saves } = await mountRaw(page, null, []);
    for (const f of ['tagline', 'phone', ...THREE]) await expect(box(page, f)).toHaveAttribute('readonly', '');
    await expect(hint(page, 'tagline')).toContainText('couldn’t be read just now');
    expect(saves).toEqual([]);
  });

  test('a server from before this change names no details: every box works as it always did', async ({ page }) => {
    const { story: _s, short_description: _d, emergency_line: _e, ...old } = SAVED;
    await mount(page, old, null);
    for (const f of ['tagline', ...THREE]) await expect(box(page, f)).not.toHaveAttribute('readonly', /.*/);
  });
});
