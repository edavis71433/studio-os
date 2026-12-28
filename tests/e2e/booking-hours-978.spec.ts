import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installApp, settled } from './helpers/app';

// Builder item 978: the hours online booking goes by, as the owner reads them. The server hands the hours over in times a
// time box can hold, so an end at midnight comes as 00:00 and a day open around the clock as 00:00 to 00:00: Bookings and
// the Hours card say "to midnight" and "open 24 hours", not "12 AM to 12 AM". And since a time is offered only when the live
// site has it open too, both places say what waits for a publish: the words are the server's (lib/hours_note.ts, held by
// tests/presence/booking_live_978_test.mjs); here, that they show, and follow a change and a publish. Names are made up.
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: false, intervals: [{ open: '09:00', close: '17:00' }] }));
const LATE = [[], [], [], [], [], [{ start: '18:00', end: '00:00' }], [{ start: '00:00', end: '00:00' }]];   // Sunday first
const OFF = [[], [], [], [], [], [], []];
async function standIns(page: Page, settings: Record<string, unknown>, location: Record<string, unknown> = {}): Promise<void> {
  await installApp(page, { api: {
    '/changes': { data: { count: 0, first_publish: false, changes: [], blockers: 0, warnings: 0, draft_hash: 'h' } },
    '/health': { data: {} }, '/media': { data: [] }, '/offerings': { data: [] }, '/faqs': { data: [] }, '/testimonials': { data: [] }, '/posts': { data: [] },
    '/dev/customization': { data: { theme_tokens: {}, font_library: [] } },
    '/site': { data: {
      site: { id: 's1', status: 'ready', edition: 'presence', custom_domain: null, template_slug: 'harbor', last_published_at: null, netlify_site_id: null },
      identity: { business_name: 'Example Towing', phone: '(555) 010-0147', email: 'hi@towing.example' },
      location: { address_line1: '1 Example St', city: 'Burbank', region: 'CA', postal_code: '91502', timezone: 'America/Los_Angeles', hours: WEEK, hours_mode: '', second_location: null, ...location },
      location_fields: ['second_location', 'goes_to_customers', 'hours_mode'], voice: {}, offerings: [], faqs: [], testimonials: [], posts: [],
    } },
    '/bookings/settings': { data: { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, weekly: OFF, ...settings } },
    '/bookings/types': { data: { types: [] } }, '/bookings/appointments': { data: { appointments: [], more: 0 } },
  } as never });
}
async function open(page: Page, hash: string, settings: Record<string, unknown>, location: Record<string, unknown> = {}): Promise<void> {
  await standIns(page, settings, location);
  await page.goto(`/presence.html${hash}`);
}

test.describe('hours that reach midnight, in words (builder item 978)', () => {
  test('Bookings says a day that closes at midnight, and one open around the clock', async ({ page }) => {
    await open(page, '#bookings', { hours_from: 'business', business_weekly: LATE });
    await expect(page.locator('#bkHoursCard .bk-biz-hours')).toContainText('Friday, 6 PM to midnight. Saturday, open 24 hours. Bookings follow your business hours.');
  });

  test('and so does the Hours card, for booking hours of the owner’s own', async ({ page }) => {
    await open(page, '#business', { hours_from: 'own', weekly: [[], [], [], [], [], [{ start: '18:00', end: '02:00' }], [{ start: '12:00', end: '00:00' }]] });
    await expect(page.locator('#hoursBooking')).toContainText('Online booking uses its own hours: Friday, 6 PM to 2 AM. Saturday, 12 PM to midnight. A change here doesn’t move them.');
  });
});

/** How far from one line a day's row is: its name with its first opening, the two times of each opening, and on a day with one opening its Closed box too. */
const offLine = (row: Locator) => row.evaluate((r) => {
  const mid = (e: Element) => { const b = e.getBoundingClientRect(); return (b.top + b.bottom) / 2; }, spread = (a: number[]) => Math.max(...a) - Math.min(...a);
  const lines = [...r.querySelectorAll('.hrow-iv')].map((l) => [...l.querySelectorAll('input')].map(mid));
  lines[0].push(mid(r.querySelector('.day')!)); if (lines.length === 1) lines[0].push(mid(r.querySelector('.closedlab')!));
  return Math.max(...lines.map(spread));
});

