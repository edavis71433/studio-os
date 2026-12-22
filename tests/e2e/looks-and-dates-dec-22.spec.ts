import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp } from './helpers/app';
import { pinClock } from './helpers/clock';
import { bookingScript, BOOKING_FILES, BOOKING_MONTH_PATH } from '../../supabase/functions/presence/lib/site_send';

// Small faults seen on the live site, Dec 21 and 22 2026 (builder items 872 and 959 to 967, 873, 920).

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });

// A browser sends "change" at each digit of a year, so 12242026 passes through the years 0002, 0020 and 0202.
// A box that acts on the first of them saves the wrong day, or goes away with the rest untyped.
test.describe('builder 872: a date typed by hand', () => {
  test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await pinClock(page, '2026-12-01T18:00:00Z');
  });
  const typed = async (page: Page, digits: string) => { await page.keyboard.type(digits, { delay: 40 }); };

  test('Prospects: a day to call back makes one to-do, on that day; typing over it moves it once', async ({ page }) => {
    const P1 = '11111111-1111-4111-8111-111111111111', tasks: any[] = [], moved: any[] = [];
    await installApp(page);
    await page.route('**/functions/v1/presence/sales/prospects**', (route: Route) => route.fulfill(json(200, { data: route.request().method() === 'GET' ? [{
      id: P1, business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', website: null, address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'no_website', score: 95,
      status: 'New', search_query: 'barbers in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', health_word: 'No website',
    }] : {} })));
    await page.route('**/functions/v1/presence/sales/tasks', (route: Route) => { tasks.push(route.request().postDataJSON()); return route.fulfill(json(201, { data: { id: 't1' } })); });
    await page.route('**/functions/v1/presence/sales/deal-tasks/t1', (route: Route) => { moved.push(route.request().postDataJSON()); return route.fulfill(json(200, { data: { id: 't1' } })); });
    await page.goto('/prospects.html');
    const box = page.locator('[data-pcb]').first();
    await box.focus();
    await typed(page, '12242026');
    await expect.poll(() => tasks.map((t) => t.due_date)).toEqual(['2026-12-24']);
    await expect(page.locator('.dds-toast, #toast').last()).toContainText('On your To-dos for Thu, Dec 24');
    // typed over a day the box holds, the first digit alone is a day in January, long past
    await box.evaluate((b: HTMLInputElement) => { b.value = '2026-12-24'; });
    await box.focus();
    await typed(page, '12282026');
    await expect(page.locator('.dds-toast, #toast').last()).toContainText('On your To-dos for Mon, Dec 28');
    expect(moved.map((t) => t.due_date)).toEqual(['2026-12-28']);
  });

  test('a to-do: a year typed as two digits is this century’s, saved with Enter', async ({ page }) => {
    const saved: any[] = [];
    await installApp(page);
    await page.route((u) => u.pathname.endsWith('/functions/v1/presence/sales/tasks'), (route: Route) => route.fulfill(json(200, { data: { items: [{ kind: 'deal_task', id: 't1', title: 'Call Ivy', due: '2026-12-04', for: 'me', context: 'Your own to-do', href: '/todos.html', parent_id: null }], done: [], now: 0 } })));
    await page.route('**/functions/v1/presence/sales/deal-tasks/t1', (route: Route) => { saved.push(route.request().postDataJSON()); return route.fulfill(json(200, { data: { id: 't1' } })); });
    await page.goto('/todos.html');
    await page.locator('[data-edit]').first().click();
    await page.locator('#te-d').focus();
    await typed(page, '122426');
    await page.keyboard.press('Enter');
    await expect.poll(() => saved.map((t) => t.due_date)).toEqual(['2026-12-24']);
  });

  test('changing a booking: only the day typed is looked up', async ({ page }) => {
    const T = 'b1000000-0000-4000-8000-000000000001.' + 'a'.repeat(32), asked: string[] = [];
    const MANAGE = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage';
    await page.route(`${MANAGE}?**`, (route) => route.fulfill(json(200, { data: { business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Dec 8 at 10:00 AM', status: 'confirmed', state: 'open', can_move: true, date: '2026-12-08', today: '2026-12-01', max_days_ahead: 60, duration_min: 60 } })));
    await page.route(`${MANAGE}/slots?**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { date: d, slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.goto(`/booking.html?t=${T}`);
    await page.getByRole('button', { name: 'Pick another time' }).click();
    await page.getByLabel('Day').focus();
    await typed(page, '12242026');
    await expect(page.getByRole('button', { name: '9:00 AM' })).toBeVisible();
    expect(asked).toEqual(['2026-12-24']);
  });

  test('the booking window on a site: the date box stays until the day is typed', async ({ page }) => {
    const SITE = 'https://shop.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000001', asked: string[] = [];
    await page.route(`${BK}/types`, (route) => route.fulfill(json(200, { data: { enabled: true, timezone: 'UTC', today: '2026-12-01', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000001', name: 'Haircut', duration_min: 30, description: '' }] } })));
    await page.route(`${BK}/ticket`, (route) => route.fulfill(json(200, { data: { ticket: 't' } })));
    await page.route(`${BK}/slots?**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book</title></head><body><main id="main"><h1>Book</h1><section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"></div></div></section>${bookingScript()}</main></body></html>` }));
    for (const [path, body] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => (path === BOOKING_MONTH_PATH ? route.abort('connectionrefused') : route.fulfill({ status: 200, contentType: 'text/javascript', body })));
    await page.goto(`${SITE}/contact/`);
    await page.getByRole('button', { name: /Haircut/ }).click();
    await page.locator('.bk-date').focus();
    await typed(page, '12242026');
    await expect(page.locator('.bk-slot')).toHaveText(['9:00 AM']);
    expect(asked).toEqual(['2026-12-24']);
  });

  test('the client portal: only the day typed is looked up', async ({ page }) => {
    const SITE = 'cccccccc-3333-4333-8333-cccccccccccc', PID = '11111111-1111-4111-8111-111111111111', asked: string[] = [];
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: SITE }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } } } },
      '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
      [`/client/projects/${PID}/messages`]: { data: [] },
      '/client/book': { data: { site_id: SITE, open: true } },
      [`/book/${SITE}/types`]: { data: { enabled: true, timezone: 'America/Los_Angeles', today: '2026-12-01', max_days_ahead: 30, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30 }] } },
    } });
    await page.route(`**/functions/v1/presence/book/${SITE}/days**`, (route) => route.fulfill(json(500, { error: 'boom' })));
    await page.route(`**/functions/v1/presence/book/${SITE}/slots**`, (route) => { const d = new URL(route.request().url()).searchParams.get('date') || ''; asked.push(d); return route.fulfill(json(200, { data: { slots: [`${d}T13:15`] } })); });
    await page.goto('/client.html#messages');
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('#bk-slots').getByRole('button')).toHaveText(['1:15 PM']);
    await page.locator('#bk-date').focus();
    await typed(page, '12242026');
    await expect.poll(() => asked.at(-1)).toBe('2026-12-24');
    expect(asked.filter((d) => !d.startsWith('2026-'))).toEqual([]);
  });
});
