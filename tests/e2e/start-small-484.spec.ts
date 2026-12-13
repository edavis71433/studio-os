import { test, expect, Page, Route } from '@playwright/test';
import { installApp, STUDIO_NAV, ALL_FEATURES, pointAt, pressButton } from './helpers/app';

// Builder item 484, two small things at the start of a site.
// 1. Add a customer had two boxes, "Email (or a phone)" beside "Phone (optional)". Now one box takes an
//    email or a phone, and says which it couldn't read.
// 2. The photo the home page opens with could be changed only through Files, a photo's menu and "Set as
//    hero image": about eight presses of guessing. Now the opening has "Change photo" on its own toolbar
//    (and its right-click menu), opening the same chooser as the #cover door (item 454).

const HOME_API = {
  '/studio/customers': { data: [] },
};

test.describe('Add a customer: one Email or phone box (builder item 484)', () => {
  async function open(page: Page) {
    const sent: Array<Record<string, unknown>> = [];
    await installApp(page, { api: { ...HOME_API,
      '/sales/people/check': { data: { matches: [] } },
      'POST /sales/customers': (b: Record<string, unknown>) => { sent.push(b); return { data: { mode: 'save', saved: true, created: true, client_id: 'c4840000-0000-4000-8000-000000000484', email: b.email || '' } }; },
    } });
    await page.goto('/customers.html');
    await page.locator('#addCust').first().click();
    await expect(page.locator('#custDlg')).toBeVisible();
    return sent;
  }

  test('one box, and a phone typed in it is sent as their phone', async ({ page }) => {
    const sent = await open(page);
    const dlg = page.locator('#custDlg');
    await expect(dlg.getByLabel('Email or phone')).toBeVisible();
    await expect(dlg.locator('input[type="tel"]')).toHaveCount(0);   // no second phone box
    await expect(dlg.locator('#cu-phone')).toHaveCount(0);
    await page.locator('#cu-name').fill('Ray Plumb');
    await page.locator('#cu-email').fill('(818) 555-0184');
    await page.locator('#cu-submit').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ mode: 'connect', save: true, name: 'Ray Plumb', phone: '(818) 555-0184' });
  });

  test('an email in the same box is sent as their email', async ({ page }) => {
    const sent = await open(page);
    await page.locator('#cu-email').fill('ray@plumb.example');
    await page.locator('#cu-submit').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ mode: 'connect', save: true, email: 'ray@plumb.example' });
  });

  test('what is neither is refused with words saying why, and nothing is sent', async ({ page }) => {
    const sent = await open(page);
    await page.locator('#cu-name').fill('Ray Plumb');
    await page.locator('#cu-email').fill('ray@');
    await page.locator('#cu-submit').click();
    await expect(page.locator('body')).toContainText('Check their email: it should look like name@example.com.');
    await expect(page.locator('#cu-email')).toBeFocused();
    await page.locator('#cu-email').fill('555');
    await page.locator('#cu-submit').click();
    await expect(page.locator('body')).toContainText('Enter their email, or a phone number with its area code.');
    expect(sent).toEqual([]);
  });
});