const RULE = 'A day you close stops taking bookings at once. A day you open starts when you publish.';
const CLOSED = 'Hours you took away have stopped taking bookings already: Monday. Your site shows them until you publish.';
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
/** The page with a server that keeps the line as the hours change and go up, and takes every save. */
async function openLive(page: Page, hash: string, settings: Record<string, unknown> = {}): Promise<{ says: { note: string; health?: unknown }; reads: () => number; writes: string[] }> {
  await standIns(page, {});
  const says: { note: string; health?: unknown } = { note: RULE }, writes: string[] = [];
  let reads = 0;
  const mine = { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, weekly: OFF, hours_from: 'business', business_weekly: LATE, ...settings };
  await page.route('**/functions/v1/presence/**', (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
    if (req.method() === 'GET') {
      if (path !== '/bookings/settings') return path === '/changes' ? route.fulfill(json({ data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'Your hours change.' }], blockers: 0, warnings: 0, blocker_list: [], draft_hash: 'h' } })) : route.fallback();
      reads++;
      return route.fulfill(json({ data: { ...mine, hours_note: says.note, ...(says.health ? { health_practice: says.health } : {}) } }));
    }
    writes.push(`${req.method()} ${path}`);
    const body = req.postData() ? req.postDataJSON() : {};
    if (path === '/location') says.note = CLOSED;
    if (path === '/publish') { says.note = RULE; delete says.health; return route.fulfill(json({ data: { status: 'live' } })); }
    if (path === '/bookings/settings') { says.note = 'Monday runs past midnight, to 5 AM.'; return route.fulfill(json({ data: { ok: true, ...body, hours_note: says.note } })); }
    return route.fulfill(json({ data: body }));
  });
  await page.goto(`/presence.html${hash}`);
  return { says, reads: () => reads, writes };
}
// the bar's Publish on a computer; on a phone it is in the dock at the foot
const pressPublish = async (page: Page): Promise<void> => {
  await (page.viewportSize()!.width <= 760 ? page.locator('#dock button[data-tab="publish"]') : page.locator('#btnPublish')).click();
  await page.getByRole('button', { name: 'Publish this change' }).click();
  await expect(page.locator('#ritActions').getByRole('button', { name: 'Back to your website' })).toBeVisible();
};

