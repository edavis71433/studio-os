import { test, expect, type Page, type Route, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, animationsDone, settled, STUDIO_NAV, ALL_FEATURES } from './helpers/app';
import { pinClock } from './helpers/clock';

// Builder item 987: in Bookings a service's price typed as "1,200" was saved as $1 and "$60" as no price at all, both
// under a green Saved, so a client's visitors were offered a $1,200 job for $1. "Deposit to book" and "Price to book
// online" read the box the same way. Now one amount is read as it is written ("$1,200", "1200", "95.50"), and anything
// else is said beside its box, with nothing saved. The server's half: tests/presence/typed_price_987_test.mjs.
// Every name is made up.
test.beforeEach(async ({ page }) => { await pinClock(page); });   // builder item 421

type Body = Record<string, unknown>;
type Row = Body & { id: string };
const SAY = 'Write one amount, like 60 or 1,200, or leave it empty for none.', TOO_MUCH = 'Write one amount up to $100,000, like 60 or 1,200.';
const json = (data: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(status < 400 ? { data } : data) });
const CTX = { data: { site_role: 'business_owner', edition: 'presence', edition_key: 'studio_os', edition_name: 'Studio OS', edition_features: ALL_FEATURES, is_agency: false, is_operator: false, sees_full_workspace: true, capabilities: ['edit', 'publish', 'invite', 'configure', 'use_developer_mode', 'view_all'], landing: '/today.html', attention_count: 0, nav: STUDIO_NAV, plan_key: 'presence', upsell: null } };
const DEPOSITS = { on: true, why: null, say: '', connect_ready: true, account: { business_name: 'Maple Lane Gardens', charges_enabled: true, details_submitted: true, payouts_enabled: true, disconnected: false, test: false, checked_at: '2026-11-22T17:00:00Z' } };
const SETTINGS = { enabled: true, intro: '', weekly: [[], [], [], [], [], [], []], closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: true, self_manage: true, calendar: { on: false }, deposits: DEPOSITS };
const money = (c: unknown) => (c == null ? '' : `$${(Number(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Number(c) % 100 ? 2 : 0 })}`);   // as priceText (lib/booking.ts) writes it
const service = (id: string, name: string, over: Body = {}): Row => ({ id, name, duration_min: 30, price_cents: 4500, price_text: '$45', description: '', active: true, sort_order: 0, offering_id: null, pay_url: '', pay_host: '', deposit_cents: null, deposit_refund_hours: null, deposit_text: '', deposit_rule: '', ...over });

/** The editor at `at`, its booking services answered as the server does; `sent` is each save. */
async function open(page: Page, at: string, types: Row[], offerings: Row[] = []) {
  const sent: Array<{ how: string; body: Body }> = [];
  await installApp(page, { api: {
    '/portal/context': CTX,
    '/site': { data: { site: { id: 's1', edition: 'presence', status: 'ready', template_slug: 'business-classic', template_version: 1 }, identity: { business_name: 'Maple Lane Gardens', description: 'Hello' }, location: { city: 'Burbank' } } },
    '/settings': { data: { blocks: [], section_meta: { blocks: [], pages: {} }, pages: [] } },
    '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] }, '/media': { data: [] }, '/health': { data: {} }, '/notes': { data: [] }, '/moments': { data: [] },
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/dev/customization': { data: { theme_tokens: { accent: '#111111' }, custom_css: '', custom_html: '', allowed_tokens: [], can_edit_css: false } },
    '/schedule': { data: { scheduled: [] } }, '/content-library': { data: [] },
    '/offerings': { data: offerings }, '/bookings/settings': { data: SETTINGS }, '/bookings/appointments': { data: { appointments: [], scope: 'upcoming', pending: 0, next: null } },
  } as never });
  await page.route(/\/functions\/v1\/presence\/(bookings\/types|offerings\/[^/]+\/booking)/, (route: Route) => {
    const path = new URL(route.request().url()).pathname.split('/presence')[1], how = route.request().method();
    if (how === 'GET') return route.fulfill(json({ types }));
    const body = route.request().postDataJSON() as Body;
    sent.push({ how: `${how} ${path}`, body });
    // the server's own limit (routes/booking.ts): a price up to $100,000
    if (Number(body.price_cents) > 10_000_000) return route.fulfill(json({ error: 'validation', field: 'price_cents', message: TOO_MUCH }, 422));
    if (how === 'PUT') {
      const id = path.split('/')[2], from = offerings.find((o) => o.id === id)!;
      let t = types.find((x) => x.offering_id === id);
      if (!t) types.push(t = service('t9', String(from.name), { offering_id: id, price_cents: null, price_text: '' }));
      Object.assign(t, { active: body.bookable, duration_min: body.duration_min }, 'price_cents' in body ? { price_cents: body.price_cents, price_text: money(body.price_cents) } : {});
      return route.fulfill(json({ offering_id: id, type: t, future: 0, price_asked: true }));
    }
    let t = types.find((x) => path.endsWith('/' + x.id));
    if (!t) types.push(t = service(`t${types.length + 1}`, String(body.name)));
    // a save that names no price has none, as the server reads it
    Object.assign(t, body, { price_cents: body.price_cents ?? null, price_text: money(body.price_cents) }, 'deposit_cents' in body ? { deposit_text: body.deposit_cents ? `${money(body.deposit_cents)} deposit` : '' } : {});
    return route.fulfill(json(t, how === 'POST' ? 201 : 200));
  });
  await page.goto(`/presence.html${at}`);
  return { sent, types };
}
const services = (page: Page) => page.locator('#view-bookings .card').filter({ hasText: 'What customers can book' });
const form = (page: Page) => page.locator('#view-bookings .bk-sform');
const press = async (page: Page, b: Locator) => { await b.focus(); await page.keyboard.press('Enter'); };
/** Beside its box: the words, tied to it for a screen reader, and the box marked. */
async function saidBeside(page: Page, box: Locator, words = SAY) {
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  const note = page.locator(`#${(await box.getAttribute('aria-describedby'))!.split(' ').pop()}`);
  await expect(note).toHaveText(words);
  await expect(note).toBeVisible();
  // both read in one go: the page may still be gliding to the box
  const [b, n] = await box.evaluate((e) => [e, document.getElementById(e.getAttribute('aria-describedby')!.split(' ').pop()!)!].map((x) => { const r = x.getBoundingClientRect(); return { y: r.y, height: r.height }; }));
  expect(n.y).toBeGreaterThanOrEqual(b.y + b.height - 1);
  expect(n.y - (b.y + b.height)).toBeLessThan(24);
  return note;
}

