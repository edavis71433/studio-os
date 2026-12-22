import { test, expect, type Page, type Route } from '@playwright/test';
import { installApp, answerAsks, animationsDone, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock, PINNED_NOW, daysFrom } from './helpers/clock';

// Builder item 969 (finding F837): every Save, Confirm, Move, Cancel and Remove on Bookings drew the whole page again
// from "Loading bookings…". The page went back to the top, a form open elsewhere lost what was typed in it, and the
// keyboard was left nowhere. Now a press changes its own row, where it stands, with the keyboard on it.
// The stand-in answers as routes/booking.ts does (tests/presence/bookings_in_place_969_test.mjs holds that half).
// Every name and address is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // the fixtures hold dates (builder item 421)

type Row = Record<string, unknown> & { id: string };
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(status < 400 ? { data } : data) });
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: true, calendar: { on: false }, deposits: { on: false, why: 'connect_off', say: 'Deposits aren’t available yet.' }, review_asks: false };
const service = (id: string, name: string, over: Record<string, unknown> = {}): Row => ({ id, name, duration_min: 60, price_cents: 6500, price_text: '$65', description: '', active: true, sort_order: 0, offering_id: null, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '', ...over });
/** The nth booking to come, n days from now at 6 PM. */
const next = (n: number, over: Record<string, unknown> = {}): Row => {
  const at = daysFrom(PINNED_NOW, n);
  return { id: `a${n}`, type_name: 'Yard check-up visit', slot_start: at, slot_start_local: at.slice(0, 16), duration_min: 60, timezone: 'America/Los_Angeles', customer_name: `Customer ${n}`, customer_email: `c${n}@customer.example`, customer_phone: '', status: 'confirmed', note: '', ...over };
};
const LAWN = { id: 'o1', name: 'Lawn feed', price_text: '$40', description: 'Spring feed', is_visible: true };
const HEDGE = { id: 'o2', name: 'Hedge trim', price_text: '$55', description: '', is_visible: true };