test.describe('what waits for a publish, said where the hours are typed (builder item 978)', () => {
  test('the Hours card says how it goes, then what a closed day does, then how it goes again once that is live', async ({ page }) => {
    const { writes } = await openLive(page, '#business');
    const line = page.locator('#hoursBooking');
    await expect(line).toHaveText(`Online booking follows these hours. ${RULE}`);
    await page.locator('#hoursGrid').getByRole('checkbox', { name: 'Closed' }).first().check();
    await expect(line).toHaveText(`Online booking follows these hours. ${CLOSED}`);   // by itself, once the save is in
    expect(writes).toEqual(['PUT /location']);
    const seen = await new AxeBuilder({ page }).include('#hoursBooking').analyze();
    expect(seen.violations.map((v) => v.id)).toEqual([]);
    await pressPublish(page);
    await expect(line).toHaveText(`Online booking follows these hours. ${RULE}`);
  });

  test('a screen reader hears the new sentence once, and not the same one again (builder item 1095)', async ({ page }) => {
    await openLive(page, '#business');
    const line = page.locator('#hoursBooking');
    await expect(line).toHaveText(`Online booking follows these hours. ${RULE}`);
    await expect(line).toHaveAttribute('aria-live', 'polite');
    await line.evaluate((p) => { const w = window as unknown as { told: string[] }; w.told = []; new MutationObserver(() => w.told.push(p.textContent || '')).observe(p, { childList: true, characterData: true, subtree: true }); });
    const closed = page.locator('#hoursGrid').getByRole('checkbox', { name: 'Closed' });
    await closed.first().check();
    await expect(line).toHaveText(`Online booking follows these hours. ${CLOSED}`);
    const again = page.waitForResponse((r) => r.url().endsWith('/bookings/settings'));
    await closed.nth(1).check();   // the server's sentence is the same after this one
    await again;
    await settled(page);
    expect(await page.evaluate(() => (window as unknown as { told: string[] }).told)).toEqual([`Online booking follows these hours. ${CLOSED}`]);
  });

  test('missed when the page opened, it is asked for again with the next save (builder item 1095)', async ({ page }) => {
    const { reads } = await openLive(page, '#business');
    let down = true;
    await page.route('**/functions/v1/presence/bookings/settings', (route) => (down ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }) : route.fallback()));
    await page.reload();
    await expect(page.locator('#hoursGrid .hrow')).toHaveCount(7);
    await settled(page);
    await expect(page.locator('#hoursBooking')).toBeHidden();
    down = false;
    const before = reads();
    await page.locator('#hoursGrid').getByRole('checkbox', { name: 'Closed' }).first().check();
    await expect(page.locator('#hoursBooking')).toHaveText(`Online booking follows these hours. ${CLOSED}`);
    expect(reads()).toBeGreaterThan(before);
  });

  test('Bookings says it under its hours, whichever hours it takes, and again after a save there', async ({ page }) => {
    const { says } = await openLive(page, '#bookings');
    const note = page.locator('#bkHoursCard #bkHoursNote');
    await expect(note).toHaveText(RULE);
    const seen = await new AxeBuilder({ page }).include('#bkHoursCard').analyze();
    expect(seen.violations.map((v) => v.id)).toEqual([]);
    await page.getByText('Different hours for bookings').click();   // saved by itself
    await expect(note).toHaveText('Monday runs past midnight, to 5 AM.');
    says.note = '';
    await page.reload();
    await expect(page.locator('#bkHoursCard h3')).toBeVisible();
    await expect(note).toBeHidden();   // nothing to say takes no room
  });

  test('a publish pressed from Bookings is followed there too', async ({ page }) => {
    const { says } = await openLive(page, '#bookings');
    says.note = CLOSED; says.health = 'live';
    await page.reload();
    await expect(page.locator('#bkHoursNote')).toHaveText(CLOSED);
    await expect(page.locator('#bkHealthLine')).toContainText('Your live site is still a health practice’s, so until you publish visitors pick a visit by its length');
    await pressPublish(page);
    await expect(page.locator('#bkHoursNote')).toHaveText(RULE);
    await expect(page.locator('#bkHealthLine')).toBeHidden();
  });

  test('the Hours card says a health practice’s rule lasts until the publish', async ({ page }) => {
    const { says } = await openLive(page, '#bookings');
    says.health = 'live';
    await page.goto('/presence.html#business');
    await page.reload();
    await expect(page.locator('#hoursBooking')).toHaveText(`Online booking follows these hours. ${RULE} Bookings name no service and take no note until you publish, as your live site is a health practice’s.`);
  });

  test('Open 24 hours is not said of the live site before it is there', async ({ page }) => {
    await open(page, '#business', { hours_from: 'business', business_weekly: LATE, hours_note: 'Hours you added start taking bookings when you publish: every day.' }, { hours_mode: 'always' });
    await expect(page.locator('#hoursBooking')).toHaveText('Online booking follows these hours: any hour, every day. Hours you added start taking bookings when you publish: every day.');
  });
});