test.describe('A typed price is read as it was written, or said (builder item 987)', () => {
  test('Bookings, a service’s price: one amount is saved as it was typed', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class')]);
    for (const [typed, cents, reads] of [['1,200', 120000, '$1,200'], ['$60', 6000, '$60'], ['$1,200.50', 120050, '$1,200.50'], ['95.5', 9550, '$95.50'], ['0', 0, '$0']] as const) {
      await services(page).getByRole('button', { name: 'Edit' }).click();
      await form(page).getByLabel('Price (optional)').fill(typed);
      await form(page).getByRole('button', { name: 'Save' }).click();
      await expect(services(page)).toContainText(`30 min · ${reads}`);
      await expect(form(page)).toHaveCount(0);
      expect(sent.at(-1)!.body.price_cents, typed).toBe(cents);
    }
    // an empty box is no price, as before
    await services(page).getByRole('button', { name: 'Edit' }).click();
    await form(page).getByLabel('Price (optional)').fill('');
    await form(page).getByRole('button', { name: 'Save' }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(services(page)).not.toContainText('$');
    expect(sent.at(-1)!.body.price_cents ?? null).toBeNull();
  });

  test('Bookings, a service’s price: anything else is said beside the box, and nothing is saved', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class')]);
    await services(page).getByRole('button', { name: 'Edit' }).click();
    const box = form(page).getByLabel('Price (optional)');
    for (const typed of ['60 to 80', 'free', '1.200,50', '12,34', '$']) {
      await box.fill(typed);
      await press(page, form(page).getByRole('button', { name: 'Save' }));
      const note = await saidBeside(page, box);
      await expect(box).toBeFocused();
      await expect(box).toHaveValue(typed);
      expect(sent, typed).toEqual([]);
      // typing again takes the words away
      await page.keyboard.type('1');
      await expect(note).toBeHidden();
      await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    }
    await box.fill('$1,200');
    await press(page, form(page).getByRole('button', { name: 'Save' }));
    await expect(services(page)).toContainText('30 min · $1,200');
    expect(sent.map((s) => s.body.price_cents)).toEqual([120000]);
  });

  test('more than the server takes: its own words come beside the box too', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class')]);
    await services(page).getByRole('button', { name: 'Edit' }).click();
    const box = form(page).getByLabel('Price (optional)');
    await box.fill('200,000');
    await press(page, form(page).getByRole('button', { name: 'Save' }));
    await saidBeside(page, box, TOO_MUCH);
    await expect(box).toBeFocused();
    await box.fill('2,000');
    await press(page, form(page).getByRole('button', { name: 'Save' }));
    await expect(services(page)).toContainText('30 min · $2,000');
    expect(sent.map((s) => s.body.price_cents)).toEqual([20000000, 200000]);
  });

  test('Bookings, the deposit: read the same way', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class', { price_cents: 200000, price_text: '$2,000' })]);
    await services(page).getByRole('button', { name: 'Edit' }).click();
    const box = form(page).getByLabel('Deposit to book (optional)');
    for (const typed of ['20 to 40', 'half', '1.000,00']) {
      await box.fill(typed);
      await press(page, form(page).getByRole('button', { name: 'Save' }));
      await saidBeside(page, box);
      await expect(box).toBeFocused();
      expect(sent, typed).toEqual([]);
    }
    for (const [typed, cents, reads] of [['1,000', 100000, '$1,000 deposit'], ['$25', 2500, '$25 deposit']] as const) {
      await box.fill(typed);
      await form(page).getByRole('button', { name: 'Save' }).click();
      await expect(services(page)).toContainText(reads);
      expect(sent.at(-1)!.body.deposit_cents, typed).toBe(cents);
      await services(page).getByRole('button', { name: 'Edit' }).click();
    }
  });

  test('a new service, both boxes wrong: each says so, and the keyboard is in the first', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class')]);
    await services(page).getByRole('button', { name: '＋ Add a service' }).click();
    await form(page).getByLabel('Name').fill('Garden visit');
    await form(page).getByLabel('Price (optional)').fill('60 to 80');
    await form(page).getByLabel('Deposit to book (optional)').fill('a third');
    await press(page, form(page).getByRole('button', { name: 'Add service' }));
    await saidBeside(page, form(page).getByLabel('Deposit to book (optional)'));
    await saidBeside(page, form(page).getByLabel('Price (optional)'));
    await expect(form(page).getByLabel('Price (optional)')).toBeFocused();
    expect(sent).toEqual([]);
    // the words read well in light and in dark
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate((s) => document.documentElement.setAttribute('data-theme', s), scheme);
      await animationsDone(page);
      const { violations } = await new AxeBuilder({ page }).include('#view-bookings .bk-sform').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
    }
  });

  test('after Save the person is at the service just saved, with the keyboard on it', async ({ page }) => {
    const { sent } = await open(page, '#bookings', Array.from({ length: 14 }, (_, i) => service(`t${i + 1}`, `Visit ${i + 1} to the garden`, { sort_order: i })));
    // a row reads its name and its length in one go, so the number stands inside the name: “Visit 1” with “30 min” after it was 13 too
    const row = services(page).locator('div:has(> div + button)').filter({ hasText: 'Visit 13 to the garden' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await form(page).getByLabel('Price (optional)').fill('1,200');
    await press(page, form(page).getByRole('button', { name: 'Save' }));
    await expect(row).toContainText('30 min · $1,200');
    await expect(row.getByRole('button', { name: 'Edit' })).toBeFocused();
    await expect(row).toBeInViewport();
    expect(sent.map((s) => s.how)).toEqual(['PATCH /bookings/types/t13']);
  });

  test('Add them all: a price over what a booking can ask is left for the owner, and every service is added', async ({ page }) => {
    const off = (id: string, name: string, price_text: string, sort_order: number): Row => ({ id, name, category: 'Services', price_text, description: '', is_visible: true, sort_order });
    const { sent } = await open(page, '#bookings', [service('t0', 'Site visit')], [off('o1', 'Water heaters', 'From $400', 0), off('o2', 'A whole new garden', 'From $150,000', 1), off('o3', 'Leak repair', '$60', 2)]);
    await page.getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect(page.getByText('3 services added at 60 minutes each').first()).toBeVisible();
    expect(sent.map((s) => [s.how, s.body.price_cents])).toEqual([['PUT /offerings/o1/booking', 40000], ['PUT /offerings/o2/booking', undefined], ['PUT /offerings/o3/booking', 6000]]);
  });

  test('Add them all: a price is taken from the list only when it is one amount; words with another number are left for the owner', async ({ page }) => {
    const list = [['Garden plan', '$5k', 500000], ['A first look', 'Free, 30 minutes', undefined], ['Seed packet', '$.50', 50], ['Leak repair', 'From $65', 6500], ['Pond', '$60 to $80', undefined]] as const;
    const { sent } = await open(page, '#bookings', [service('t0', 'Site visit')], list.map(([name, price_text], i) => ({ id: `o${i + 1}`, name, category: 'Services', price_text, description: '', is_visible: true, sort_order: i })));
    // one at a time: the box says the same price before it is saved
    await page.getByRole('button', { name: 'Use Garden plan as a booking service' }).click();
    await expect(form(page).locator('input[placeholder^="Price"]')).toHaveValue(/^5,?000/);
    await press(page, form(page).getByRole('button', { name: 'Cancel' }));
    await page.getByRole('button', { name: 'Add them all at 60 minutes' }).click();
    await expect(page.getByText('5 services added at 60 minutes each').first()).toBeVisible();
    expect(sent.map((s) => s.body.price_cents)).toEqual(list.map((x) => x[2]));   // they were $5, $30 and $50, and visitors read them on the booking form
  });

  test('Services, “Price to book online”: read the same way, and Done keeps a wrong one on screen', async ({ page }) => {
    const OFF = [{ id: 'o2', name: 'Water heaters', category: 'Services', price_text: 'From $400', description: '', is_visible: true, sort_order: 0 }];
    const { sent, types } = await open(page, '#offerings', [service('t0', 'Leak repair')], OFF);
    await page.locator('[data-offering="o2"] .dish').click();
    const ed = page.locator('[data-offering="o2"] .editor'), box = ed.getByLabel('Price to book Water heaters online'), tick = ed.getByRole('checkbox', { name: 'Can be booked online' });
    await ed.getByText('Can be booked online').click();
    await expect(box).toBeVisible();
    expect(sent.map((s) => s.body)).toEqual([{ bookable: true, duration_min: 60 }]);
    for (const [typed, cents] of [['1,200', 120000], ['$60', 6000]] as const) {
      await box.fill(typed);
      await box.press('Tab');
      await expect.poll(() => sent.at(-1)!.body, typed).toEqual({ bookable: true, duration_min: 60, price_cents: cents });
    }
    const before = sent.length;
    await box.fill('60 to 80');
    await box.press('Tab');
    await saidBeside(page, box);
    expect(sent.length).toBe(before);
    // Done would have put the words away with nobody told
    await press(page, ed.getByRole('button', { name: 'Done' }));
    await expect(box).toBeFocused();
    await expect(ed).toHaveCount(1);
    expect(sent.length).toBe(before);
    // unticked, booking stops; ticked again with those words still there, it is said again and nothing starts
    await ed.getByText('Can be booked online').click();
    await expect.poll(() => sent.at(-1)!.body).toEqual({ bookable: false, duration_min: 60 });
    await expect(box).toBeHidden();
    await ed.getByText('Can be booked online').click();
    await saidBeside(page, box);
    await expect(tick).not.toBeChecked();
    expect(sent.length).toBe(before + 1);
    await box.fill('$75');
    await ed.getByText('Can be booked online').click();
    await expect.poll(() => sent.at(-1)!.body).toEqual({ bookable: true, duration_min: 60, price_cents: 7500 });
    await expect(tick).toBeChecked();
    // an emptied box takes the price away: it said nothing, and visitors went on seeing the old one
    await box.fill('');
    await box.press('Tab');
    await expect.poll(() => sent.at(-1)!.body).toEqual({ bookable: true, duration_min: 60, price_cents: null });
    expect(types.find((t) => t.offering_id === 'o2')!.price_cents).toBeNull();
    await press(page, ed.getByRole('button', { name: 'Done' }));
    await expect(ed).toHaveCount(0);
  });
});

