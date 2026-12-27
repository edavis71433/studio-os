import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, settled, watchQuiet } from './helpers/app';
import { pinClock } from './helpers/clock';
import { bookingScript, BOOKING_FILES, BOOKING_MONTH_PATH } from '../../supabase/functions/presence/lib/site_send';

// Builder item 992, Dec 22 2026: a date typed by hand on the pages a visitor books on, and in Pipeline's small box for
// several deals. 12/24/26 got no answer at all, or was sent as the year 0026. Two digits mean this century, as on the
// studio's own pages (item 872), and a date that can't be used is said. Every date here is typed with real keys.

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const WHOLE = 'Type the whole date, with the year.';
const dayOf = (route: Route) => new URL(route.request().url()).searchParams.get('date') || '';
const typed = async (page: Page, digits: string) => { await page.keyboard.type(digits, { delay: 40 }); };

test.describe('a date typed with two digits, or left half typed (builder 992)', () => {
  test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'desktop-chromium', 'digits typed into a date box, on a computer');
    await pinClock(page, '2026-12-01T18:00:00Z');
  });

  // each opens the page with its date box in sight, and says which days it was asked for
  const changing = async (page: Page) => {
    const T = 'b1000000-0000-4000-8000-000000000001.' + 'a'.repeat(32), asked: string[] = [];
    const MANAGE = 'https://qksstlqzbhesadrrofgn.supabase.co/functions/v1/presence/book/manage';
    await page.route(`${MANAGE}?**`, (route) => route.fulfill(json(200, { data: { business: 'Marlow Salon', service: 'Haircut', when: 'Tuesday, Dec 8 at 10:00 AM', status: 'confirmed', state: 'open', can_move: true, date: '2026-12-08', today: '2026-12-01', max_days_ahead: 60, duration_min: 60 } })));
    await page.route(`${MANAGE}/slots?**`, (route) => { const d = dayOf(route); asked.push(d); return route.fulfill(json(200, { data: { date: d, slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await watchQuiet(page);
    await page.goto(`/booking.html?t=${T}`);
    await page.getByRole('button', { name: 'Pick another time' }).click();
    return { box: page.getByLabel('Day'), asked, nine: page.getByRole('button', { name: '9:00 AM' }) };
  };
  const onASite = async (page: Page) => {
    const SITE = 'https://shop.example', BK = 'https://db.example.supabase.co/functions/v1/presence/book/5e000000-0000-4000-8000-000000000001', asked: string[] = [];
    await page.route(`${BK}/types`, (route) => route.fulfill(json(200, { data: { enabled: true, timezone: 'UTC', today: '2026-12-01', max_days_ahead: 60, types: [{ id: '7e000000-0000-4000-8000-000000000001', name: 'Haircut', duration_min: 30, description: '' }] } })));
    await page.route(`${BK}/ticket`, (route) => route.fulfill(json(200, { data: { ticket: 't' } })));
    await page.route(`${BK}/slots?**`, (route) => { const d = dayOf(route); asked.push(d); return route.fulfill(json(200, { data: { slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.route(`${SITE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book</title></head><body><main id="main"><h1>Book</h1><section class="block wrap block-booking"><h2>Book online</h2><div class="booking-widget" data-book="${BK}"><div class="bk-stage" aria-live="polite"></div></div></section>${bookingScript()}</main></body></html>` }));
    for (const [path, body] of Object.entries(BOOKING_FILES)) await page.route(`${SITE}${path}`, (route) => (path === BOOKING_MONTH_PATH ? route.abort('connectionrefused') : route.fulfill({ status: 200, contentType: 'text/javascript', body })));
    await watchQuiet(page);
    await page.goto(`${SITE}/contact/`);
    await page.getByRole('button', { name: /Haircut/ }).click();
    return { box: page.locator('.bk-date'), asked, nine: page.locator('.bk-slot', { hasText: '9:00 AM' }) };
  };
  const inThePortal = async (page: Page) => {
    const SITE = 'cccccccc-3333-4333-8333-cccccccccccc', PID = '11111111-1111-4111-8111-111111111111', asked: string[] = [];
    await installApp(page, { api: {
      '/portal/context': { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ['website', 'client_portal'], is_agency: false, is_operator: false, sees_full_workspace: true, is_client_portal: false, is_managed_client: true, capabilities: ['view_all'], landing: '/client.html', attention_count: 0, nav: [], studio: { name: 'Marlow & Co', logo_url: null, accent: '#8c3b2e', is_default: false, site_id: SITE }, client_first_name: 'Maria', portal: { off: [], welcome: '', home_off: [], signin: { google: false, password: true }, reply: { within: '', hours: '' } } } },
      '/client/projects': { data: [{ id: PID, name: 'Website build', status: 'active' }] },
      [`/client/projects/${PID}/messages`]: { data: [] },
      '/client/book': { data: { site_id: SITE, open: true } },
      [`/book/${SITE}/types`]: { data: { enabled: true, timezone: 'America/Los_Angeles', today: '2026-12-01', max_days_ahead: 30, types: [{ id: 'bt1', name: 'Intro call', duration_min: 30 }] } },
    } });
    await page.route(`**/functions/v1/presence/book/${SITE}/days**`, (route) => route.fulfill(json(500, { error: 'boom' })));
    await page.route(`**/functions/v1/presence/book/${SITE}/slots**`, (route) => { const d = dayOf(route); asked.push(d); return route.fulfill(json(200, { data: { slots: d === '2026-12-24' ? ['2026-12-24T09:00'] : [] } })); });
    await page.goto('/client.html#messages');
    await page.locator('#mbook').click();
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('#bk-slots')).toContainText('No open times that day');   // tomorrow, which it opens on
    asked.length = 0;
    return { box: page.locator('#bk-date'), asked, nine: page.locator('#bk-slots').getByRole('button', { name: '9:00 AM' }) };
  };

  for (const [where, open] of [['changing a booking', changing], ['the booking window on a site', onASite], ['the client portal', inThePortal]] as const) {
    test(`${where}: 12/24/26 is looked up as this century's, once, with nothing more to press`, async ({ page }) => {
      const { box, asked, nine } = await open(page);
      await box.focus();
      await typed(page, '122426');
      await expect(nine).toBeVisible();
      expect(asked).toEqual(['2026-12-24']);
    });

    test(`${where}: a date that isn't whole is said, on Enter and by itself, and finishing it finds the times`, async ({ page }) => {
      const { box, asked, nine } = await open(page);
      await box.evaluate((b: HTMLInputElement) => { b.value = ''; });   // the portal's opens on tomorrow, with a year of its own
      await box.focus();
      await typed(page, '1224');
      await page.keyboard.press('Enter');
      await expect(page.getByText(WHOLE)).toBeVisible();
      await typed(page, '20');   // 2020 is no year to book in: it waits for the rest
      await settled(page);
      await expect(page.getByText(WHOLE)).toBeVisible();
      expect(asked).toEqual([]);
      await typed(page, '26');
      await expect(nine).toBeVisible();
      await expect(page.getByText(WHOLE)).toHaveCount(0);
      expect(asked).toEqual(['2026-12-24']);
    });
  }

  test('changing a booking: times found for one day go away while the next is half typed', async ({ page }) => {
    const { box, asked, nine } = await changing(page);
    await box.focus();
    await typed(page, '122426');
    await expect(nine).toBeVisible();
    await box.blur();
    await box.focus();   // back on the month
    await page.keyboard.press('Backspace');
    await expect(page.getByText(WHOLE)).toBeVisible();
    await expect(nine).toHaveCount(0);
    await typed(page, '1225');   // the year is still 2026: a day with nothing open
    await expect(page.getByText('No open times that day')).toBeVisible();
    await expect(page.getByText(WHOLE)).toHaveCount(0);
    expect(asked).toEqual(['2026-12-24', '2026-12-25']);
  });

  test('changing a booking: an answer that comes after another day was picked never puts the old day’s times back', async ({ page }) => {
    const { box, nine } = await changing(page);
    const held: Array<() => void> = [];
    await page.route('**/book/manage/slots?**', async (route) => { if (dayOf(route) === '2026-12-24') await new Promise<void>((go) => { held.push(go); }); await route.fallback(); });
    await box.fill('2026-12-24');
    await expect.poll(() => held.length).toBe(1);
    await box.fill('2026-12-25');
    await expect(page.getByText('No open times that day')).toBeVisible();
    const answered = page.waitForResponse((r) => r.url().includes('date=2026-12-24'));
    held[0]();
    await (await answered).finished();
    await settled(page);
    await expect(nine).toHaveCount(0);
    await expect(page.getByText('No open times that day')).toBeVisible();
  });

  test('a day picked in the calendar is looked up at once, as before', async ({ page }) => {
    const { box, asked, nine } = await changing(page);
    await box.fill('2026-12-24');   // sets the day and says so, as the calendar does: no keys
    await expect(nine).toBeVisible();
    expect(asked).toEqual(['2026-12-24']);
  });

  test('Prospects: a day picked in the calendar over a half typed year makes its to-do without leaving the box', async ({ page }) => {
    const tasks: any[] = [];
    await installApp(page);
    await page.route('**/functions/v1/presence/sales/prospects**', (route: Route) => route.fulfill(json(200, { data: route.request().method() === 'GET' ? [{
      id: '11111111-1111-4111-8111-111111111111', business_name: 'Fresh Fades Barbershop', phone: '(818) 555-0102', website: null, address: '2 Main St, Burbank, CA 91501', industry: 'Barber shop', site_health: 'no_website', score: 95,
      status: 'New', search_query: 'barbers in Burbank', source: 'Google Maps', notes: null, deal_id: null, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z', health_word: 'No website',
    }] : {} })));
    await page.route('**/functions/v1/presence/sales/tasks', (route: Route) => { tasks.push(route.request().postDataJSON()); return route.fulfill(json(201, { data: { id: 't1' } })); });
    await page.goto('/prospects.html');
    const box = page.locator('[data-pcb]').first();
    await box.focus();
    await typed(page, '12242');   // the year 0002
    await settled(page);
    expect(tasks).toEqual([]);
    await box.evaluate((b: HTMLInputElement) => { b.value = '2026-12-28'; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); });   // as the calendar does it
    await expect.poll(() => tasks.map((t) => t.due_date)).toEqual(['2026-12-28']);   // nothing here ever left the box
  });

  test('Pipeline, several deals at once: two digits and Enter set this century; half a date is said and nothing is sent', async ({ page }) => {
    const did = (n: number) => `dddddddd-0000-4000-8000-00000000000${n}`, sent: Array<{ path: string; body: any }> = [];
    const deal = (n: number, title: string) => ({ id: did(n), title, stage: 'lead', source: 'manual', expected_value_cents: 100000, expected_close: null, contact_id: null, converted_client_id: null, found_via: '', owes_cents: 0, last_contacted_at: null, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z' });
    await page.addInitScript(() => { try { localStorage.setItem('dds-display:pipeline', 'table'); } catch { /* denied */ } });
    await installApp(page, { api: {
      '/sales/deals': { data: [deal(1, 'Harbor Dental site'), deal(2, 'Blue Finch orders')] },
      '/sales/contacts': { data: [] },
      '/sales/summary': { data: { total: 2, open: { count: 2, value_cents: 200000 }, won_month: { count: 0, value_cents: 0 }, win_rate: { pct: null, won: 0, lost: 0 }, by_stage: [], ar: { outstanding_cents: 0, count: 0 } } },
      '/sales/receivables': { data: { items: [], total_cents: 0 } },
      '/settings': { data: { stage_stale_days: {} } },
      '/sales/views': { data: { customers: [], contacts: [], pipeline: [] } },
    } });
    await page.route((u) => /\/functions\/v1\/presence\/sales\/deals\//.test(u.pathname), (route: Route) => {
      if (route.request().method() === 'GET') return route.fallback();
      sent.push({ path: new URL(route.request().url()).pathname.replace(/^.*\/presence/, ''), body: route.request().postDataJSON() });
      return route.fulfill(json(200, { data: { id: `t${sent.length}`, ...route.request().postDataJSON() } }));
    });
    await page.goto('/pipeline.html');
    const bar = page.getByRole('region', { name: 'Selected deals' });
    const both = async () => { await page.getByLabel('Select Harbor Dental site').check(); await page.getByLabel('Select Blue Finch orders').check(); };
    await both();
    await bar.getByRole('button', { name: 'Set close date' }).click();
    const close = bar.getByLabel('Close date', { exact: true });
    await expect(close).toBeFocused();
    await typed(page, '1224');
    await page.keyboard.press('Enter');
    await expect(bar.getByText(WHOLE)).toBeVisible();
    await expect(close).toBeFocused();
    expect(sent).toEqual([]);
    await close.evaluate((b: HTMLInputElement) => { b.value = ''; });
    await typed(page, '122426');
    await page.keyboard.press('Enter');
    await expect.poll(() => sent.map((s) => s.body)).toEqual([{ expected_close: '2026-12-24' }, { expected_close: '2026-12-24' }]);
    await expect(page.locator('.dds-toast').last()).toContainText('2 deals now close Dec 24');

    // the to-do's day may be left empty, but half a day isn't an empty one, whether Enter or the button sends it
    sent.length = 0;
    await both();
    await bar.getByRole('button', { name: 'Add a to-do' }).click();
    await bar.getByLabel('What needs doing?').fill('Call about the launch');
    const due = bar.getByLabel('Due (optional)');
    await due.focus();
    await typed(page, '1224202');
    await bar.getByRole('button', { name: 'Add it' }).click();
    await expect(bar.getByText(WHOLE)).toBeVisible();
    expect(sent).toEqual([]);
    await expect(due).toBeFocused();
    await typed(page, '122426');
    await bar.getByRole('button', { name: 'Add it' }).click();
    await expect.poll(() => sent.map((s) => s.body)).toEqual([{ title: 'Call about the launch', due_date: '2026-12-24' }, { title: 'Call about the launch', due_date: '2026-12-24' }]);
  });
});