/** Bookings with these services and appointments, answered as the server does; `calls` is what was sent, `reads` what was read. */
async function open(page: Page, o: { types?: Row[]; appts?: Row[]; offerings?: unknown[]; settings?: Record<string, unknown>; before?: (route: Route, path: string, body: Record<string, unknown>) => boolean | Promise<boolean> } = {}) {
  const types = o.types || [service('t1', 'Yard check-up visit')], appts = o.appts || [], calls: Array<{ how: string; body: Record<string, unknown> }> = [], reads: string[] = [];
  await installApp(page, { api: {
    '/portal/context': CTX,
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' }, live: { published: true, is_live: true } } },
    '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
    '/offerings': { data: o.offerings || [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    '/bookings/settings': { data: { ...SETTINGS, ...o.settings } },
  } as never });
  await page.route(/\/functions\/v1\/presence\/(bookings\/(types|appointments)|offerings\/[^/]+\/booking)/, async (route: Route) => {
    const url = new URL(route.request().url()), path = url.pathname.split('/presence')[1], how = route.request().method();
    if (how === 'GET') {
      if (url.searchParams.get('scope') === 'past') return route.fulfill(json({ appointments: [], scope: 'past', next: null }));
      reads.push(path);
      return route.fulfill(json(path === '/bookings/types' ? { types } : { appointments: appts, scope: 'upcoming', pending: 0, more: 0 }));
    }
    const body = (how === 'DELETE' ? null : route.request().postDataJSON()) || {};
    calls.push({ how: `${how} ${path}`, body });
    if (o.before && await o.before(route, path, body)) return;
    const made = (over: Record<string, unknown>) => service(`t${types.length + 1}`, String(over.name || ''), { ...over, price_text: over.price_cents ? `$${Number(over.price_cents) / 100}` : '' });
    let m = /^\/bookings\/appointments\/([^/]+)\/(confirm|cancel|move)$/.exec(path);
    if (m) {
      const a = appts.find((x) => x.id === m![1])!;
      if (m[2] === 'confirm') { a.status = 'confirmed'; return route.fulfill(json({ ok: true, status: 'confirmed', appointment: a })); }
      if (m[2] === 'cancel') { a.status = 'canceled'; if (a.deposit_text) a.deposit_text = '$20 deposit refunded'; return route.fulfill(json({ ok: true, status: 'canceled', appointment: a })); }
      Object.assign(a, { slot_start: `${body.slot}:00Z`, slot_start_local: body.slot });
      return route.fulfill(json({ ok: true, appointment: a, told: body.tell === true }));
    }
    if (path === '/bookings/appointments') {
      const a = next(1, { id: 'new', slot_start: `${body.slot}:00Z`, slot_start_local: body.slot, customer_name: body.name, customer_email: body.email, customer_phone: body.phone, source: 'owner' });
      appts.push(a);
      return route.fulfill(json({ ok: true, appointment: a, told: false }, 201));
    }
    if ((m = /^\/offerings\/([^/]+)\/booking$/.exec(path))) {
      const from = ((o.offerings || []) as Array<{ id: string; name: string }>).find((x) => x.id === m![1])!, t = made({ name: from.name, duration_min: body.duration_min, price_cents: body.price_cents, offering_id: from.id });
      types.push(t);
      return route.fulfill(json({ offering_id: from.id, type: t, future: 0 }, 201));
    }
    if (path === '/bookings/types') { const t = made(body); types.push(t); return route.fulfill(json(t, 201)); }
    const t = types.find((x) => path.endsWith('/' + x.id))!;
    if (how === 'DELETE') { types.splice(types.indexOf(t), 1); return route.fulfill(json({ ok: true })); }
    Object.assign(t, { price_cents: null }, body, { price_text: body.price_cents ? `$${Number(body.price_cents) / 100}` : '' });
    return route.fulfill(json(t));
  });
  await page.goto('/presence.html#bookings');
  await expect(upcoming(page).getByRole('heading', { name: 'Upcoming appointments' })).toBeVisible();
  await expect(page.locator('#bkPast')).toBeVisible();   // the last part to come in
  await animationsDone(page);
  // the page that is there now: if it is drawn again, the mark is gone
  await services(page).evaluate((e) => e.setAttribute('data-same', '1'));
  await upcoming(page).evaluate((e) => e.setAttribute('data-same', '1'));
  reads.length = 0;
  return { types, appts, calls, reads };
}
const services = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });
const upcoming = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'Upcoming appointments' });
/** The bookings' rows, and the services': the box that holds its words, then its state or its buttons. */
const bookingRows = (page: Page) => upcoming(page).locator('div:has(> div + span)');
const booking = (page: Page, who: string) => bookingRows(page).filter({ hasText: who });
const typeRows = (page: Page) => services(page).locator('div:has(> div + button):not(#bkFromSite *)');
const typeRow = (page: Page, name: string) => typeRows(page).filter({ hasText: name });
const toast = (page: Page) => page.locator('.dds-toast').last();
const y = async (page: Page, of: ReturnType<Page['locator']>) => Math.round((await of.boundingBox())!.y);
/** Where a row stands on the page and on the screen, and whether the page is at its end. */
const stands = (row: ReturnType<Page['locator']>) => row.evaluate((e) => { const top = e.getBoundingClientRect().top; return { page: top + scrollY, screen: top, end: scrollY + innerHeight >= document.documentElement.scrollHeight - 1 }; });
/** A press left the row where it stood. At the page's end a row that gets shorter takes the foot of the page up with it: on an iPad the
 *  buttons have a line of their own, and a canceled row loses it. There it is the same place on the page, and still on the screen. */
