import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, STUDIO_NAV, STUDIO_LEVEL_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';
import { galleryPayload } from '../../supabase/functions/presence/lib/design_gallery.ts';

// Simpler workflows in the editor, from the hands-on test of Nov 30 2026. Every name below is made up.
//   566 the ready card offers the two things that held up a first publish (an address or "we go to
//       our customers", and hours), so the first publish can follow the first draft
//   567 Bookings offers the site's own services as booking services, filled in
//   571 the Forms panel's help on fields is folded behind one "How fields work" link
//   572 Publish later has a day box and a time box, and says it goes within 15 minutes
test.beforeEach(async ({ page }) => { await pinClock(page, '2026-11-30T18:00:00Z'); });
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify({ data }) });
const toast = (page: Page, text: string) => page.locator('.dds-toast, .toast').filter({ hasText: text }).first();

// ── 566: the ready card ──────────────────────────────────────────────────────
const TEMPLATES = [['atelier', 'Atelier'], ['aurora', 'Aurora'], ['business-classic', 'Business Classic'], ['editorial', 'Editorial'],
  ['harbor', 'Harbor'], ['meadow', 'Meadow'], ['restaurant-classic', 'Restaurant Classic'], ['slate', 'Slate']].map(([slug, name]) => ({ slug, name }));
const SITES_NAV = [STUDIO_LEVEL_NAV[0], { key: 'sites', label: 'Sites', items: [{ key: 'sites', label: 'Sites', href: '/sites.html' }] }, ...STUDIO_LEVEL_NAV.slice(1)];
const studioContext = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'agency', edition_name: 'Agency', edition_features: ALL_FEATURES, is_agency: true, is_operator: false,
  sees_full_workspace: true, is_client_portal: false, capabilities: ['edit', 'publish', 'invite', 'configure', 'view_all'], landing: '/agency.html', attention_count: 0, nav: SITES_NAV, plan_key: 'agency', upsell: null } };
const BLOCK = (field: string, message: string) => ({ field, message });

test.describe('the ready card offers what holds up the first publish (item 566)', () => {
  test('address and hours, each one press on the card; then the way to publish', async ({ page }) => {
    await installApp(page, { api: {
      '/portal/context': studioContext,
      '/agency/sites': { data: [], partial: false, can_open: true, can_pin: true, can_duplicate: true, can_create: true, can_trash: true, trash: [], trash_days: 90, room: { used: 0, limit: 25, full: false } },
      '/agency/needs-you': { data: { rows: [], more: 0, rest: [], total: 0, empty_line: '', partial: false, own_site: true, next_by_site: {}, next_by_client: {} } },
      '/agency/designs': { data: galleryPayload(TEMPLATES) }, '/agency/kits': { data: [] },
    } as never });
    let blockers = [BLOCK('location.address_line1', 'Your street address is required before publishing.'), BLOCK('location.city', 'Your city is required before publishing.'), BLOCK('location.hours', 'Hours must cover all seven days.')];
    const puts: Array<{ body: any; scope: string | null }> = [];
    await page.route(/\/functions\/v1\/presence\/agency\/sites$/, (route: Route) => route.request().method() !== 'POST' ? route.fallback()
      : route.fulfill(json({ site_id: 's-made', client_id: 'c-made', name: 'Greenleaf Gardens', kit: null, look: null, industry: null }, 201)));
    await page.route('**/functions/v1/presence/changes**', (route: Route) => route.fulfill(json({ count: 1, first_publish: true, changes: [], blockers: blockers.length, warnings: 0, blocker_list: blockers, draft_hash: 'h' })));
    await page.route('**/functions/v1/presence/location', (route: Route) => {
      const body = route.request().postDataJSON();
      puts.push({ body, scope: route.request().headers()['x-dds-scope-site'] || null });
      if ('goes_to_customers' in body) blockers = blockers.filter((b) => !/address_line1|city/.test(b.field));
      if ('hours' in body) blockers = blockers.filter((b) => b.field !== 'location.hours');
      return route.fulfill(json({ ok: true }));
    });
    await page.goto('/sites.html');
    await page.getByRole('button', { name: '+ New site' }).first().click();
    const dlg = page.locator('#newDlg');
    await dlg.locator('#new-biz').fill('Greenleaf Gardens');
    await dlg.locator('#new-submit').click();
    const card = dlg.locator('#new-golive');
    await expect(card).toContainText('Before its first publish');
    await expect(card).toContainText('Say where the business is: a street address, or that it goes to its customers.');
    await card.getByRole('button', { name: 'We go to our customers' }).click();
    await expect(toast(page, 'It goes to its customers')).toBeVisible();
    await expect(card.getByRole('button', { name: 'We go to our customers' })).toHaveCount(0);
    await card.getByRole('button', { name: 'Use typical hours: Monday to Friday, 9 to 5' }).click();
    await expect(card).toContainText('Nothing stands in the way of its first publish.');
    await expect(card.getByRole('link', { name: 'Look it over and publish' })).toHaveAttribute('href', '/presence.html?client=s-made#publish');
    expect(puts.map((p) => p.scope)).toEqual(['s-made', 's-made']);
    expect(puts[0].body).toEqual({ goes_to_customers: true });
    const hours = puts[1].body.hours;
    expect(hours.map((d: any) => [d.day, d.closed])).toEqual([['mon', false], ['tue', false], ['wed', false], ['thu', false], ['fri', false], ['sat', true], ['sun', true]]);
    expect(hours[0].intervals).toEqual([{ open: '09:00', close: '17:00' }]);
  });
});