// Builder item 1092: "Temporarily closed right now" stops new bookings once it is live. Beside the switch, and in Bookings, the
// server's line says what the site does now and how many bookings are still to come (lib/hours_note.ts closedNote, held by
// tests/presence/booking_closed_1092_test.mjs), and a box beside it keeps bookings coming for later.
test.describe('“Temporarily closed right now” and the bookings (builder item 1092)', () => {
  const WAITS = 'You’re marked temporarily closed. Your site stops taking new bookings when you publish. 2 bookings are still to come. They stay as booked, and nobody is told that you’re closed, so move or cancel the ones you can’t keep.';
  const KEPT = 'You’re marked temporarily closed, and your site goes on taking bookings for every day you have open. Add the days you’re closed to Special dates. Nobody has a booking still to come.';
  /** The page with a server that keeps the switch and the box, and can refuse a save. */
  async function shop(page: Page, hash: string, { closed = false, on = true } = {}): Promise<{ says: { closed: boolean; keep: boolean; fail: string }; sent: unknown[] }> {
    await standIns(page, {}, { temporarily_closed: closed });
    const says = { closed, keep: false, fail: '' }, sent: unknown[] = [];
    await page.route('**/functions/v1/presence/**', (route: Route) => {
      const req = route.request(), path = new URL(req.url()).pathname.replace(/^.*\/functions\/v1\/presence/, '');
      const line = () => says.closed && on ? (says.keep ? KEPT : WAITS) : '';
      if (req.method() === 'GET') {
        if (path === '/changes') return route.fulfill(json({ data: { count: 1, first_publish: false, changes: [{ section: 'business', sentence: 'Temporarily closed.' }], blockers: 0, warnings: 0, blocker_list: [], draft_hash: 'h' } }));
        if (path !== '/bookings/settings') return route.fallback();
        return route.fulfill(json({ data: { enabled: on, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, weekly: OFF, hours_from: 'business', business_weekly: LATE, hours_note: RULE, keep_when_closed: says.keep, closed_note: line() } }));
      }
      const body = req.postData() ? req.postDataJSON() : {};
      if (says.fail === path) return route.fulfill({ ...json({ error: 'boom', message: 'That didn’t save. Please try again.' }), status: 500 });
      sent.push([path, body]);
      if (path === '/location' && 'temporarily_closed' in body) says.closed = body.temporarily_closed;
      if (path === '/bookings/settings') { if ('keep_when_closed' in body) says.keep = body.keep_when_closed; return route.fulfill(json({ data: { ok: true, ...body, hours_note: RULE, closed_note: line() } })); }
      return route.fulfill(json({ data: body }));
    });
    await page.goto(`/presence.html${hash}`);
    return { says, sent };
  }
  const box = (page: Page) => page.getByRole('checkbox', { name: 'Keep taking bookings for later' });
  const line = (page: Page) => page.locator('#closedBook');

  test('switching it on says when bookings stop and how many are still to come, offers the box, and leads to those bookings @layout', async ({ page }) => {
    const { sent } = await shop(page, '#business');
    await expect(page.locator('#hoursBooking')).toBeVisible();
    await expect(line(page)).toBeHidden();
    await expect(box(page)).toBeHidden();
    await page.locator('#closedSwitch').check();
    await expect(line(page)).toHaveText(`${WAITS} Open Bookings`);
    await expect(box(page)).not.toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'fits the screen').toBe(true);
    const seen = await new AxeBuilder({ page }).include('#closedBook').include('#closedKeepRow').analyze();
    expect(seen.violations.map((v) => v.id)).toEqual([]);
    expect(sent).toEqual([['/location', { temporarily_closed: true }]]);
    await line(page).getByRole('button', { name: 'Open Bookings' }).click();
    await expect(page.locator('#bkComing')).toBeFocused();
    await expect(page.locator('#bkComing')).toBeInViewport();
  });

  test('the box is saved by itself, and the line says what it does now', async ({ page }) => {
    const { sent } = await shop(page, '#business', { closed: true });
    await expect(line(page)).toHaveText(`${WAITS} Open Bookings`);
    await box(page).check();
    await expect(line(page)).toHaveText(`${KEPT} Open Bookings`);
    await expect(box(page)).toBeChecked();
    await expect(page.locator('#save-hours')).toHaveText('Saved just now');
    expect(sent).toEqual([['/bookings/settings', { keep_when_closed: true }]]);
    await page.locator('#closedSwitch').uncheck();
    await expect(line(page)).toBeHidden();
    await expect(box(page)).toBeHidden();
  });

  test('Undo puts the box back the way it was', async ({ page }) => {
    const { says, sent } = await shop(page, '#business', { closed: true });
    says.keep = true;
    await page.reload();
    await expect(line(page)).toHaveText(`${KEPT} Open Bookings`);
    await box(page).uncheck();
    await expect(line(page)).toHaveText(`${WAITS} Open Bookings`);
    await page.locator('#bizHoursH').click();   // out of the box
    await page.keyboard.press('ControlOrMeta+z');
    await expect(line(page)).toHaveText(`${KEPT} Open Bookings`);   // it said "Undone", and the business went on taking no bookings
    await expect(box(page)).toBeChecked();
    expect(sent).toEqual([['/bookings/settings', { keep_when_closed: false }], ['/bookings/settings', { keep_when_closed: true }]]);
  });

  test('a save that fails puts the box back, and Try again sends it', async ({ page }) => {
    const { says, sent } = await shop(page, '#business', { closed: true });
    await expect(box(page)).toBeVisible();
    says.fail = '/bookings/settings';
    await box(page).click();   // not check(): the box is back the way it was as soon as the save has failed
    await expect(page.locator('#topWhisper')).toHaveText('Not saved · Try again');
    await expect(box(page)).not.toBeChecked();
    says.fail = '';
    await page.locator('#topWhisper').click();
    await expect(box(page)).toBeChecked();
    await expect(line(page)).toHaveText(`${KEPT} Open Bookings`);
    expect(sent).toEqual([['/bookings/settings', { keep_when_closed: true }]]);
  });

  test('with online booking off there is nothing to say and nothing to choose', async ({ page }) => {
    await shop(page, '#business', { on: false });
    await page.locator('#closedSwitch').check();
    await expect(page.locator('#save-hours')).toHaveText('Saved just now');
    await expect(line(page)).toBeHidden();
    await expect(box(page)).toBeHidden();
  });

  test('Bookings says it too, under its own switch, with the way to the hours', async ({ page }) => {
    await shop(page, '#bookings', { closed: true });
    const said = page.locator('#bkClosed');
    await expect(said).toHaveText(`${WAITS} Change it in Business details`);
    const seen = await new AxeBuilder({ page }).include('#bkClosed').analyze();
    expect(seen.violations.map((v) => v.id)).toEqual([]);
    await said.getByRole('button', { name: 'Change it in Business details' }).click();
    await expect(page.locator('#closedSwitch')).toBeChecked();
    await expect(page.locator('#closedSwitch')).toBeInViewport();
    await expect(page.locator('#closedSwitch')).toBeFocused();
  });
});