async function stayed(row: ReturnType<Page['locator']>, was: Awaited<ReturnType<typeof stands>>) {
  const now = await stands(row);
  expect(Math.abs(now.page - was.page), 'its place on the page').toBeLessThan(1.5);
  if (was.end) await expect(row).toBeInViewport({ ratio: 1 });
  else expect(Math.abs(now.screen - was.screen), 'its place on the screen').toBeLessThan(1.5);
}
/** Nothing was drawn or read again: the same cards, and no list asked for a second time. */
async function samePage(page: Page, reads: string[]) {
  await expect(services(page)).toHaveAttribute('data-same', '1');
  await expect(upcoming(page)).toHaveAttribute('data-same', '1');
  expect(reads).toEqual([]);
}
const press = async (page: Page, b: ReturnType<Page['locator']>) => { await b.focus(); await page.keyboard.press('Enter'); };

test.describe('A press on Bookings changes its own row (builder item 969, F837)', () => {
  test('Confirm and Cancel: the row says what is true where it stands, and the keyboard is on it', async ({ page }) => {
    const { reads, calls } = await open(page, { appts: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => next(n, n === 7 ? { status: 'pending' } : n === 8 ? { deposit_text: '$20 deposit paid', deposit_state: 'paid' } : {})) });
    await answerAsks(page, true);
    // a service half typed in another card
    await services(page).getByRole('button', { name: '＋ Add a service' }).click();
    const half = services(page).locator('.bk-sform input[placeholder^="Service name"]');
    await half.fill('Leaf clearing');
    const seven = booking(page, 'Customer 7');
    await seven.scrollIntoViewIfNeeded();
    if (page.viewportSize()!.width > 760) await seven.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().bottom - innerHeight + 12));   // the last row on the screen: the page stays there too
    const at = await stands(seven);
    await press(page, seven.getByRole('button', { name: 'Confirm' }));
    await expect(toast(page)).toContainText('Confirmed — the customer was emailed');
    await expect(seven).toContainText('Confirmed');
    await expect(seven.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
    await expect(seven.getByRole('button', { name: 'Move the booking for Customer 7' })).toBeFocused();
    await stayed(seven, at);
    // Cancel: the row stays, saying so and what became of the deposit, with nothing left to press on it
    const eight = booking(page, 'Customer 8');
    await eight.getByRole('button', { name: 'Cancel' }).focus();
    const there = await stands(eight);
    await press(page, eight.getByRole('button', { name: 'Cancel' }));
    await expect(toast(page)).toContainText('Canceled — the customer was emailed');
    await expect(eight).toContainText('Canceled');
    await expect(eight).toContainText('$20 deposit refunded');
    await expect(eight.getByRole('button')).toHaveCount(0);
    await expect(eight).toBeFocused();
    await stayed(eight, there);
    await expect(half).toHaveValue('Leaf clearing');
    expect(calls.map((c) => c.how)).toEqual(['POST /bookings/appointments/a7/confirm', 'POST /bookings/appointments/a8/cancel']);
    await samePage(page, reads);
  });

  test('Move and Add a booking: the row goes to its place by day, and the form is put away', async ({ page }) => {
    const { reads } = await open(page, { appts: [1, 3, 5, 7, 9].map((n) => next(n)) });
    const names = () => bookingRows(page).evaluateAll((l) => l.map((e) => (/Customer \d|Sam Lee/.exec(e.textContent || '') || [''])[0]));
    await booking(page, 'Customer 3').getByRole('button', { name: 'Move the booking for Customer 3' }).click();
    const move = upcoming(page).locator('form.bk-move');
    await move.getByLabel('Day', { exact: true }).fill(daysFrom(PINNED_NOW, 8).slice(0, 10));
    await press(page, move.getByRole('button', { name: 'Move booking' }));
    await expect(toast(page)).toContainText('Moved to Mon, Nov 30');
    await expect(move).toHaveCount(0);
    expect(await names()).toEqual(['Customer 1', 'Customer 5', 'Customer 7', 'Customer 3', 'Customer 9']);
    await expect(booking(page, 'Customer 3')).toContainText('Mon, Nov 30 · 6:00 PM');
    await expect(booking(page, 'Customer 3').getByRole('button', { name: 'Move the booking for Customer 3' })).toBeFocused();
    await expect(booking(page, 'Customer 3')).toBeInViewport();
    // one taken by phone: in its place, the form closed, and the keyboard on the button that opened it
    const add = upcoming(page).getByRole('button', { name: '＋ Add a booking' });
    await add.click();
    const form = upcoming(page).locator('form.bk-new-booking');
    await form.getByLabel('Day', { exact: true }).fill(daysFrom(PINNED_NOW, 6).slice(0, 10));
    await form.getByLabel('Time', { exact: true }).fill('10:00');
    await form.getByLabel('Customer’s name').fill('Sam Lee');
    await press(page, form.getByRole('button', { name: 'Add booking' }));
    await expect(toast(page)).toContainText('Booking added.');
    await expect(form).toHaveCount(0);
    await expect(add).toBeFocused();
    expect(await names()).toEqual(['Customer 1', 'Customer 5', 'Sam Lee', 'Customer 7', 'Customer 3', 'Customer 9']);
    await samePage(page, reads);
  });

  test('a service saved, added or removed: its own row, and what hangs on there being one follows', async ({ page }) => {
    const { reads } = await open(page, { types: [] });
    await answerAsks(page, true);
    await expect(upcoming(page)).toContainText('Once a service is set up, bookings appear here.');
    await expect(upcoming(page).getByRole('button', { name: '＋ Add a booking' })).toHaveCount(0);
    // the first one
    const add = services(page).getByRole('button', { name: '＋ Add a service' }), form = services(page).locator('.bk-sform');
    const make = async (name: string, price: string) => {
      await add.click();
      await form.locator('input[placeholder^="Service name"]').fill(name);
      await form.locator('input[placeholder^="Price"]').fill(price);
      await press(page, form.getByRole('button', { name: 'Add service' }));
      await expect(form).toHaveCount(0);
      await expect(add).toBeFocused();
      await expect(add).toBeInViewport({ ratio: 1 });   // Safari stayed at the page's foot when the tall form closed
    };
    await make('Lawn feed', '40');
    await expect(typeRow(page, 'Lawn feed')).toContainText('30 min · $40');
    await expect(services(page)).not.toContainText('No services yet');
    await expect(upcoming(page)).toContainText('Bookings customers make on your site appear here.');
    await expect(upcoming(page).getByRole('button', { name: '＋ Add a booking' })).toBeVisible();
    await make('Hedge trim', '55');
    expect(await typeRows(page).count()).toBe(2);
    // Edit: the form turns back into the row, with the keyboard on its Edit
    await typeRow(page, 'Lawn feed').getByRole('button', { name: 'Edit' }).click();
    await form.locator('input[placeholder^="Price"]').fill('45');
    await press(page, form.getByRole('button', { name: 'Save' }));
    await expect(typeRow(page, 'Lawn feed')).toContainText('30 min · $45');
    await expect(typeRow(page, 'Lawn feed').getByRole('button', { name: 'Edit' })).toBeFocused();
    await expect(typeRow(page, 'Lawn feed')).toBeInViewport({ ratio: 1 });   // the form is taller than its row, and began above the screen: the row is on it
    // a booking by phone is offered what is there now
    await upcoming(page).getByRole('button', { name: '＋ Add a booking' }).click();
    await expect(upcoming(page).locator('select.bk-type option')).toHaveText(['Hedge trim · 30 min', 'Lawn feed · 30 min']);   // in the server's order, as on the next visit
    await upcoming(page).getByRole('button', { name: 'Close' }).click();
    // Remove: the keyboard goes on to the next one, and after the last to where a service is added
    await press(page, typeRow(page, 'Lawn feed').getByRole('button', { name: 'Remove' }));
    await expect(typeRow(page, 'Lawn feed')).toHaveCount(0);
    await expect(typeRow(page, 'Hedge trim').getByRole('button', { name: 'Edit' })).toBeFocused();
    await press(page, typeRow(page, 'Hedge trim').getByRole('button', { name: 'Remove' }));
    await expect(services(page)).toContainText('No services yet');
    await expect(add).toBeFocused();
    await expect(upcoming(page).getByRole('button', { name: '＋ Add a booking' })).toHaveCount(0);
    await expect(upcoming(page)).toContainText('Once a service is set up, bookings appear here.');
    await samePage(page, reads);
  });

  // The form sends a pay link and a deposit only when they changed, so it has to compare with what was saved last. The list
  // isn't read again after a save: with an older record in hand an emptied one would never be sent, under "Saved".
  const PAID = service('t1', 'Yard check-up visit', { description: 'A look around', pay_url: 'https://pay.example/a', pay_host: 'pay.example', deposit_cents: 2000, deposit_refund_hours: 24, deposit_text: '$20 deposit' }), DEPOSITS_ON = { deposits: { on: true, why: '', say: '' } };
  test('the next Edit opens with what was saved last: only what changes is sent, and what is emptied is sent empty', async ({ page }) => {
    const { calls, reads } = await open(page, { types: [{ ...PAID }], settings: DEPOSITS_ON });
    const form = services(page).locator('.bk-sform'), box = (name: string) => form.getByLabel(name);
    const holds = async (o: Record<string, string>) => { for (const [name, v] of Object.entries(o)) await expect(box(name), name).toHaveValue(v); };
    const edit = () => typeRow(page, 'Yard check-up visit').getByRole('button', { name: 'Edit' }).click();
    const save = async () => { calls.length = 0; await press(page, form.getByRole('button', { name: 'Save' })); await expect(form).toHaveCount(0); return calls[0]; };
    const [PRICE, WORDS, LINK, DEP, RULE] = ['Price (optional)', 'Description (optional)', 'Pay link (optional)', 'Deposit to book (optional)', 'If they cancel'];
    await edit();
    await holds({ [PRICE]: '65', [WORDS]: 'A look around', [LINK]: 'https://pay.example/a', [DEP]: '20', [RULE]: 'hours:24' });
    await box(PRICE).fill('$1,200'); await box(WORDS).fill('A long look'); await box(LINK).fill('https://pay.example/b'); await box(DEP).fill('25'); await box(RULE).selectOption('hours:48');
    expect(await save()).toEqual({ how: 'PATCH /bookings/types/t1', body: { name: 'Yard check-up visit', duration_min: 60, description: 'A long look', price_cents: 120000, pay_url: 'https://pay.example/b', deposit_cents: 2500, deposit_refund: 'hours', deposit_refund_hours: 48 } });
    // nothing changed: the link and the deposit are left as they are
    await edit();
    await holds({ [PRICE]: '1200', [WORDS]: 'A long look', [LINK]: 'https://pay.example/b', [DEP]: '25', [RULE]: 'hours:48' });
    expect((await save()).body).toEqual({ name: 'Yard check-up visit', duration_min: 60, description: 'A long look', price_cents: 120000 });
    // put back to what they were at first, they are a change like any other
    await edit();
    await box(LINK).fill('https://pay.example/a'); await box(DEP).fill('20'); await box(RULE).selectOption('hours:24');
    expect((await save()).body).toMatchObject({ pay_url: 'https://pay.example/a', deposit_cents: 2000, deposit_refund: 'hours', deposit_refund_hours: 24 });
    // emptied: sent empty (no price at all is no price), and empty the next time too
    await edit();
    for (const name of [PRICE, WORDS, LINK, DEP]) await box(name).fill('');
    expect((await save()).body).toEqual({ name: 'Yard check-up visit', duration_min: 60, description: '', pay_url: '', deposit_cents: null });
    await edit();
    await holds({ [PRICE]: '', [WORDS]: '', [LINK]: '', [DEP]: '' });
    await samePage(page, reads);
  });

  test('an answer that leaves out something the page knew: the lists are read again, never compared with nothing', async ({ page }) => {
    const one = { ...PAID };
    const { calls, reads } = await open(page, { types: [one], settings: DEPOSITS_ON, before: async (route, _path, body) => {
      Object.assign(one, body);
      await route.fulfill(json({ id: 't1', ...body }));
      return true;
    } });
    const form = services(page).locator('.bk-sform'), row = typeRow(page, 'Yard check-up visit');
    await row.getByRole('button', { name: 'Edit' }).click();
    await form.getByLabel('Duration (minutes)').fill('45');
    await press(page, form.getByRole('button', { name: 'Save' }));
    await expect(row).toContainText('45 min · $65 · $20 deposit · pay link to pay.example');
    expect([...reads].sort()).toEqual(['/bookings/appointments', '/bookings/types']);
    await row.getByRole('button', { name: 'Edit' }).click();
    await form.getByLabel('Pay link (optional)').fill('');
    await press(page, form.getByRole('button', { name: 'Save' }));
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1].body).toMatchObject({ pay_url: '' });
  });

  test('from the site’s own list: Use this and Add them all move over, and a removed one is offered again', async ({ page }) => {
    const { reads } = await open(page, { offerings: [LAWN, HEDGE] });
    await answerAsks(page, true);
    const offer = page.locator('#bkFromSite');
    await expect(offer.locator('.bk-from')).toHaveCount(2);
    await offer.getByRole('button', { name: 'Use Lawn feed as a booking service' }).click();
    await press(page, offer.getByRole('button', { name: 'Add service' }));
    await expect(typeRow(page, 'Lawn feed')).toContainText('60 min · $40');
    await expect(typeRow(page, 'Lawn feed').getByRole('button', { name: 'Edit' })).toBeFocused();
    await expect(offer.locator('.bk-from')).toHaveCount(1);
    await expect(offer).toContainText('Your site already lists this service.');   // one left: said as one
    await press(page, typeRow(page, 'Lawn feed').getByRole('button', { name: 'Remove' }));
    await expect(offer.locator('.bk-from')).toHaveCount(2);
    await press(page, offer.getByRole('button', { name: 'Add them all at 60 minutes' }));
    await expect(toast(page)).toContainText('2 services added at 60 minutes each.');
    await expect(offer).toHaveCount(0);
    expect(await typeRows(page).count()).toBe(3);
    await expect(typeRow(page, 'Lawn feed').getByRole('button', { name: 'Edit' })).toBeFocused();
    await samePage(page, reads);
  });

  test('Add them all with no services yet: each one in its place, and the next Save changes its own row', async ({ page }) => {
    // a list from before Dec 20: every line shares one place in the order. While "No services yet" stood first the rows went in one
    // off, so the next Save put its row over another service's and its form stayed open (found by the reader of Dec 22)
    const { types, reads } = await open(page, { types: [], offerings: ['Bouquet class', 'Wedding flowers', 'Funeral flowers', 'Corsages'].map((name, i) => ({ id: `o${i + 1}`, name, price_text: '$40', description: '', is_visible: true, sort_order: 0 })) });
    const shown = () => page.locator('#bkTypes > *').evaluateAll((l) => l.map((e) => (/Bouquet class|Wedding flowers|Funeral flowers|Corsages/.exec(e.textContent || '') || [e.textContent])[0]));
    const order = ['Bouquet class', 'Corsages', 'Funeral flowers', 'Wedding flowers'];   // the server's, as on the next visit
    await press(page, page.locator('#bkFromSite').getByRole('button', { name: 'Add them all at 60 minutes' }));
    await expect(toast(page)).toContainText('4 services added at 60 minutes each.');
    await expect(services(page)).not.toContainText('No services yet');
    expect(await shown()).toEqual(order);
    await expect(typeRow(page, 'Bouquet class').getByRole('button', { name: 'Edit' })).toBeFocused();
    await typeRow(page, 'Funeral flowers').getByRole('button', { name: 'Edit' }).click();
    const form = services(page).locator('.bk-sform');
    await form.locator('input[type="number"]').first().fill('90');
    await press(page, form.getByRole('button', { name: 'Save' }));
    await expect(form).toHaveCount(0);
    await expect(typeRow(page, 'Funeral flowers')).toContainText('90 min · $40');
    await expect(typeRow(page, 'Funeral flowers').getByRole('button', { name: 'Edit' })).toBeFocused();
    expect(await shown()).toEqual(order);
    expect(types.map((t) => [t.name, t.duration_min])).toEqual([['Bouquet class', 60], ['Wedding flowers', 60], ['Funeral flowers', 90], ['Corsages', 60]]);
    await samePage(page, reads);
  });

  test('a press that is refused: what happened meanwhile is on the row, and one that didn’t save can be pressed again', async ({ page }) => {
    const gone = next(2, { status: 'pending' });
    let down = true;
    const { reads } = await open(page, { appts: [next(1, { status: 'pending' }), gone], before: async (route, path) => {
      if (path.includes('/a1/') && down) { down = false; await route.fulfill(json({ error: 'try_again', message: 'That didn’t save. Please try again.' }, 502)); return true; }
      if (path.includes('/a2/')) { await route.fulfill(json({ error: 'canceled', message: 'This booking was canceled, so it can’t be confirmed.', data: { appointment: { ...gone, status: 'canceled' } } }, 409)); return true; }
      return false;
    } });
    const one = booking(page, 'Customer 1').getByRole('button', { name: 'Confirm' });
    await press(page, one);
    await expect(toast(page)).toContainText('That didn’t save.');
    await expect(one).toBeEnabled();
    await expect(one).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(booking(page, 'Customer 1')).toContainText('Confirmed');
    // the customer canceled a moment before
    await press(page, booking(page, 'Customer 2').getByRole('button', { name: 'Confirm' }));
    await expect(toast(page)).toContainText('This booking was canceled, so it can’t be confirmed.');
    await expect(booking(page, 'Customer 2')).toContainText('Canceled');
    await expect(booking(page, 'Customer 2').getByRole('button')).toHaveCount(0);
    await samePage(page, reads);
  });

  test('Undo of a booking setting puts it back with the page where it is', async ({ page }) => {
    await open(page, { appts: [1, 2, 3, 4, 5, 6].map((n) => next(n)) });
    const saved: Array<Record<string, unknown>> = [];
    await page.route(/\/functions\/v1\/presence\/bookings\/settings$/, (route: Route) => {
      if (route.request().method() !== 'PUT') return route.fulfill(json({ ...SETTINGS, ...(saved.at(-1) || {}) }));
      saved.push(route.request().postDataJSON());
      return route.fulfill(json({ ok: true, ...saved.at(-1) }));
    });
    let blank = 0;
    await page.exposeFunction('sawLoading', () => { blank++; });
    await page.evaluate(() => new MutationObserver(() => { if (document.querySelector('#bookingsWrap .loadline')) (window as unknown as { sawLoading: () => void }).sawLoading(); }).observe(document.getElementById('bookingsWrap')!, { childList: true, subtree: true }));
    const gap = page.locator('#view-bookings .bk-buffer');
    await gap.fill('15');
    await gap.blur();
    await expect.poll(() => saved.length).toBe(1);
    await gap.scrollIntoViewIfNeeded();
    const at = await y(page, gap);
    await page.evaluate(() => (window as unknown as { dcUndo: () => void }).dcUndo());   // what ⌘Z and the Undo button do
    await expect.poll(() => saved.length).toBe(2);
    await expect(gap).toHaveValue('0');
    expect(await y(page, gap)).toBe(at);
    expect(blank).toBe(0);
  });
});