// ── 2. Change photo on the opening ──
const HEALTH = { data: { state: 'healthy', sentence: 'Your website is ready.', detail: '', first_run: false, facts: { website: { state: 'draft', label: 'Not live yet', detail: '' }, draft: { state: 'clean', label: 'Up to date', detail: '' }, last_publish: { label: 'Never', detail: '' }, domain: { label: 'x.example', state: 'ok', detail: '' } } } };
const SITE = { id: 's1', edition: 'presence', status: 'ready', template_slug: 'harbor', template_version: 1, custom_domain: null, last_published_at: null };
const PHOTO = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0484';
const TINY = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#888"/></svg>');
const ctx = { data: {
  site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES,
  is_agency: false, is_operator: false, scope: null, sees_full_workspace: true,
  capabilities: ['edit', 'publish', 'invite', 'configure', 'delete', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null,
} };
// sections with room to point at, as on a real page (a short one sits under the opening's toolbar on a phone)
const page_ = (withPhoto: boolean) => '<!doctype html><html><head><title>Copper Line</title><style>main>section{padding:48px 24px;min-height:360px}</style></head><body><main id="main">'
  + `<section class="hero" data-dds-core="hero" data-dds-movable>${withPhoto ? `<img src="${TINY}" alt="" width="1200" height="700">` : ''}<h1 data-pr="identity.business_name">Copper Line</h1><p class="tagline" data-pr="identity.tagline">Same-day repairs</p></section>`
  + '<section class="about" data-dds-core="about" data-dds-movable><h2>About us</h2><p>Words.</p></section>'
  + '</main></body></html>';

async function editor(page: Page, withPhoto: boolean) {
  await installApp(page, { api: {
    '/site': { data: { site: SITE, identity: { business_name: 'Copper Line' }, location: {} } },
    '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/notes': { data: [] }, '/moments': { data: [] },
    '/media': { data: [{ id: PHOTO, alt_text: 'A plumber under a sink', mime: 'image/jpeg', thumb: TINY, used_by: [] }] },
    '/health': HEALTH, '/settings': { data: { industry_key: 'plumber' } },
    '/changes': { data: { count: 0, first_publish: true, changes: [], blockers: 0, warnings: 0, warning_list: [], draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: {}, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] }, '/redirects': { data: [] }, '/publishes': { data: [] },
    '/page-locks': { data: { ids: [], ready: true } },
    '/portal/context': ctx,
  } });
  const puts: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fallback();
    const path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    const body = req.postData() ? req.postDataJSON() : null;
    if (path === '/settings') puts.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { industry_key: 'plumber', ...(body || {}) } }) });
  });
  await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: page_(withPhoto) }));
  await page.addInitScript(() => { try { localStorage.setItem('dds-hints', JSON.stringify({ 'edit-tap': 1, 'edit-doubleclick': 1, 'publish-atomic': 1 })); } catch { /* storage may be denied */ } });
  await page.goto('/presence.html#design');
  const frame = page.frameLocator('#designPreview');
  await frame.locator('section[data-dds-core="hero"] h1').waitFor();
  await expect(frame.locator('#dds-dc-bar')).toBeAttached();
  return { puts, frame };
}

test.describe('Change photo on the opening itself (builder item 484)', () => {
  test('the opening’s toolbar has Change photo, which opens the chooser and saves the photo it opens with', async ({ page }) => {
    const { puts, frame } = await editor(page, true);
    await pointAt(frame.locator('section[data-dds-core="hero"]'));
    const change = frame.locator('#dds-dc-bar button[aria-label="Change the photo your home page opens with"]');
    await expect(change).toBeVisible();
    await expect(change).toContainText('Change photo');
    await pressButton(change);
    await expect(page.locator('#pickerScrim')).toBeVisible();
    await expect(page.locator('#pickTitle')).toHaveText('Choose a photograph');
    await page.locator('#pickerGrid .mcell').first().click();
    await expect.poll(() => puts.some((b) => b && b.cover_media_id === PHOTO)).toBe(true);
    await expect(page.locator('body')).toContainText('That photo now opens your home page. Publish to show it on your live site.');
  });

  test('another section has no Change photo, and an opening of words only has none either', async ({ page }) => {
    const { frame } = await editor(page, false);
    await pointAt(frame.locator('section[data-dds-core="hero"]'));
    await expect(frame.locator('#dds-dc-bar button[aria-label="Edit this section"]')).toBeVisible();
    await expect(frame.locator('#dds-dc-bar button[aria-label="Change the photo your home page opens with"]')).toHaveCount(0);
    await pointAt(frame.locator('section[data-dds-core="about"]'));
    await expect(frame.locator('#dds-dc-bar button[aria-label="Change the photo your home page opens with"]')).toHaveCount(0);
  });

  test('a right-click on the opening offers Change photo too', async ({ page }) => {
    test.skip(!!test.info().project.use.hasTouch, 'a right-click is the mouse’s');
    const { frame } = await editor(page, true);
    await frame.locator('section[data-dds-core="hero"] h1').click({ button: 'right' });
    const item = frame.locator('#dds-dc-ctx').getByRole('menuitem', { name: /Change photo/ });
    await expect(item).toBeVisible();
    await item.click();
    await expect(page.locator('#pickerScrim')).toBeVisible();
  });
});