// ── the editor's own reads, shared by 567, 571 and 572 ───────────────────────
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/presence.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const EDITOR = {
  '/portal/context': CTX,
  '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Greenleaf Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
  '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
  '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
  '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'x' }], blockers: 0, warnings: 0, draft_hash: 'h' } },
  '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
  '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
  '/offerings': { data: [
    { id: 'o1', name: 'Yard check-up visit', category: '', price_text: '$75', description: 'We walk the yard with you.', is_visible: true, sort_order: 0 },
    { id: 'o2', name: 'Lawn care and mowing', category: '', price_text: '$45–$90', description: '', is_visible: true, sort_order: 1 },
    { id: 'o3', name: 'Tree trimming', category: '', price_text: 'From $120', description: '', is_visible: true, sort_order: 2 },
  ] },
  '/bookings/settings': { data: { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false } } },
  '/bookings/types': { data: { types: [{ id: 't1', name: 'Tree trimming', duration_min: 90, price_cents: 12000, price_text: '$120', active: true }] } },
  '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0 } },
};

// ── 567: booking services from the site's services ───────────────────────────
// Builder item 740 (round ten): a service of the site's own list is made bookable through its one link,
// PUT /offerings/:id/booking, never as a second, unlinked copy; a database before 0633 makes the copy as before.
async function bookingWrites(page: Page, { before0633 = false } = {}) {
  const w = { puts: [] as Array<{ id: string; body: any }>, patches: [] as any[], posts: [] as any[] };
  await page.route(/\/functions\/v1\/presence\/offerings\/[a-z0-9-]+\/booking$/, (route: Route) => {
    const id = new URL(route.request().url()).pathname.split('/').slice(-2)[0], b = route.request().postDataJSON();
    w.puts.push({ id, body: b });
    if (before0633) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', message: 'This needs one database step first.' }) });
    const name = (EDITOR['/offerings'].data as Array<{ id: string; name: string }>).find((o) => o.id === id)!.name;
    return route.fulfill(json({ offering_id: id, type: { id: 'tb-' + id, offering_id: id, name, duration_min: b.duration_min, price_cents: b.price_cents ?? null, active: true, sort_order: 4 }, future: 0 }, 201));
  });
  await page.route(/\/functions\/v1\/presence\/bookings\/types\/tb-[a-z0-9]+$/, (route: Route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    w.patches.push(route.request().postDataJSON());
    return route.fulfill(json({}));
  });
  await page.route('**/functions/v1/presence/bookings/types', (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const b = route.request().postDataJSON(); w.posts.push(b);
    return route.fulfill(json({ id: 'new-' + w.posts.length, ...b }, 201));
  });
  return w;
}
test.describe('Bookings offers the site’s own services (item 567)', () => {
  test('each service not yet bookable, filled in with 60 minutes to check; one at a time or all at once', async ({ page }) => {
    await installApp(page, { api: EDITOR as never });
    const w = await bookingWrites(page);
    await page.goto('/presence.html#bookings');
    const offer = page.locator('#bkFromSite');
    await expect(offer).toContainText('Your site already lists these services.');
    await expect(offer.locator('.bk-from')).toHaveCount(2);   // Tree trimming is bookable already
    await expect(offer.locator('.bk-from').first()).toContainText('Yard check-up visit');
    await offer.getByRole('button', { name: 'Use Yard check-up visit as a booking service' }).click();
    const form = page.locator('#view-bookings .bk-sform');
    await expect(form.locator('input[placeholder="Service name (e.g. Consultation)"]')).toHaveValue('Yard check-up visit');
    await expect(form.locator('input[type="number"]')).toHaveValue('60');
    await expect(form.locator('input[placeholder^="Price"]')).toHaveValue('75');
    await form.getByRole('button', { name: 'Add service' }).click();
    await expect.poll(() => w.patches.length).toBe(1);
    expect(w.puts).toEqual([{ id: 'o1', body: { bookable: true, duration_min: 60, price_cents: 7500 } }]);
    // its description rides on the booking service it got, which keeps the service's place in the order
    expect(w.patches[0]).toEqual({ description: 'We walk the yard with you.', name: 'Yard check-up visit', duration_min: 60, sort_order: 4, price_cents: 7500 });
    expect(w.posts).toEqual([]);
  });
  test('Add them all: every one at 60 minutes, a price only where the service has one amount', async ({ page }) => {
    await installApp(page, { api: EDITOR as never });
    const w = await bookingWrites(page);
    await page.goto('/presence.html#bookings');
    await page.locator('#bkFromSite').getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect(toast(page, '2 services added at 60 minutes each.')).toBeVisible();
    expect(w.puts).toEqual([
      { id: 'o1', body: { bookable: true, duration_min: 60, price_cents: 7500 } },
      { id: 'o2', body: { bookable: true, duration_min: 60 } },
    ]);
    expect(w.posts).toEqual([]);
  });
  test('a database before 0633: each one is made as its own booking service, as before', async ({ page }) => {
    await installApp(page, { api: EDITOR as never });
    const w = await bookingWrites(page, { before0633: true });
    await page.goto('/presence.html#bookings');
    await page.locator('#bkFromSite').getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect(toast(page, '2 services added at 60 minutes each.')).toBeVisible();
    expect(w.posts).toEqual([
      { name: 'Yard check-up visit', duration_min: 60, description: 'We walk the yard with you.', price_cents: 7500 },
      { name: 'Lawn care and mowing', duration_min: 60, description: '' },
    ]);
  });
});