// Builder item 1093: Bookings' own hours are the rows Business details has, so a day can hold two openings or more. The form
// held one, and the second was gone at the next save of anything on that card. What the server does with hours that open
// nothing is in tests/presence/booking_own_hours_1093_test.mjs; here, that its words are read and the rows show what counts.
test.describe('Bookings’ own hours lose nothing (builder item 1093)', () => {
  const LUNCH = [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }], NINE = [{ start: '09:00', end: '17:00' }];
  /** Bookings with a server that keeps the week it is sent, or refuses it in words. Every body it was sent, in order. */
  async function hours(page: Page, settings: Record<string, unknown>, says: { unsaved?: string } = {}): Promise<Array<Record<string, any>>> {
    const sent: Array<Record<string, any>> = [], kept: Record<string, unknown> = { hours_from: 'own', weekly: OFF, hours_note: '', ...settings };
    await standIns(page, kept);
    await page.route('**/functions/v1/presence/bookings/settings', (route: Route) => {
      if (route.request().method() === 'GET') return route.fulfill(json({ data: { enabled: true, intro: '', closed_dates: [], slot_interval_min: 30, buffer_min: 0, lead_time_hours: 2, max_days_ahead: 60, timezone: 'America/Los_Angeles', auto_confirm: false, self_manage: false, review_asks: false, calendar: null, deposits: null, ...kept } }));
      const b = route.request().postDataJSON(); sent.push(b);
      if (!says.unsaved) kept.weekly = b.weekly;
      kept.hours_note = says.unsaved || '';
      return route.fulfill(json({ data: { ok: true, ...b, ...kept } }));
    });
    await page.goto('/presence.html#bookings');
    await expect(page.locator('#bkHoursCard h3')).toBeVisible();
    return sent;
  }
  const row = (page: Page, day: string) => page.locator(`#bkHoursCard .hrow[data-day=${day}]`);
  const shown = (page: Page, day: string) => row(page, day).locator('input[type=time]').evaluateAll((a) => a.map((i) => (i as HTMLInputElement).value));
  const last = async (page: Page, sent: Array<Record<string, any>>, n: number) => { await expect.poll(() => sent.length).toBe(n); await expect(page.locator('#topWhisper')).toHaveText('Saved just now'); return sent[n - 1]; };

  test('a day kept with a lunch closure shows both openings, and a save of something else keeps them @layout', async ({ page, browserName }) => {
    const sent = await hours(page, { weekly: [[], NINE, LUNCH, [], [], [], []] });
    expect(await shown(page, 'tue')).toEqual(['09:00', '12:00', '14:00', '18:00']);
    // Safari on an iPhone draws a time box 78 wide here (measured in the iPhone 17 Simulator, iOS 27); this WebKit, like a line of text
    if (browserName === 'webkit') await page.addStyleTag({ content: '#bkHoursCard input[type=time]{width:78px}' });
    for (const day of ['mon', 'tue']) expect(await offLine(row(page, day)), `${day}, one line for each opening`).toBeLessThan(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'fits the screen').toBe(true);
    expect((await new AxeBuilder({ page }).include('#bkHoursCard').analyze()).violations.map((v) => v.id)).toEqual([]);
    await page.locator('.bk-buffer').fill('15');
    await page.locator('.bk-buffer').blur();
    const b = await last(page, sent, 1);
    expect(b.weekly).toEqual([[], NINE, LUNCH, [], [], [], []]);
    expect([b.buffer_min, b.hours_from]).toEqual([15, 'own']);
  });

  test('a second opening is added, changed and taken away there, each saved by itself', async ({ page }) => {
    const sent = await hours(page, { weekly: [[], NINE, [], [], [], [], []] });
    await row(page, 'mon').getByRole('button', { name: 'Add another opening on Monday' }).click();
    expect((await last(page, sent, 1)).weekly[1]).toEqual([...NINE, { start: '18:00', end: '22:00' }]);
    await row(page, 'mon').getByLabel('Monday closes', { exact: true }).fill('13:00');
    await expect.poll(() => sent.at(-1)!.weekly[1]).toEqual([{ start: '09:00', end: '13:00' }, { start: '18:00', end: '22:00' }]);
    await row(page, 'mon').getByRole('button', { name: 'Remove Monday’s second opening' }).click();
    await expect.poll(() => sent.at(-1)!.weekly[1]).toEqual([{ start: '09:00', end: '13:00' }]);
    await row(page, 'thu').getByRole('checkbox', { name: 'Thursday closed' }).uncheck();
    await expect.poll(() => sent.at(-1)!.weekly[4]).toEqual(NINE);
  });

  test('“Different hours” starts from every opening the business has', async ({ page }) => {
    const sent = await hours(page, { hours_from: 'business', business_weekly: [[], LUNCH, NINE, [], [], [], []] });
    await page.getByText('Different hours for bookings').click();
    expect((await last(page, sent, 1)).weekly).toEqual([[], LUNCH, NINE, [], [], [], []]);
    expect(await shown(page, 'mon')).toEqual(['09:00', '12:00', '14:00', '18:00']);
  });

  test('hours that open nothing: the line says which day, and the hours from before are there again after a reload', async ({ page }) => {
    const SAYS = 'Monday: 9 AM to 9 AM is no time at all. No day here is open, so these hours weren’t saved. Bookings go on with the hours from before.';
    const sent = await hours(page, { weekly: [[], NINE, [], [], [], [], []] }, { unsaved: SAYS });
    await row(page, 'mon').getByLabel('Monday closes', { exact: true }).fill('09:00');
    expect((await last(page, sent, 1)).weekly[1]).toEqual([{ start: '09:00', end: '09:00' }]);
    await expect(page.locator('#bkHoursNote')).toHaveText(SAYS);
    expect(await shown(page, 'mon'), 'what was typed stays in sight, to be put right').toEqual(['09:00', '09:00']);
    await page.reload();
    await expect(page.locator('#bkHoursCard h3')).toBeVisible();
    expect(await shown(page, 'mon')).toEqual(['09:00', '17:00']);
  });

  test('a time box left empty shows the time that was saved for it', async ({ page }) => {
    const sent = await hours(page, { weekly: [[], [{ start: '10:00', end: '16:00' }], [], [], [], [], []] });
    const opens = row(page, 'mon').getByLabel('Monday opens', { exact: true });
    await opens.fill('');
    await opens.blur();
    expect((await last(page, sent, 1)).weekly[1]).toEqual([{ start: '09:00', end: '16:00' }]);
    await expect(opens).toHaveValue('09:00');
  });
});