// Finds of the same reader, Dec 22 (builder item 996).
test.describe('A price typed and closed at once, one over the limit, and a deposit over the price', () => {
  const OFF = [{ id: 'o2', name: 'Water heaters', category: 'Services', price_text: 'From $400', description: '', is_visible: true, sort_order: 0 }];
  const heaters = () => service('t9', 'Water heaters', { duration_min: 60, price_cents: 40000, price_text: '$400', offering_id: 'o2' });
  /** The card of a service on the list that visitors can book at $400, with `typed` in its price and the cursor still there. */
  async function typedInCard(page: Page, typed: string) {
    const { sent, types } = await open(page, '#offerings', [heaters()], OFF);
    await page.locator('[data-offering="o2"] .dish').click();
    const ed = page.locator('[data-offering="o2"] .editor'), box = ed.getByLabel('Price to book Water heaters online');
    await expect(box).toHaveValue('400');
    await box.click();
    await box.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(typed);
    return { sent, types, ed, box };
  }
  // Safari sends no "change" when a box is taken away with the cursor in it: the price was gone, with nothing said
  for (const [how, close] of [['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['Done, pressed by a screen reader', (page: Page) => page.evaluate(() => (document.querySelector('[data-offering="o2"] .editor [data-act="save"]') as HTMLElement).click())]] as const) {
    test(`Services: a price typed and then ${how}: saved first, then closed`, async ({ page }) => {
      const { sent, types, ed } = await typedInCard(page, '1,200');
      await close(page);
      await expect(ed).toHaveCount(0);
      expect(sent).toEqual([{ how: 'PUT /offerings/o2/booking', body: { bookable: true, duration_min: 60, price_cents: 120000 } }]);
      expect(types[0].price_cents).toBe(120000);
    });
    test(`Services: words typed and then ${how}: said beside the box, and the card stays`, async ({ page }) => {
      const { sent, ed, box } = await typedInCard(page, '60 to 80');
      await close(page);
      await saidBeside(page, box);
      await expect(box).toBeFocused();
      await expect(ed).toHaveCount(1);
      expect(sent).toEqual([]);
    });
  }
  test('Services: more than the server takes, and Done at once: the card waits for its answer, and says it', async ({ page }) => {
    const { sent, types, ed, box } = await typedInCard(page, '200,000');
    await page.route(/\/offerings\/o2\/booking$/, async (route) => { await new Promise((r) => setTimeout(r, 300)); await route.fallback(); });
    await ed.getByRole('button', { name: 'Done' }).click();
    await saidBeside(page, box, TOO_MUCH);
    await expect(box).toBeFocused();
    await expect(ed).toHaveCount(1);
    expect(sent).toHaveLength(1);
    expect(types[0].price_cents).toBe(40000);
    await box.fill('2,000');
    await ed.getByRole('button', { name: 'Done' }).click();
    await expect(ed).toHaveCount(0);
    expect(types[0].price_cents).toBe(200000);
    expect(sent.map((s) => s.body.price_cents)).toEqual([20000000, 200000]);   // each once: Done waits for the save already out
  });

  test('Bookings, “Use this”: another price than the list’s is saved as typed', async ({ page }) => {
    const { sent, types } = await open(page, '#bookings', [], [{ id: 'o1', name: 'Leak repair', category: 'Services', price_text: '$95', description: '', is_visible: true, sort_order: 0 }]);
    // the list's plain price is the one the link takes, whatever the form says (routes/booking.ts handleOfferingBooking)
    await page.route(/\/offerings\/o1\/booking$/, (route) => { const t = service('t5', 'Leak repair', { duration_min: 60, offering_id: 'o1', price_cents: 9500, price_text: '$95' }); types.push(t); return route.fulfill(json({ offering_id: 'o1', type: t, future: 0, price_asked: false })); });
    await services(page).getByRole('button', { name: 'Use Leak repair as a booking service' }).click();
    await form(page).getByLabel('Price (optional)').fill('$120');
    await form(page).getByRole('button', { name: 'Add service' }).click();
    await expect(services(page)).toContainText('60 min · $120');
    expect(sent.map((s) => [s.how, s.body.price_cents])).toEqual([['PATCH /bookings/types/t5', 12000]]);
  });

  test('Bookings: a deposit larger than the price is said by the deposit, and nothing is saved', async ({ page }) => {
    const { sent } = await open(page, '#bookings', [service('t1', 'Bouquet class')]);
    await services(page).getByRole('button', { name: 'Edit' }).click();
    const price = form(page).getByLabel('Price (optional)'), dep = form(page).getByLabel('Deposit to book (optional)'), save = form(page).getByRole('button', { name: 'Save' });
    await price.fill('60');
    await dep.fill('100');
    await press(page, save);
    await saidBeside(page, dep, 'The deposit can’t be more than the price.');
    await expect(dep).toBeFocused();
    await expect(price).not.toHaveAttribute('aria-invalid', 'true');
    expect(sent).toEqual([]);
    // the same as the price is fine
    await dep.fill('60');
    await press(page, save);
    await expect(services(page)).toContainText('$60 deposit');
    // with no price, or one of $0, there is nothing for it to be more than
    for (const typed of ['', '0']) {
      await services(page).getByRole('button', { name: 'Edit' }).click();
      await price.fill(typed);
      await dep.fill('100');
      await press(page, save);
      await expect(form(page)).toHaveCount(0);
    }
    expect(sent.map((s) => [s.body.price_cents ?? null, s.body.deposit_cents ?? null])).toEqual([[6000, 6000], [null, 10000], [0, null]]);
  });

  test('Bookings: a service whose price came under its deposit says so on its row', async ({ page }) => {
    await open(page, '#bookings', [service('t1', 'Bouquet class', { price_cents: 4000, price_text: '$40', deposit_cents: 10000, deposit_text: '$100 deposit' }), service('t2', 'Garden visit', { deposit_cents: 2000, deposit_text: '$20 deposit' })]);
    await expect(services(page).locator('.bk-dep-over')).toHaveText('The deposit is more than the price. Press Edit to change it.');
    await expect(services(page).locator('[data-type="t1"] .bk-dep-over')).toHaveCount(1);
  });
});

// Finds of the readers of Dec 22: a change to a booking's length or price that didn't reach the server.
test.describe('A service’s booking change that hasn’t saved', () => {
  const OFF = [{ id: 'o2', name: 'Water heaters', category: 'Services', price_text: 'From $400', description: '', is_visible: true, sort_order: 0 },
    { id: 'o3', name: 'Bath refit', category: 'Services', price_text: 'From $900', description: '', is_visible: true, sort_order: 1 }];
  const heaters = () => service('t9', 'Water heaters', { duration_min: 60, price_cents: 40000, price_text: '$400', offering_id: 'o2' });
  const card = (page: Page, id: string) => page.locator(`[data-offering="${id}"] .editor`);
  const long = (page: Page) => card(page, 'o2').getByLabel('How long Water heaters takes'), price = (page: Page) => card(page, 'o2').getByLabel('Price to book Water heaters online');
  const leavingAsks = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  const row = (page: Page, id: string) => page.locator(`[data-offering="${id}"] .dish`), bar = (page: Page) => page.locator('#topWhisper');
  const done = (page: Page, id: string) => press(page, card(page, id).getByRole('button', { name: 'Done' }));
  /** The card of a service booked at $400 for an hour, open; `list` is what the server holds of the services. `away`: saves don't reach
   *  the server; `lost`: they do, and their answer never comes; `no`: it refuses them; `blind`: bookings can't be read. */
  async function opened(page: Page) {
    const list: Row[] = OFF.map((o) => ({ ...o }));
    const { sent, types } = await open(page, '#offerings', [heaters()], list);
    const line = { away: false, blind: false, lost: false, no: false };
    await page.route(/\/offerings\/o2\/booking$/, (route) => {
      const b = route.request().postDataJSON() as Body;
      if (line.no) return route.fulfill(json({ error: 'forbidden', message: 'Your role can’t change bookings.' }, 403));
      if (line.lost) Object.assign(types[0], { active: b.bookable, duration_min: b.duration_min }, 'price_cents' in b ? { price_cents: b.price_cents } : {});
      return line.away || line.lost ? route.abort() : route.fallback();
    });
    await page.route(/\/bookings\/types$/, (route) => (line.blind ? route.abort() : route.fallback()));
    await page.route(/\/offerings$/, (route) => (route.request().method() === 'GET' ? route.fulfill(json(list)) : route.fallback()));
    await page.route(/\/offerings\/o[23]$/, (route) => {
      const o = list.find((x) => x.id === route.request().url().split('/').pop())!;
      if (route.request().method() === 'DELETE') { list.splice(list.indexOf(o), 1); return route.fulfill(json({ deleted: true })); }
      return route.fulfill(json(Object.assign(o, route.request().postDataJSON() as Body)));
    });
    await row(page, 'o2').click();
    await expect(price(page)).toHaveValue('400');
    return { sent, types, line, list };
  }

  test('stays on its card when the list is drawn again: Done on another service, and a move', async ({ page }) => {
    const { sent, types, line } = await opened(page);
    expect(await leavingAsks(page)).toBe(false);
    line.away = true;
    await long(page).selectOption('45');
    await expect(page.locator('.dds-toast').filter({ hasText: 'isn’t saved yet' }).first()).toBeVisible();
    await page.locator('[data-offering="o3"] .dish').click();
    await card(page, 'o3').getByLabel('Description').fill('Tiles and all.');
    await press(page, card(page, 'o3').getByRole('button', { name: 'Done' }));
    await expect(card(page, 'o3')).toHaveCount(0);
    await expect(page.locator('[data-offering="o3"] .dd')).toHaveText('Tiles and all.');   // the list is drawn again
    await expect(long(page)).toHaveValue('45');
    await expect(price(page)).toHaveValue('400');
    await press(page, page.getByRole('button', { name: 'Move Water heaters down' }));
    await expect(page.locator('#offeringsWrap [data-offering]').first()).toHaveAttribute('data-offering', 'o3');
    await expect(long(page)).toHaveValue('45');
    expect(await leavingAsks(page), 'leaving the page asks while it holds a change').toBe(true);
    expect(sent).toEqual([]);
    line.away = false;
    await press(page, card(page, 'o2').getByRole('button', { name: 'Done' }));
    await expect(card(page, 'o2')).toHaveCount(0);
    expect([types[0].duration_min, types[0].price_cents]).toEqual([45, 40000]);
    expect(await leavingAsks(page)).toBe(false);
  });

  test('goes again when the connection is back, and a price half typed never does', async ({ page }) => {
    const { sent, types, line } = await opened(page);
    line.away = true;
    await long(page).selectOption('45');
    await expect(page.locator('.dds-toast').filter({ hasText: 'isn’t saved yet' }).first()).toBeVisible();
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    line.away = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => types[0].duration_min).toBe(45);
    await expect(page.locator('#topWhisper')).not.toHaveText('Not saved · Try again');
    expect(sent).toHaveLength(1);
    // refused and put back as it was, nothing waits any more, and the bar doesn't go on saying so
    line.no = true;
    await long(page).selectOption('30');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    await long(page).selectOption('45');
    await expect(bar(page)).toHaveText('Everything saved');
    expect(await leavingAsks(page)).toBe(false);
    line.no = false;
    // $6 on the way to $600 would be what visitors pay, at once
    line.away = true;
    await long(page).selectOption('90');
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    line.away = false;
    await price(page).click();
    await price(page).press('ControlOrMeta+a');
    await page.keyboard.type('6');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await settled(page);   // the page sends what waits 0.4 s after the connection is back
    expect(sent).toHaveLength(1);
    await page.keyboard.type('00');
    await price(page).press('Tab');
    await expect.poll(() => [types[0].duration_min, types[0].price_cents]).toEqual([90, 60000]);
    expect(sent).toHaveLength(2);
  });

  /** "6" is in the price box, on its way to 600, and the cursor with it. */
  const halfTyped = async (page: Page) => { await price(page).click(); await price(page).press('ControlOrMeta+a'); await page.keyboard.type('6'); await expect(price(page)).toHaveValue('6'); };
  /** What just came in by itself left the box alone: nothing was sent, and the typing goes on where it was. */
  async function goesOn(page: Page, sent: unknown[], types: Row[]) {
    await expect(price(page)).toHaveValue('6');
    await expect(price(page)).toBeFocused();
    expect(sent).toEqual([]);
    await page.keyboard.type('00');
    await price(page).press('Tab');
    await expect.poll(() => types[0].price_cents).toBe(60000);
    expect(sent).toHaveLength(1);
  }

  // The browsers tell a page that a box was changed and left when another tab or window comes in front, with the cursor still in it
  // (seen in Chrome with a real second tab, Dec 2026). $6, on its way to $600, was what visitors paid until the owner came back
  const inFront = (page: Page, other: boolean) => page.evaluate((away) => {
    document.hasFocus = () => !away;
    if (away) for (const e of ['change', 'blur']) document.activeElement!.dispatchEvent(new Event(e, { bubbles: e === 'change' }));
  }, other);
  /** The box is left. Its "change" came when the other tab did, so now there is only this. */
  const left = (page: Page) => page.evaluate(() => { document.activeElement!.dispatchEvent(new Event('blur')); });

  test('another tab in front isn’t leaving the box: what is half typed waits, and the bar says so', async ({ page }) => {
    const { sent, types } = await opened(page);
    await halfTyped(page);
    await inFront(page, true);
    await settled(page);
    expect(sent).toEqual([]);
    await expect(bar(page)).toHaveText('Unsaved changes');
    expect(await leavingAsks(page)).toBe(true);
    await inFront(page, false);
    await goesOn(page, sent, types);
    // a whole price, looked up in the other tab and left as it is: it goes when the box is left
    await price(page).fill('700');
    await inFront(page, true);
    await inFront(page, false);
    await settled(page);
    expect(sent).toHaveLength(1);
    await left(page);
    await expect.poll(() => types[0].price_cents).toBe(70000);
    expect(sent).toHaveLength(2);
    await expect(bar(page)).toHaveText('Everything saved');
    // put back to what it was, there is nothing to send and nothing unsaved
    await price(page).fill('7');
    await inFront(page, true);
    await expect(bar(page)).toHaveText('Unsaved changes');
    await inFront(page, false);
    await price(page).fill('700');
    await price(page).press('Tab');
    await expect(bar(page)).toHaveText('Everything saved');
    expect(sent).toHaveLength(2);
    expect(await leavingAsks(page)).toBe(false);
  });

  for (const what of ['booking change', 'words'] as const) test(`${what} not saved: another save that takes doesn’t say that everything is`, async ({ page }) => {
    const { line, list } = await opened(page);
    if (what === 'words') await page.route(/\/offerings\/o2$/, (route) => route.abort());
    line.away = true;
    if (what === 'words') { await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.'); await card(page, 'o2').getByLabel('Description').press('Tab'); }
    else await long(page).selectOption('45');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    const said = page.evaluate(() => new Promise<string[]>((done) => {
      const b = document.getElementById('topWhisper')!, seen: string[] = [];
      new MutationObserver(() => { const now = b.textContent || ''; if (now !== seen.at(-1)) seen.push(now); if (seen.includes('Saved just now') && now !== 'Saved just now') done(seen); }).observe(b, { childList: true, characterData: true, subtree: true });
    }));
    await row(page, 'o3').click();
    await card(page, 'o3').getByLabel('Description').fill('Tiles and all.');
    await card(page, 'o3').getByLabel('Description').press('Tab');
    await expect.poll(() => list.find((o) => o.id === 'o3')!.description).toBe('Tiles and all.');
    expect(await said).toEqual(['Saving…', 'Saved just now', 'Not saved · Try again']);
  });

  // “Not saved · Try again” is pressed to send what failed, and pressing it leaves the box: $6 went to visitors that way too
  test('words that failed go again by themselves while a price is typed: the bar says unsaved then, not that something failed', async ({ page }) => {
    const { sent, types, list } = await opened(page);
    let stumble = true;
    await page.route(/\/offerings\/o2$/, (route) => (stumble ? route.fulfill(json({ error: 'unavailable', message: 'We stumbled just now.' }, 503)) : route.fallback()));
    await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.');
    await card(page, 'o2').getByLabel('Description').press('Tab');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    await halfTyped(page);
    stumble = false;
    await page.evaluate('retryFailedSaves({ quiet: true })');   // what the page does by itself 15 seconds later
    await expect.poll(() => list[0].description).toBe('Fitted the same day.');
    await expect(bar(page)).toHaveText('Saved just now');
    await expect(bar(page)).not.toHaveText('Saved just now');
    await expect(bar(page)).toHaveText('Unsaved changes');
    await expect(bar(page)).not.toHaveAttribute('role', 'button');
    await goesOn(page, sent, types);
    await expect(bar(page)).toHaveText('Everything saved');
  });

  test('a price begun after words were saved, and put back: the bar says that everything is saved again', async ({ page }) => {
    const { sent } = await opened(page);
    await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.');
    await card(page, 'o2').getByLabel('Description').press('Tab');
    await expect(bar(page)).toHaveText('Saved just now');
    await halfTyped(page);
    await expect(bar(page)).toHaveText('Unsaved changes');
    await price(page).press('ControlOrMeta+a');
    await page.keyboard.type('400');
    await price(page).press('Tab');
    await expect(bar(page)).toHaveText('Everything saved');
    expect(sent).toEqual([]);
    expect(await leavingAsks(page)).toBe(false);
  });

  test('a price half typed stays put when its photograph’s save comes back', async ({ page }) => {
    const { sent, types } = await opened(page);
    let saved = () => {}; const slow = new Promise<void>((ok) => { saved = ok; });
    await page.route(/\/offerings\/o2$/, async (route) => { await slow; return route.fallback(); });
    const asked = page.waitForRequest((r) => r.method() === 'PATCH' && /\/offerings\/o2$/.test(r.url()));
    await press(page, card(page, 'o2').getByRole('button', { name: 'Choose one' }));
    await page.locator('#btnPickNone').click();
    await asked;
    await halfTyped(page);
    const answer = page.waitForResponse(/\/offerings\/o2$/); saved(); await answer;
    await settled(page);
    await goesOn(page, sent, types);
  });

  test('a price half typed stays put when another service’s words go through at last', async ({ page }) => {
    const { sent, types } = await opened(page);
    let away = true;
    await page.route(/\/offerings\/o3$/, (route) => (away && 'description' in (route.request().postDataJSON() as Body) ? route.abort() : route.fallback()));
    await row(page, 'o3').click();
    await card(page, 'o3').getByLabel('Description').fill('Tiles and all.');
    await press(page, card(page, 'o3').getByRole('button', { name: 'Done' }));
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    await halfTyped(page);
    away = false;
    const answer = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/offerings\/o3$/.test(r.url()));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await answer;
    await settled(page);
    await expect(card(page, 'o3').getByLabel('Description')).toHaveValue('Tiles and all.');
    await page.evaluate('renderOfferings()');   // the list is drawn again, as after an Undo, a move or a save: around both cards
    await expect(page.locator('[data-offering="o3"] .dd')).toHaveText('Tiles and all.');
    await goesOn(page, sent, types);
  });

  test('a price whose answer got lost may be with visitors already: put back or emptied, the card sends what it shows', async ({ page }) => {
    // $600 was saved and its answer never came. The box put back to what the card had known was “nothing changed”: the bar
    // said Everything saved, and visitors went on being asked $600
    const { types, line } = await opened(page);
    for (const [box, cents] of [['400', 40000], ['', null]] as const) {
      line.lost = true;
      await price(page).fill('600');
      await price(page).press('Tab');
      await expect(bar(page)).toHaveText('Not saved · Try again');
      expect(types[0].price_cents).toBe(60000);
      line.lost = false; line.away = true;
      await price(page).fill(box);
      await price(page).press('Tab');
      await settled(page);
      await expect(bar(page)).toHaveText('Not saved · Try again');
      expect(await leavingAsks(page)).toBe(true);
      line.away = false;
      await done(page, 'o2');
      await expect(card(page, 'o2')).toHaveCount(0);
      expect(types[0].price_cents).toBe(cents);
      expect(await leavingAsks(page)).toBe(false);
      await row(page, 'o2').click();
      await expect(price(page)).toHaveValue(box);
    }
  });

  test('a tick whose answer got lost stays as it was pressed until an answer says; one that is refused goes back', async ({ page }) => {
    // it went back by itself: the card said the service can't be booked while visitors booked it, or the other way round
    const { types, line } = await opened(page);
    const tick = card(page, 'o2').getByRole('checkbox', { name: 'Can be booked online' });
    for (const on of [false, true]) {
      line.lost = true;
      await card(page, 'o2').getByText('Can be booked online').click();
      await expect(bar(page)).toHaveText('Not saved · Try again');
      expect(types[0].active).toBe(on);
      await expect(tick).toBeChecked({ checked: on });
      await expect(tick).toBeEnabled();
      line.lost = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(page.locator('.dds-toast').filter({ hasText: on ? 'Online booking for Water heaters starts now' : 'Online booking is off for Water heaters' }).first()).toBeVisible();
      await expect(tick).toBeChecked({ checked: on });
      expect(types[0].active).toBe(on);
      expect(await leavingAsks(page)).toBe(false);
    }
    line.no = true;
    await card(page, 'o2').getByText('Can be booked online').click();
    await expect(page.locator('.dds-toast').filter({ hasText: 'Your role can’t change bookings.' }).first()).toBeVisible();
    await expect(tick).toBeChecked();
    expect(await leavingAsks(page)).toBe(false);
  });

  test('removed for good with a change and words that haven’t saved: nothing waits any more, and the bar says so', async ({ page }) => {
    const { line, list } = await opened(page);
    line.away = true;
    await page.route(/\/offerings\/o2$/, (route) => (route.request().method() === 'PATCH' ? route.abort() : route.fallback()));
    await long(page).selectOption('45');
    await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    const remove = card(page, 'o2').locator('[data-act="del"]');
    await press(page, remove);
    await press(page, remove);
    await expect(row(page, 'o2')).toHaveCount(0);
    expect(list.map((o) => o.id)).toEqual(['o3']);
    await expect(bar(page)).toHaveText('Everything saved');
    expect(await leavingAsks(page)).toBe(false);
  });

  test('Load the latest while bookings can’t be read keeps what they said last: the marks, and the card’s booking part', async ({ page }) => {
    // what bookings say is read again there too, and one failed read took every “Can be booked” away until the tab was opened again
    const { line, types } = await opened(page);
    await done(page, 'o2');
    await expect(row(page, 'o2')).toContainText('Can be booked');
    line.blind = true;
    const read = page.waitForEvent('requestfailed', (r) => /\/bookings\/types$/.test(r.url()));
    await page.evaluate('loadLatest()');
    await read;
    await expect(page.locator('.dds-toast').filter({ hasText: 'Loaded the latest version.' })).toBeVisible();
    await settled(page);
    await expect(row(page, 'o2')).toContainText('Can be booked');
    await row(page, 'o2').click();
    await expect(price(page)).toHaveValue('400');
    await done(page, 'o2');
    line.blind = false; types[0].price_cents = 70000;
    await page.evaluate('loadLatest()');
    await expect(page.locator('.dds-toast').filter({ hasText: 'Loaded the latest version.' }).last()).toBeVisible();
    await settled(page);
    await row(page, 'o2').click();
    await expect(price(page), 'the next read that comes is taken').toHaveValue('700');
  });

  // "Load the latest" while the services alone couldn't be read: no list came, and every open card was taken for one whose service is gone.
  // Since builder item 1085 all of it comes or nothing here changes, so the card stays where it is
  test('a list that can’t be read again closes no card: its words and its booking change wait, and go', async ({ page }) => {
    const { sent, line, list } = await opened(page);
    const lost = { list: false, words: true };
    await page.route(/\/offerings\/o2$/, (route) => (lost.words ? route.abort() : route.fallback()));
    await page.route(/\/offerings$/, (route) => (lost.list ? route.fulfill(json({ error: 'read_failed' }, 502)) : route.fallback()));
    const words = card(page, 'o2').getByLabel('Description');
    line.away = true;
    await long(page).selectOption('45');
    await words.fill('Fitted the same day.');
    await words.press('Tab');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    lost.list = true;
    await page.evaluate('refreshAll().catch(() => {})');
    await expect(words).toHaveValue('Fitted the same day.');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    expect(await leavingAsks(page)).toBe(true);
    // the list again, and nothing sent yet: the card is open in its row, with all of it
    lost.list = false;
    Object.assign(list[0], { price_text: 'From $450' });   // on another computer
    await page.evaluate('refreshAll()');
    await expect(words).toHaveValue('Fitted the same day.');
    await expect(long(page)).toHaveValue('45');
    await expect(card(page, 'o2').getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('From $450');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    // the list lost once more: Try again sends what waits
    lost.list = true;
    await page.evaluate('refreshAll().catch(() => {})');
    await expect(long(page)).toHaveValue('45');
    lost.words = line.away = false;
    await press(page, bar(page));
    await expect.poll(() => list[0].description).toBe('Fitted the same day.');
    await expect.poll(() => sent.at(-1)?.body).toEqual({ bookable: true, duration_min: 45, price_cents: 40000 });
    await expect(bar(page)).toHaveText('Saved just now');
    expect(await leavingAsks(page)).toBe(false);
    expect(list[0]).toMatchObject({ price_text: 'From $450' });
    lost.list = false;
    await page.evaluate('refreshAll()');
    await expect(row(page, 'o2')).toContainText('Fitted the same day.');
  });

  test('a service somebody else deleted, with words here that haven’t saved: its card goes with it, and nothing waits any more', async ({ page }) => {
    const { list } = await opened(page);
    await page.route(/\/offerings\/o2$/, (route) => route.abort());
    const words = card(page, 'o2').getByLabel('Description');
    await words.fill('Fitted the same day.');
    await words.press('Tab');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    list.splice(0, 1);   // on another computer
    await page.evaluate('refreshAll()');
    await expect(row(page, 'o2')).toHaveCount(0);
    await expect(row(page, 'o3')).toHaveCount(1);
    await expect(bar(page)).toHaveText('Everything saved');
    expect(await leavingAsks(page)).toBe(false);
  });

  test('Publish says which one waits', async ({ page }) => {
    const { line } = await opened(page);
    line.away = true;
    await long(page).selectOption('45');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    await page.evaluate('openRitual()');
    await expect(page.locator('#ritTitle')).toHaveText('One change hasn’t saved yet.');
    await expect(page.locator('#ritSub')).toHaveText('It’s what you changed for booking Water heaters online, and it’s still on its card. Nothing was published. Try again before you publish.');
  });

  test('a price taken away is gone for visitors too, whatever couldn’t be read meanwhile', async ({ page }) => {
    const { types, line } = await opened(page);
    line.away = line.blind = true;
    await price(page).fill('');
    await price(page).press('Tab');
    await expect(page.locator('.dds-toast').filter({ hasText: 'isn’t saved yet' }).first()).toBeVisible();
    const read = page.waitForRequest(/\/bookings\/types$/);
    await page.evaluate(() => { location.hash = '#business'; });
    await expect(page.locator('#view-business')).toBeVisible();
    await page.evaluate(() => { location.hash = '#offerings'; });
    await read;
    await expect(price(page)).toHaveValue('');
    line.away = false;
    await press(page, card(page, 'o2').getByRole('button', { name: 'Done' }));
    await expect(card(page, 'o2')).toHaveCount(0);
    expect(types[0].price_cents).toBeNull();
  });

  // The list is drawn again after every save, a move, an Undo and Load the latest. A card that was open went with it, and what was
  // being typed in it; one kept for its booking change went on with the words it had, and wrote them over newer ones.
  const slow = async (page: Page, id: string) => {
    let go!: () => void; const wait = new Promise<void>((ok) => { go = ok; });
    await page.route(new RegExp(`/offerings/${id}$`), async (route) => { await wait; return route.fallback(); });
    return go;
  };

  test('Done on one service, on a slow line, leaves another’s card as it is: its words, and the cursor in them', async ({ page }) => {
    await opened(page);
    const saved = await slow(page, 'o2');
    await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.');
    await done(page, 'o2');
    await row(page, 'o3').click();
    const words = card(page, 'o3').getByLabel('Description');
    await words.click();
    await page.keyboard.type('Tiles');
    saved();
    await expect(card(page, 'o2')).toHaveCount(0);
    await expect(page.locator('[data-offering="o2"] .dd')).toHaveText('Fitted the same day.');
    await expect(words).toBeFocused();
    await page.keyboard.type(' and all.');
    await expect(words).toHaveValue('Tiles and all.');
    await done(page, 'o3');
    await expect(page.locator('[data-offering="o3"] .dd')).toHaveText('Tiles and all.');
  });

  test('a service moved on a slow line gives the keyboard its place back at once, and never takes it from a card later', async ({ page }) => {
    await opened(page);
    const saved = await slow(page, 'o3');
    await press(page, page.getByRole('button', { name: 'Move Bath refit up' }));
    await expect(row(page, 'o3')).toBeFocused();   // first of all now, so it can't go up again
    const words = card(page, 'o2').getByLabel('Description'), landed = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/offerings\/o2$/.test(r.url()));   // the second of its two saves
    await words.click();
    await page.keyboard.type('Fitted');
    saved();
    await landed;
    await settled(page);
    await expect(words).toBeFocused();
    await page.keyboard.type(' the same day.');
    await expect(words).toHaveValue('Fitted the same day.');
  });

  test('…and so does a new one being typed', async ({ page }) => {
    await opened(page);
    const saved = await slow(page, 'o2');
    await card(page, 'o2').getByLabel('Description').fill('Fitted the same day.');
    await done(page, 'o2');
    await page.locator('#offeringsWrap .addline').first().click();
    const name = page.locator('.editor.adding [data-k="name"]');
    await name.click();
    await page.keyboard.type('Gas');
    saved();
    await expect(page.locator('[data-offering="o2"] .dd')).toHaveText('Fitted the same day.');
    await expect(name).toBeFocused();
    await page.keyboard.type(' lines');
    await expect(name).toHaveValue('Gas lines');
  });

  test('closed by a press on its row, or by Done: the row has the new words, and the keyboard', async ({ page }) => {
    await opened(page);
    await card(page, 'o2').getByRole('textbox', { name: 'Price', exact: true }).fill('From $450');
    await press(page, row(page, 'o2'));
    await expect(card(page, 'o2')).toHaveCount(0);
    await expect(row(page, 'o2')).toContainText('From $450');
    await expect(row(page, 'o2')).toBeFocused();
    await page.keyboard.press('Enter');
    await card(page, 'o2').getByRole('textbox', { name: 'Price', exact: true }).fill('From $500');
    await done(page, 'o2');
    await expect(row(page, 'o2')).toContainText('From $500');
    await expect(row(page, 'o2')).toBeFocused();
  });

  test('a photograph chosen leaves its card and every other one open, and no longer asks for one', async ({ page }) => {
    const { list } = await opened(page);
    Object.assign(list[1], { media_id: 'm1' });
    await page.evaluate('refreshAll()');
    await row(page, 'o3').click();
    await card(page, 'o3').getByLabel('Description').fill('Tiles and all.');
    if (!(await card(page, 'o2').count())) await row(page, 'o2').click();
    await expect(card(page, 'o2').locator('[data-photo-hint]')).toBeVisible();
    await page.route(/\/offerings\/o2$/, (route) => ('media_id' in (route.request().postDataJSON() as Body) ? route.fulfill(json(Object.assign(list[0], { media_id: 'm2' }))) : route.fallback()));
    await press(page, card(page, 'o2').getByRole('button', { name: 'Choose one' }));
    await page.locator('#btnPickNone').click();
    await expect(card(page, 'o2').getByRole('button', { name: 'Change photograph' })).toBeVisible();
    await expect(card(page, 'o2').locator('[data-photo-hint]')).toBeHidden();
    await expect(card(page, 'o3').getByLabel('Description')).toHaveValue('Tiles and all.');
  });

  test('an open card takes what Undo puts back, so it never saves the words that were undone', async ({ page }) => {
    const { list } = await opened(page);
    const words = card(page, 'o2').getByLabel('Description'), cost = card(page, 'o2').getByRole('textbox', { name: 'Price', exact: true });
    await words.fill('Fitted the same day.');
    await words.press('Tab');
    await expect.poll(() => list[0].description).toBe('Fitted the same day.');
    await expect(bar(page)).toHaveText('Saved just now');
    await page.evaluate('void dcUndo()');
    await expect.poll(() => list[0].description).toBe('');
    await expect(words).toHaveValue('');
    await cost.fill('From $450');
    await done(page, 'o2');
    await expect(row(page, 'o2')).toContainText('From $450');
    expect(list[0]).toMatchObject({ price_text: 'From $450', description: '' });
  });

  test('a card open while everything is read again shows the price Bookings has by now, and saves that one with a new length', async ({ page }) => {
    const { sent, types } = await opened(page);
    types[0].price_cents = 45000;   // changed in Bookings, on another computer
    await page.evaluate('refreshAll()');
    await expect(price(page)).toHaveValue('450');
    await long(page).selectOption('45');
    await expect.poll(() => sent.at(-1)?.body).toEqual({ bookable: true, duration_min: 45, price_cents: 45000 });
  });

  test('a card open while the list is read again says somebody else’s newer words, and never saves the older ones over them', async ({ page }) => {
    const { list, line } = await opened(page);
    line.away = true;
    await long(page).selectOption('45');
    await expect(bar(page)).toHaveText('Not saved · Try again');
    const words = card(page, 'o2').getByLabel('Description');
    await words.click();
    await page.keyboard.type('Fitted');
    Object.assign(list[0], { name: 'Water heaters and boilers', price_text: 'From $450', is_visible: false });   // on another computer
    await page.evaluate('refreshAll()');
    await expect(card(page, 'o2').getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('From $450');
    await expect(row(page, 'o2')).toContainText('Water heaters and boilers');
    await expect(card(page, 'o2').locator('[data-act="vis"]')).toHaveText('Put it back on your site');
    await expect(words).toBeFocused();
    await page.keyboard.type(' the same day.');
    await expect(card(page, 'o2').locator('[data-book-min]')).toHaveValue('45');
    line.away = false;
    await done(page, 'o2');
    await expect(card(page, 'o2')).toHaveCount(0);
    expect(list[0]).toMatchObject({ name: 'Water heaters and boilers', price_text: 'From $450', description: 'Fitted the same day.' });
    await expect(row(page, 'o2')).toContainText('From $450');
    await expect(page.locator('[data-offering="o2"] .dd')).toHaveText('Fitted the same day.');
  });
});