// ── 571: the Forms panel's help on fields ────────────────────────────────────
const FORM = (id: string, title: string) => ({ type: 'form', id, title, kind: 'contact', fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }], rules: [] });
test.describe('the Forms panel says how fields work once, folded (item 571)', () => {
  test.skip(({ viewport }) => !!viewport && viewport.width <= 760, 'phone: the Forms card opens another way');
  test('one "How fields work" link for two forms, shut until asked, and it stays as left', async ({ page }) => {
    await installApp(page, { api: { ...EDITOR, '/settings': { data: { blocks: [FORM('contact', 'Get in touch'), FORM('quote', 'Ask for a quote')], section_meta: { blocks: [], pages: {} }, pages: [] } } } as never });
    await page.route('**/functions/v1/presence/preview**', (route: Route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body><main id="main"><h1>Greenleaf</h1></main></body></html>' }));
    await page.goto('/presence.html#design');
    await expect(page.locator('html')).toHaveClass(/dc-edit/);
    await page.locator('#btnTrayOpen').click();
    await page.locator('.tray-more').getByRole('button', { name: 'Forms' }).click();
    const card = page.locator('#formsCard');
    await expect(card).toBeVisible();
    await expect(card.locator('details.ff-help')).toHaveCount(1);
    await expect(card.getByText('Reorder fields with ↑ ↓.')).toBeHidden();
    await card.locator('details.ff-help > summary').click();
    await expect(card.getByText(/^Reorder fields with ↑ ↓\./)).toBeVisible();
    // a change to a form draws the card again: the help stays open
    await card.locator('input[placeholder="Form title"]').first().fill('Say hello');
    await card.locator('input[placeholder="Form title"]').first().press('Tab');
    await expect(card.locator('details.ff-help')).toHaveJSProperty('open', true);
  });
});

// ── 572: Publish later, a day and a time ─────────────────────────────────────
test.describe('Publish later has a day box and a time box (item 572)', () => {
  test('the day and the time are their own boxes, the panel says within 15 minutes, and the time sent is the one picked', async ({ page }) => {
    await installApp(page, { api: { ...EDITOR, '/changes': { data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'Your hours changed.' }], blockers: 0, warnings: 0, draft_hash: 'h' } } } as never });
    const sent: any[] = [];
    await page.route('**/functions/v1/presence/schedule', (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent.push(route.request().postDataJSON());
      return route.fulfill(json({ id: 'sc1', ok: true }, 201));
    });
    await page.goto('/presence.html#publish');
    const rit = page.locator('#ritualWrap');
    await expect(rit.getByLabel('Publish day')).toHaveAttribute('type', 'date');
    await expect(rit.getByLabel('Publish time')).toHaveAttribute('type', 'time');
    await expect(rit.getByRole('group', { name: 'Publish these changes at' })).toBeVisible();
    await expect(rit.locator('#schedWhen')).toHaveText('By your own clock. It goes out within 15 minutes of the time you pick, even if nobody is signed in.');
    await rit.getByLabel('Publish day').fill('2026-12-02');
    await rit.getByLabel('Publish time').fill('23:10');
    await rit.getByRole('button', { name: 'Schedule it' }).click();
    await expect(toast(page, 'Scheduled. It publishes within 15 minutes of the time you picked.')).toBeVisible();
    expect(sent.map((b) => [b.kind, b.scheduled_for])).toEqual([['publish', '2026-12-02T23:10:00.000Z']]);   // the suite's browsers run in UTC
  });
});
